import Fastify from "fastify";
import { CATEGORY_NAMES } from "./database.mjs";
import { clearSessionCookie, SESSION_COOKIE, sessionCookie, sessionIdFromRequest } from "./session.mjs";

const categories = new Set(CATEGORY_NAMES);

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

export function buildApp({
  config,
  database,
  thumbnailStore,
  sessionStore,
  oidcClient,
  userForRequest,
  logger = false,
}) {
  const app = Fastify({ logger, bodyLimit: 20 * 1024 * 1024 });

  const getSession = request => {
    if (userForRequest) {
      return userForRequest(request);
    }
    return sessionStore?.get(sessionIdFromRequest(request));
  };

  const requireUser = (request, reply) => {
    const session = getSession(request);
    if (!session) {
      reply.code(401).send({ error: "Authentication required" });
    }
    return session;
  };

  app.get("/health", async () => ({ ok: true }));

  app.get("/auth/login", async (request, reply) => {
    if (!oidcClient) {
      return reply.code(503).send({ error: "OIDC is not configured" });
    }
    const pending = await oidcClient.beginAuthorization(request.query.returnTo);
    const pendingId = sessionStore.createPending(pending);
    reply.header("set-cookie", sessionCookie(pendingId, config.secureCookies));
    return reply.redirect(pending.url);
  });

  app.get("/auth/callback", async (request, reply) => {
    if (!oidcClient || !sessionStore) {
      return reply.code(503).send({ error: "OIDC is not configured" });
    }
    const pending = sessionStore.consumePending(sessionIdFromRequest(request), request.query.state);
    if (!pending || typeof request.query.code !== "string") {
      return reply.code(400).send({ error: "Invalid or expired login state" });
    }
    try {
      const tokens = await oidcClient.exchange(request.query.code, pending.verifier);
      const profile = await oidcClient.profile(tokens.access_token);
      const sessionId = sessionStore.createSession({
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
      reply.header("set-cookie", sessionCookie(sessionId, config.secureCookies));
      return reply.redirect(`${config.publicUrl}${pending.returnTo}`);
    } catch (error) {
      request.log.error({ err: error }, "OIDC callback failed");
      return reply.code(502).send({ error: "OIDC sign-in failed" });
    }
  });

  app.post("/auth/logout", async (request, reply) => {
    const id = sessionIdFromRequest(request);
    const session = sessionStore?.get(id);
    sessionStore?.delete(id);
    reply.header("set-cookie", clearSessionCookie(config.secureCookies));
    if (oidcClient && session?.tokens?.idToken) {
      return reply.send({
        redirectTo: await oidcClient.endSessionUrl(session.tokens.idToken, config.publicUrl),
      });
    }
    return reply.send({ redirectTo: config.publicUrl });
  });

  app.get("/api/me", async (request, reply) => {
    const session = getSession(request);
    if (!session) {
      return { user: null };
    }
    return {
      user: session.user,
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
    if (!requireUser(request, reply)) return;
    return {
      renderServiceUrl: config.renderServiceUrl || undefined,
      valopankkiUrl: config.valopankkiUrl || undefined,
      piGatewayUrl: config.piGatewayUrl || undefined,
      sissiUrl: config.sissiUrl || undefined,
      sipsiUrl: config.sipsiUrl || undefined,
    };
  });

  const assertFolder = async (ownerId, folderId) => {
    if (!folderId) {
      return true;
    }
    return (await database.listFolders(ownerId)).some(folder => folder.id === folderId);
  };

  app.get("/api/projects", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    return { projects: await database.listProjects(session.user.id) };
  });

  app.get("/api/projects/:id", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const project = await database.getProject(request.params.id, session.user.id);
    if (!project) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return project;
  });

  app.post("/api/projects", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (!validDesign(body) || !(await assertFolder(session.user.id, body.folderId))) {
      return reply.code(400).send({ error: "Invalid project" });
    }
    return reply.code(201).send(await database.createProject(session.user.id, body));
  });

  app.patch("/api/projects/:id", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body) return;
    if (
      (body.category && !categories.has(body.category)) ||
      (body.name !== undefined && typeof body.name !== "string") ||
      !(await assertFolder(session.user.id, body.folderId))
    ) {
      return reply.code(400).send({ error: "Invalid project update" });
    }
    const project = await database.updateProject(request.params.id, session.user.id, body);
    if (!project) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return project;
  });

  app.delete("/api/projects/:id", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const project = await database.getProject(request.params.id, session.user.id);
    if (!project || !(await database.deleteProject(request.params.id, session.user.id))) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return reply.code(204).send();
  });

  app.post("/api/projects/:id/duplicate", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const duplicate = await database.duplicateProject(request.params.id, session.user.id);
    if (!duplicate) {
      return reply.code(404).send({ error: "Project not found" });
    }
    return reply.code(201).send(duplicate);
  });

  app.post("/api/projects/:id/thumbnail", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body || typeof body.dataBase64 !== "string") {
      return reply.code(400).send({ error: "dataBase64 is required" });
    }
    const project = await database.getProject(request.params.id, session.user.id);
    if (!project) {
      return reply.code(404).send({ error: "Project not found" });
    }
    const contentType =
      typeof body.contentType === "string" && body.contentType.startsWith("image/")
        ? body.contentType
        : "image/png";
    const extension = contentType.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const stored = await thumbnailStore.put(
      `${session.user.id}/${project.id}.${extension}`,
      Buffer.from(body.dataBase64, "base64"),
      contentType,
    );
    return database.updateProject(project.id, session.user.id, {
      thumbnailUrl: stored.url,
    });
  });

  app.get("/api/templates", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    return { templates: await database.listTemplates(session.user.id) };
  });

  app.get("/api/templates/:id", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const template = await database.getTemplate(request.params.id, session.user.id);
    if (!template) {
      return reply.code(404).send({ error: "Template not found" });
    }
    return template;
  });

  app.post("/api/templates", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const body = payload(request, reply);
    if (!body || !validDesign(body)) {
      return reply.code(400).send({ error: "Invalid template" });
    }
    return reply.code(201).send(await database.createTemplate(session.user.id, body));
  });

  app.patch("/api/templates/:id", async (request, reply) => {
    const session = requireUser(request, reply);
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
    const session = requireUser(request, reply);
    if (!session) return;
    if (!(await database.deleteTemplate(request.params.id, session.user.id))) {
      return reply.code(404).send({ error: "Template not found or not editable" });
    }
    return reply.code(204).send();
  });

  app.post("/api/templates/:id/use", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    const template = await database.getTemplate(request.params.id, session.user.id);
    if (!template) {
      return reply.code(404).send({ error: "Template not found" });
    }
    const project = await database.createProject(session.user.id, {
      ...template,
      name: `${template.name} design`,
    });
    return reply.code(201).send(project);
  });

  app.get("/api/folders", async (request, reply) => {
    const session = requireUser(request, reply);
    if (!session) return;
    return { folders: await database.listFolders(session.user.id) };
  });

  app.post("/api/folders", async (request, reply) => {
    const session = requireUser(request, reply);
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
    const session = requireUser(request, reply);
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
    const session = requireUser(request, reply);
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
