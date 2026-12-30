import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import { buildApp } from "./app.mjs";
import { readConfig } from "./config.mjs";
import { StudioDatabase } from "./database.mjs";
import { OidcClient } from "./oidc.mjs";
import { createSessionStore } from "./session.mjs";
import { createThumbnailStore } from "./thumbnails.mjs";

const config = readConfig();
const database = new StudioDatabase(config.databaseUrl);
const sessionStore = createSessionStore(config);
let oidcClient;
try {
  oidcClient = new OidcClient(config);
} catch {
  oidcClient = undefined;
}
const app = buildApp({
  config,
  database,
  thumbnailStore: createThumbnailStore(config),
  sessionStore,
  oidcClient,
  logger: { level: process.env.LOG_LEVEL || "info" },
});

const dist = fileURLToPath(new URL("../dist", import.meta.url));
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((request, reply) => {
    if (request.method === "GET" && !request.url.startsWith("/api") && !request.url.startsWith("/assets/")) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: "Not found" });
  });
}

const close = async () => {
  await app.close();
  await sessionStore.close?.();
  await database.close();
};
process.on("SIGINT", close);
process.on("SIGTERM", close);

await app.listen({ port: config.port, host: "0.0.0.0" });
