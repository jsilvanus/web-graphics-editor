import { randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "studio_session";

const randomId = () => randomBytes(24).toString("base64url");

export class SessionStore {
  #sessions = new Map();
  #pending = new Map();

  createPending(providerState) {
    const id = randomId();
    this.#pending.set(id, providerState);
    return id;
  }

  consumePending(id, state) {
    const pending = this.#pending.get(id);
    this.#pending.delete(id);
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
    return id ? this.#sessions.get(id) : undefined;
  }

  delete(id) {
    if (id) {
      this.#sessions.delete(id);
    }
  }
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

export function sessionCookie(id, secure = false) {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax"];
  if (secure) {
    flags.push("Secure");
  }
  return `${SESSION_COOKIE}=${id}; ${flags.join("; ")}`;
}

export function clearSessionCookie(secure = false) {
  return `${sessionCookie("", secure)}; Max-Age=0`;
}
