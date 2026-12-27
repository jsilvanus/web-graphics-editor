const AVATAR_COLORS = [
  "#175b4c",
  "#2e6f95",
  "#8a5a2b",
  "#7a3e65",
  "#3d6b35",
  "#9c4221",
  "#4a4e8c",
  "#0f766e",
];

function colorForUser(userId) {
  let hash = 0;
  for (let index = 0; index < userId.length; index += 1) {
    hash = (hash * 31 + userId.charCodeAt(index)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function formatSse(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export class CollaborationHub {
  constructor({ presenceTtlMs = 35_000, keepAliveMs = 20_000 } = {}) {
    this.presenceTtlMs = presenceTtlMs;
    this.keepAliveMs = keepAliveMs;
    this.subscribers = new Map();
    this.presence = new Map();
  }

  _prunePresence(projectId, nowMs = Date.now()) {
    const entries = this.presence.get(projectId);
    if (!entries) return false;
    let changed = false;
    for (const [key, entry] of entries.entries()) {
      if (nowMs - entry.lastSeen > this.presenceTtlMs) {
        entries.delete(key);
        changed = true;
      }
    }
    if (entries.size === 0) {
      this.presence.delete(projectId);
    }
    return changed;
  }

  listPresence(projectId) {
    this._prunePresence(projectId);
    const entries = this.presence.get(projectId);
    if (!entries) return [];
    const byUser = new Map();
    for (const entry of entries.values()) {
      const existing = byUser.get(entry.userId);
      if (!existing || entry.lastSeen > existing.lastSeen) {
        byUser.set(entry.userId, entry);
      }
    }
    return Array.from(byUser.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(entry => ({
        userId: entry.userId,
        name: entry.name,
        email: entry.email,
        role: entry.role,
        color: entry.color,
        activePageId: entry.activePageId ?? null,
        selectedLayerId: entry.selectedLayerId ?? null,
        cursor: entry.cursor ?? null,
        lastSeen: new Date(entry.lastSeen).toISOString(),
      }));
  }

  heartbeat(projectId, { user, clientId = "default", role = "viewer", activePageId, selectedLayerId, cursor }) {
    const nowMs = Date.now();
    this._prunePresence(projectId, nowMs);
    let entries = this.presence.get(projectId);
    if (!entries) {
      entries = new Map();
      this.presence.set(projectId, entries);
    }
    const key = `${user.id}:${clientId}`;
    entries.set(key, {
      clientId,
      userId: user.id,
      name: user.name || user.email || user.id,
      email: user.email || null,
      role,
      color: colorForUser(user.id),
      activePageId: activePageId ?? null,
      selectedLayerId: selectedLayerId ?? null,
      cursor: cursor ?? null,
      lastSeen: nowMs,
    });
    const collaborators = this.listPresence(projectId);
    this.broadcast(projectId, "presence", { projectId, collaborators });
    return collaborators;
  }

  leave(projectId, { userId, clientId = "default" }) {
    const entries = this.presence.get(projectId);
    if (!entries) return [];
    const key = `${userId}:${clientId}`;
    const removed = entries.delete(key);
    if (entries.size === 0) {
      this.presence.delete(projectId);
    }
    const collaborators = this.listPresence(projectId);
    if (removed) {
      this.broadcast(projectId, "presence", { projectId, collaborators });
    }
    return collaborators;
  }

  subscribe(projectId, { user, clientId = "default", role = "viewer", request, reply }) {
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });

    let set = this.subscribers.get(projectId);
    if (!set) {
      set = new Set();
      this.subscribers.set(projectId, set);
    }

    const subscriber = {
      clientId,
      userId: user.id,
      reply,
      keepAliveTimer: null,
    };

    const cleanup = () => {
      if (subscriber.keepAliveTimer) {
        clearInterval(subscriber.keepAliveTimer);
        subscriber.keepAliveTimer = null;
      }
      const activeSet = this.subscribers.get(projectId);
      if (activeSet) {
        activeSet.delete(subscriber);
        if (activeSet.size === 0) {
          this.subscribers.delete(projectId);
        }
      }
      this.leave(projectId, { userId: user.id, clientId });
    };

    subscriber.cleanup = cleanup;
    set.add(subscriber);

    const collaborators = this.heartbeat(projectId, { user, clientId, role });

    try {
      reply.raw.write(
        formatSse("connected", {
          projectId,
          clientId,
          collaborators,
        }),
      );
    } catch {
      cleanup();
      return;
    }

    subscriber.keepAliveTimer = setInterval(() => {
      try {
        if (!reply.raw.writableEnded) {
          reply.raw.write(": keepalive\n\n");
        }
      } catch {
        cleanup();
      }
    }, this.keepAliveMs);
    if (typeof subscriber.keepAliveTimer.unref === "function") {
      subscriber.keepAliveTimer.unref();
    }

    request.raw.on("close", cleanup);
    reply.raw.on("close", cleanup);
  }

  broadcast(projectId, event, data) {
    const set = this.subscribers.get(projectId);
    if (!set || set.size === 0) return;
    const message = formatSse(event, data);
    for (const subscriber of Array.from(set)) {
      try {
        if (!subscriber.reply.raw.writableEnded) {
          subscriber.reply.raw.write(message);
        } else {
          subscriber.cleanup?.();
        }
      } catch {
        subscriber.cleanup?.();
      }
    }
  }

  close() {
    for (const set of Array.from(this.subscribers.values())) {
      for (const subscriber of Array.from(set)) {
        if (subscriber.keepAliveTimer) {
          clearInterval(subscriber.keepAliveTimer);
          subscriber.keepAliveTimer = null;
        }
        try {
          if (!subscriber.reply.raw.writableEnded) {
            subscriber.reply.raw.end();
          }
        } catch {
          // ignore close errors
        }
      }
    }
    this.subscribers.clear();
    this.presence.clear();
  }
}
