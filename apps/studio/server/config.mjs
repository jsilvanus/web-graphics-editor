const value = (environment, name, fallback = "") =>
  environment[name] === undefined ? fallback : environment[name];

const csv = raw =>
  String(raw || "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);

const bool = (raw, fallback) => {
  if (raw === undefined || raw === "") return fallback;
  const normalized = String(raw).trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  return fallback;
};

export const normalizeBasePath = (raw = "") => {
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "";
};

export function readAiEnvConfig(environment = process.env) {
  const openaiKey = value(environment, "STUDIO_AI_OPENAI_API_KEY", value(environment, "OPENAI_API_KEY"));
  const copilotKey = value(
    environment,
    "STUDIO_AI_COPILOT_API_KEY",
    value(environment, "GITHUB_COPILOT_TOKEN", value(environment, "GITHUB_TOKEN")),
  );
  const claudeKey = value(environment, "STUDIO_AI_CLAUDE_API_KEY", value(environment, "ANTHROPIC_API_KEY"));
  const localBaseUrl = value(environment, "STUDIO_AI_LOCAL_BASE_URL", "http://localhost:11434");

  const providers = {
    openai: {
      id: "openai",
      label: "OpenAI",
      enabled: bool(environment.STUDIO_AI_OPENAI_ENABLED, Boolean(openaiKey)),
      baseUrl: value(environment, "STUDIO_AI_OPENAI_BASE_URL", "https://api.openai.com/v1"),
      apiKey: openaiKey,
      model: value(environment, "STUDIO_AI_OPENAI_MODEL", "gpt-4o-mini"),
      models: csv(value(environment, "STUDIO_AI_OPENAI_MODELS", "gpt-4o,gpt-4o-mini,gpt-4.1,gpt-4.1-mini")),
    },
    copilot: {
      id: "copilot",
      label: "GitHub Copilot",
      enabled: bool(environment.STUDIO_AI_COPILOT_ENABLED, Boolean(copilotKey)),
      baseUrl: value(environment, "STUDIO_AI_COPILOT_BASE_URL", "https://models.inference.ai.azure.com"),
      apiKey: copilotKey,
      model: value(environment, "STUDIO_AI_COPILOT_MODEL", "gpt-4o"),
      models: csv(value(environment, "STUDIO_AI_COPILOT_MODELS", "gpt-4o,gpt-4o-mini,o3-mini")),
    },
    claude: {
      id: "claude",
      label: "Anthropic Claude",
      enabled: bool(environment.STUDIO_AI_CLAUDE_ENABLED, Boolean(claudeKey)),
      baseUrl: value(environment, "STUDIO_AI_CLAUDE_BASE_URL", "https://api.anthropic.com"),
      apiKey: claudeKey,
      model: value(environment, "STUDIO_AI_CLAUDE_MODEL", "claude-3-7-sonnet-latest"),
      models: csv(
        value(
          environment,
          "STUDIO_AI_CLAUDE_MODELS",
          "claude-sonnet-4-20250514,claude-3-7-sonnet-latest,claude-3-5-haiku-latest",
        ),
      ),
    },
    local: {
      id: "local",
      label: "Local (Ollama / OpenAI-compatible)",
      enabled: bool(environment.STUDIO_AI_LOCAL_ENABLED, Boolean(environment.STUDIO_AI_LOCAL_BASE_URL)),
      baseUrl: localBaseUrl,
      apiKey: value(environment, "STUDIO_AI_LOCAL_API_KEY"),
      protocol: value(environment, "STUDIO_AI_LOCAL_PROTOCOL", "ollama"),
      model: value(environment, "STUDIO_AI_LOCAL_MODEL", "llama3.2"),
      models: csv(value(environment, "STUDIO_AI_LOCAL_MODELS", "llama3.2,qwen2.5,mistral")),
    },
  };

  const firstEnabled = Object.values(providers).find(p => p.enabled)?.id ?? "openai";
  return {
    defaultProvider: value(environment, "STUDIO_AI_DEFAULT_PROVIDER", firstEnabled),
    allowUserProviderToggle: bool(environment.STUDIO_AI_ALLOW_USER_TOGGLE, true),
    providers,
  };
}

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
    mcpBearerToken: value(environment, "STUDIO_MCP_BEARER_TOKEN"),
    adminUsers: csv(value(environment, "STUDIO_ADMIN_USERS")).map(item => item.toLowerCase()),
    renderServiceUrl: value(environment, "STUDIO_RENDER_SERVICE_URL"),
    valopankkiUrl: value(environment, "STUDIO_VALOPANKKI_URL"),
    piGatewayUrl: value(environment, "STUDIO_PIGATEWAY_URL"),
    sissiUrl: value(environment, "STUDIO_SISSI_URL"),
    sipsiUrl: value(environment, "STUDIO_SIPSI_URL"),
    sieveUrl: value(environment, "STUDIO_SIEVE_URL"),
    annoUrl: value(environment, "STUDIO_ANNO_URL"),
    sttUrl: value(environment, "STUDIO_STT_URL"),
    sttApiKey: value(environment, "STUDIO_STT_API_KEY"),
    sttLanguage: value(environment, "STUDIO_STT_LANGUAGE", "fi") || "fi",
    secureCookies: value(environment, "NODE_ENV") === "production",
    ai: readAiEnvConfig(environment),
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
