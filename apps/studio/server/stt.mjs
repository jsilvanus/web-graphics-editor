const MIME_EXTENSIONS = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "mp4",
  "audio/m4a": "m4a",
  "audio/flac": "flac",
};

function filenameForMimeType(mimeType) {
  const base = String(mimeType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const ext = MIME_EXTENSIONS[base] || "webm";
  return `recording.${ext}`;
}

function createSttError(message, statusCode = 502) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export async function transcribeAudio({
  sttUrl,
  apiKey,
  audioBuffer,
  filename,
  mimeType,
  language = "fi",
  prompt,
  fetchImpl = globalThis.fetch,
}) {
  const baseUrl = typeof sttUrl === "string" ? sttUrl.trim().replace(/\/+$/, "") : "";
  if (!baseUrl) {
    throw createSttError("Speech-to-text service is not configured", 503);
  }
  if (!audioBuffer || audioBuffer.byteLength === 0) {
    throw createSttError("Audio payload is empty", 400);
  }

  const resolvedMimeType =
    typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "audio/webm";
  const resolvedFilename =
    typeof filename === "string" && filename.trim()
      ? filename.trim()
      : filenameForMimeType(resolvedMimeType);
  const resolvedLanguage =
    typeof language === "string" && language.trim() ? language.trim() : "fi";

  const formData = new FormData();
  formData.append("file", new Blob([audioBuffer], { type: resolvedMimeType }), resolvedFilename);
  formData.append("language", resolvedLanguage);
  if (typeof prompt === "string" && prompt.trim()) {
    formData.append("prompt", prompt.trim());
  }

  const headers = {};
  if (typeof apiKey === "string" && apiKey.trim()) {
    headers.authorization = `Bearer ${apiKey.trim()}`;
  }

  let response;
  try {
    response = await fetchImpl(`${baseUrl}/v1/audio/transcriptions`, {
      method: "POST",
      headers,
      body: formData,
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw createSttError(`Speech-to-text service unreachable: ${detail}`, 502);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const status =
      response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 403
        ? response.status
        : 502;
    throw createSttError(
      `Speech-to-text service failed (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`,
      status,
    );
  }

  const data = await response.json().catch(() => null);
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  const returnedLanguage =
    typeof data?.language === "string" && data.language.trim()
      ? data.language.trim()
      : resolvedLanguage;

  return {
    text,
    language: returnedLanguage,
  };
}
