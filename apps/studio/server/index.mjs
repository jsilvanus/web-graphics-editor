import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
  const indexPath = join(dist, "index.html");
  const basePrefix = config.basePath || "";
  const indexHtml = existsSync(indexPath)
    ? readFileSync(indexPath, "utf8").replaceAll('="./assets/', `="${basePrefix}/assets/`)
    : "";
  await app.register(fastifyStatic, { root: dist, index: false });
  const sendSpa = (_request, reply) =>
    indexHtml ? reply.type("text/html; charset=utf-8").send(indexHtml) : reply.sendFile("index.html");
  app.get("/", sendSpa);
  app.setNotFoundHandler((request, reply) => {
    if (request.method === "GET" && !request.url.startsWith("/api") && !request.url.startsWith("/assets/")) {
      return sendSpa(request, reply);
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
