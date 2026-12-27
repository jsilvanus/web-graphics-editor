import { timingSafeEqual } from "node:crypto";

function isAuthorized(headerValue, expectedToken) {
  if (!expectedToken) {
    return true;
  }
  if (typeof headerValue !== "string" || !headerValue.startsWith("Bearer ")) {
    return false;
  }
  const provided = Buffer.from(headerValue.slice(7));
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function registerMetricsRoutes(
  app,
  { bearerToken = "", serviceName = "wegra_studio" } = {},
) {
  let requestsTotal = 0;
  let requestErrorsTotal = 0;

  app.addHook("onResponse", async (request, reply) => {
    if (request.url === "/metrics") {
      return;
    }
    requestsTotal += 1;
    if (reply.statusCode >= 500) {
      requestErrorsTotal += 1;
    }
  });

  app.get("/metrics", async (request, reply) => {
    if (!isAuthorized(request.headers.authorization, bearerToken)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }

    const mem = process.memoryUsage();
    const uptime = process.uptime();
    const labels = `service="${serviceName}"`;
    const body = [
      "# HELP up Service availability (1 = up).",
      "# TYPE up gauge",
      `up{${labels}} 1`,
      "# HELP process_uptime_seconds Process uptime in seconds.",
      "# TYPE process_uptime_seconds gauge",
      `process_uptime_seconds{${labels}} ${uptime.toFixed(3)}`,
      "# HELP process_resident_memory_bytes Resident memory size in bytes.",
      "# TYPE process_resident_memory_bytes gauge",
      `process_resident_memory_bytes{${labels}} ${mem.rss}`,
      "# HELP nodejs_heap_size_used_bytes Node.js heap used in bytes.",
      "# TYPE nodejs_heap_size_used_bytes gauge",
      `nodejs_heap_size_used_bytes{${labels}} ${mem.heapUsed}`,
      "# HELP nodejs_heap_size_total_bytes Node.js heap total in bytes.",
      "# TYPE nodejs_heap_size_total_bytes gauge",
      `nodejs_heap_size_total_bytes{${labels}} ${mem.heapTotal}`,
      "# HELP http_requests_total Total HTTP requests handled.",
      "# TYPE http_requests_total counter",
      `http_requests_total{${labels}} ${requestsTotal}`,
      "# HELP http_request_errors_total Total HTTP 5xx responses.",
      "# TYPE http_request_errors_total counter",
      `http_request_errors_total{${labels}} ${requestErrorsTotal}`,
      "",
    ].join("\n");

    reply.type("text/plain; version=0.0.4; charset=utf-8");
    return reply.send(body);
  });
}

export async function metricsPlugin(app, options) {
  registerMetricsRoutes(app, options);
}
metricsPlugin[Symbol.for("skip-override")] = true;
