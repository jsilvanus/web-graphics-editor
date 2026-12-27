import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { studioApi } from "./api";
import { Drawer } from "./CollaborationPanels";
import type {
  AiAdminConfigUpdate,
  AiChatMessage,
  AiClientConfig,
  AiExportArtifact,
  AiProviderId,
  AiToolCallRecord,
  DesignRecord,
} from "./types";

const PROVIDER_ORDER: AiProviderId[] = ["openai", "copilot", "claude", "local"];
const PSEUDONYM_RE = /\b(Contributor [A-F0-9]{4}|human-[a-f0-9]{12})\b/g;

function extractPseudonymKeys(text: string): string[] {
  const matches = text.match(PSEUDONYM_RE);
  return matches ? [...new Set(matches)] : [];
}

function AssistantMessageText({
  content,
  resolvedActors,
}: {
  content: string;
  resolvedActors: Record<string, { actorId: string; pseudonym: string; displayName: string }>;
}) {
  const parts = content.split(PSEUDONYM_RE);
  if (parts.length === 1) {
    return <p className="ai-message-text">{content}</p>;
  }
  return (
    <p className="ai-message-text">
      {parts.map((part, index) => {
        const resolved = resolvedActors[part];
        if (!resolved && !/^(Contributor [A-F0-9]{4}|human-[a-f0-9]{12})$/.test(part)) {
          return <span key={index}>{part}</span>;
        }
        const label = resolved?.displayName || "Authenticated contributor (hover to resolve)";
        return (
          <span
            className="actor-pseudonym-chip"
            data-resolved-name={resolved?.displayName || ""}
            key={index}
            tabIndex={0}
            title={`${resolved ? resolved.displayName : part} (${resolved?.actorId || part})`}
          >
            {part}
            {resolved?.displayName && (
              <span className="actor-pseudonym-tooltip" role="tooltip">
                {label}
              </span>
            )}
          </span>
        );
      })}
    </p>
  );
}

const QUICK_PROMPTS = [
  "Inspect the current document layers and layout",
  "List available parish templates",
  "Create an event list using the Monthly Newspaper template",
  "List available SiSSi infoscreens",
];

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider?: AiProviderId;
  model?: string;
  toolCalls?: AiToolCallRecord[];
  exports?: AiExportArtifact[];
  error?: boolean;
}

interface ProviderDraft {
  enabled: boolean;
  baseUrl: string;
  model: string;
  modelsText: string;
  protocol: "ollama" | "openai";
  apiKey: string;
  clearApiKey: boolean;
  hasApiKey: boolean;
  label: string;
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  for (const candidate of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return "";
}

export function AdminAiConfigModal({
  config,
  onSaved,
  onClose,
}: {
  config: AiClientConfig;
  onSaved: (next: AiClientConfig) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [defaultProvider, setDefaultProvider] = useState<AiProviderId>(config.defaultProvider);
  const [allowUserProviderToggle, setAllowUserProviderToggle] = useState(config.allowUserProviderToggle);
  const [drafts, setDrafts] = useState<Record<AiProviderId, ProviderDraft>>(() => {
    const initial = {} as Record<AiProviderId, ProviderDraft>;
    for (const id of PROVIDER_ORDER) {
      const p = config.providers[id];
      initial[id] = {
        enabled: p.enabled,
        baseUrl: p.baseUrl,
        model: p.model,
        modelsText: p.models.join(", "),
        protocol: p.protocol === "openai" ? "openai" : "ollama",
        apiKey: "",
        clearApiKey: false,
        hasApiKey: p.hasApiKey,
        label: p.label,
      };
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open && typeof dialog.showModal === "function") {
      dialog.showModal();
    }
    const handleClose = () => onClose();
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("close", handleClose);
      if (dialog.open) dialog.close();
    };
  }, [onClose]);

  const updateProvider = (id: AiProviderId, patch: Partial<ProviderDraft>) => {
    setDrafts(current => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const payload: AiAdminConfigUpdate = {
        defaultProvider,
        allowUserProviderToggle,
        providers: {},
      };
      for (const id of PROVIDER_ORDER) {
        const d = drafts[id];
        const models = d.modelsText
          .split(",")
          .map(item => item.trim())
          .filter(Boolean);
        payload.providers![id] = {
          enabled: d.enabled,
          baseUrl: d.baseUrl.trim(),
          model: d.model.trim(),
          models: models.length > 0 ? models : d.model.trim() ? [d.model.trim()] : [],
          ...(id === "local" ? { protocol: d.protocol } : {}),
          ...(d.apiKey.trim() ? { apiKey: d.apiKey.trim() } : {}),
          ...(d.clearApiKey ? { clearApiKey: true } : {}),
        };
      }
      const saved = await studioApi.updateAdminAiConfig(payload);
      onSaved(saved);
      setStatus("AI provider configuration saved.");
      dialogRef.current?.close();
    } catch (cause) {
      setError(errorMessage(cause, "Could not save AI configuration."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      aria-labelledby={titleId}
      className="studio-native-dialog ai-config-dialog"
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, unknown>)}
    >
      <header className="ai-dialog-header">
        <h1 id={titleId}>Admin AI provider configuration</h1>
        <button
          aria-label="Close AI settings"
          className="icon-button"
          onClick={() => dialogRef.current?.close()}
          type="button"
        >
          ×
        </button>
      </header>
      <p className="muted">
        Configure which AI providers and models are available in Studio. API keys are stored server-side and
        are never returned to browsers.
      </p>

      <form className="ai-config-form" onSubmit={handleSubmit}>
        <div className="ai-config-global">
          <div className="field">
            <label htmlFor="ai-default-provider">Default provider</label>
            <select
              id="ai-default-provider"
              name="defaultProvider"
              value={defaultProvider}
              onChange={event => setDefaultProvider(event.target.value as AiProviderId)}
            >
              {PROVIDER_ORDER.map(id => (
                <option key={id} value={id}>
                  {drafts[id].label}
                </option>
              ))}
            </select>
          </div>
          <label className="check-field" htmlFor="ai-allow-user-toggle">
            <input
              checked={allowUserProviderToggle}
              id="ai-allow-user-toggle"
              name="allowUserProviderToggle"
              onChange={event => setAllowUserProviderToggle(event.target.checked)}
              type="checkbox"
            />
            <span>Allow users to switch between enabled providers and models</span>
          </label>
        </div>

        <div className="ai-provider-cards">
          {PROVIDER_ORDER.map(id => {
            const draft = drafts[id];
            return (
              <fieldset className="ai-provider-card" key={id}>
                <legend>{draft.label}</legend>
                <label className="check-field" htmlFor={`ai-enabled-${id}`}>
                  <input
                    checked={draft.enabled}
                    id={`ai-enabled-${id}`}
                    name={`${id}.enabled`}
                    onChange={event => updateProvider(id, { enabled: event.target.checked })}
                    type="checkbox"
                  />
                  <span>Enable {draft.label}</span>
                </label>

                <div className="field">
                  <label htmlFor={`ai-url-${id}`}>Endpoint Base URL</label>
                  <input
                    autoCapitalize="none"
                    autoCorrect="off"
                    id={`ai-url-${id}`}
                    name={`${id}.baseUrl`}
                    onChange={event => updateProvider(id, { baseUrl: event.target.value })}
                    spellCheck={false}
                    type="url"
                    value={draft.baseUrl}
                  />
                </div>

                {id === "local" && (
                  <div className="field">
                    <label htmlFor={`ai-protocol-${id}`}>Local server API protocol</label>
                    <select
                      id={`ai-protocol-${id}`}
                      name="local.protocol"
                      value={draft.protocol}
                      onChange={event =>
                        updateProvider(id, { protocol: event.target.value as "ollama" | "openai" })
                      }
                    >
                      <option value="ollama">Ollama (/api/chat)</option>
                      <option value="openai">OpenAI-compatible (/v1/chat/completions)</option>
                    </select>
                  </div>
                )}

                <div className="ai-provider-row">
                  <div className="field">
                    <label htmlFor={`ai-model-${id}`}>Default model</label>
                    <input
                      autoCapitalize="none"
                      autoCorrect="off"
                      id={`ai-model-${id}`}
                      name={`${id}.model`}
                      onChange={event => updateProvider(id, { model: event.target.value })}
                      spellCheck={false}
                      type="text"
                      value={draft.model}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`ai-models-${id}`}>Selectable models (comma-separated)</label>
                    <input
                      autoCapitalize="none"
                      autoCorrect="off"
                      id={`ai-models-${id}`}
                      name={`${id}.models`}
                      onChange={event => updateProvider(id, { modelsText: event.target.value })}
                      spellCheck={false}
                      type="text"
                      value={draft.modelsText}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor={`ai-key-${id}`}>
                    API Key {draft.hasApiKey ? "(configured)" : "(optional for local)"}
                  </label>
                  <input
                    autoComplete="new-password"
                    id={`ai-key-${id}`}
                    name={`${id}.apiKey`}
                    onChange={event => updateProvider(id, { apiKey: event.target.value, clearApiKey: false })}
                    placeholder={
                      draft.hasApiKey ? "•••••••• (leave blank to keep saved key)" : "Enter API key…"
                    }
                    type="password"
                    value={draft.apiKey}
                  />
                </div>

                {draft.hasApiKey && (
                  <label className="check-field" htmlFor={`ai-clear-key-${id}`}>
                    <input
                      checked={draft.clearApiKey}
                      id={`ai-clear-key-${id}`}
                      name={`${id}.clearApiKey`}
                      onChange={event =>
                        updateProvider(id, { clearApiKey: event.target.checked, apiKey: "" })
                      }
                      type="checkbox"
                    />
                    <span>Clear saved API key</span>
                  </label>
                )}
              </fieldset>
            );
          })}
        </div>

        {status && (
          <p className="workflow-status" role="status">
            {status}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <footer className="ai-dialog-footer">
          <button disabled={saving} onClick={() => dialogRef.current?.close()} type="button">
            Cancel
          </button>
          <button className="primary" disabled={saving} type="submit">
            {saving ? "Saving…" : "Save AI configuration"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function AiChatPanel({
  projectId,
  projectName,
  canEdit,
  onProjectUpdated,
  onClose,
}: {
  projectId: string;
  projectName?: string;
  canEdit: boolean;
  onProjectUpdated: (project: DesignRecord) => void;
  onClose: () => void;
}) {
  const inputId = useId();
  const [aiConfig, setAiConfig] = useState<AiClientConfig>();
  const [configLoading, setConfigLoading] = useState(true);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>("openai");
  const [selectedModel, setSelectedModel] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [resolvedActors, setResolvedActors] = useState<
    Record<string, { actorId: string; pseudonym: string; displayName: string }>
  >({});
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState("");
  const [showAdminModal, setShowAdminModal] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);

  const syncSelectionFromConfig = useCallback((cfg: AiClientConfig) => {
    const enabledIds = PROVIDER_ORDER.filter(id => cfg.providers[id]?.enabled);
    const nextProvider = cfg.providers[cfg.defaultProvider]?.enabled
      ? cfg.defaultProvider
      : (enabledIds[0] ?? cfg.defaultProvider);
    setSelectedProvider(nextProvider);
    setSelectedModel(cfg.providers[nextProvider]?.model ?? "");
  }, []);

  useEffect(() => {
    setConfigLoading(true);
    studioApi
      .aiConfig()
      .then(cfg => {
        setAiConfig(cfg);
        syncSelectionFromConfig(cfg);
      })
      .catch(cause => setError(errorMessage(cause, "Could not load AI configuration.")))
      .finally(() => setConfigLoading(false));
  }, [syncSelectionFromConfig]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, busy]);

  useEffect(() => {
    const keys = new Set<string>();
    for (const turn of turns) {
      if (turn.role !== "assistant") continue;
      for (const key of extractPseudonymKeys(turn.content)) {
        if (!resolvedActors[key]) keys.add(key);
      }
    }
    if (keys.size === 0) return;
    let cancelled = false;
    studioApi
      .resolveActors([...keys])
      .then(map => {
        if (!cancelled && map && Object.keys(map).length > 0) {
          setResolvedActors(prev => ({ ...prev, ...map }));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [turns, resolvedActors]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
    };
  }, []);

  const sttEnabled = Boolean(aiConfig?.sttEnabled);
  const micSupported =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined";

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setRecording(false);
  }, []);

  const startRecording = useCallback(async () => {
    if (!sttEnabled || busy || transcribing || recording) return;
    if (!micSupported) {
      setError("Microphone recording is not supported in this browser.");
      return;
    }
    setError("");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setError("Microphone permission was denied. Allow microphone access to dictate.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setError("No microphone was found on this device.");
      } else {
        setError(errorMessage(cause, "Could not access microphone."));
      }
      return;
    }

    mediaStreamRef.current = stream;
    audioChunksRef.current = [];

    try {
      const preferredMimeType = pickAudioMimeType();
      const recorder = preferredMimeType
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = event => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        if (!mountedRef.current) return;

        const mimeType = recorder.mimeType || preferredMimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        audioChunksRef.current = [];
        if (blob.size === 0) {
          setError("No audio was recorded.");
          return;
        }

        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const result = await studioApi.transcribeAudio({
            audioBase64,
            mimeType,
            language: aiConfig?.sttLanguage || "fi",
          });
          if (!mountedRef.current) return;
          const transcribed = result.text.trim();
          if (transcribed) {
            setPrompt(current => {
              const trimmed = current.trimEnd();
              return trimmed ? `${trimmed} ${transcribed}` : transcribed;
            });
          } else {
            setError("No speech was detected in the recording.");
          }
        } catch (cause) {
          if (mountedRef.current) {
            setError(errorMessage(cause, "Speech-to-text transcription failed."));
          }
        } finally {
          if (mountedRef.current) {
            setTranscribing(false);
          }
        }
      };

      recorder.start();
      setRecording(true);
    } catch (cause) {
      stream.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setError(errorMessage(cause, "Could not start audio recording."));
    }
  }, [aiConfig?.sttLanguage, busy, micSupported, recording, sttEnabled, transcribing]);

  const enabledProviders = useMemo(
    () => (aiConfig ? PROVIDER_ORDER.map(id => aiConfig.providers[id]).filter(p => p?.enabled) : []),
    [aiConfig],
  );

  const activeProviderConfig = aiConfig?.providers[selectedProvider];
  const availableModels = useMemo(() => {
    if (!activeProviderConfig) return [];
    const list = new Set(activeProviderConfig.models);
    if (activeProviderConfig.model) list.add(activeProviderConfig.model);
    return Array.from(list);
  }, [activeProviderConfig]);

  const handleProviderChange = (nextId: AiProviderId) => {
    setSelectedProvider(nextId);
    const nextProvider = aiConfig?.providers[nextId];
    setSelectedModel(nextProvider?.model ?? "");
  };

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? prompt).trim();
    if (!content || busy) return;
    setError("");
    const userTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      role: "user",
      content,
    };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    if (!textOverride) setPrompt("");
    setBusy(true);

    const apiMessages: AiChatMessage[] = nextTurns
      .filter(turn => !turn.error)
      .map(turn => ({ role: turn.role, content: turn.content }));

    try {
      const response = await studioApi.aiChat({
        projectId,
        messages: apiMessages,
        ...(aiConfig?.allowUserProviderToggle
          ? { provider: selectedProvider, model: selectedModel || undefined }
          : {}),
      });
      setTurns(current => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: response.reply,
          provider: response.provider,
          model: response.model,
          toolCalls: response.toolCalls,
          exports: response.exports,
        },
      ]);
      if (response.updatedProject) {
        onProjectUpdated(response.updatedProject);
      }
    } catch (cause) {
      const msg = errorMessage(cause, "AI request failed.");
      setError(msg);
      setTurns(current => [
        ...current,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: msg,
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage();
    }
  };

  return (
    <Drawer onClose={onClose} title="AI Assistant">
      <div className="ai-panel">
        <div className="ai-panel-bar">
          {configLoading ? (
            <span className="muted">Loading AI providers…</span>
          ) : enabledProviders.length === 0 ? (
            <div className="ai-unconfigured">
              <span className="muted">No AI provider enabled yet.</span>
              {aiConfig?.canConfigureAi && (
                <button className="primary" onClick={() => setShowAdminModal(true)} type="button">
                  Configure AI
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="ai-provider-controls">
                {aiConfig?.allowUserProviderToggle ? (
                  <>
                    <label className="sr-only" htmlFor="ai-active-provider">
                      AI provider
                    </label>
                    <select
                      aria-label="AI provider"
                      disabled={busy}
                      id="ai-active-provider"
                      onChange={event => handleProviderChange(event.target.value as AiProviderId)}
                      value={selectedProvider}
                    >
                      {enabledProviders.map(provider => (
                        <option key={provider.id} value={provider.id}>
                          {provider.label}
                        </option>
                      ))}
                    </select>
                    <label className="sr-only" htmlFor="ai-active-model">
                      AI model
                    </label>
                    <select
                      aria-label="AI model"
                      disabled={busy}
                      id="ai-active-model"
                      onChange={event => setSelectedModel(event.target.value)}
                      value={selectedModel}
                    >
                      {availableModels.map(model => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <span className="badge">
                    {activeProviderConfig?.label || selectedProvider} ·{" "}
                    {selectedModel || activeProviderConfig?.model}
                  </span>
                )}
              </div>
              {aiConfig?.canConfigureAi && (
                <button
                  className="ai-settings-button"
                  onClick={() => setShowAdminModal(true)}
                  title="Admin AI provider settings"
                  type="button"
                >
                  Settings
                </button>
              )}
            </>
          )}
        </div>

        <div className="ai-context-note">
          <span>
            Active design: <strong>{projectName || projectId}</strong>
          </span>
          {!canEdit && <span className="badge muted-badge">Read-only</span>}
        </div>

        <div aria-live="polite" className="ai-messages" role="log">
          {turns.length === 0 ? (
            <div className="ai-empty">
              <p>
                Ask the assistant to inspect layers, create an event list from a template, update layouts, or
                export and publish to SiSSi, PiGateway, or SiPSi.
              </p>
              <p className="ai-privacy-hint">
                Personal info layers are automatically redacted before being sent to AI models.
              </p>
              <div className="ai-quick-prompts">
                {QUICK_PROMPTS.map(item => (
                  <button
                    className="ai-prompt-chip"
                    disabled={busy || enabledProviders.length === 0}
                    key={item}
                    onClick={() => void sendMessage(item)}
                    type="button"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map(turn => (
              <article
                className={`ai-message ai-message-${turn.role} ${turn.error ? "ai-message-error" : ""}`}
                key={turn.id}
              >
                <header className="ai-message-meta">
                  <strong>{turn.role === "user" ? "You" : "AI Assistant"}</strong>
                  {turn.provider && (
                    <span className="muted">
                      {turn.provider} · {turn.model}
                    </span>
                  )}
                </header>
                {turn.role === "assistant" ? (
                  <AssistantMessageText content={turn.content} resolvedActors={resolvedActors} />
                ) : (
                  <p className="ai-message-text">{turn.content}</p>
                )}
                {turn.toolCalls && turn.toolCalls.length > 0 && (
                  <details className="ai-tool-calls">
                    <summary>MCP tools used ({turn.toolCalls.length})</summary>
                    <ul>
                      {turn.toolCalls.map(call => (
                        <li className={call.isError ? "ai-tool-error" : "ai-tool-ok"} key={call.id}>
                          <div className="ai-tool-head">
                            <code>{call.name}</code>
                            <span className={`badge ${call.isError ? "ai-badge-error" : ""}`}>
                              {call.isError ? "error" : "ok"}
                            </span>
                          </div>
                          {Object.keys(call.arguments || {}).length > 0 && (
                            <pre className="ai-tool-json">{JSON.stringify(call.arguments, null, 2)}</pre>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {turn.exports && turn.exports.length > 0 && (
                  <div className="ai-exports">
                    {turn.exports.map((artifact, idx) => (
                      <div className="ai-export-item" key={`${artifact.kind}-${idx}`}>
                        <span>{artifact.summary}</span>
                        {artifact.dataUrl && artifact.filename && (
                          <button
                            onClick={() => downloadDataUrl(artifact.dataUrl!, artifact.filename!)}
                            type="button"
                          >
                            Download {artifact.kind.toUpperCase()}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))
          )}
          {busy && (
            <div className="ai-thinking" role="status">
              Running assistant and MCP tools…
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {error && (
          <p className="error ai-error-inline" role="alert">
            {error}
          </p>
        )}

        <form className="ai-composer" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor={inputId}>
            Message AI Assistant
          </label>
          <textarea
            disabled={busy || enabledProviders.length === 0}
            enterKeyHint="send"
            id={inputId}
            name="prompt"
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask AI to edit layers, build an event list from a template, or publish to SiSSi…"
            rows={3}
            value={prompt}
          />
          <div className="ai-composer-actions">
            {sttEnabled ? (
              <button
                aria-pressed={recording}
                className={`ai-mic-button ${recording ? "is-recording" : ""}`}
                disabled={
                  busy || transcribing || (!recording && (enabledProviders.length === 0 || !micSupported))
                }
                onClick={recording ? stopRecording : () => void startRecording()}
                title={
                  !micSupported
                    ? "Microphone recording is not supported in this browser"
                    : recording
                      ? "Stop listening and transcribe"
                      : `Dictate message (${aiConfig?.sttLanguage || "fi"})`
                }
                type="button"
              >
                {recording ? "Listening… (Click to stop)" : transcribing ? "Transcribing…" : "Dictate"}
              </button>
            ) : (
              !configLoading && (
                <button
                  className="ai-mic-button"
                  disabled
                  title="Voice dictation is unavailable (speech-to-text service is not configured)"
                  type="button"
                >
                  Dictate
                </button>
              )
            )}
            {turns.length > 0 && (
              <button disabled={busy || recording || transcribing} onClick={() => setTurns([])} type="button">
                Clear
              </button>
            )}
            <button
              className="primary"
              disabled={busy || recording || transcribing || !prompt.trim() || enabledProviders.length === 0}
              type="submit"
            >
              {busy ? "Working…" : "Send"}
            </button>
          </div>
        </form>
      </div>

      {showAdminModal && aiConfig && (
        <AdminAiConfigModal
          config={aiConfig}
          onClose={() => setShowAdminModal(false)}
          onSaved={next => {
            setAiConfig(next);
            syncSelectionFromConfig(next);
          }}
        />
      )}
    </Drawer>
  );
}
