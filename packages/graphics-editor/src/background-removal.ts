export type BackgroundRemovalFetch = typeof fetch;
const MAX_CUTOUT_BYTES = 4_500_000;

function serviceUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/cutout`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}

async function pngBlob(source: string, fetchImage: BackgroundRemovalFetch): Promise<Blob> {
  const response = await fetchImage(source);
  if (!response.ok) throw new Error(`Could not read the selected image (${response.status}).`);
  const blob = await response.blob();
  if (blob.type === "image/png") return blob;
  if (typeof document === "undefined" || typeof URL === "undefined")
    throw new Error("This image format cannot be converted without a browser.");
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not prepare the image for background removal.");
    context.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        result => (result ? resolve(result) : reject(new Error("PNG conversion failed."))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fitPngBytes(blob: Blob, maxBytes: number): Promise<Blob> {
  if (blob.size <= maxBytes) return blob;
  if (typeof document === "undefined" || typeof URL === "undefined")
    throw new Error("The cutout PNG is too large for export and cannot be resized without a browser.");
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await image.decode();
    let width = image.naturalWidth;
    let height = image.naturalHeight;
    let result = blob;
    do {
      const scale = Math.min(0.9, Math.sqrt(maxBytes / result.size) * 0.95);
      width = Math.max(1, Math.floor(width * scale));
      height = Math.max(1, Math.floor(height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The browser could not resize the cutout for export.");
      context.drawImage(image, 0, 0, width, height);
      result = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          resized => (resized ? resolve(resized) : reject(new Error("Cutout resize failed."))),
          "image/png",
        ),
      );
    } while (result.size > maxBytes && (width > 1 || height > 1));
    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Sends an image to the configured render host and returns the transparent PNG as a data URL.
 * The host endpoint is the only network destination; no model is loaded by the editor.
 */
export async function removeImageBackground(
  baseUrl: string,
  source: string,
  fetchImage: BackgroundRemovalFetch = fetch,
  maxBytes = MAX_CUTOUT_BYTES,
): Promise<string> {
  if (!baseUrl) throw new Error("Set the render service URL to remove an image background.");
  const image = await pngBlob(source, fetchImage);
  const response = await fetchImage(serviceUrl(baseUrl), {
    method: "POST",
    headers: { "content-type": "image/png" },
    body: image,
  });
  if (!response.ok) {
    let message = "The render service could not remove the background.";
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the service-level message when the error body is not JSON.
    }
    throw new Error(message);
  }
  return blobToDataUrl(await fitPngBytes(await response.blob(), maxBytes));
}
