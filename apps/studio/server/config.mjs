const value = (environment, name, fallback = "") =>
  environment[name] === undefined ? fallback : environment[name];

export const normalizeBasePath = (raw = "") => {
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "";
};

export function readConfig(environment = process.env) {
  return {
    port: Number(value(environment, "PORT", "3101")),
    basePath: normalizeBasePath(value(environment, "STUDIO_BASE_PATH", "")),
    publicUrl: value(environment, "STUDIO_PUBLIC_URL", "http://localhost:5173"),
    databaseUrl: value(environment, "STUDIO_DATABASE_URL", "memory://"),
    thumbnailDriver: value(environment, "STUDIO_THUMBNAIL_DRIVER", "local"),
    thumbnailDirectory: value(environment, "STUDIO_THUMBNAIL_DIR", ".studio-thumbnails"),
    s3Endpoint: value(environment, "STUDIO_S3_ENDPOINT"),
    s3PublicUrl: value(environment, "STUDIO_S3_PUBLIC_URL"),
    s3Token: value(environment, "STUDIO_S3_TOKEN"),
    fontDir: value(environment, "FONT_DIR", "/data/fonts"),
    metricsBearerToken: value(environment, "METRICS_BEARER_TOKEN"),
    renderServiceUrl: value(environment, "STUDIO_RENDER_SERVICE_URL"),
    valopankkiUrl: value(environment, "STUDIO_VALOPANKKI_URL"),
    piGatewayUrl: value(environment, "STUDIO_PIGATEWAY_URL"),
    sissiUrl: value(environment, "STUDIO_SISSI_URL"),
    sipsiUrl: value(environment, "STUDIO_SIPSI_URL"),
    secureCookies: value(environment, "NODE_ENV") === "production",
    oidc: {
      issuer: value(environment, "STUDIO_OIDC_ISSUER"),
      clientId: value(environment, "STUDIO_OIDC_CLIENT_ID"),
      clientSecret: value(environment, "STUDIO_OIDC_CLIENT_SECRET"),
      redirectUri: value(environment, "STUDIO_OIDC_REDIRECT_URI", "http://localhost:3101/auth/callback"),
      scopes: value(environment, "STUDIO_OIDC_SCOPES", "openid profile email"),
    },
  };
}

export function requireOidcConfiguration(config) {
  if (!config.oidc.issuer || !config.oidc.clientId || !config.oidc.redirectUri) {
    throw new Error("STUDIO_OIDC_ISSUER, STUDIO_OIDC_CLIENT_ID and STUDIO_OIDC_REDIRECT_URI are required");
  }
}
