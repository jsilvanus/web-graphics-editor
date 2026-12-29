import type {
  Graphics3DCamera,
  Graphics3DLight,
  Graphics3DMaterial,
  Graphics3DMesh,
  Graphics3DWorld,
  GraphicsAsset,
} from "./types";
import type { WorldHistory } from "./history/worldOperations";
import { assetBytes, canonicalJson, createWegraZip, readWegraZip, type WegraZipEntry } from "./wegra";

export const WEGRA3D_FORMAT = "wegra3d" as const;
export const WEGRA3D_VERSION = "0.1" as const;

export interface Wegra3DProject {
  world: Graphics3DWorld;
  assets?: GraphicsAsset[];
  history?: WorldHistory;
  provenance?: unknown;
}

export interface Wegra3DManifest {
  format: typeof WEGRA3D_FORMAT;
  version: typeof WEGRA3D_VERSION;
  worldId: string;
  world: "world.json";
  resources: {
    objects: "objects/";
    materials: "materials/";
    cameras: "cameras/";
    lights: "lights/";
    assets: "assets/";
  };
  history: { present: boolean; path: "history/operations.jsonl" };
  provenance: { present: boolean; path: "provenance/provenance.json" };
  c2pa: { present: false };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function createWegra3DFiles(project: Wegra3DProject, prefix = ""): Promise<WegraZipEntry[]> {
  const normalizedPrefix = prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix;
  const files: WegraZipEntry[] = [];
  const world = project.world;
  const materialIds = world.materials?.filter(material => material.id).map(material => material.id!) ?? [];
  const manifest: Wegra3DManifest = {
    format: WEGRA3D_FORMAT,
    version: WEGRA3D_VERSION,
    worldId: world.id,
    world: "world.json",
    resources: {
      objects: "objects/",
      materials: "materials/",
      cameras: "cameras/",
      lights: "lights/",
      assets: "assets/",
    },
    history: { present: Boolean(project.history), path: "history/operations.jsonl" },
    provenance: {
      present: project.provenance !== undefined || world.provenance !== undefined,
      path: "provenance/provenance.json",
    },
    c2pa: { present: false },
  };
  const index = {
    id: world.id,
    name: world.name,
    version: 1,
    coordinateSystem: { up: "Y", handedness: "right", units: "meters" },
    objects: world.meshes.map(mesh => mesh.id),
    materials: materialIds,
    cameras: world.cameras.map(camera => camera.id),
    lights: (world.lights ?? []).map(light => light.id),
    timeline: world.timeline,
    provenance: world.provenance,
  };
  files.push(
    jsonEntry(`${normalizedPrefix}manifest.json`, manifest),
    jsonEntry(`${normalizedPrefix}world.json`, index),
  );
  for (const mesh of world.meshes)
    files.push(jsonEntry(`${normalizedPrefix}objects/${resourceId(mesh.id)}.json`, mesh));
  for (const material of world.materials ?? [])
    if (material.id)
      files.push(jsonEntry(`${normalizedPrefix}materials/${resourceId(material.id)}.json`, material));
  for (const camera of world.cameras)
    files.push(jsonEntry(`${normalizedPrefix}cameras/${resourceId(camera.id)}.json`, camera));
  for (const light of world.lights ?? [])
    files.push(jsonEntry(`${normalizedPrefix}lights/${resourceId(light.id)}.json`, light));

  const assetIndex: Array<Omit<GraphicsAsset, "url"> & { url: string; embedded: boolean }> = [];
  for (const asset of project.assets ?? []) {
    try {
      const path = `${normalizedPrefix}assets/payloads/${resourceId(asset.id)}`;
      files.push({ name: path, data: await assetBytes(asset) });
      assetIndex.push({ ...asset, url: path.slice(normalizedPrefix.length), embedded: true });
    } catch {
      assetIndex.push({ ...asset, embedded: false });
    }
  }
  files.push(jsonEntry(`${normalizedPrefix}assets/index.json`, assetIndex));
  if (project.history)
    files.push({
      name: `${normalizedPrefix}history/operations.jsonl`,
      data: encoder.encode(project.history.entries.map(entry => canonicalJson(entry)).join("\n")),
    });
  if (project.provenance !== undefined || world.provenance !== undefined)
    files.push(
      jsonEntry(`${normalizedPrefix}provenance/provenance.json`, project.provenance ?? world.provenance),
    );
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

export async function serializeWegra3D(project: Wegra3DProject): Promise<Uint8Array> {
  return createWegraZip(await createWegra3DFiles(project));
}

export function deserializeWegra3DFiles(allFiles: Record<string, Uint8Array>, prefix = ""): Wegra3DProject {
  const normalizedPrefix = prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix;
  const manifest = parseJson<Wegra3DManifest>(
    fileOrThrow(allFiles, `${normalizedPrefix}manifest.json`, "manifest.json"),
  );
  if (manifest.format !== WEGRA3D_FORMAT || manifest.version !== WEGRA3D_VERSION)
    throw new Error(`Unsupported WEGRA3D version ${String(manifest.version)}`);
  const index = parseJson<{
    id: string;
    name?: string;
    objects: string[];
    materials: string[];
    cameras: string[];
    lights: string[];
    timeline?: Graphics3DWorld["timeline"];
    provenance?: Graphics3DWorld["provenance"];
  }>(fileOrThrow(allFiles, `${normalizedPrefix}world.json`, "world.json"));
  const meshes = index.objects.map(id =>
    parseJson<Graphics3DMesh>(
      fileOrThrow(allFiles, `${normalizedPrefix}objects/${resourceId(id)}.json`, `object ${id}`),
    ),
  );
  const materials = index.materials.map(id =>
    parseJson<Graphics3DMaterial>(
      fileOrThrow(allFiles, `${normalizedPrefix}materials/${resourceId(id)}.json`, `material ${id}`),
    ),
  );
  const cameras = index.cameras.map(id =>
    parseJson<Graphics3DCamera>(
      fileOrThrow(allFiles, `${normalizedPrefix}cameras/${resourceId(id)}.json`, `camera ${id}`),
    ),
  );
  const lights = index.lights.map(id =>
    parseJson<Graphics3DLight>(
      fileOrThrow(allFiles, `${normalizedPrefix}lights/${resourceId(id)}.json`, `light ${id}`),
    ),
  );
  const assetsIndex = parseJson<Array<Omit<GraphicsAsset, "url"> & { url: string; embedded: boolean }>>(
    allFiles[`${normalizedPrefix}assets/index.json`] ?? encoder.encode("[]"),
  );
  const assets = assetsIndex.map(asset => {
    const { embedded, url, ...rest } = asset;
    const embeddedPath = `${normalizedPrefix}${url}`;
    const data = embedded ? allFiles[embeddedPath] : undefined;
    return {
      ...rest,
      url:
        data && typeof URL !== "undefined" && typeof Blob !== "undefined"
          ? URL.createObjectURL(
              new Blob([data as Uint8Array<ArrayBuffer>], {
                type: asset.mimeType ?? "application/octet-stream",
              }),
            )
          : embedded
            ? embeddedPath
            : url,
    };
  });
  const historyData = manifest.history.present
    ? allFiles[`${normalizedPrefix}${manifest.history.path}`]
    : undefined;
  const provenanceData = manifest.provenance.present
    ? allFiles[`${normalizedPrefix}${manifest.provenance.path}`]
    : undefined;
  return {
    world: {
      id: index.id,
      meshes,
      cameras,
      ...(index.name !== undefined ? { name: index.name } : {}),
      ...(materials.length ? { materials } : {}),
      ...(lights.length ? { lights } : {}),
      ...(index.timeline !== undefined ? { timeline: index.timeline } : {}),
      ...(index.provenance !== undefined ? { provenance: index.provenance } : {}),
    },
    assets,
    ...(historyData
      ? {
          history: {
            worldId: index.id,
            entries: decoder
              .decode(historyData)
              .split("\n")
              .filter(Boolean)
              .map(line => JSON.parse(line)),
          },
        }
      : {}),
    ...(provenanceData ? { provenance: parseJson<unknown>(provenanceData) } : {}),
  };
}

export function deserializeWegra3D(bytes: Uint8Array): Wegra3DProject {
  return deserializeWegra3DFiles(readWegraZip(bytes));
}

function jsonEntry(name: string, value: unknown): WegraZipEntry {
  return { name, data: encoder.encode(canonicalJson(value)) };
}

function resourceId(id: string): string {
  return encodeURIComponent(id);
}

function fileOrThrow(files: Record<string, Uint8Array>, path: string, label: string): Uint8Array {
  const file = files[path];
  if (!file) throw new Error(`WEGRA3D archive is missing ${label}`);
  return file;
}

function parseJson<T>(bytes: Uint8Array): T {
  return JSON.parse(decoder.decode(bytes)) as T;
}
