import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const safeKey = key => {
  if (!/^[a-zA-Z0-9._/-]+$/.test(key) || key.includes("..")) {
    throw new Error("Invalid thumbnail key");
  }
  return key;
};

export class LocalThumbnailStore {
  constructor(directory, basePath = "") {
    this.directory = directory;
    this.basePath = basePath ? `/${basePath.replace(/^\/+|\/+$/g, "")}` : "";
  }

  async put(key, content, contentType) {
    const safe = safeKey(key);
    const target = path.join(this.directory, safe);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
    return {
      key: safe,
      url: `${this.basePath}/api/thumbnails/${safe}`,
      contentType,
    };
  }

  async get(key) {
    return readFile(path.join(this.directory, safeKey(key)));
  }

  async remove(key) {
    await rm(path.join(this.directory, safeKey(key)), { force: true });
  }
}

export class S3CompatibleThumbnailStore {
  constructor({ endpoint, publicUrl, token, basePath = "", fetchImpl = globalThis.fetch }) {
    if (!endpoint) {
      throw new Error("STUDIO_S3_ENDPOINT is required for the S3 thumbnail driver");
    }
    this.endpoint = endpoint.replace(/\/$/, "");
    this.publicUrl = (publicUrl || endpoint).replace(/\/$/, "");
    this.basePath = basePath ? `/${basePath.replace(/^\/+|\/+$/g, "")}` : "";
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  headers(contentType) {
    return {
      ...(contentType ? { "content-type": contentType } : {}),
      ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
    };
  }

  async put(key, content, contentType) {
    const safe = safeKey(key);
    const response = await this.fetchImpl(`${this.endpoint}/${safe}`, {
      method: "PUT",
      headers: this.headers(contentType),
      body: content,
    });
    if (!response.ok) {
      throw new Error(`Thumbnail upload failed (${response.status})`);
    }
    return { key: safe, url: `${this.basePath}/api/thumbnails/${safe}`, contentType };
  }

  async get(key) {
    const response = await this.fetchImpl(`${this.endpoint}/${safeKey(key)}`, {
      headers: this.headers(),
    });
    if (!response.ok) {
      throw new Error(`Thumbnail download failed (${response.status})`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async remove(key) {
    const response = await this.fetchImpl(`${this.endpoint}/${safeKey(key)}`, {
      method: "DELETE",
      headers: this.headers(),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Thumbnail deletion failed (${response.status})`);
    }
  }
}

export function createThumbnailStore(config) {
  return config.thumbnailDriver === "s3"
    ? new S3CompatibleThumbnailStore({
        endpoint: config.s3Endpoint,
        publicUrl: config.s3PublicUrl,
        token: config.s3Token,
        basePath: config.basePath,
      })
    : new LocalThumbnailStore(config.thumbnailDirectory, config.basePath);
}

export class MemoryThumbnailStore {
  #objects = new Map();

  async put(key, content, contentType) {
    this.#objects.set(safeKey(key), Buffer.from(content));
    return { key, url: `/api/thumbnails/${key}`, contentType };
  }

  async get(key) {
    const content = this.#objects.get(safeKey(key));
    if (!content) {
      throw new Error("Thumbnail not found");
    }
    return content;
  }

  async remove(key) {
    this.#objects.delete(safeKey(key));
  }
}
