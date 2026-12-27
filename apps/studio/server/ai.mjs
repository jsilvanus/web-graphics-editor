import { randomUUID } from "node:crypto";
import { readAiEnvConfig } from "./config.mjs";
import { createStudioMcpExecutor, MCP_TOOL_DEFINITIONS } from "./mcp.mjs";

export const AI_PROVIDER_IDS = ["openai", "copilot", "claude", "local"];

const PROVIDER_LABELS = {
  openai: "OpenAI",
  copilot: "GitHub Copilot",
  claude: "Anthropic Claude",
  local: "Local (Ollama / OpenAI-compatible)",
};

function cloneDefaults(config) {
  const base = config?.ai ? structuredClone(config.ai) : readAiEnvConfig({});
  return base;
}

export function mergeAiConfig(envDefaults, persisted = null) {
  const base = structuredClone(envDefaults);
  if (!persisted || typeof persisted !== "object") {
    return base;
  }

  if (typeof persisted.defaultProvider === "string" && AI_PROVIDER_IDS.includes(persisted.defaultProvider)) {
    base.defaultProvider = persisted.defaultProvider;
  }
  if (typeof persisted.allowUserProviderToggle === "boolean") {
    base.allowUserProviderToggle = persisted.allowUserProviderToggle;
  }
  if (persisted.providers && typeof persisted.providers === "object") {
    for (const id of AI_PROVIDER_IDS) {
      const override = persisted.providers[id];
      if (!override || typeof override !== "object") continue;
      const current = base.providers[id];
      const nextApiKey = override.clearApiKey
        ? ""
        : typeof override.apiKey === "string" && override.apiKey.trim() !== ""
          ? override.apiKey.trim()
          : current.apiKey;
      const nextModels = Array.isArray(override.models)
        ? override.models.map(m => String(m).trim()).filter(Boolean)
        : current.models;
      base.providers[id] = {
        ...current,
        id,
        label: PROVIDER_LABELS[id],
        ...(typeof override.enabled === "boolean" ? { enabled: override.enabled } : {}),
        ...(typeof override.baseUrl === "string" && override.baseUrl.trim() ? { baseUrl: override.baseUrl.trim() } : {}),
        ...(typeof override.model === "string" && override.model.trim() ? { model: override.model.trim() } : {}),
        ...(id === "local" && (override.protocol === "ollama" || override.protocol === "openai")
          ? { protocol: override.protocol }
          : {}),
        models: nextModels.length > 0 ? nextModels : current.models,
        apiKey: nextApiKey,
      };
    }
  }
  return base;
}

/**
 * Strips all API keys before returning AI configuration to clients.
 */
export function sanitizeAiConfigForClient(effectiveConfig, { canConfigureAi = false } = {}) {
  const providers = {};
  for (const id of AI_PROVIDER_IDS) {
    const provider = effectiveConfig.providers[id];
    providers[id] = {
      id,
      label: provider.label || PROVIDER_LABELS[id],
      enabled: Boolean(provider.enabled),
      baseUrl: provider.baseUrl || "",
      model: provider.model || "",
      models: Array.isArray(provider.models) ? [...provider.models] : [],
      ...(id === "local" ? { protocol: provider.protocol === "openai" ? "openai" : "ollama" } : {}),
      hasApiKey: Boolean(provider.apiKey && String(provider.apiKey).trim().length > 0),
    };
  }
  return {
    defaultProvider: effectiveConfig.defaultProvider,
    allowUserProviderToggle: Boolean(effectiveConfig.allowUserProviderToggle),
    canConfigureAi: Boolean(canConfigureAi),
    providers,
  };
}

export async function getEffectiveAiConfig({ config, database }) {
  const envDefaults = cloneDefaults(config);
  const stored = database ? await database.getAiConfig() : null;
  return mergeAiConfig(envDefaults, stored?.config ?? null);
}

export function isAiAdminUser(session, config) {
  if (!session?.user) return false;
  if (session.user.isAdmin === true || session.user.role === "admin") return true;
  if (session.user.isAdmin === false) return false;
  const admins = Array.isArray(config?.adminUsers) ? config.adminUsers : [];
  if (admins.length === 0) return true;
  const userId = String(session.user.id || "").toLowerCase();
  const email = String(session.user.email || "").toLowerCase();
  return admins.includes(userId) || (Boolean(email) && admins.includes(email));
}

function buildSystemPrompt(project) {
  const lines = [
    "You are the Parish Graphics Studio AI Assistant.",
    "You can inspect and edit the active graphics document, browse templates, fetch parish events (SiEvE + Anno), create event lists from templates, and export or publish designs to PNG, PDF, SiSSi infoscreens, PiGateway church projectors, and SiPSi parish leaflets.",
    "Privacy rule: layers marked as personal information appear with '[REDACTED PERSONAL INFO]' for their sensitive text/image/event values. You may still move, resize, or restyle them by their layer ID using update_layer without overwriting their content.",
    "Use tools whenever the user asks to inspect, modify, create from a template, fetch events, or export/publish. After completing tool calls, summarize clearly what you did.",
  ];
  if (project) {
    lines.push(
      `Active project: id="${project.id}", name="${project.name}", category="${project.category}", revision=${project.revision ?? 1}.`,
    );
  }
  return lines.join("\n");
}

function toOpenAiTools(tools) {
  return tools.map(tool => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

function toClaudeTools(tools) {
  return tools.map(tool => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}

function parseJsonArgs(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function resolveOpenAiEndpoint(baseUrl) {
  const trimmed = String(baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) return trimmed;
  return `${trimmed}/chat/completions`;
}

function resolveClaudeEndpoint(baseUrl) {
  const trimmed = String(baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
  if (trimmed.endsWith("/messages")) return trimmed;
  if (trimmed.endsWith("/v1")) return `${trimmed}/messages`;
  return `${trimmed}/v1/messages`;
}

function resolveOllamaEndpoint(baseUrl) {
  const trimmed = String(baseUrl || "http://localhost:11434").replace(/\/+$/, "");
  if (trimmed.endsWith("/api/chat")) return trimmed;
  return `${trimmed}/api/chat`;
}

async function readProviderError(response, label) {
  let detail = "";
  try {
    const body = await response.json();
    detail = body?.error?.message || body?.error || body?.message || "";
  } catch {
    detail = await response.text().catch(() => "");
  }
  const suffix = detail ? `: ${String(detail).slice(0, 300)}` : "";
  throw new Error(`${label} request failed (HTTP ${response.status})${suffix}`);
}

async function callOpenAiCompatible({ providerConfig, model, messages, tools, fetchImpl, requireApiKey = true }) {
  if (requireApiKey && !providerConfig.apiKey) {
    throw new Error(`${providerConfig.label || providerConfig.id} API key is not configured.`);
  }
  const endpoint = resolveOpenAiEndpoint(providerConfig.baseUrl);
  const headers = {
    "content-type": "application/json",
    ...(providerConfig.apiKey ? { Authorization: `Bearer ${providerConfig.apiKey}` } : {}),
  };
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages,
      tools: toOpenAiTools(tools),
      tool_choice: "auto",
    }),
  });
  if (!response.ok) {
    await readProviderError(response, providerConfig.label || providerConfig.id);
  }
  const data = await response.json();
  const message = data?.choices?.[0]?.message ?? {};
  const toolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls.map(tc => ({
        id: tc.id || `call_${randomUUID().slice(0, 8)}`,
        name: tc.function?.name || "",
        arguments: parseJsonArgs(tc.function?.arguments),
      }))
    : [];
  return {
    text: typeof message.content === "string" ? message.content : "",
    toolCalls,
    rawAssistantMessage: {
      role: "assistant",
      content: message.content ?? "",
      ...(toolCalls.length > 0
        ? {
            tool_calls: toolCalls.map(tc => ({
              id: tc.id,
              type: "function",
              function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
            })),
          }
        : {}),
    },
  };
}

async function callClaude({ providerConfig, model, systemPrompt, messages, tools, fetchImpl }) {
  if (!providerConfig.apiKey) {
    throw new Error("Anthropic Claude API key is not configured.");
  }
  const endpoint = resolveClaudeEndpoint(providerConfig.baseUrl);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": providerConfig.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: systemPrompt,
      tools: toClaudeTools(tools),
      messages,
    }),
  });
  if (!response.ok) {
    await readProviderError(response, "Anthropic Claude");
  }
  const data = await response.json();
  const contentBlocks = Array.isArray(data?.content) ? data.content : [];
  const textParts = contentBlocks
    .filter(block => block && block.type === "text" && typeof block.text === "string")
    .map(block => block.text);
  const toolCalls = contentBlocks
    .filter(block => block && block.type === "tool_use")
    .map(block => ({
      id: block.id || `toolu_${randomUUID().slice(0, 8)}`,
      name: block.name || "",
      arguments: parseJsonArgs(block.input),
    }));
  return {
    text: textParts.join("\n").trim(),
    toolCalls,
    rawAssistantMessage: { role: "assistant", content: contentBlocks },
  };
}

async function callOllama({ providerConfig, model, messages, tools, fetchImpl }) {
  const endpoint = resolveOllamaEndpoint(providerConfig.baseUrl);
  const headers = {
    "content-type": "application/json",
    ...(providerConfig.apiKey ? { Authorization: `Bearer ${providerConfig.apiKey}` } : {}),
  };
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      stream: false,
      messages,
      tools: toOpenAiTools(tools),
    }),
  });
  if (!response.ok) {
    await readProviderError(response, "Local Ollama");
  }
  const data = await response.json();
  const message = data?.message ?? {};
  const toolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls.map(tc => ({
        id: tc.id || `ollama_${randomUUID().slice(0, 8)}`,
        name: tc.function?.name || "",
        arguments: parseJsonArgs(tc.function?.arguments),
      }))
    : [];
  return {
    text: typeof message.content === "string" ? message.content : "",
    toolCalls,
    rawAssistantMessage: {
      role: "assistant",
      content: message.content ?? "",
      ...(toolCalls.length > 0
        ? {
            tool_calls: toolCalls.map(tc => ({
              function: { name: tc.name, arguments: tc.arguments },
            })),
          }
        : {}),
    },
  };
}

export async function runAiChat({
  config,
  database,
  session,
  collabHub,
  thumbnailStore,
  projectId,
  messages,
  requestedProvider,
  requestedModel,
  fetchImpl = globalThis.fetch,
  maxSteps = 8,
}) {
  const effectiveConfig = await getEffectiveAiConfig({ config, database });
  const defaultProviderId = effectiveConfig.providers[effectiveConfig.defaultProvider]?.enabled
    ? effectiveConfig.defaultProvider
    : AI_PROVIDER_IDS.find(id => effectiveConfig.providers[id]?.enabled);

  let selectedProviderId = defaultProviderId;
  if (requestedProvider) {
    if (!AI_PROVIDER_IDS.includes(requestedProvider)) {
      const error = new Error(`Unsupported AI provider "${requestedProvider}".`);
      error.statusCode = 400;
      throw error;
    }
    if (!effectiveConfig.allowUserProviderToggle && requestedProvider !== effectiveConfig.defaultProvider) {
      const error = new Error("Switching AI providers is disabled by the administrator.");
      error.statusCode = 403;
      throw error;
    }
    if (!effectiveConfig.providers[requestedProvider]?.enabled) {
      const error = new Error(`AI provider "${requestedProvider}" is not enabled.`);
      error.statusCode = 400;
      throw error;
    }
    selectedProviderId = requestedProvider;
  }

  if (!selectedProviderId || !effectiveConfig.providers[selectedProviderId]?.enabled) {
    const error = new Error("No AI provider is enabled. Configure an AI provider in Admin AI Settings.");
    error.statusCode = 503;
    throw error;
  }

  const providerConfig = effectiveConfig.providers[selectedProviderId];
  const selectedModel =
    requestedModel && (effectiveConfig.allowUserProviderToggle || requestedModel === providerConfig.model)
      ? requestedModel
      : providerConfig.model;

  let activeProject = null;
  if (projectId) {
    const access = await database.getProjectAccess(projectId, session.user);
    if (!access) {
      const error = new Error("Project not found.");
      error.statusCode = 404;
      throw error;
    }
    activeProject = access.project;
  }

  const latestUserMessage = [...messages].reverse().find(m => m?.role === "user");
  const promptText =
    typeof latestUserMessage?.content === "string" ? latestUserMessage.content.slice(0, 2000) : undefined;
  const executor = createStudioMcpExecutor({
    database,
    config,
    session,
    collabHub,
    thumbnailStore,
    activeProjectId: activeProject?.id,
    aiContext: {
      provider: selectedProviderId,
      model: selectedModel,
      sessionId: randomUUID(),
      turnId: randomUUID(),
      prompt: promptText,
    },
    fetchImpl,
  });

  const systemPrompt = buildSystemPrompt(activeProject);
  const normalizedUserHistory = messages
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content }));

  const isClaude = selectedProviderId === "claude";
  const isLocalOpenAi =
    selectedProviderId === "local" &&
    (providerConfig.protocol === "openai" || String(providerConfig.baseUrl || "").replace(/\/+$/, "").endsWith("/v1"));
  const isOllama = selectedProviderId === "local" && !isLocalOpenAi;

  const conversation = isClaude
    ? [...normalizedUserHistory]
    : [{ role: "system", content: systemPrompt }, ...normalizedUserHistory];

  const executedToolCalls = [];
  let finalReply = "";

  for (let step = 0; step < maxSteps; step += 1) {
    let stepResult;
    if (isClaude) {
      stepResult = await callClaude({
        providerConfig,
        model: selectedModel,
        systemPrompt,
        messages: conversation,
        tools: MCP_TOOL_DEFINITIONS,
        fetchImpl,
      });
    } else if (isOllama) {
      stepResult = await callOllama({
        providerConfig,
        model: selectedModel,
        messages: conversation,
        tools: MCP_TOOL_DEFINITIONS,
        fetchImpl,
      });
    } else {
      stepResult = await callOpenAiCompatible({
        providerConfig,
        model: selectedModel,
        messages: conversation,
        tools: MCP_TOOL_DEFINITIONS,
        fetchImpl,
        requireApiKey: selectedProviderId !== "local",
      });
    }

    if (!stepResult.toolCalls || stepResult.toolCalls.length === 0) {
      finalReply = stepResult.text;
      break;
    }

    conversation.push(stepResult.rawAssistantMessage);

    if (isClaude) {
      const toolResultBlocks = [];
      for (const tc of stepResult.toolCalls) {
        const mcpRes = await executor.executeTool(tc.name, tc.arguments);
        executedToolCalls.push({
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
          result: mcpRes.structuredContent,
          isError: Boolean(mcpRes.isError),
        });
        toolResultBlocks.push({
          type: "tool_result",
          tool_use_id: tc.id,
          content: mcpRes.content?.[0]?.text ?? JSON.stringify(mcpRes.structuredContent ?? {}),
          ...(mcpRes.isError ? { is_error: true } : {}),
        });
      }
      conversation.push({ role: "user", content: toolResultBlocks });
    } else {
      for (const tc of stepResult.toolCalls) {
        const mcpRes = await executor.executeTool(tc.name, tc.arguments);
        executedToolCalls.push({
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
          result: mcpRes.structuredContent,
          isError: Boolean(mcpRes.isError),
        });
        conversation.push(
          isOllama
            ? {
                role: "tool",
                content: mcpRes.content?.[0]?.text ?? JSON.stringify(mcpRes.structuredContent ?? {}),
              }
            : {
                role: "tool",
                tool_call_id: tc.id,
                name: tc.name,
                content: mcpRes.content?.[0]?.text ?? JSON.stringify(mcpRes.structuredContent ?? {}),
              },
        );
      }
    }

    if (step === maxSteps - 1 && !finalReply) {
      finalReply = stepResult.text || "Completed tool execution.";
    }
  }

  return {
    reply: finalReply || "Done.",
    provider: selectedProviderId,
    model: selectedModel,
    toolCalls: executedToolCalls,
    ...(executor.getUpdatedProject() ? { updatedProject: executor.getUpdatedProject() } : {}),
    ...(executor.getExports().length > 0 ? { exports: executor.getExports() } : {}),
  };
}
