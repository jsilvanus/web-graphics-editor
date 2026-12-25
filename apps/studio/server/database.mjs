import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

export const CATEGORY_NAMES = [
  "Social Media",
  "Church Projector Slides",
  "Internal Presentation",
  "Infoscreen",
  "Poster / Leaflet",
  "Monthly Newspaper",
];

const STARTER_DIMENSIONS = {
  "Social Media": [1080, 1080],
  "Church Projector Slides": [1920, 1080],
  "Internal Presentation": [1920, 1080],
  Infoscreen: [1080, 1920],
  "Poster / Leaflet": [794, 1123],
  "Monthly Newspaper": [1200, 1724],
};

const now = () => new Date().toISOString();

const parseRow = row => ({
  id: row.id,
  ownerId: row.owner_id,
  folderId: row.folder_id,
  name: row.name,
  category: row.category,
  description: row.description,
  document: row.document,
  thumbnailUrl: row.thumbnail_url,
  isShared: row.owner_id === null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export class StudioDatabase {
  constructor(dataDirectory = "memory://") {
    this.client = new PGlite(dataDirectory);
    this.ready = this.initialize();
  }

  async initialize() {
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
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        owner_id TEXT,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        document JSONB NOT NULL,
        thumbnail_url TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
    `);
    const timestamp = now();
    for (const [index, category] of CATEGORY_NAMES.entries()) {
      const id = `starter-${index + 1}`;
      const [width, height] = STARTER_DIMENSIONS[category];
      const document = {
        version: 1,
        name: `${category} starter`,
        width,
        height,
        category,
        layers: [],
      };
      await this.client.query(
        `INSERT INTO templates (
          id, owner_id, name, category, description, document, created_at, updated_at
        ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $6)
        ON CONFLICT (id) DO NOTHING`,
        [
          id,
          `${category} starter`,
          category,
          `Start a new ${category.toLowerCase()} design.`,
          document,
          timestamp,
        ],
      );
    }
  }

  async listProjects(ownerId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM projects WHERE owner_id = $1 ORDER BY updated_at DESC",
      [ownerId],
    );
    return result.rows.map(parseRow);
  }

  async getProject(id, ownerId) {
    await this.ready;
    const result = await this.client.query("SELECT * FROM projects WHERE id = $1 AND owner_id = $2", [
      id,
      ownerId,
    ]);
    return result.rows[0] ? parseRow(result.rows[0]) : undefined;
  }

  async createProject(ownerId, input) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO projects (
        id, owner_id, folder_id, name, category, description, document, thumbnail_url,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
      RETURNING *`,
      [
        id,
        ownerId,
        input.folderId || null,
        input.name,
        input.category,
        input.description || "",
        input.document,
        input.thumbnailUrl || null,
        timestamp,
      ],
    );
    return parseRow(result.rows[0]);
  }

  async updateProject(id, ownerId, patch) {
    const current = await this.getProject(id, ownerId);
    if (!current) {
      return undefined;
    }
    const timestamp = now();
    const result = await this.client.query(
      `UPDATE projects SET
        folder_id = $3, name = $4, category = $5, description = $6,
        document = $7, thumbnail_url = $8, updated_at = $9
      WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [
        id,
        ownerId,
        patch.folderId === undefined ? current.folderId : patch.folderId,
        patch.name ?? current.name,
        patch.category ?? current.category,
        patch.description ?? current.description,
        patch.document ?? current.document,
        patch.thumbnailUrl ?? current.thumbnailUrl,
        timestamp,
      ],
    );
    return parseRow(result.rows[0]);
  }

  async deleteProject(id, ownerId) {
    await this.ready;
    const result = await this.client.query(
      "DELETE FROM projects WHERE id = $1 AND owner_id = $2 RETURNING id",
      [id, ownerId],
    );
    return result.rows.length > 0;
  }

  async duplicateProject(id, ownerId) {
    const current = await this.getProject(id, ownerId);
    if (!current) {
      return undefined;
    }
    return this.createProject(ownerId, {
      ...current,
      name: `${current.name} copy`,
    });
  }

  async listTemplates(ownerId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM templates WHERE owner_id IS NULL OR owner_id = $1 ORDER BY category, name",
      [ownerId],
    );
    return result.rows.map(parseRow);
  }

  async getTemplate(id, ownerId) {
    await this.ready;
    const result = await this.client.query(
      "SELECT * FROM templates WHERE id = $1 AND (owner_id IS NULL OR owner_id = $2)",
      [id, ownerId],
    );
    return result.rows[0] ? parseRow(result.rows[0]) : undefined;
  }

  async createTemplate(ownerId, input) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO templates (
        id, owner_id, name, category, description, document, thumbnail_url, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) RETURNING *`,
      [
        id,
        ownerId,
        input.name,
        input.category,
        input.description || "",
        input.document,
        input.thumbnailUrl || null,
        timestamp,
      ],
    );
    return parseRow(result.rows[0]);
  }

  async updateTemplate(id, ownerId, patch) {
    const current = await this.getTemplate(id, ownerId);
    if (!current || current.isShared) {
      return undefined;
    }
    const result = await this.client.query(
      `UPDATE templates SET name = $3, category = $4, description = $5,
        document = $6, thumbnail_url = $7, updated_at = $8
      WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [
        id,
        ownerId,
        patch.name ?? current.name,
        patch.category ?? current.category,
        patch.description ?? current.description,
        patch.document ?? current.document,
        patch.thumbnailUrl ?? current.thumbnailUrl,
        now(),
      ],
    );
    return parseRow(result.rows[0]);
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
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async createFolder(ownerId, input) {
    await this.ready;
    const id = randomUUID();
    const timestamp = now();
    const result = await this.client.query(
      `INSERT INTO folders (id, owner_id, name, parent_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5) RETURNING *`,
      [id, ownerId, input.name, input.parentId || null, timestamp],
    );
    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      parentId: result.rows[0].parent_id,
      createdAt: result.rows[0].created_at,
      updatedAt: result.rows[0].updated_at,
    };
  }

  async updateFolder(id, ownerId, input) {
    await this.ready;
    const hasParent = input.parentId !== undefined;
    const result = await this.client.query(
      `UPDATE folders SET name = COALESCE($3, name),
       parent_id = CASE WHEN $4 THEN $5 ELSE parent_id END,
       updated_at = $6 WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [id, ownerId, input.name, hasParent, input.parentId ?? null, now()],
    );
    if (!result.rows[0]) {
      return undefined;
    }
    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      parentId: result.rows[0].parent_id,
      createdAt: result.rows[0].created_at,
      updatedAt: result.rows[0].updated_at,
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

  async close() {
    await this.ready;
    await this.client.close();
  }
}
