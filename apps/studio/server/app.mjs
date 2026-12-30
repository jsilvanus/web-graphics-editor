import { timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import {
  AI_PROVIDER_IDS,
  getEffectiveAiConfig,
  isAiAdminUser,
  mergeAiConfig,
  runAiChat,
  sanitizeAiConfigForClient,
} from "./ai.mjs";
import { CollaborationHub } from "./collab.mjs";
import { CATEGORY_NAMES } from "./database.mjs";
import { buildC2PAManifest, summarizeProjectProvenance } from "./provenance.mjs";
import { fontsPlugin } from "./fonts.mjs";
import { createStudioMcpExecutor } from "./mcp.mjs";
import { metricsPlugin } from "./metrics.mjs";
import { clearSessionCookie, sessionCookie, sessionIdFromRequest } from "./session.mjs";
import { transcribeAudio } from "./stt.mjs";

const categories = new Set(CATEGORY_NAMES);
const COLLAB_ROLES = new Set(["editor", "viewer"]);
const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };

function payload(request, reply) {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    reply.code(400).send({ error: "Expected a JSON object" });
    return undefined;
  }
  return body;
}

function validDesign(body) {
  return (
    typeof body.name === "string" &&
    body.name.trim().length > 0 &&
    categories.has(body.category) &&
    body.document &&
    typeof body.document === "object" &&
    !Array.isArray(body.document)
  );
}

function shareTokenFromRequest(request) {
  if (typeof request.query?.shareToken === "string" && request.query.shareToken.trim()) {
    return request.query.shareToken.trim();
  }
  const headerToken = request.headers["x-share-token"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  return null;
}

function bearerTokenFromRequest(request) {
  const header = request.headers.authorization;
  if (typeof header !== "string") return "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : "";
}

function safeTokenEquals(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function buildApp({
  config,
  database,
  thumbnailStore,
  sessionStore,
  oidcClient,
  userForRequest,
  collabHub = new CollaborationHub(),
  fetchImpl = globalThis.fetch,
  logger = false,
}) {
  const app = Fastify({ logger, bodyLimit: 20 * 1024 * 1024 });

  app.register(fontsPlugin, { fontDir: config?.fontDir, basePath: config?.basePath });
  app.register(metricsPlugin, {
    bearerToken: config?.metricsBearerToken,
    serviceName: "wegra_studio",
  });

  app.addHook("onClose", async () => {
    collabHub.close();
  });

  const getSession = async request => {
    if (userForRequest) {
      return userForRequest(request);
    }
    return sessionStore ? await sessionStore.get(sessionIdFromRequest(request)) : undefined;
  };

  const requireUser = async (request, reply) => {
    const session = await getSession(request);
    if (!session) {
      reply.code(401).send({ error: "Authentication required" });
    }
    return session;
  };

  const requireMcpAuth = async (request, reply) => {
    const session = await getSession(request);
    if (session) return session;
    const token = bearerTokenFromRequest(request);
    if (token) {
      if (config?.mcpBearerToken && safeTokenEquals(token, config.mcpBearerToken)) {
        const mcpUser =
          typeof request.headers["x-mcp-user"] === "string" && request.headers["x-mcp-user"].trim()
            ? request.headers["x-mcp-user"].trim()
            : "mcp-client";
        return {
          user: { id: mcpUser, name: mcpUser, isAdmin: false },
          tokens: { accessToken: token },
        };
      }
      if (oidcClient) {
        try {
          const profile = await oidcClient.profile(token);
          if (profile?.sub) {
            return {
              user: {
                id: profile.sub,
                name: profile.name || profile.preferred_username || profile.email || profile.sub,
                email: profile.email,
              },
              tokens: { accessToken: token },
            };
          }
        } catch {
          // fall through to 401
        }
      }
    }
    reply.code(401).send({ error: "Authentication required" });
    return undefined;
  };

  const requireProjectAccess = async (request, reply, session, minRole = "viewer") => {
    const access = await database.getProjectAccess(
      request.params.id,
      session.user,
      shareTokenFromRequest(request),
    );
    if (!access) {
      reply.code(404).send({ error: "Project not found" });
      return undefined;
    }
    if (ROLE_RANK[access.role] < ROLE_RANK[minRole]) {
      reply.code(403).send({
        error: minRole === "owner" ? "Only the project owner can perform this action" : "Edit access required",
      });
      return undefined;
    }
    return access;
  };

  app.get("/health", async () => ({ ok: true }));

  app.get("/auth/login", async (request, reply) => {
    if (!oidcClient) {
      return reply.code(503).send({ error: "OIDC is not configured" });
    }
    const pending = await oidcClient.beginAuthorization(request.query.returnTo);
    const pendingId = await sessionStore.createPending(pending);
    reply.header("set-cookie", sessionCookie(pendingId, config.secureCookies, config.basePath || "/"));
    return reply.redirect(pending.url);
  });

  app.get("/auth/callback", async (request, reply) => {
    if (!oidcClient || !sessionStore) {
      return reply.code(503).send({ error: "OIDC is not configured" });
    }
    const pending = await sessionStore.consumePending(sessionIdFromRequest(request), request.query.state);
    if (!pending || typeof request.query.code !== "string") {
      return reply.code(400).send({ error: "Invalid or expired login state" });
    }
    try {
      const tokens = await oidcClient.exchange(request.query.code, pending.verifier);
      const profile = await oidcClient.profile(tokens.access_token, tokens.id_token);
      const sessionId = await sessionStore.createSession({
        user: {
          id: profile.sub,
          name: profile.name || profile.preferred_username || profile.email || profile.sub,
          email: profile.email,
        },
        tokens: {
          accessToken: tokens.access_token,
          idToken: tokens.id_token,
          tokenType: tokens.token_type,
          expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
        },
      });
      reply.header("set-cookie", sessionCookie(sessionId, config.secureCookies, config.basePath || "/"));
      const basePath = config.basePath || "";
      const relativeReturnTo =
        basePath && (pending.returnTo === basePath || pending.returnTo.startsWith(`${basePath}/`))
          ? pending.returnTo.slice(basePath.length) || "/"
          : pending.returnTo;
      const normalizedReturnTo = relativeReturnTo.startsWith("/") ? relativeReturnTo : `/${relativeReturnTo}`;
      return reply.redirect(`${config.publicUrl.replace(/\/$/, "")}${normalizedReturnTo}`);
    } catch (error) {
      request.log.error({ err: error }, "OIDC callback failed");
      return reply.code(502).send({ error: "OIDC sign-in failed" });
    }
  });

  app.post("/auth/logout", async (request, reply) => {
    const id = sessionIdFromRequest(request);
    const session = sessionStore ? await sessionStore.get(id) : undefined;
    if (sessionStore) {
      await sessionStore.delete(id);
    }
    reply.header("set-cookie", clearSessionCookie(config.secureCookies, config.basePath || "/"));
    if (oidcClient && session?.tokens?.idToken) {
      return reply.send({
        redirectTo: await oidcClient.endSessionUrl(session.tokens.idToken, config.publicUrl),
      });
    }
    return reply.send({ redirectTo: config.publicUrl });
  });

  app.get("/api/me", async (request, reply) => {
    const session = await getSession(request);
    if (!session) {
      return { user: null };
    }
    const opaque = database ? await database.resolveOpaqueActor(session.user) : undefined;
    return {
      user: {
        ...session.user,
        ...(opaque ? { actorId: opaque.actorId, actorPseudonym: opaque.pseudonym } : {}),
      },
      tokenBridge: session.tokens
        ? {
            accessToken: session.tokens.accessToken,
            tokenType: session.tokens.tokenType,
            expiresAt: session.tokens.expiresAt,
          }
        : undefined,
    };
  });

  app.get("/api/config", async (request, reply) => {
    if (!(await requireUser(request, reply))) return;
    return {
      renderServiceUrl: config.renderServiceUrl || undefined,
      valopankkiUrl: config.valopankkiUrl || undefined,
      piGatewayUrl: config.piGatewayUrl || undefined,
      sissiUrl: config.sissiUrl || undefined,
      sipsiUrl: config.sipsiUrl || undefined,
      sieveUrl: config.sieveUrl || undefined,
      annoUrl: config.annoUrl || undefined,
    };
  });

  // --- MCP JSON-RPC Endpoint ---

  app.post("/api/mcp", async (request, reply) => {
    const session = await requireMcpAuth(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    const activeProjectId =
      (typeof request.headers["x-project-id"] === "string" && request.headers["x-project-id"].trim()) ||
      (typeof request.query?.projectId === "string" && request.query.projectId.trim()) ||
      undefined;
    const aiContext = {
      provider:
        (typeof request.headers["x-ai-provider"] === "string" && request.headers["x-ai-provider"].trim()) || "mcp",
      model:
        (typeof request.headers["x-ai-model"] === "string" && request.headers["x-ai-model"].trim()) || "external-mcp",
      sessionId:
        (typeof request.headers["x-ai-session-id"] === "string" && request.headers["x-ai-session-id"].trim()) || undefined,
      turnId:
        (typeof request.headers["x-ai-turn-id"] === "string" && request.headers["x-ai-turn-id"].trim()) || undefined,
    };
    const executor = createStudioMcpExecutor({
      database,
      config,
      session,
      collabHub,
      thumbnailStore,
      activeProjectId,
      aiContext,
      fetchImpl,
    });
    return executor.handleJsonRpc(body);
  });

  // --- AI Configuration & Chat ---

  app.get("/api/ai/config", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const effective = await getEffectiveAiConfig({ config, database });
    return {
      ...sanitizeAiConfigForClient(effective, {
        canConfigureAi: isAiAdminUser(session, config),
      }),
      sttEnabled: Boolean(config?.sttUrl),
      sttLanguage: config?.sttLanguage || "fi",
    };
  });

  app.post("/api/ai/transcribe", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    if (!config?.sttUrl) {
      return reply.code(503).send({ error: "Speech-to-text service is not configured" });
    }
    const body = payload(request, reply);
    if (!body) return;
    const rawAudio = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
    if (!rawAudio) {
      return reply.code(400).send({ error: "audioBase64 is required" });
    }
    const dataUrlMatch = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/i.exec(rawAudio);
    const base64Payload = dataUrlMatch ? dataUrlMatch[2] : rawAudio;
    const inferredMimeType = dataUrlMatch ? dataUrlMatch[1] : undefined;
    const audioBuffer = Buffer.from(base64Payload, "base64");
    if (audioBuffer.length === 0) {
      return reply.code(400).send({ error: "Audio payload must not be empty" });
    }
    try {
      return await transcribeAudio({
        sttUrl: config.sttUrl,
        apiKey: config.sttApiKey,
        audioBuffer,
        filename: typeof body.filename === "string" ? body.filename : undefined,
        mimeType:
          typeof body.mimeType === "string" && body.mimeType.trim()
            ? body.mimeType
            : inferredMimeType,
        language:
          typeof body.language === "string" && body.language.trim()
            ? body.language
            : config.sttLanguage || "fi",
        prompt: typeof body.prompt === "string" ? body.prompt : undefined,
        fetchImpl,
      });
    } catch (error) {
      const status = typeof error?.statusCode === "number" ? error.statusCode : 502;
      return reply.code(status).send({
        error: error instanceof Error ? error.message : "Speech-to-text transcription failed",
      });
    }
  });

  app.put("/api/admin/ai/config", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    if (!isAiAdminUser(session, config)) {
      return reply.code(403).send({ error: "Administrator access required to update AI configuration" });
    }
    const body = payload(request, reply);
    if (!body) return;
    if (body.defaultProvider !== undefined && !AI_PROVIDER_IDS.includes(body.defaultProvider)) {
      return reply.code(400).send({ error: "Invalid defaultProvider" });
    }
    if (body.allowUserProviderToggle !== undefined && typeof body.allowUserProviderToggle !== "boolean") {
      return reply.code(400).send({ error: "allowUserProviderToggle must be a boolean" });
    }
    const currentEffective = await getEffectiveAiConfig({ config, database });
    const merged = mergeAiConfig(currentEffective, body);
    await database.setAiConfig(merged, session.user.id);
    return sanitizeAiConfigForClient(merged, { canConfigureAi: true });
  });

  app.post("/api/ai/chat", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    const messages = Array.isArray(body.messages)
      ? body.messages
      : typeof body.message === "string" && body.message.trim()
        ? [{ role: "user", content: body.message.trim() }]
        : null;
    if (!messages || messages.length === 0) {
      return reply.code(400).send({ error: "messages array (or message string) is required" });
    }
    try {
      return await runAiChat({
        config,
        database,
        session,
        collabHub,
        thumbnailStore,
        projectId: typeof body.projectId === "string" && body.projectId.trim() ? body.projectId.trim() : undefined,
        messages,
        requestedProvider:
          typeof body.provider === "string" && body.provider.trim() ? body.provider.trim() : undefined,
        requestedModel: typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined,
        fetchImpl,
      });
    } catch (error) {
      const status = typeof error?.statusCode === "number" ? error.statusCode : 502;
      return reply.code(status).send({
        error: error instanceof Error ? error.message : "AI assistant request failed",
      });
    }
  });

  const assertFolder = async (ownerId, folderId) => {
    if (!folderId) {
      return true;
    }
    return (await database.listFolders(ownerId)).some(folder => folder.id === folderId);
  };

  app.get("/api/projects", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    return { projects: await database.listProjects(session.user) };
  });

  app.get("/api/projects/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    return access.project;
  });

  app.post("/api/projects", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (!validDesign(body) || !(await assertFolder(session.user.id, body.folderId))) {
      return reply.code(400).send({ error: "Invalid project" });
    }
    return reply.code(201).send(await database.createProject(session.user, body));
  });

  app.patch("/api/projects/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (
      (body.category && !categories.has(body.category)) ||
      (body.name !== undefined && typeof body.name !== "string") ||
      (body.expectedRevision !== undefined &&
        body.expectedRevision !== null &&
        (!Number.isInteger(body.expectedRevision) || body.expectedRevision < 1)) ||
      (body.folderId && !(await assertFolder(session.user.id, body.folderId)))
    ) {
      return reply.code(400).send({ error: "Invalid project update" });
    }
    const result = await database.updateProject(request.params.id, session.user, body, {
      shareToken: shareTokenFromRequest(request),
      autoSnapshot: body.document !== undefined,
      provenanceContext: {
        actorType: "human",
        source: "user",
        device: "web",
      },
    });
    if (!result) {
      return reply.code(404).send({ error: "Project not found" });
    }
    if (result.forbidden) {
      return reply.code(403).send({ error: "Viewers cannot edit this project" });
    }
    if (result.conflict) {
      return reply.code(409).send({
        error: "Project was modified by another collaborator",
        code: "REVISION_CONFLICT",
        latest: result.latest,
      });
    }
    collabHub.broadcast(result.id, "project.updated", {
      projectId: result.id,
      revision: result.revision,
      name: result.name,
      category: result.category,
      updatedAt: result.updatedAt,
      updatedBy: {
        id: session.user.id,
        name: session.user.name || session.user.email || session.user.id,
      },
      clientId: typeof body.clientId === "string" ? body.clientId : null,
      document: result.document,
    });
    if (body.document !== undefined) {
      collabHub.broadcast(result.id, "provenance.updated", { projectId: result.id, revision: result.revision });
    }
    return result;
  });

  app.delete("/api/projects/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "owner");
    if (!access) return;
    if (!(await database.deleteProject(request.params.id, session.user.id))) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return reply.code(204).send();
  });

  app.post("/api/projects/:id/duplicate", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const duplicate = await database.duplicateProject(
      request.params.id,
      session.user,
      shareTokenFromRequest(request),
    );
    if (!duplicate) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return reply.code(201).send(duplicate);
  });

  app.post("/api/projects/:id/thumbnail", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body || typeof body.dataBase64 !== "string") {
      return reply.code(400).send({ error: "dataBase64 is required" });
    }
    const access = await requireProjectAccess(request, reply, session, "editor");
    if (!access) return;
    const project = access.project;
    const contentType =
      typeof body.contentType === "string" && body.contentType.startsWith("image/")
        ? body.contentType
        : "image/png";
    const extension = contentType.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const stored = await thumbnailStore.put(
      `${project.ownerId}/${project.id}.${extension}`,
      Buffer.from(body.dataBase64, "base64"),
      contentType,
    );
    return database.updateProject(
      project.id,
      session.user,
      { thumbnailUrl: stored.url },
      { shareToken: shareTokenFromRequest(request) },
    );
  });

  // --- Version Control ---

  app.get("/api/projects/:id/versions", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    return { versions: await database.listVersions(access.project.id) };
  });

  app.post("/api/projects/:id/versions", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "editor");
    if (!access) return;
    const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
      ? request.body
      : {};
    if (body.label !== undefined && body.label !== null && typeof body.label !== "string") {
      return reply.code(400).send({ error: "Version label must be a string" });
    }
    if (
      body.document !== undefined &&
      (!body.document || typeof body.document !== "object" || Array.isArray(body.document))
    ) {
      return reply.code(400).send({ error: "Version document must be a JSON object" });
    }
    const version = await database.createVersion(access.project.id, {
      label: body.label ?? null,
      document: body.document ?? access.project.document,
      createdBy: session.user.id,
      createdByName: session.user.name || session.user.email || session.user.id,
    });
    collabHub.broadcast(access.project.id, "version.created", {
      projectId: access.project.id,
      version,
    });
    return reply.code(201).send(version);
  });

  app.post("/api/projects/:id/versions/:versionId/restore", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "editor");
    if (!access) return;
    const restored = await database.restoreVersion(
      access.project.id,
      session.user,
      request.params.versionId,
      {
        shareToken: shareTokenFromRequest(request),
        restoredByName: session.user.name || session.user.email || session.user.id,
      },
    );
    if (!restored) {
      return reply.code(404).send({ error: "Project not found" });
    }
    if (restored.forbidden) {
      return reply.code(403).send({ error: "Edit access required" });
    }
    if (restored.versionNotFound) {
      return reply.code(404).send({ error: "Version not found" });
    }
    collabHub.broadcast(restored.project.id, "project.updated", {
      projectId: restored.project.id,
      revision: restored.project.revision,
      name: restored.project.name,
      category: restored.project.category,
      updatedAt: restored.project.updatedAt,
      updatedBy: {
        id: session.user.id,
        name: session.user.name || session.user.email || session.user.id,
      },
      clientId: typeof request.body?.clientId === "string" ? request.body.clientId : null,
      document: restored.project.document,
    });
    collabHub.broadcast(restored.project.id, "version.created", {
      projectId: restored.project.id,
      version: restored.version,
    });
    return restored;
  });

  // --- Real-Time Presence & SSE Events ---

  app.get("/api/projects/:id/events", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const clientId =
      typeof request.query?.clientId === "string" && request.query.clientId.trim()
        ? request.query.clientId.trim()
        : "default";
    collabHub.subscribe(access.project.id, {
      user: session.user,
      clientId,
      role: access.role,
      request,
      reply,
    });
  });

  app.post("/api/projects/:id/presence", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const body = request.body && typeof request.body === "object" && !Array.isArray(request.body)
      ? request.body
      : {};
    const clientId = typeof body.clientId === "string" && body.clientId.trim() ? body.clientId.trim() : "default";
    if (body.status === "leaving") {
      const collaborators = collabHub.leave(access.project.id, {
        userId: session.user.id,
        clientId,
      });
      return { collaborators };
    }
    const collaborators = collabHub.heartbeat(access.project.id, {
      user: session.user,
      clientId,
      role: access.role,
      activePageId: typeof body.activePageId === "string" ? body.activePageId : null,
      selectedLayerId: typeof body.selectedLayerId === "string" ? body.selectedLayerId : null,
      cursor:
        body.cursor &&
        typeof body.cursor === "object" &&
        typeof body.cursor.x === "number" &&
        typeof body.cursor.y === "number"
          ? { x: body.cursor.x, y: body.cursor.y }
          : null,
    });
    return { collaborators };
  });

  // --- Project Sharing & Collaborators ---

  app.get("/api/projects/:id/sharing", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const [collaborators, shareLinks] = await Promise.all([
      database.listCollaborators(access.project.id),
      access.role === "owner" ? database.listShareLinks(access.project.id) : Promise.resolve([]),
    ]);
    return {
      accessRole: access.role,
      collaborators,
      shareLinks,
    };
  });

  app.post("/api/projects/:id/collaborators", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "owner");
    if (!access) return;
    const body = payload(request, reply);
    if (!body) return;
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = typeof body.role === "string" ? body.role : "viewer";
    if ((!userId && !email) || !COLLAB_ROLES.has(role)) {
      return reply.code(400).send({ error: "Provide a userId or email and a valid role (editor or viewer)" });
    }
    if (userId && userId === access.project.ownerId) {
      return reply.code(400).send({ error: "Owner already has full access" });
    }
    const collaborator = await database.upsertCollaborator(access.project.id, {
      userId: userId || email,
      userEmail: email || null,
      userName: typeof body.name === "string" && body.name.trim() ? body.name.trim() : email || userId,
      role,
      addedBy: session.user.id,
    });
    return reply.code(201).send(collaborator);
  });

  app.delete("/api/projects/:id/collaborators/:collaboratorId", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "owner");
    if (!access) return;
    const removed = await database.removeCollaborator(
      access.project.id,
      decodeURIComponent(request.params.collaboratorId),
    );
    if (!removed) {
      return reply.code(404).send({ error: "Collaborator not found" });
    }
    return reply.code(204).send();
  });

  app.post("/api/projects/:id/share-links", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "owner");
    if (!access) return;
    const body = payload(request, reply);
    if (!body) return;
    const role = typeof body.role === "string" ? body.role : "viewer";
    if (!COLLAB_ROLES.has(role)) {
      return reply.code(400).send({ error: "Role must be editor or viewer" });
    }
    const link = await database.createShareLink(access.project.id, {
      role,
      createdBy: session.user.id,
      expiresAt: typeof body.expiresAt === "string" && body.expiresAt.trim() ? body.expiresAt.trim() : null,
    });
    return reply.code(201).send(link);
  });

  app.delete("/api/projects/:id/share-links/:linkId", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "owner");
    if (!access) return;
    if (!(await database.revokeShareLink(access.project.id, request.params.linkId))) {
      return reply.code(404).send({ error: "Share link not found" });
    }
    return reply.code(204).send();
  });

  app.get("/api/share/:token", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const link = await database.getShareLinkByToken(request.params.token);
    if (!link) {
      return reply.code(404).send({ error: "Share link is invalid or has been revoked" });
    }
    const access = await database.getProjectAccess(link.projectId, session.user, request.params.token);
    if (!access) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return {
      link: { id: link.id, role: link.role, projectId: link.projectId },
      project: {
        id: access.project.id,
        name: access.project.name,
        category: access.project.category,
      },
    };
  });

  app.post("/api/share/:token/accept", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const accepted = await database.acceptShareLink(request.params.token, session.user);
    if (!accepted) {
      return reply.code(404).send({ error: "Share link is invalid or has been revoked" });
    }
    return accepted;
  });

  // --- Comments / Review Threads ---

  app.get("/api/projects/:id/comments", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    return { comments: await database.listComments(access.project.id) };
  });

  app.post("/api/projects/:id/comments", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const body = payload(request, reply);
    if (!body) return;
    if (typeof body.body !== "string" || !body.body.trim()) {
      return reply.code(400).send({ error: "Comment body is required" });
    }
    const parentId = typeof body.parentId === "string" && body.parentId.trim() ? body.parentId.trim() : null;
    if (parentId) {
      const parent = await database.getComment(access.project.id, parentId);
      if (!parent) {
        return reply.code(400).send({ error: "Parent comment not found" });
      }
    }
    const comment = await database.createComment(access.project.id, {
      authorId: session.user.id,
      authorName: session.user.name || session.user.email || session.user.id,
      body: body.body,
      pageId: typeof body.pageId === "string" && body.pageId.trim() ? body.pageId.trim() : null,
      layerId: typeof body.layerId === "string" && body.layerId.trim() ? body.layerId.trim() : null,
      parentId,
    });
    collabHub.broadcast(access.project.id, "comment.created", {
      projectId: access.project.id,
      comment,
    });
    return reply.code(201).send(comment);
  });

  app.patch("/api/projects/:id/comments/:commentId", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const body = payload(request, reply);
    if (!body) return;
    const existing = await database.getComment(access.project.id, request.params.commentId);
    if (!existing) {
      return reply.code(404).send({ error: "Comment not found" });
    }
    if (body.body !== undefined) {
      if (typeof body.body !== "string" || !body.body.trim()) {
        return reply.code(400).send({ error: "Comment body cannot be empty" });
      }
      if (existing.authorId !== session.user.id && access.role !== "owner") {
        return reply.code(403).send({ error: "Only the author or project owner can edit this comment" });
      }
    }
    if (body.resolved !== undefined && typeof body.resolved !== "boolean") {
      return reply.code(400).send({ error: "resolved must be a boolean" });
    }
    const updated = await database.updateComment(access.project.id, existing.id, {
      resolved: body.resolved,
      resolvedBy: session.user.name || session.user.id,
      body: body.body,
    });
    collabHub.broadcast(access.project.id, "comment.updated", {
      projectId: access.project.id,
      comment: updated,
    });
    return updated;
  });

  app.delete("/api/projects/:id/comments/:commentId", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const existing = await database.getComment(access.project.id, request.params.commentId);
    if (!existing) {
      return reply.code(404).send({ error: "Comment not found" });
    }
    if (existing.authorId !== session.user.id && access.role !== "owner") {
      return reply.code(403).send({ error: "Only the author or project owner can delete this comment" });
    }
    await database.deleteComment(access.project.id, existing.id);
    collabHub.broadcast(access.project.id, "comment.deleted", {
      projectId: access.project.id,
      commentId: existing.id,
    });
    return reply.code(204).send();
  });

  // --- Templates ---

  app.get("/api/templates", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    return { templates: await database.listTemplates(session.user.id) };
  });

  app.get("/api/templates/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const template = await database.getTemplate(request.params.id, session.user.id);
    if (!template) {
      return reply.code(404).send({ error: "Template not found" });
    }
    return template;
  });

  app.post("/api/templates", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body || !validDesign(body)) {
      return reply.code(400).send({ error: "Invalid template" });
    }
    return reply.code(201).send(await database.createTemplate(session.user.id, body));
  });

  app.patch("/api/templates/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (body.category && !categories.has(body.category)) {
      return reply.code(400).send({ error: "Invalid template update" });
    }
    const template = await database.updateTemplate(request.params.id, session.user.id, body);
    if (!template) {
      return reply.code(404).send({ error: "Template not found or not editable" });
    }
    return template;
  });

  app.delete("/api/templates/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    if (!(await database.deleteTemplate(request.params.id, session.user.id))) {
      return reply.code(404).send({ error: "Template not found or not editable" });
    }
    return reply.code(204).send();
  });

  app.post("/api/templates/:id/use", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const template = await database.getTemplate(request.params.id, session.user.id);
    if (!template) {
      return reply.code(404).send({ error: "Template not found" });
    }
    const project = await database.createProject(
      session.user,
      {
        ...template,
        name: `${template.name} design`,
      },
      { initialEventType: "template-fill", templateId: template.id },
    );
    return reply.code(201).send(project);
  });

  // --- Provenance & Review ---

  app.get("/api/projects/:id/provenance", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const access = await requireProjectAccess(request, reply, session, "viewer");
    if (!access) return;
    const project = access.project;
    const rows = await database.listLayerProvenance(project.id, {
      layerId: typeof request.query?.layerId === "string" ? request.query.layerId : undefined,
      eventType: typeof request.query?.eventType === "string" ? request.query.eventType : undefined,
    });
    const summarized = summarizeProjectProvenance({
      document: project.document,
      rows,
      actors: project.actors ?? { actors: {} },
    });
    let exportActors = summarized.actors;
    if (request.query?.includeIdentities === "true") {
      if (access.viaShareLink || access.role === "viewer") {
        return reply.code(403).send({ error: "Editor or owner access is required to export contributor identities" });
      }
      const humanIds = Object.entries(summarized.actors?.actors ?? {})
        .filter(([, entry]) => entry?.type === "human")
        .map(([id]) => id);
      const identityMap = await database.resolveActorIdentities(humanIds);
      exportActors = {
        actors: Object.fromEntries(
          Object.entries(summarized.actors?.actors ?? {}).map(([id, entry]) => {
            const resolved = identityMap[id];
            if (!resolved) return [id, entry];
            return [
              id,
              {
                ...entry,
                userId: resolved.userId,
                ...(resolved.email ? { email: resolved.email } : {}),
                pseudonym: resolved.displayName || entry.pseudonym,
              },
            ];
          }),
        ),
      };
    }
    let layers = summarized.layers;
    if (request.query?.onlyAi === "true") {
      layers = layers.filter(l => l.summary.hasAiContent);
    }
    if (request.query?.unreviewedOnly === "true") {
      layers = layers.filter(l => l.summary.reviewStatus === "unreviewed");
    }
    const response = {
      projectId: project.id,
      revision: project.revision,
      documentHash: summarized.documentHash,
      actors: exportActors,
      summary: summarized.summary,
      layers,
    };
    if (request.query?.includeHistory === "true") {
      response.history = project.history ?? { entries: [], checkpoints: [] };
    }
    if (request.query?.includeManifest === "true") {
      response.manifest = buildC2PAManifest({ ...summarized, actors: exportActors });
    }
    return response;
  });

  app.post("/api/projects/:id/provenance/:layerId/review", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    const decision = body.decision;
    if (decision !== "accept" && decision !== "reject") {
      return reply.code(400).send({ error: "decision must be 'accept' or 'reject'" });
    }
    const result = await database.reviewLayerProvenance(request.params.id, request.params.layerId, {
      decision,
      user: session.user,
      note: typeof body.note === "string" ? body.note : undefined,
      revertToPrevious: Boolean(body.revertToPrevious),
      shareToken: shareTokenFromRequest(request),
    });
    if (!result) {
      return reply.code(404).send({ error: "Project not found" });
    }
    if (result.forbidden) {
      return reply.code(403).send({ error: "Viewers cannot review provenance" });
    }
    if (result.notFound) {
      return reply.code(404).send({ error: result.reason || "Layer provenance not found" });
    }
    const refreshed = result.project || (await database.getProject(request.params.id, session.user, shareTokenFromRequest(request)));
    const rows = await database.listLayerProvenance(request.params.id);
    const summarized = summarizeProjectProvenance({
      document: refreshed.document,
      rows,
      actors: refreshed.actors ?? { actors: {} },
    });
    if (result.project) {
      collabHub.broadcast(result.project.id, "project.updated", {
        projectId: result.project.id,
        revision: result.project.revision,
        name: result.project.name,
        category: result.project.category,
        updatedAt: result.project.updatedAt,
        updatedBy: {
          id: session.user.id,
          name: session.user.name || session.user.email || session.user.id,
        },
        clientId: typeof body.clientId === "string" ? body.clientId : null,
        document: result.project.document,
      });
    }
    collabHub.broadcast(request.params.id, "provenance.updated", {
      projectId: request.params.id,
      layerId: request.params.layerId,
    });
    return {
      event: result.event,
      summary: summarized.summary,
      layer: summarized.layers.find(l => l.layerId === request.params.layerId) ?? null,
      ...(result.project ? { project: result.project } : {}),
    };
  });

  // --- Authenticated Actor Resolution (Human-only, never exposed to MCP/AI) ---

  app.get("/api/actors/resolve", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const raw = typeof request.query?.keys === "string" ? request.query.keys : "";
    const keys = raw
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    const actors = await database.resolveActorDisplayNames(keys, session.user);
    return { actors };
  });

  app.get("/actors/:actorId", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const key = String(request.params.actorId || "").trim();
    const resolved = await database.resolveActorDisplayNames([key], session.user);
    const entry = resolved[key];
    if (!entry) {
      return reply.code(404).type("text/html").send("<!doctype html><html><body><p>Contributor not found.</p></body></html>");
    }
    const esc = v =>
      String(v).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    return reply
      .type("text/html; charset=utf-8")
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(entry.pseudonym)}</title></head>` +
          `<body style="font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:24px;border:1px solid #d7e2dd;border-radius:12px;">` +
          `<h1 style="margin:0 0 8px;font-size:20px;">${esc(entry.displayName)}</h1>` +
          `<p style="margin:0 0 6px;color:#475569;">Pseudonym: <strong>${esc(entry.pseudonym)}</strong></p>` +
          `<p style="margin:0;color:#64748b;font-size:13px;">Opaque Actor ID: <code>${esc(entry.actorId)}</code></p>` +
          `</body></html>`,
      );
  });

  // --- Folders ---

  app.get("/api/folders", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    return { folders: await database.listFolders(session.user.id) };
  });

  app.post("/api/folders", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (
      !body ||
      typeof body.name !== "string" ||
      !body.name.trim() ||
      !(await assertFolder(session.user.id, body.parentId))
    ) {
      return reply.code(400).send({ error: "Invalid folder" });
    }
    return reply.code(201).send(await database.createFolder(session.user.id, body));
  });

  app.patch("/api/folders/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (
      (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim())) ||
      !(await assertFolder(session.user.id, body.parentId)) ||
      (await database.createsFolderCycle(session.user.id, request.params.id, body.parentId))
    ) {
      return reply.code(400).send({ error: "Invalid folder update" });
    }
    const folder = await database.updateFolder(request.params.id, session.user.id, body);
    if (!folder) {
      return reply.code(404).send({ error: "Folder not found" });
    }
    return folder;
  });

  app.delete("/api/folders/:id", async (request, reply) => {
    const session = await requireUser(request, reply);
    if (!session) return;
    if (!(await database.deleteFolder(request.params.id, session.user.id))) {
      return reply.code(404).send({ error: "Folder not found" });
    }
    return reply.code(204).send();
  });

  app.get("/api/thumbnails/*", async (request, reply) => {
    try {
      const key = request.params["*"];
      const content = await thumbnailStore.get(key);
      reply.type(key.endsWith(".jpg") ? "image/jpeg" : "image/png");
      return reply.send(content);
    } catch {
      return reply.code(404).send({ error: "Thumbnail not found" });
    }
  });

  return app;
}
