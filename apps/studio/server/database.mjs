import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import {
  diffDocumentOperations,
  diffLayerProvenanceEvents,
  hashDocumentContent,
  hashLayerContent,
  upsertActorEntry,
} from "./provenance.mjs";
import { STARTER_TEMPLATES } from "./starter-templates.mjs";

export const CATEGORY_NAMES = [
  "Social Media",
  "YouTube Thumbnail",
  "Church Projector Slides",
  "Internal Presentation",
  "Infoscreen",
  "Poster / Leaflet",
  "Monthly Newspaper",
];

const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };

const now = () => new Date().toISOString();

const toIso = value => (value instanceof Date ? value.toISOString() : value ?? null);

const parseJson = value => (typeof value === "string" ? JSON.parse(value) : value);

function extractUserParish(user) {
  if (!user || typeof user !== "object") return null;
  if (typeof user.parish === "string" && user.parish.trim()) {
    return user.parish.trim().toLowerCase();
  }
  const email = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  const at = email.lastIndexOf("@");
  if (at > 0 && at < email.length - 1) {
    return email.slice(at + 1);
  }
  return null;
}

function normalizeUser(userOrId) {
  if (!userOrId) {
    return { id: "", email: null, name: "" };
  }
  if (typeof userOrId === "string") {
    return { id: userOrId, email: null, name: userOrId };
  }
  return {
    id: String(userOrId.id || ""),
    email: userOrId.email ? String(userOrId.email).trim().toLowerCase() : null,
    name: String(userOrId.name || userOrId.email || userOrId.id || ""),
  };
}

const parseProjectRow = (row, { accessRole, userId } = {}) => {
  const resolvedRole = accessRole ?? row.access_role ?? "owner";
  return {
    id: row.id,
    ownerId: row.owner_id,
    folderId: row.folder_id,
    name: row.name,
    category: row.category,
    description: row.description,
    document: parseJson(row.document),
    history: parseJson(row.history) ?? null,
    actors: parseJson(row.actors) ?? { actors: {} },
    thumbnailUrl: row.thumbnail_url,
    revision: Number(row.revision ?? 1),
    accessRole: resolvedRole,
    isSharedWithMe: userId ? row.owner_id !== userId : resolvedRole !== "owner",
    isShared: row.owner_id === null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
};

const parseTemplateRow = row => ({
  id: row.id,
  ownerId: row.owner_id,
  folderId: null,
  name: row.name,
  category: row.category,
  description: row.description,
  document: parseJson(row.document),
  thumbnailUrl: row.thumbnail_url,
  isShared: row.owner_id === null || Boolean(row.is_shared),
  createdAt: toIso(row.created_at),
  updatedAt: toIso(row.updated_at),
});

const parseVersionRow = row => ({
  id: row.id,
  designId: row.design_id,
  versionNumber: Number(row.version_number),
  label: row.label ?? null,
  document: parseJson(row.document),
  historyIndex: row.history_index != null ? Number(row.history_index) : null,
  contentHash: row.content_hash ?? null,
  actorType: row.actor_type ?? "human",
  createdBy: row.created_by,
  createdByName: row.created_by_name ?? row.created_by,
  createdAt: toIso(row.created_at),
});

const parseLayerProvenanceRow = row => ({
  id: row.id,
  projectId: row.project_id,
  layerId: row.layer_id,
  pageId: row.page_id ?? undefined,
  eventType: row.event_type,
  source: row.source,
  contentHash: row.content_hash,
  contentHashAlgorithm: row.content_hash_algorithm ?? "sha256",
  previousHash: row.previous_hash ?? undefined,
  actorId: row.actor_id,
  userId: row.user_id ?? undefined,
  device: row.device ?? "web",
  aiProvider: row.ai_provider ?? undefined,
  aiModel: row.ai_model ?? undefined,
  aiSessionId: row.ai_session_id ?? undefined,
  aiTurnId: row.ai_turn_id ?? undefined,
  aiPrompt: row.ai_prompt ?? undefined,
  aiTool: row.ai_tool ?? undefined,
  confidence: row.confidence != null ? Number(row.confidence) : undefined,
  reviewedBy: row.reviewed_by ?? undefined,
  reviewedByName: row.reviewed_by_name ?? undefined,
  reviewedAt: toIso(row.reviewed_at) ?? undefined,
  historyEntryId: row.history_entry_id ?? undefined,
  description: row.description ?? undefined,
  metadata: parseJson(row.metadata) ?? undefined,
  timestamp: new Date(row.created_at).getTime(),
  createdAt: toIso(row.created_at),
});

const parseCollaboratorRow = row => ({
  projectId: row.project_id,
  userId: row.user_id,
  userName: row.user_name ?? row.user_email ?? row.user_id,
  userEmail: row.user_email ?? null,
  role: row.role,
  addedBy: row.added_by,
  createdAt: toIso(row.created_at),
  updatedAt: toIso(row.updated_at),
});

const parseShareLinkRow = row => ({
  id: row.id,
  projectId: row.project_id,
  token: row.token,
  role: row.role,
  url: `/share/${row.token}`,
  createdBy: row.created_by,
  expiresAt: toIso(row.expires_at),
  revokedAt: toIso(row.revoked_at),
  createdAt: toIso(row.created_at),
});

const parseCommentRow = row => ({
  id: row.id,
  designId: row.design_id,
  parentId: row.parent_id ?? null,
  authorId: row.author_id,
  authorName: row.author_name,
  body: row.body,
  pageId: row.page_id ?? null,
  layerId: row.layer_id ?? null,
  resolved: Boolean(row.resolved),
  resolvedBy: row.resolved_by ?? null,
  resolvedAt: toIso(row.resolved_at),
  createdAt: toIso(row.created_at),
  updatedAt: toIso(row.updated_at),
});

async function createDbClient(dataDirectory) {
  if (dataDirectory && typeof dataDirectory === "object" && typeof dataDirectory.query === "function") {
    return {
      query: (sql, params) => dataDirectory.query(sql, params),
      exec: sql => (typeof dataDirectory.exec === "function" ? dataDirectory.exec(sql) : dataDirectory.query(sql)),
      close: () =>
        typeof dataDirectory.close === "function"
          ? dataDirectory.close()
          : typeof dataDirectory.end === "function"
            ? dataDirectory.end()
            : Promise.resolve(),
    };
  }
  if (typeof dataDirectory === "string" && /^postgres(ql)?:\/\//i.test(dataDirectory)) {
    const pgModule = await import("pg");
    const Pool = pgModule.Pool ?? pgModule.default?.Pool;
    const pool = new Pool({ connectionString: dataDirectory });
    return {
      query: (sql, params) => pool.query(sql, params),
      exec: sql => pool.query(sql),
      close: () => pool.end(),
    };
  }
  const client = new PGlite(dataDirectory);
  return {
    query: (sql, params) => client.query(sql, params),
    exec: sql => client.exec(sql),
    close: () => client.close(),
  };
}

export class StudioDatabase {
  constructor(dataDirectory = "memory://") {
    this.dataDirectory = dataDirectory;
    this.client = null;
    this.ready = this.initialize();
  }

  async initialize() {
    this.client = await createDbClient(this.dataDirectory);
    await this.client.exec(`
      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        document JSONB NOT NULL,
        thumbnail_url TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS history JSONB;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS actors JSONB NOT NULL DEFAULT '{"actors":{}}'::jsonb;
      CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        owner_id TEXT,
        is_shared BOOLEAN NOT NULL DEFAULT FALSE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        document JSONB NOT NULL,
        thumbnail_url TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      ALTER TABLE templates ADD COLUMN IF NOT EXISTS is_shared BOOLEAN NOT NULL DEFAULT FALSE;
      CREATE TABLE IF NOT EXISTS design_versions (
        id TEXT PRIMARY KEY,
        design_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        label TEXT,
        document JSONB NOT NULL,
        created_by TEXT NOT NULL,
        created_by_name TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (design_id, version_number)
      );
      CREATE INDEX IF NOT EXISTS idx_design_versions_design ON design_versions(design_id, version_number DESC);
      ALTER TABLE design_versions ADD COLUMN IF NOT EXISTS history_index INTEGER;
      ALTER TABLE design_versions ADD COLUMN IF NOT EXISTS content_hash TEXT;
      ALTER TABLE design_versions ADD COLUMN IF NOT EXISTS actor_type TEXT NOT NULL DEFAULT 'human';
      CREATE TABLE IF NOT EXISTS layer_provenance (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        layer_id TEXT NOT NULL,
        page_id TEXT,
        event_type TEXT NOT NULL CHECK (event_type IN (
          'human-created', 'human-edit', 'human-dictated',
          'ai-generation', 'ai-modification',
          'human-acceptance', 'human-rejection', 'template-fill'
        )),
        source TEXT NOT NULL DEFAULT 'user',
        content_hash TEXT NOT NULL,
        content_hash_algorithm TEXT NOT NULL DEFAULT 'sha256',
        previous_hash TEXT,
        actor_id TEXT NOT NULL,
        user_id TEXT,
        device TEXT NOT NULL DEFAULT 'web',
        ai_provider TEXT,
        ai_model TEXT,
        ai_session_id TEXT,
        ai_turn_id TEXT,
        ai_prompt TEXT,
        ai_tool TEXT,
        confidence DOUBLE PRECISION,
        reviewed_by TEXT,
        reviewed_by_name TEXT,
        reviewed_at TIMESTAMPTZ,
        history_entry_id TEXT,
        description TEXT,
        metadata JSONB,
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_layer_provenance_project_time ON layer_provenance(project_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_layer_provenance_project_layer ON layer_provenance(project_id, layer_id, created_at ASC);
      CREATE TABLE IF NOT EXISTS actor_identity_map (
        tunnus_user_id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL UNIQUE,
        pseudonym TEXT NOT NULL,
        email TEXT,
        display_name TEXT,
        created_at TIMESTAMPTZ NOT NULL
      );
      ALTER TABLE actor_identity_map ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE actor_identity_map ADD COLUMN IF NOT EXISTS display_name TEXT;
      CREATE TABLE IF NOT EXISTS project_collaborators (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        user_name TEXT,
        user_email TEXT,
        role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
        added_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (project_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_project_collaborators_user ON project_collaborators(user_id);
      CREATE INDEX IF NOT EXISTS idx_project_collaborators_email ON project_collaborators(LOWER(user_email));
      CREATE TABLE IF NOT EXISTS project_share_links (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
        created_by TEXT NOT NULL,
        expires_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE IF NOT EXISTS design_comments (
        id TEXT PRIMARY KEY,
        design_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES design_comments(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        body TEXT NOT NULL,
        page_id TEXT,
        layer_id TEXT,
        resolved BOOLEAN NOT NULL DEFAULT FALSE,
        resolved_by TEXT,
        resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_design_comments_design ON design_comments(design_id, created_at ASC);
      CREATE TABLE IF NOT EXISTS ai_config (
        id TEXT PRIMARY KEY,
        config JSONB NOT NULL,
        updated_by TEXT,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
    const timestamp = now();
    await this.client.query(
      "DELETE FROM templates WHERE owner_id IS NULL AND id IN ('starter-1', 'starter-2', 'starter-3', 'starter-4', 'starter-5', 'starter-6')",
    );
    for (const template of STARTER_TEMPLATES) {
      await this.client.query(
        `INSERT INTO templates (
          id, owner_id, is_shared, name, category, description, document, created_at, updated_at
        ) VALUES ($1, NULL, TRUE, $2, $3, $4, $5, $6, $6)
        ON CONFLICT (id) DO UPDATE SET
          is_shared = TRUE,
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          description = EXCLUDED.description,
          document = EXCLUDED.document,
          updated_at = EXCLUDED.updated_at
        WHERE templates.owner_id IS NULL`,
        [
          template.id,
          template.name,
          template.category,
          template.description,
          JSON.stringify(template.document),
          timestamp,
        ],
      );
    }
  }

  async getProjectAccess(id, userOrId, shareToken = null) {
    await this.ready;
    const user = normalizeUser(userOrId);
    const projectResult = await this.client.query("SELECT * FROM projects WHERE id = $1", [id]);
    const row = projectResult.rows[0];
    if (!row) {
      return undefined;
    }
    if (user.id && row.owner_id === user.id) {
      return {
        project: parseProjectRow(row, { accessRole: "owner", userId: user.id }),
        role: "owner",
        viaShareLink: false,
      };
    }

    let bestRole = null;
    if (user.id || user.email) {
      const collabResult = await this.client.query(
        `SELECT role FROM project_collaborators
         WHERE project_id = $1
           AND (user_id = $2 OR ($3::text IS NOT NULL AND (LOWER(user_email) = $3 OR LOWER(user_id) = $3)))`,
        [id, user.id, user.email],
      );
      for (const collab of collabResult.rows) {
        if (!bestRole || ROLE_RANK[collab.role] > ROLE_RANK[bestRole]) {
          bestRole = collab.role;
        }
      }
    }

    let viaShareLink = false;
    if (shareToken) {
      const linkResult = await this.client.query(
        `SELECT role FROM project_share_links
         WHERE project_id = $1
           AND token = $2
           AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > $3)`,
        [id, shareToken, now()],
      );
      const linkRole = linkResult.rows[0]?.role;
      if (linkRole && (!bestRole || ROLE_RANK[linkRole] > ROLE_RANK[bestRole])) {
        bestRole = linkRole;
        viaShareLink = true;
      }
    }

    if (!bestRole) {
      return undefined;
    }
    return {
      project: parseProjectRow(row, { accessRole: bestRole, userId: user.id }),
      role: bestRole,
      viaShareLink,
    };
  }

  async listProjects(userOrId) {
    await this.ready;
    const user = normalizeUser(userOrId);
    const result = await this.client.query(
      `SELECT p.*,
        CASE WHEN p.owner_id = $1 THEN 'owner' ELSE c.role END AS access_role
       FROM projects p
       LEFT JOIN project_collaborators c
         ON c.project_id = p.id
         AND (c.user_id = $1 OR ($2::text IS NOT NULL AND (LOWER(c.user_email) = $2 OR LOWER(c.user_id) = $2)))
       WHERE p.owner_id = $1 OR c.project_id IS NOT NULL
       ORDER BY p.updated_at DESC`,
      [user.id, user.email],
    );
    const deduped = new Map();
    for (const row of result.rows) {
      const parsed = parseProjectRow(row, { accessRole: row.access_role, userId: user.id });
      const existing = deduped.get(parsed.id);
      if (!existing || ROLE_RANK[parsed.accessRole] > ROLE_RANK[existing.accessRole]) {
        deduped.set(parsed.id, parsed);
      }
    }
    return Array.from(deduped.values());
  }

  async getProject(id, userOrId, shareToken = null) {
    const access = await this.getProjectAccess(id, userOrId, shareToken);
    return access?.project;
  }

  async resolveOpaqueActor(userOrId) {
    await this.ready;
    const isStringInput = typeof userOrId === "string";
    const user = normalizeUser(userOrId);
    const key = user.id || "anonymous";
    const email = user.email || null;
    const displayName = isStringInput ? null : (user.name || user.email || null);
    const existing = await this.client.query(
      "SELECT actor_id, pseudonym, email, display_name FROM actor_identity_map WHERE tunnus_user_id = $1",
      [key],
    );
    if (existing.rows[0]) {
      if (
        (email && existing.rows[0].email !== email) ||
        (displayName && existing.rows[0].display_name !== displayName)
      ) {
        await this.client.query(
          "UPDATE actor_identity_map SET email = COALESCE($2, email), display_name = COALESCE($3, display_name) WHERE tunnus_user_id = $1",
          [key, email, displayName],
        );
      }
      return {
        actorId: existing.rows[0].actor_id,
        pseudonym: existing.rows[0].pseudonym,
      };
    }
    const raw = randomUUID().replace(/-/g, "").slice(0, 12);
    const actorId = `human-${raw}`;
    const pseudonym = `Contributor ${raw.slice(0, 4).toUpperCase()}`;
    await this.client.query(
      `INSERT INTO actor_identity_map (tunnus_user_id, actor_id, pseudonym, email, display_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tunnus_user_id) DO NOTHING`,
      [key, actorId, pseudonym, email, displayName, now()],
    );
    const resolved = await this.client.query(
      "SELECT actor_id, pseudonym FROM actor_identity_map WHERE tunnus_user_id = $1",
      [key],
    );
    return {
      actorId: resolved.rows[0]?.actor_id || actorId,
      pseudonym: resolved.rows[0]?.pseudonym || pseudonym,
    };
  }

  async resolveActorIdentities(actorIds = []) {
    await this.ready;
    const cleaned = [...new Set(actorIds.map(k => String(k || "").trim()).filter(Boolean))];
    if (cleaned.length === 0) return {};
    const result = await this.client.query(
      `SELECT tunnus_user_id, actor_id, pseudonym, email, display_name FROM actor_identity_map
       WHERE actor_id = ANY($1::text[])`,
      [cleaned],
    );
    const map = {};
    for (const row of result.rows) {
      map[row.actor_id] = {
        actorId: row.actor_id,
        userId: row.tunnus_user_id,
        email: row.email || undefined,
        displayName: row.display_name || row.pseudonym,
        pseudonym: row.pseudonym,
      };
    }
    return map;
  }

  async sanitizeImportedActorsAndHistory(actorsInput, historyInput) {
    if (!actorsInput?.actors || typeof actorsInput.actors !== "object") {
      return { actors: actorsInput, history: historyInput };
    }
    const idMap = new Map();
    const sanitizedActors = {};
    for (const [origId, entry] of Object.entries(actorsInput.actors)) {
      if (!entry || typeof entry !== "object") continue;
      if (entry.type === "human") {
        const lookupId = entry.userId || entry.email || origId;
        const opaque = await this.resolveOpaqueActor({
          id: lookupId,
          email: entry.email || null,
          name: entry.pseudonym && !/^Contributor [A-F0-9]{4}$/.test(entry.pseudonym) ? entry.pseudonym : null,
        });
        idMap.set(origId, opaque.actorId);
        sanitizedActors[opaque.actorId] = {
          type: "human",
          pseudonym: opaque.pseudonym,
          ...(entry.source ? { source: entry.source } : {}),
        };
      } else {
        sanitizedActors[origId] = {
          type: entry.type,
          pseudonym: entry.pseudonym,
          ...(entry.source ? { source: entry.source } : {}),
          ...(entry.provider ? { provider: entry.provider } : {}),
          ...(entry.model ? { model: entry.model } : {}),
        };
      }
    }
    let sanitizedHistory = historyInput;
    if (historyInput?.entries && idMap.size > 0) {
      sanitizedHistory = {
        ...historyInput,
        entries: historyInput.entries.map(item => ({
          ...item,
          actor: idMap.get(item.actor) ?? item.actor,
        })),
      };
    }
    return {
      actors: { actors: sanitizedActors },
      history: sanitizedHistory,
    };
  }

  async resolveActorDisplayNames(keys = [], requester = null) {
    await this.ready;
    const cleaned = [...new Set(keys.map(k => String(k || "").trim()).filter(Boolean))];
    if (cleaned.length === 0) return {};
    const result = await this.client.query(
      `SELECT tunnus_user_id, actor_id, pseudonym, email, display_name FROM actor_identity_map
       WHERE actor_id = ANY($1::text[]) OR pseudonym = ANY($1::text[])`,
      [cleaned],
    );
    const requesterNorm = requester ? normalizeUser(requester) : null;
    const requesterParish = requester ? extractUserParish(requester) : null;
    const map = {};
    for (const row of result.rows) {
      if (requesterNorm) {
        const isSelf = Boolean(requesterNorm.id && row.tunnus_user_id === requesterNorm.id);
        const rowParish = extractUserParish({ email: row.email });
        const sameParish = Boolean(requesterParish && rowParish && requesterParish === rowParish);
        if (!isSelf && !sameParish) {
          continue;
        }
      }
      const entry = {
        actorId: row.actor_id,
        pseudonym: row.pseudonym,
        displayName: row.display_name || row.pseudonym,
      };
      map[row.actor_id] = entry;
      map[row.pseudonym] = entry;
    }
    return map;
  }

  async createProject(ownerId, input, options = {}) {
    await this.ready;
    const user = normalizeUser(ownerId);
    const opaque = await this.resolveOpaqueActor(user);
    const id = randomUUID();
    const timestamp = now();
    const sanitizedImport = await this.sanitizeImportedActorsAndHistory(input.actors, input.history);
    const initialHistory = sanitizedImport.history ?? {
      entries: [],
      checkpoints: [{ id: "checkpoint-0", timestamp: Date.now(), operationIndex: 0, document: input.document }],
    };
    const ctx = options.provenanceContext ?? {};
    const actorType = ctx.actorType || "human";
    const actorId = ctx.actorId || opaque.actorId;
    const initialActors = upsertActorEntry(sanitizedImport.actors, {
      actorId,
      type: actorType,
      pseudonym: actorType === "ai" ? ctx.pseudonym : opaque.pseudonym,
      source: ctx.source || "web",
      provider: ctx.aiProvider,
      model: ctx.aiModel,
    });
    const result = await this.client.query(
      `INSERT INTO projects (
        id, owner_id, folder_id, name, category, description, document, history, actors, thumbnail_url,
        revision, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $11)
      RETURNING *`,
      [
        id,
        user.id,
        input.folderId || null,
        input.name,
        input.category,
        input.description || "",
        JSON.stringify(input.document),
        JSON.stringify(initialHistory),
        JSON.stringify(initialActors),
        input.thumbnailUrl || null,
        timestamp,
      ],
    );
    const events = diffLayerProvenanceEvents(null, input.document, {
      actorId,
      actorType,
      userId: null,
      createEventType: options.initialEventType || ctx.createEventType || "human-created",
      source: ctx.source || (options.initialEventType === "template-fill" ? "template" : "user"),
      device: ctx.device || "web",
      aiProvider: ctx.aiProvider,
      aiModel: ctx.aiModel,
      aiSessionId: ctx.aiSessionId,
      aiTurnId: ctx.aiTurnId,
      aiPrompt: ctx.aiPrompt,
      aiTool: ctx.aiTool,
      description: options.initialEventType === "template-fill" ? "Created from template" : undefined,
    });
    await this.recordLayerProvenance(id, events);
    return parseProjectRow(result.rows[0], { accessRole: "owner", userId: user.id });
  }

  async updateProject(id, userOrId, patch, options = {}) {
    await this.ready;
    const user = normalizeUser(userOrId);
    const access = await this.getProjectAccess(id, user, options.shareToken);
    if (!access) {
      return undefined;
    }
    if (access.role === "viewer") {
      return { forbidden: true };
    }
    const current = access.project;
    const timestamp = now();
    const nextFolderId =
      access.role === "owner" && patch.folderId !== undefined ? patch.folderId : current.folderId;
    const nextName = patch.name ?? current.name;
    const nextCategory = patch.category ?? current.category;
    const nextDescription = patch.description ?? current.description;
    const nextDocument = patch.document ?? current.document;
    const nextThumbnailUrl = patch.thumbnailUrl === undefined ? current.thumbnailUrl : patch.thumbnailUrl;

    const opaque = await this.resolveOpaqueActor(user);
    const ctx = options.provenanceContext ?? {};
    const actorType = ctx.actorType || "human";
    const actorId = ctx.actorId || opaque.actorId;
    const sanitizedPatch = await this.sanitizeImportedActorsAndHistory(patch.actors, patch.history);
    let nextActors = current.actors ?? { actors: {} };
    if (sanitizedPatch.actors?.actors) {
      nextActors = { actors: { ...nextActors.actors, ...sanitizedPatch.actors.actors } };
    }
    nextActors = upsertActorEntry(nextActors, {
      actorId,
      type: actorType,
      pseudonym: actorType === "ai" ? ctx.pseudonym : opaque.pseudonym,
      source: ctx.source || (actorType === "ai" ? "mcp" : "web"),
      provider: ctx.aiProvider,
      model: ctx.aiModel,
    });

    let nextHistory = current.history ?? {
      entries: [],
      checkpoints: [{ id: "checkpoint-0", timestamp: Date.now(), operationIndex: 0, document: current.document }],
    };
    let generatedEntryId = ctx.historyEntryId;
    if (sanitizedPatch.history?.entries) {
      const seen = new Set(nextHistory.entries.map(e => e.id));
      const mergedEntries = [...nextHistory.entries];
      for (const entry of sanitizedPatch.history.entries) {
        if (!seen.has(entry.id)) {
          seen.add(entry.id);
          mergedEntries.push(entry);
        }
      }
      mergedEntries.sort((a, b) => a.timestamp - b.timestamp);
      const cpMap = new Map(nextHistory.checkpoints.map(cp => [cp.id, cp]));
      for (const cp of sanitizedPatch.history.checkpoints ?? []) {
        if (!cpMap.has(cp.id)) cpMap.set(cp.id, cp);
      }
      nextHistory = {
        entries: mergedEntries,
        checkpoints: [...cpMap.values()].sort((a, b) => a.operationIndex - b.operationIndex),
      };
    } else if (patch.document !== undefined) {
      const ops = diffDocumentOperations(current.document, nextDocument);
      if (ops.length > 0) {
        generatedEntryId = generatedEntryId || `op-${Date.now()}-${randomUUID().slice(0, 8)}`;
        const operation = ops.length === 1 ? ops[0] : { type: "batch", operations: ops };
        const entries = [
          ...nextHistory.entries,
          {
            id: generatedEntryId,
            timestamp: Date.now(),
            label: ctx.description || operation.type,
            actor: actorId,
            actorType,
            operation,
            ...(actorType === "ai"
              ? {
                  provenance: {
                    eventType: ctx.editEventType || "ai-modification",
                    aiProvider: ctx.aiProvider,
                    aiModel: ctx.aiModel,
                    aiSessionId: ctx.aiSessionId,
                    aiTurnId: ctx.aiTurnId,
                    aiTool: ctx.aiTool,
                  },
                }
              : {}),
          },
        ];
        const checkpoints =
          entries.length % 50 === 0
            ? [
                ...nextHistory.checkpoints,
                {
                  id: `checkpoint-${entries.length}`,
                  timestamp: Date.now(),
                  operationIndex: entries.length,
                  document: nextDocument,
                },
              ]
            : nextHistory.checkpoints;
        nextHistory = { entries, checkpoints };
      }
    }

    let result;
    if (patch.expectedRevision !== undefined && patch.expectedRevision !== null) {
      result = await this.client.query(
        `UPDATE projects SET
          folder_id = $2, name = $3, category = $4, description = $5,
          document = $6, history = $7, actors = $8, thumbnail_url = $9, revision = revision + 1, updated_at = $10
         WHERE id = $1 AND revision = $11
         RETURNING *`,
        [
          id,
          nextFolderId,
          nextName,
          nextCategory,
          nextDescription,
          JSON.stringify(nextDocument),
          JSON.stringify(nextHistory),
          JSON.stringify(nextActors),
          nextThumbnailUrl,
          timestamp,
          patch.expectedRevision,
        ],
      );
      if (result.rows.length === 0) {
        const latestAccess = await this.getProjectAccess(id, user, options.shareToken);
        return { conflict: true, latest: latestAccess?.project };
      }
    } else {
      result = await this.client.query(
        `UPDATE projects SET
          folder_id = $2, name = $3, category = $4, description = $5,
          document = $6, history = $7, actors = $8, thumbnail_url = $9, revision = revision + 1, updated_at = $10
         WHERE id = $1
         RETURNING *`,
        [
          id,
          nextFolderId,
          nextName,
          nextCategory,
          nextDescription,
          JSON.stringify(nextDocument),
          JSON.stringify(nextHistory),
          JSON.stringify(nextActors),
          nextThumbnailUrl,
          timestamp,
        ],
      );
    }

    const updated = parseProjectRow(result.rows[0], { accessRole: access.role, userId: user.id });

    if (patch.document !== undefined) {
      const provEvents = diffLayerProvenanceEvents(current.document, updated.document, {
        ...ctx,
        actorId,
        actorType,
        userId: null,
        historyEntryId: generatedEntryId,
      });
      if (provEvents.length > 0) {
        await this.recordLayerProvenance(id, provEvents);
      }
    }

    if (patch.document !== undefined && options.autoSnapshot) {
      const intervalMs = options.autoSnapshotIntervalMs ?? 120_000;
      const latestAuto = await this.client.query(
        `SELECT created_at FROM design_versions
         WHERE design_id = $1 AND label IS NULL
         ORDER BY version_number DESC LIMIT 1`,
        [id],
      );
      const lastTime = latestAuto.rows[0]?.created_at
        ? new Date(latestAuto.rows[0].created_at).getTime()
        : 0;
      if (!lastTime || Date.now() - lastTime >= intervalMs) {
        await this.createVersion(id, {
          label: null,
          document: updated.document,
          createdBy: user.id,
          createdByName: user.name,
          historyIndex: nextHistory.entries.length,
          actorType,
        });
      }
    }

    return updated;
  }

  async deleteProject(id, ownerId) {
    await this.ready;
    const user = normalizeUser(ownerId);
    const result = await this.client.query(
      "DELETE FROM projects WHERE id = $1 AND owner_id = $2 RETURNING id",
      [id, user.id],
    );
    return result.rows.length > 0;
  }

  async duplicateProject(id, userOrId, shareToken = null) {
    const user = normalizeUser(userOrId);
    const access = await this.getProjectAccess(id, user, shareToken);
    if (!access) {
      return undefined;
    }
    const current = access.project;
    return this.createProject(user.id, {
      ...current,
      folderId: access.role === "owner" ? current.folderId : null,
      name: `${current.name} copy`,
    });
  }

  async listVersions(designId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM design_versions WHERE design_id = $1 ORDER BY version_number DESC",
      [designId],
    );
    return result.rows.map(parseVersionRow);
  }

  async getVersion(designId, versionId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM design_versions WHERE design_id = $1 AND id = $2",
      [designId, versionId],
    );
    return result.rows[0] ? parseVersionRow(result.rows[0]) : undefined;
  }

  async createVersion(designId, { label = null, document, createdBy, createdByName, historyIndex = null, contentHash = null, actorType = "human" }) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const normalizedLabel = typeof label === "string" && label.trim() ? label.trim() : null;
    const resolvedHash = contentHash || hashDocumentContent(document);
    let resolvedHistoryIndex = historyIndex;
    if (resolvedHistoryIndex === null || resolvedHistoryIndex === undefined) {
      const proj = await this.client.query("SELECT history FROM projects WHERE id = $1", [designId]);
      const hist = parseJson(proj.rows[0]?.history);
      resolvedHistoryIndex = Array.isArray(hist?.entries) ? hist.entries.length : 0;
    }
    const result = await this.client.query(
      `INSERT INTO design_versions (
        id, design_id, version_number, label, document, history_index, content_hash, actor_type, created_by, created_by_name, created_at
      ) VALUES (
        $1,
        $2,
        COALESCE((SELECT MAX(version_number) FROM design_versions WHERE design_id = $2), 0) + 1,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10
      )
      RETURNING *`,
      [
        id,
        designId,
        normalizedLabel,
        JSON.stringify(document),
        resolvedHistoryIndex,
        resolvedHash,
        actorType,
        createdBy,
        createdByName || createdBy,
        timestamp,
      ],
    );
    return parseVersionRow(result.rows[0]);
  }

  async recordLayerProvenance(projectId, events) {
    await this.ready;
    if (!Array.isArray(events) || events.length === 0) return [];
    const inserted = [];
    for (const ev of events) {
      const id = ev.id || randomUUID();
      const createdAt = ev.createdAt || now();
      let previousHash = ev.previousHash ?? null;
      if (previousHash === null && ev.eventType !== "human-created" && ev.eventType !== "template-fill") {
        previousHash = await this.getLatestLayerHash(projectId, ev.layerId);
      }
      const result = await this.client.query(
        `INSERT INTO layer_provenance (
          id, project_id, layer_id, page_id, event_type, source, content_hash, content_hash_algorithm,
          previous_hash, actor_id, user_id, device, ai_provider, ai_model, ai_session_id, ai_turn_id,
          ai_prompt, ai_tool, confidence, reviewed_by, reviewed_by_name, reviewed_at,
          history_entry_id, description, metadata, created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14, $15, $16,
          $17, $18, $19, $20, $21, $22,
          $23, $24, $25, $26
        )
        RETURNING *`,
        [
          id,
          projectId,
          ev.layerId,
          ev.pageId ?? null,
          ev.eventType,
          ev.source || "user",
          ev.contentHash,
          ev.contentHashAlgorithm || "sha256",
          previousHash,
          ev.actorId,
          ev.userId ?? null,
          ev.device || "web",
          ev.aiProvider ?? null,
          ev.aiModel ?? null,
          ev.aiSessionId ?? null,
          ev.aiTurnId ?? null,
          ev.aiPrompt ?? null,
          ev.aiTool ?? null,
          ev.confidence ?? null,
          ev.reviewedBy ?? null,
          ev.reviewedByName ?? null,
          ev.reviewedAt ?? null,
          ev.historyEntryId ?? null,
          ev.description ?? null,
          ev.metadata ? JSON.stringify(ev.metadata) : null,
          createdAt,
        ],
      );
      inserted.push(parseLayerProvenanceRow(result.rows[0]));
    }
    return inserted;
  }

  async getLatestLayerHash(projectId, layerId) {
    await this.ready;
    const result = await this.client.query(
      `SELECT content_hash FROM layer_provenance
       WHERE project_id = $1 AND layer_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [projectId, layerId],
    );
    return result.rows[0]?.content_hash ?? null;
  }

  async listLayerProvenance(projectId, filters = {}) {
    await this.ready;
    const clauses = ["project_id = $1"];
    const params = [projectId];
    if (filters.layerId) {
      params.push(filters.layerId);
      clauses.push(`layer_id = $${params.length}`);
    }
    if (filters.eventType) {
      params.push(filters.eventType);
      clauses.push(`event_type = $${params.length}`);
    }
    const result = await this.client.query(
      `SELECT * FROM layer_provenance WHERE ${clauses.join(" AND ")} ORDER BY created_at ASC`,
      params,
    );
    return result.rows.map(parseLayerProvenanceRow);
  }

  async reviewLayerProvenance(projectId, layerId, { decision, user: reviewerInput, note, revertToPrevious = false, shareToken = null }) {
    await this.ready;
    const user = normalizeUser(reviewerInput);
    const access = await this.getProjectAccess(projectId, user, shareToken);
    if (!access) return undefined;
    if (access.role === "viewer") return { forbidden: true };

    const events = await this.listLayerProvenance(projectId, { layerId });
    const hasAi = events.some(e => e.eventType === "ai-generation" || e.eventType === "ai-modification");
    if (!hasAi) {
      return { notFound: true, reason: "Layer has no AI provenance events to review." };
    }

    const project = access.project;
    let updatedProject;
    let contentHash = await this.getLatestLayerHash(projectId, layerId);
    let reverted = false;

    if (decision === "reject" && revertToPrevious) {
      const currentDoc = structuredClone(project.document);
      const firstAi = events.find(e => e.eventType === "ai-generation" || e.eventType === "ai-modification");
      const historyEntries = project.history?.entries ?? [];
      let priorLayer = null;

      if (firstAi?.eventType === "ai-modification") {
        // Find the earliest AI operation touching this layer to reconstruct or locate pre-AI state
        for (const entry of historyEntries) {
          const op = entry.operation;
          if (!op) continue;
          const matchOp = op.type === "batch" ? op.operations : [op];
          const touched = matchOp.some(sub => sub.layerId === layerId || sub.layer?.id === layerId);
          if (touched && entry.actorType === "ai") {
            const idx = historyEntries.indexOf(entry);
            const cp = [...(project.history?.checkpoints ?? [])].reverse().find(c => c.operationIndex <= idx);
            const baseLayers = cp?.document?.layers ?? [];
            priorLayer = baseLayers.find(l => l.id === layerId) ?? null;
            break;
          }
        }
      }

      const filterOrRestore = layers => {
        if (!Array.isArray(layers)) return layers;
        if (firstAi?.eventType === "ai-generation" || !priorLayer) {
          return layers.filter(l => l.id !== layerId);
        }
        return layers.map(l => (l.id === layerId ? priorLayer : l));
      };
      currentDoc.layers = filterOrRestore(currentDoc.layers);
      if (Array.isArray(currentDoc.pages)) {
        currentDoc.pages = currentDoc.pages.map(p => ({ ...p, layers: filterOrRestore(p.layers) }));
      }
      reverted = true;
      updatedProject = await this.updateProject(
        projectId,
        user,
        { document: currentDoc },
        {
          shareToken,
          provenanceContext: {
            actorType: "human",
            source: "user",
            device: "web",
            description: `Reverted AI edit on layer ${layerId}`,
          },
        },
      );
      contentHash = priorLayer ? hashLayerContent(priorLayer) : await this.getLatestLayerHash(projectId, layerId);
    }

    const opaqueReviewer = await this.resolveOpaqueActor(user);
    const reviewTimestamp = now();
    const [reviewEvent] = await this.recordLayerProvenance(projectId, [
      {
        layerId,
        eventType: decision === "accept" ? "human-acceptance" : "human-rejection",
        source: "user",
        contentHash: contentHash || hashLayerContent({ id: layerId }),
        previousHash: await this.getLatestLayerHash(projectId, layerId),
        actorId: opaqueReviewer.actorId,
        userId: null,
        device: "web",
        reviewedBy: opaqueReviewer.actorId,
        reviewedByName: opaqueReviewer.pseudonym,
        reviewedAt: reviewTimestamp,
        description: decision === "accept" ? "Accepted AI edit" : reverted ? "Rejected and reverted AI edit" : "Rejected AI edit",
        metadata: { note: note || null, reverted },
        createdAt: reviewTimestamp,
      },
    ]);

    return { event: reviewEvent, project: updatedProject, reverted };
  }

  async restoreVersion(designId, userOrId, versionId, options = {}) {
    await this.ready;
    const user = normalizeUser(userOrId);
    const access = await this.getProjectAccess(designId, user, options.shareToken);
    if (!access) {
      return undefined;
    }
    if (access.role === "viewer") {
      return { forbidden: true };
    }
    const targetVersion = await this.getVersion(designId, versionId);
    if (!targetVersion) {
      return { versionNotFound: true };
    }
    const updated = await this.updateProject(
      designId,
      user,
      { document: targetVersion.document },
      { shareToken: options.shareToken },
    );
    const snapshot = await this.createVersion(designId, {
      label: `Restored from v${targetVersion.versionNumber}`,
      document: targetVersion.document,
      createdBy: user.id,
      createdByName: options.restoredByName || user.name,
    });
    return {
      project: updated,
      version: snapshot,
      restoredFrom: targetVersion,
    };
  }

  async listCollaborators(projectId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM project_collaborators WHERE project_id = $1 ORDER BY created_at ASC",
      [projectId],
    );
    return result.rows.map(parseCollaboratorRow);
  }

  async upsertCollaborator(projectId, { userId, userEmail, userName, role, addedBy }) {
    await this.ready;
    const normalizedEmail = userEmail ? String(userEmail).trim().toLowerCase() : null;
    const normalizedUserId = (userId && String(userId).trim()) || normalizedEmail;
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO project_collaborators (
        project_id, user_id, user_name, user_email, role, added_by, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
      ON CONFLICT (project_id, user_id) DO UPDATE SET
        role = EXCLUDED.role,
        user_name = COALESCE(EXCLUDED.user_name, project_collaborators.user_name),
        user_email = COALESCE(EXCLUDED.user_email, project_collaborators.user_email),
        updated_at = EXCLUDED.updated_at
      RETURNING *`,
      [
        projectId,
        normalizedUserId,
        userName || normalizedEmail || normalizedUserId,
        normalizedEmail,
        role,
        addedBy,
        timestamp,
      ],
    );
    return parseCollaboratorRow(result.rows[0]);
  }

  async removeCollaborator(projectId, collaboratorId) {
    await this.ready;
    const result = await this.client.query(
      `DELETE FROM project_collaborators
       WHERE project_id = $1 AND (user_id = $2 OR LOWER(user_email) = LOWER($2))
       RETURNING user_id`,
      [projectId, collaboratorId],
    );
    return result.rows.length > 0;
  }

  async listShareLinks(projectId) {
    await this.ready;
    const result = await this.client.query(
      `SELECT * FROM project_share_links
       WHERE project_id = $1 AND revoked_at IS NULL
       ORDER BY created_at DESC`,
      [projectId],
    );
    return result.rows.map(parseShareLinkRow);
  }

  async createShareLink(projectId, { role, createdBy, expiresAt = null }) {
    await this.ready;
    const id = randomUUID();
    const token = randomBytes(24).toString("base64url");
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO project_share_links (
        id, project_id, token, role, created_by, expires_at, revoked_at, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)
      RETURNING *`,
      [id, projectId, token, role, createdBy, expiresAt, timestamp],
    );
    return parseShareLinkRow(result.rows[0]);
  }

  async revokeShareLink(projectId, linkId) {
    await this.ready;
    const result = await this.client.query(
      `UPDATE project_share_links SET revoked_at = $3
       WHERE project_id = $1 AND id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [projectId, linkId, now()],
    );
    return result.rows.length > 0;
  }

  async getShareLinkByToken(token) {
    await this.ready;
    const result = await this.client.query(
      `SELECT * FROM project_share_links
       WHERE token = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > $2)`,
      [token, now()],
    );
    return result.rows[0] ? parseShareLinkRow(result.rows[0]) : undefined;
  }

  async acceptShareLink(token, userOrId) {
    await this.ready;
    const user = normalizeUser(userOrId);
    const link = await this.getShareLinkByToken(token);
    if (!link) {
      return undefined;
    }
    const projectResult = await this.client.query("SELECT * FROM projects WHERE id = $1", [link.projectId]);
    const row = projectResult.rows[0];
    if (!row) {
      return undefined;
    }

    if (row.owner_id === user.id) {
      return {
        projectId: row.id,
        role: "owner",
        project: parseProjectRow(row, { accessRole: "owner", userId: user.id }),
      };
    }

    const existingAccess = await this.getProjectAccess(row.id, user);
    const effectiveRole =
      existingAccess && ROLE_RANK[existingAccess.role] > ROLE_RANK[link.role]
        ? existingAccess.role
        : link.role;

    await this.upsertCollaborator(row.id, {
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      role: effectiveRole,
      addedBy: link.createdBy,
    });

    return {
      projectId: row.id,
      role: effectiveRole,
      project: parseProjectRow(row, { accessRole: effectiveRole, userId: user.id }),
    };
  }

  async listComments(designId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM design_comments WHERE design_id = $1 ORDER BY created_at ASC",
      [designId],
    );
    return result.rows.map(parseCommentRow);
  }

  async getComment(designId, commentId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM design_comments WHERE design_id = $1 AND id = $2",
      [designId, commentId],
    );
    return result.rows[0] ? parseCommentRow(result.rows[0]) : undefined;
  }

  async createComment(designId, { authorId, authorName, body, pageId = null, layerId = null, parentId = null }) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO design_comments (
        id, design_id, parent_id, author_id, author_name, body, page_id, layer_id,
        resolved, resolved_by, resolved_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, NULL, NULL, $9, $9)
      RETURNING *`,
      [id, designId, parentId, authorId, authorName || authorId, body.trim(), pageId, layerId, timestamp],
    );
    return parseCommentRow(result.rows[0]);
  }

  async updateComment(designId, commentId, { resolved, resolvedBy, body }) {
    await this.ready;
    const current = await this.getComment(designId, commentId);
    if (!current) {
      return undefined;
    }
    const timestamp = now();
    const nextResolved = resolved !== undefined ? Boolean(resolved) : current.resolved;
    const nextResolvedBy =
      resolved === undefined ? current.resolvedBy : nextResolved ? resolvedBy || null : null;
    const nextResolvedAt = resolved === undefined ? current.resolvedAt : nextResolved ? timestamp : null;
    const nextBody = body !== undefined ? body.trim() : current.body;

    const result = await this.client.query(
      `UPDATE design_comments SET
        body = $3,
        resolved = $4,
        resolved_by = $5,
        resolved_at = $6,
        updated_at = $7
       WHERE design_id = $1 AND id = $2
       RETURNING *`,
      [designId, commentId, nextBody, nextResolved, nextResolvedBy, nextResolvedAt, timestamp],
    );
    return parseCommentRow(result.rows[0]);
  }

  async deleteComment(designId, commentId) {
    await this.ready;
    const result = await this.client.query(
      "DELETE FROM design_comments WHERE design_id = $1 AND id = $2 RETURNING id",
      [designId, commentId],
    );
    return result.rows.length > 0;
  }

  async listTemplates(ownerId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM templates WHERE owner_id IS NULL OR is_shared = TRUE OR owner_id = $1 ORDER BY category, name",
      [ownerId],
    );
    return result.rows.map(parseTemplateRow);
  }

  async getTemplate(id, ownerId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM templates WHERE id = $1 AND (owner_id IS NULL OR is_shared = TRUE OR owner_id = $2)",
      [id, ownerId],
    );
    return result.rows[0] ? parseTemplateRow(result.rows[0]) : undefined;
  }

  async createTemplate(ownerId, input) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const isShared = Boolean(input.isShared);
    const result = await this.client.query(
      `INSERT INTO templates (
        id, owner_id, is_shared, name, category, description, document, thumbnail_url, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING *`,
      [
        id,
        ownerId,
        isShared,
        input.name,
        input.category,
        input.description || "",
        JSON.stringify(input.document),
        input.thumbnailUrl || null,
        timestamp,
      ],
    );
    return parseTemplateRow(result.rows[0]);
  }

  async updateTemplate(id, ownerId, patch) {
    const current = await this.getTemplate(id, ownerId);
    if (!current || current.ownerId !== ownerId) {
      return undefined;
    }
    const result = await this.client.query(
      `UPDATE templates SET name = $3, category = $4, description = $5,
        document = $6, thumbnail_url = $7, is_shared = $8, updated_at = $9
      WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [
        id,
        ownerId,
        patch.name ?? current.name,
        patch.category ?? current.category,
        patch.description ?? current.description,
        JSON.stringify(patch.document ?? current.document),
        patch.thumbnailUrl === undefined ? current.thumbnailUrl : patch.thumbnailUrl,
        patch.isShared === undefined ? current.isShared : Boolean(patch.isShared),
        now(),
      ],
    );
    return parseTemplateRow(result.rows[0]);
  }

  async deleteTemplate(id, ownerId) {
    await this.ready;
    const result = await this.client.query(
      "DELETE FROM templates WHERE id = $1 AND owner_id = $2 RETURNING id",
      [id, ownerId],
    );
    return result.rows.length > 0;
  }

  async listFolders(ownerId) {
    await this.ready;
    const result = await this.client.query("SELECT * FROM folders WHERE owner_id = $1 ORDER BY name", [
      ownerId,
    ]);
    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    }));
  }

  async createFolder(ownerId, input) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO folders (id, owner_id, name, parent_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING *`,
      [id, ownerId, input.name.trim(), input.parentId || null, timestamp],
    );
    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      parentId: result.rows[0].parent_id,
      createdAt: toIso(result.rows[0].created_at),
      updatedAt: toIso(result.rows[0].updated_at),
    };
  }

  async updateFolder(id, ownerId, input) {
    await this.ready;
    const hasParent = input.parentId !== undefined;
    const nextName = typeof input.name === "string" ? input.name.trim() : null;
    const result = await this.client.query(
      `UPDATE folders SET name = COALESCE($3, name),
       parent_id = CASE WHEN $4 THEN $5 ELSE parent_id END,
       updated_at = $6 WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [id, ownerId, nextName, hasParent, input.parentId ?? null, now()],
    );
    if (!result.rows[0]) {
      return undefined;
    }
    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      parentId: result.rows[0].parent_id,
      createdAt: toIso(result.rows[0].created_at),
      updatedAt: toIso(result.rows[0].updated_at),
    };
  }

  async deleteFolder(id, ownerId) {
    await this.ready;
    const result = await this.client.query(
      "DELETE FROM folders WHERE id = $1 AND owner_id = $2 RETURNING id",
      [id, ownerId],
    );
    return result.rows.length > 0;
  }

  async createsFolderCycle(ownerId, folderId, nextParentId) {
    if (!nextParentId) return false;
    if (folderId === nextParentId) return true;
    const folders = await this.listFolders(ownerId);
    const byId = new Map(folders.map(folder => [folder.id, folder]));
    const visited = new Set([folderId]);
    let currentId = nextParentId;
    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      currentId = byId.get(currentId)?.parentId;
    }
    return currentId === folderId;
  }

  async getAiConfig() {
    await this.ready;
    const result = await this.client.query("SELECT * FROM ai_config WHERE id = 'default'");
    const row = result.rows[0];
    if (!row) return null;
    return {
      config: parseJson(row.config),
      updatedBy: row.updated_by ?? null,
      updatedAt: toIso(row.updated_at),
    };
  }

  async setAiConfig(configObject, updatedBy = null) {
    await this.ready;
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO ai_config (id, config, updated_by, updated_at)
       VALUES ('default', $1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET
         config = EXCLUDED.config,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [JSON.stringify(configObject), updatedBy, timestamp],
    );
    const row = result.rows[0];
    return {
      config: parseJson(row.config),
      updatedBy: row.updated_by ?? null,
      updatedAt: toIso(row.updated_at),
    };
  }

  async close() {
    await this.ready;
    await this.client.close();
  }
}
