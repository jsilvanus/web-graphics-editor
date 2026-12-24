import { useEffect, useState } from "react";
import {
  isMediaLibraryAsset,
  requestPngExport,
  requestVideoExport,
  type GraphicsDocument,
  type MediaLibrary,
} from "@jsilvanus/graphics-editor";
import { FieldsPanel } from "./FieldsPanel";

/** Where the render service runs for this demo. Empty means export is off. */
const RENDER_URL: string = import.meta.env.VITE_RENDER_URL ?? "";

/** Sends the document to the render service and shows the PNG with a download link. */
export function ExportPng({
  document,
  values,
  onValuesChange,
  mediaLibrary,
  mediaLibraryAvailable,
}: {
  document: GraphicsDocument;
  values: Record<string, string>;
  onValuesChange: (values: Record<string, string>) => void;
  mediaLibrary: MediaLibrary;
  mediaLibraryAvailable: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const hasLibraryImages = (document.layers ?? []).some(layer => {
    if (layer.type !== "image") return false;
    return (document.assets ?? []).some(
      asset => isMediaLibraryAsset(asset) && (asset.id === layer.assetId || asset.url === layer.src),
    );
  });
  const libraryExportBlocked = hasLibraryImages && !mediaLibraryAvailable;

  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  useEffect(
    () => () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    },
    [videoUrl],
  );

  const exportPng = async () => {
    if (!RENDER_URL) {
      setError("Set VITE_RENDER_URL to the render service to export.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const blob = await requestPngExport(RENDER_URL, { document, values }, { mediaLibrary });
      setUrl(URL.createObjectURL(blob));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  const exportVideo = async () => {
    if (!RENDER_URL) {
      setError("Set VITE_RENDER_URL to the render service to export.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const blob = await requestVideoExport(
        RENDER_URL,
        { document, values, fps: 25, seconds: 10 },
        { mediaLibrary },
      );
      setVideoUrl(URL.createObjectURL(blob));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Video export failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="export-png" aria-label="PNG export">
      <FieldsPanel document={document} values={values} onChange={onValuesChange} />
      <button type="button" onClick={exportPng} disabled={busy || libraryExportBlocked}>
        {busy ? "Rendering…" : "Export PNG"}
      </button>
      <button type="button" onClick={exportVideo} disabled={busy || libraryExportBlocked}>
        {busy ? "Rendering…" : "Export video"}
      </button>
      {libraryExportBlocked ? (
        <p role="alert">Reconnect the media library before exporting this image.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {url ? (
        <p>
          <img src={url} alt="Exported PNG" style={{ maxWidth: "100%" }} />
          <br />
          <a href={url} download="graphic.png">
            Download PNG
          </a>
        </p>
      ) : null}
      {videoUrl ? (
        <p>
          <video src={videoUrl} controls style={{ maxWidth: "100%" }} aria-label="Exported video" />
          <br />
          <a href={videoUrl} download="graphic.mp4">
            Download MP4
          </a>
        </p>
      ) : null}
    </section>
  );
}
