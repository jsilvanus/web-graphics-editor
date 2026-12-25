import * as ort from "onnxruntime-node";
import { PNG } from "pngjs";

const MODEL_SIZE = 320;
const MEAN = [0.485, 0.456, 0.406];
const STANDARD_DEVIATION = [0.229, 0.224, 0.225];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

export class CutoutConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "CutoutConfigurationError";
    this.status = 503;
  }
}

function interpolate(value, from, to) {
  return from + (to - from) * value;
}

export function validatePngHeader(pngBytes, maxPixels) {
  if (
    pngBytes?.length < 24 ||
    !pngBytes.subarray(0, 4).equals(PNG_SIGNATURE) ||
    pngBytes.subarray(12, 16).toString("ascii") !== "IHDR"
  ) {
    const error = new TypeError("cutout body must be a valid PNG image");
    error.status = 400;
    throw error;
  }
  const width = pngBytes.readUInt32BE(16);
  const height = pngBytes.readUInt32BE(20);
  if (!width || !height || width * height > maxPixels) {
    const error = new Error(`cutout PNG exceeds the ${maxPixels}-pixel limit`);
    error.status = 413;
    throw error;
  }
  return { width, height };
}

function samplePixel(data, width, height, x, y, channel) {
  x = Math.max(0, Math.min(width - 1, x));
  y = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.min(width - 1, Math.max(0, Math.floor(x)));
  const y0 = Math.min(height - 1, Math.max(0, Math.floor(y)));
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = interpolate(fx, data[(y0 * width + x0) * 4 + channel], data[(y0 * width + x1) * 4 + channel]);
  const bottom = interpolate(
    fx,
    data[(y1 * width + x0) * 4 + channel],
    data[(y1 * width + x1) * 4 + channel],
  );
  return interpolate(fy, top, bottom);
}

export function preprocessPng(pngBytes, maxPixels = 16_777_216) {
  if (!pngBytes?.subarray(0, 4).equals(PNG_SIGNATURE)) {
    const error = new TypeError("cutout body must be a PNG image");
    error.status = 400;
    throw error;
  }
  validatePngHeader(pngBytes, maxPixels);
  let image;
  try {
    image = PNG.sync.read(pngBytes);
  } catch {
    const error = new TypeError("cutout body must be a valid PNG image");
    error.status = 400;
    throw error;
  }
  const tensor = new Float32Array(3 * MODEL_SIZE * MODEL_SIZE);
  for (let y = 0; y < MODEL_SIZE; y++) {
    const sourceY = ((y + 0.5) * image.height) / MODEL_SIZE - 0.5;
    for (let x = 0; x < MODEL_SIZE; x++) {
      const sourceX = ((x + 0.5) * image.width) / MODEL_SIZE - 0.5;
      const alpha = samplePixel(image.data, image.width, image.height, sourceX, sourceY, 3) / 255;
      for (let channel = 0; channel < 3; channel++) {
        const raw = samplePixel(image.data, image.width, image.height, sourceX, sourceY, channel);
        const composited = raw * alpha + 255 * (1 - alpha);
        const index = channel * MODEL_SIZE * MODEL_SIZE + y * MODEL_SIZE + x;
        tensor[index] = (composited / 255 - MEAN[channel]) / STANDARD_DEVIATION[channel];
      }
    }
  }
  return { image, tensor };
}

function normalizedMask(mask) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of mask) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min;
  if (!Number.isFinite(range) || range <= 0) return mask.map(value => Math.max(0, Math.min(1, value)));
  return mask.map(value => (value - min) / range);
}

function maskAt(mask, x, y) {
  const sourceX = ((x + 0.5) * MODEL_SIZE) / mask.width - 0.5;
  const sourceY = ((y + 0.5) * MODEL_SIZE) / mask.height - 0.5;
  const x0 = Math.min(MODEL_SIZE - 1, Math.max(0, Math.floor(sourceX)));
  const y0 = Math.min(MODEL_SIZE - 1, Math.max(0, Math.floor(sourceY)));
  const x1 = Math.min(MODEL_SIZE - 1, x0 + 1);
  const y1 = Math.min(MODEL_SIZE - 1, y0 + 1);
  const fx = sourceX - x0;
  const fy = sourceY - y0;
  const top = interpolate(fx, mask.values[y0 * MODEL_SIZE + x0], mask.values[y0 * MODEL_SIZE + x1]);
  const bottom = interpolate(fx, mask.values[y1 * MODEL_SIZE + x0], mask.values[y1 * MODEL_SIZE + x1]);
  return interpolate(fy, top, bottom);
}

export function applyMask(image, maskValues) {
  const values = normalizedMask(maskValues);
  const output = new PNG({ width: image.width, height: image.height });
  const mask = { values, width: image.width, height: image.height };
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const offset = (y * image.width + x) * 4;
      output.data[offset] = image.data[offset];
      output.data[offset + 1] = image.data[offset + 1];
      output.data[offset + 2] = image.data[offset + 2];
      output.data[offset + 3] = Math.round(
        Math.max(0, Math.min(1, maskAt(mask, x, y))) * image.data[offset + 3],
      );
    }
  }
  return PNG.sync.write(output);
}

export function createCutoutProcessor({
  modelPath,
  session,
  maxPixels = 16_777_216,
  sessionFactory = path => ort.InferenceSession.create(path),
} = {}) {
  let sessionPromise;
  const getSession = () => {
    if (session) return Promise.resolve(session);
    if (!modelPath)
      throw new CutoutConfigurationError(
        "CUTOUT_MODEL_PATH is not configured; set it to the local u2netp.onnx file",
      );
    sessionPromise ??= Promise.resolve()
      .then(() => sessionFactory(modelPath))
      .catch(error => {
        sessionPromise = undefined;
        throw new CutoutConfigurationError(`could not load cutout model: ${error.message}`);
      });
    return sessionPromise;
  };

  return async pngBytes => {
    const currentSession = await getSession();
    const { image, tensor } = preprocessPng(pngBytes, maxPixels);
    const inputName = currentSession.inputNames?.[0] ?? "input.1";
    const feeds = {
      [inputName]: new ort.Tensor("float32", tensor, [1, 3, MODEL_SIZE, MODEL_SIZE]),
    };
    const result = await currentSession.run(feeds);
    const outputName = currentSession.outputNames?.[0] ?? Object.keys(result)[0];
    const output = result[outputName];
    if (!output?.data || output.data.length !== MODEL_SIZE * MODEL_SIZE) {
      throw new CutoutConfigurationError("cutout model returned an unexpected mask shape");
    }
    return applyMask(image, output.data);
  };
}
