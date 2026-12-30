import { useEffect, useState, type CSSProperties, type FC } from "react";
import type { MediaLibrary, MediaLibraryAsset } from "../../media-library";

export interface MediaLibraryPreviewImageProps {
  asset: MediaLibraryAsset;
  fetchPreviewUrl?: MediaLibrary["fetchPreviewUrl"];
  alt: string;
  loading?: "lazy" | "eager";
  style?: CSSProperties;
}

/**
 * Renders a media-library thumbnail. Uses `fetchPreviewUrl` when provided so
 * authenticated preview endpoints (with Bearer tokens and cross-origin base
 * URLs) load cleanly, and falls back to `asset.previewUrl` otherwise.
 */
export const MediaLibraryPreviewImage: FC<MediaLibraryPreviewImageProps> = ({
  asset,
  fetchPreviewUrl,
  alt,
  loading,
  style,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(() =>
    fetchPreviewUrl ? undefined : asset.previewUrl,
  );

  useEffect(() => {
    if (!asset.previewUrl) {
      setResolvedUrl(undefined);
      return;
    }
    if (!fetchPreviewUrl) {
      setResolvedUrl(asset.previewUrl);
      return;
    }
    let active = true;
    let objectUrl: string | undefined;
    void fetchPreviewUrl(asset)
      .then(url => {
        if (!active) {
          if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setResolvedUrl(url ?? asset.previewUrl);
      })
      .catch(() => {
        if (active) setResolvedUrl(asset.previewUrl);
      });
    return () => {
      active = false;
      if (objectUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [asset, fetchPreviewUrl]);

  if (!resolvedUrl) return null;
  return <img src={resolvedUrl} alt={alt} loading={loading} style={style} />;
};
