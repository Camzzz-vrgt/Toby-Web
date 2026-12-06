const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "no-store"
  }
});

export default {
  fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ ok: true });
    }

    if (url.pathname !== "/presence") {
      return json({ error: "Not found" }, 404);
    }

    const room = env.PRESENCE.getByName("dul-global");
    return room.fetch(request);
  }
};

export class PresenceRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "WebSocket upgrade required" }, 426);
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      verified: false,
      version: 0,
      lastSeen: Date.now(),
      ip: request.headers.get("cf-connecting-ip") || "unknown"
    });
    this.scheduleCleanup();

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket, message) {
    let attachment = socket.deserializeAttachment() || {};

    if (!attachment.verified) {
      try {
        const hello = message === "ping" ? { type: "legacy" } : JSON.parse(message);
        if (hello.type === "legacy" || (hello.type === "hello" && hello.version === 2)) {
          socket.serializeAttachment({ legacy: true, lastSeen: Date.now() });
          socket.send(JSON.stringify({ type: "presence", count: this.getVerifiedSockets().length }));
          if (message === "ping") socket.send("pong");
          return;
        }

        if (
          hello.type !== "hello" ||
          (hello.version !== 3 && hello.version !== 4) ||
          typeof hello.clientId !== "string" ||
          !/^[a-zA-Z0-9-]{8,80}$/.test(hello.clientId)
        ) throw new Error("Unsupported client");

        /* Stale toothpaste builds must refresh: pre-v4 clients on dead
         * links kept counting as live users via pool relays. */
        if (hello.themeId === "toothpaste-browser" && hello.version !== 4) {
          socket.close(1008, "Refresh the page");
          return;
        }

        /* Anti-spam: cap concurrent verified sockets per source IP. Without
         * this a single script can mint unlimited clientIds and inflate the
         * counter (seen live: 200+ fake users, one attacker). The cap is
         * generous because school networks NAT many real users onto one IP. */
        const MAX_PER_IP = 8;
        let sameIpCount = 0;
        for (const existingSocket of this.ctx.getWebSockets()) {
          if (existingSocket === socket) continue;
          const existing = existingSocket.deserializeAttachment() || {};
          if (existing.verified && existing.ip && existing.ip === attachment.ip) sameIpCount++;
          if (existing.clientId === hello.clientId) {
            existingSocket.close(1000, "Replaced by a newer connection");
          }
        }
        if (sameIpCount >= MAX_PER_IP) {
          socket.close(1008, "Too many connections from your network");
          return;
        }

        attachment = {
          verified: true,
          version: hello.version,
          clientId: hello.clientId,
          themeId: typeof hello.themeId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(hello.themeId) ? hello.themeId : null,
          lastSeen: Date.now(),
          ip: attachment.ip || "unknown"
        };
      } catch {
        socket.close(1008, "Please refresh Toby Web");
        return;
      }

      socket.serializeAttachment(attachment);
      this.broadcastCount();
      return;
    }

    if (message === "ping") {
      socket.serializeAttachment({ ...attachment, lastSeen: Date.now() });
      socket.send("pong");
      return;
    }

    try {
      const update = JSON.parse(message);
      if (update && update.type === "theme" && (update.themeId === null || (typeof update.themeId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(update.themeId)))) {
        socket.serializeAttachment({ ...attachment, themeId: update.themeId, lastSeen: Date.now() });
        this.broadcastCount();
      }
    } catch {
      // Non-JSON messages that aren't "ping" are ignored.
    }
  }

  webSocketClose(socket) {
    this.broadcastCount(socket);
  }

  webSocketError(socket) {
    this.broadcastCount(socket);
  }

  async alarm() {
    const staleBefore = Date.now() - 6 * 60 * 1000;

    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() || {};
      const currentClient =
        attachment.verified && (attachment.version === 3 || attachment.version === 4) && attachment.clientId;
      const legacyClient = attachment.legacy === true;
      if (
        (!currentClient && !legacyClient) ||
        !attachment.lastSeen ||
        attachment.lastSeen < staleBefore
      ) {
        try {
          socket.close(1001, "Presence connection expired");
        } catch {
          // The socket is already closing.
        }
      }
    }

    this.broadcastCount();
    if (this.ctx.getWebSockets().length) this.scheduleCleanup();
  }

  scheduleCleanup() {
    this.ctx.storage.setAlarm(Date.now() + 60 * 1000);
  }

  broadcastCount(excludedSocket = null) {
    const sockets = this.getVerifiedSockets(excludedSocket);
    const themes = {};
    for (const socket of sockets) {
      const themeId = (socket.deserializeAttachment() || {}).themeId;
      if (themeId) themes[themeId] = (themes[themeId] || 0) + 1;
    }
    const payload = JSON.stringify({ type: "presence", count: sockets.length, themes });

    for (const socket of sockets) {
      try {
        socket.send(payload);
      } catch {
        // A closing socket will disappear from getWebSockets automatically.
      }
    }
  }

  getVerifiedSockets(excludedSocket = null) {
    /* Count live clients, not sockets: one client can hold several zombie
     * sockets (tunneled transports can lose the close frame, reloads mint
     * nothing new within a tab since clientId is per-page-load). Keep the
     * freshest socket per clientId and close the rest, and sweep anything
     * past the stale window here too so eviction never depends on the
     * alarm alone. */
    const staleBefore = Date.now() - 6 * 60 * 1000;
    const byClient = new Map();
    const ipCounts = new Map();
    const MAX_PER_IP = 8;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludedSocket) continue;
      const attachment = socket.deserializeAttachment() || {};
      if (
        attachment.verified !== true ||
        (attachment.version !== 3 && attachment.version !== 4) ||
        !attachment.clientId
      ) continue;
      /* Per-IP backstop so spam sockets minted before the cap existed get
       * culled on the next broadcast rather than lingering until expiry. */
      const ip = attachment.ip || "unknown";
      const ipCount = ipCounts.get(ip) || 0;
      if (ipCount >= MAX_PER_IP) {
        try { socket.close(1008, "Too many connections from your network"); } catch { /* already closing */ }
        continue;
      }
      ipCounts.set(ip, ipCount + 1);
      if (attachment.themeId === "toothpaste-browser" && attachment.version !== 4) {
        try { socket.close(1008, "Refresh the page"); } catch { /* already closing */ }
        continue;
      }
      if (!attachment.lastSeen || attachment.lastSeen < staleBefore) {
        try { socket.close(1001, "Presence connection expired"); } catch { /* already closing */ }
        continue;
      }
      const prev = byClient.get(attachment.clientId);
      if (prev && prev.lastSeen >= attachment.lastSeen) {
        try { socket.close(1000, "Replaced by a newer connection"); } catch { /* already closing */ }
        continue;
      }
      if (prev) {
        try { prev.socket.close(1000, "Replaced by a newer connection"); } catch { /* already closing */ }
      }
      byClient.set(attachment.clientId, { socket, lastSeen: attachment.lastSeen });
    }
    return [...byClient.values()].map((entry) => entry.socket);
  }
}
