import { randomBytes, timingSafeEqual } from "node:crypto";
import pg from "pg";

export const SESSION_COOKIE = "studio_session";

const randomId = () => randomBytes(24).toString("base64url");

export class SessionStore {
  constructor({ maxSessionAgeMs = 12 * 60 * 60 * 1000, maxPendingAgeMs = 10 * 60 * 1000 } = {}) {
    this.maxSessionAgeMs = maxSessionAgeMs;
    this.maxPendingAgeMs = maxPendingAgeMs;
  }

  #sessions = new Map();
  #pending = new Map();

  createPending(providerState) {
    const id = randomId();
    this.#pending.set(id, { providerState, createdAt: Date.now() });
    return id;
  }

  consumePending(id, state) {
    const pendingRecord = this.#pending.get(id);
    this.#pending.delete(id);
    const pending =
      pendingRecord && Date.now() - pendingRecord.createdAt < this.maxPendingAgeMs
        ? pendingRecord.providerState
        : undefined;
    if (
      !pending ||
      !state ||
      pending.state.length !== state.length ||
      !timingSafeEqual(Buffer.from(pending.state), Buffer.from(state))
    ) {
      return undefined;
    }
    return pending;
  }

  createSession(value) {
    const id = randomId();
    this.#sessions.set(id, { ...value, createdAt: Date.now() });
    return id;
  }

  get(id) {
    const session = id ? this.#sessions.get(id) : undefined;
    if (!session) return undefined;
    const expired =
      Date.now() - session.createdAt >= this.maxSessionAgeMs ||
      (session.tokens?.expiresAt !== undefined && Date.now() >= session.tokens.expiresAt);
    if (expired) {
      this.#sessions.delete(id);
      return undefined;
    }
    return session;
  }

  delete(id) {
    if (id) {
      this.#sessions.delete(id);
    }
  }
}

const parseJson = value => (typeof value === "string" ? JSON.parse(value) : value);

export class PgSessionStore {
  #ownsPool = false;

  constructor({
    connectionString,
    pool,
    maxSessionAgeMs = 12 * 60 * 60 * 1000,
    maxPendingAgeMs = 10 * 60 * 1000,
  } = {}) {
    this.maxSessionAgeMs = maxSessionAgeMs;
    this.maxPendingAgeMs = maxPendingAgeMs;
    if (pool) {
      this.pool = pool;
    } else {
      if (!connectionString) {
        throw new Error("PgSessionStore requires either pool or connectionString");
      }
      this.pool = new pg.Pool({ connectionString });
      this.#ownsPool = true;
    }
    this.ready = this.initialize();
  }

  async initialize() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS studio_sessions (
        id TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS studio_pending_auth (
        id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        data JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )
    `);
  }

  async createPending(providerState) {
    await this.ready;
    const id = randomId();
    const now = Date.now();
    const expiresAt = new Date(now + this.maxPendingAgeMs).toISOString();
    await this.pool.query(
      `INSERT INTO studio_pending_auth (id, state, data, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, providerState.state, JSON.stringify(providerState), new Date(now).toISOString(), expiresAt],
    );
    return id;
  }

  async consumePending(id, state) {
    await this.ready;
    if (!id || !state) {
      return undefined;
    }
    const result = await this.pool.query(
      "DELETE FROM studio_pending_auth WHERE id = $1 RETURNING data, expires_at",
      [id],
    );
    const row = result.rows[0];
    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      return undefined;
    }
    const pending = parseJson(row.data);
    if (
      !pending?.state ||
      pending.state.length !== state.length ||
      !timingSafeEqual(Buffer.from(pending.state), Buffer.from(state))
    ) {
      return undefined;
    }
    return pending;
  }

  async createSession(value) {
    await this.ready;
    const id = randomId();
    const now = Date.now();
    const maxExpiresAt = now + this.maxSessionAgeMs;
    const tokenExpiresAt = value?.tokens?.expiresAt;
    const expiresAtMs =
      tokenExpiresAt !== undefined ? Math.min(maxExpiresAt, tokenExpiresAt) : maxExpiresAt;
    const payload = { ...value, createdAt: now };
    await this.pool.query(
      `INSERT INTO studio_sessions (id, data, created_at, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [id, JSON.stringify(payload), new Date(now).toISOString(), new Date(expiresAtMs).toISOString()],
    );
    return id;
  }

  async get(id) {
    await this.ready;
    if (!id) {
      return undefined;
    }
    const result = await this.pool.query(
      "SELECT data, expires_at FROM studio_sessions WHERE id = $1",
      [id],
    );
    const row = result.rows[0];
    if (!row) {
      return undefined;
    }
    const session = parseJson(row.data);
    const expired =
      new Date(row.expires_at).getTime() <= Date.now() ||
      (session?.tokens?.expiresAt !== undefined && Date.now() >= session.tokens.expiresAt);
    if (expired) {
      await this.delete(id);
      return undefined;
    }
    return session;
  }

  async delete(id) {
    await this.ready;
    if (id) {
      await this.pool.query("DELETE FROM studio_sessions WHERE id = $1", [id]);
    }
  }

  async pruneExpired() {
    await this.ready;
    const now = new Date().toISOString();
    await this.pool.query("DELETE FROM studio_sessions WHERE expires_at <= $1", [now]);
    await this.pool.query("DELETE FROM studio_pending_auth WHERE expires_at <= $1", [now]);
  }

  async close() {
    if (this.#ownsPool) {
      await this.pool.end();
    }
  }
}

export function createSessionStore(config = {}) {
  if (
    typeof config.databaseUrl === "string" &&
    (config.databaseUrl.startsWith("postgres://") || config.databaseUrl.startsWith("postgresql://"))
  ) {
    return new PgSessionStore({ connectionString: config.databaseUrl });
  }
  return new SessionStore();
}

export function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map(part => part.trim().split("=", 2))
      .filter(([name, value]) => name && value),
  );
}

export function sessionIdFromRequest(request) {
  return parseCookies(request.headers.cookie)[SESSION_COOKIE];
}

export function sessionCookie(id, secure = false, cookiePath = "/") {
  const flags = [`Path=${cookiePath || "/"}`, "HttpOnly", "SameSite=Lax"];
  if (secure) {
    flags.push("Secure");
  }
  return `${SESSION_COOKIE}=${id}; ${flags.join("; ")}`;
}

export function clearSessionCookie(secure = false, cookiePath = "/") {
  return `${sessionCookie("", secure, cookiePath)}; Max-Age=0`;
}
