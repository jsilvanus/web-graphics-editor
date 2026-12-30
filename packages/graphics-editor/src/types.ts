import type { MediaLibrary, MediaLibraryStatus } from "./media-library";
import type { AssetUploadHost } from "./asset-upload";

export type Vec3 = [number, number, number];
export interface Point {
  x: number;
  y: number;
}
export type PathNodeKind = "corner" | "smooth";
export interface PathNode {
  x: number;
  y: number;
  kind?: PathNodeKind;
  handleIn?: Point;
  handleOut?: Point;
}
export type LayerType =
  | "text"
  | "image"
  | "video"
  | "composition"
  | "rectangle"
  | "ellipse"
  | "line"
  | "path"
  | "group"
  | "3d-view"
  | "event-list";
export type PathCommand =
  | { type: "M" | "L"; x: number; y: number }
  | { type: "H"; x: number }
  | { type: "V"; y: number }
  | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: "Q"; x1: number; y1: number; x: number; y: number }
  | { type: "Z" };
export type TextAlign = "left" | "center" | "right";
export type VerticalAlign = "top" | "middle" | "bottom";
export type TextOverflow = "visible" | "hidden";
export interface TextRun {
  text: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number | string;
  fontStyle?: "normal" | "italic";
  textDecoration?: "none" | "underline" | "line-through";
  color?: string;
  letterSpacing?: number | string;
}
export interface GradientStop {
  offset: number;
  color: string;
  opacity?: number;
}
export interface Gradient {
  type: "linear" | "radial";
  angle?: number;
  cx?: number;
  cy?: number;
  stops: GradientStop[];
}
export type OutputCategory = "social" | "projector" | "presentation" | "signage" | "print" | "newspaper";

/**
 * A presentation context for compositions (e.g. a landscape broadcast frame or a portrait venue
 * screen). It does not copy content: layers adapt to it through `Layer.viewportOverrides`.
 */
export interface Viewport {
  id: string;
  name?: string;
  width: number;
  height: number;
  /** Optional platform identifier (e.g. "instagram-square", "facebook-event"). */
  platform?: string;
  category?: OutputCategory;
  /** Compositions this viewport presents; the first is the default. */
  compositionIds?: string[];
  provenance?: Provenance;
}
export interface ViewportOverride {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
}
export type PersonalInfoCategory = "name" | "face" | "contact" | "other";

export interface PersonalInfoMarker {
  marked: boolean;
  category?: PersonalInfoCategory;
  note?: string;
}

export type PhotoFramePreset = "none" | "circle" | "arch" | "rounded-card" | "hexagon";

export interface ImageCrop {
  /** Percentage inset from each edge (0..45). */
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Pan offset inside the frame in percent (-50..50). */
  panX?: number;
  panY?: number;
  /** Zoom factor inside the frame (>= 1). */
  zoom?: number;
}

export interface Layer {
  id: string;
  name?: string;
  type: LayerType;
  /** Fill-in key: the template field whose value this layer shows (see template-fields.ts). */
  binding?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex?: number;
  /** Scale factors applied around the layer's centre (default 1). */
  scaleX?: number;
  scaleY?: number;
  skewX?: number;
  skewY?: number;
  transformOrigin?: Point;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  /** Marks layers containing personal information (PII) so AI/MCP integrations redact content. */
  personalInfo?: PersonalInfoMarker;
  text?: string;
  textRuns?: TextRun[];
  src?: string;
  /** References a project asset. Kept so hosts can resolve library originals during export. */
  assetId?: string;
  /** Encoded text/URL for generated QR code layers. */
  qrText?: string;
  /** Background color for generated QR code layers. */
  qrBackground?: string;
  /** Tint/recolor hex or CSS color for SVG icons/symbols and QR codes. */
  svgTint?: string;
  /** Non-destructive on-canvas image crop and pan settings. */
  crop?: ImageCrop;
  /** Drop-in photo frame clipping mask preset. */
  photoFrame?: PhotoFramePreset;
  path?: string;
  pathCommands?: PathCommand[];
  nodes?: PathNode[];
  closed?: boolean;
  children?: string[];
  parentId?: string;
  animation?: string;
  /** Structured timeline-evaluated 2D animations (in, out, and continuous loop/emphasis). */
  animations?: LayerAnimations;
  style?: Record<string, string | number>;
  gradient?: Gradient;
  textStyle?: {
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number | string;
    fontStyle?: "normal" | "italic";
    textAlign?: TextAlign;
    verticalAlign?: VerticalAlign;
    lineHeight?: number | string;
    letterSpacing?: number | string;
    whiteSpace?: "nowrap" | "pre-wrap";
    wrap?: "none" | "word" | "character";
    overflow?: TextOverflow;
    /** Newlines define list items; list markers are rendered by the text layer. */
    listStyle?: "none" | "bullet" | "number";
    fontAssetId?: string;
  };
  view3dId?: string;
  compositionId?: string;
  compositionIn?: number;
  compositionOut?: number;
  videoAssetId?: string;
  /** Trim of the video source, in media seconds. */
  sourceIn?: number;
  sourceOut?: number;
  timeOffset?: number;
  playbackRate?: number;
  loop?: boolean;
  eventItems?: EventItem[];
  columns?: number;
  columnGap?: number;
  linkedNextLayerId?: string;
  viewportOverrides?: Record<string, ViewportOverride>;
  provenance?: Provenance;
}
export type AnimationTuple = number[];
export interface CompositionTimeline {
  tracks: AnimationTrack[];
}
export interface Composition {
  id: string;
  name: string;
  layerIds: string[];
  duration?: number;
  loop?: boolean;
  timeline?: CompositionTimeline;
  provenance?: Provenance;
}
export interface EventItem {
  id: string;
  date: string;
  time?: string;
  endTime?: string;
  title: string;
  venue?: string;
  category?: string;
  description?: string;
  holyDayName?: string;
  liturgicalColor?: string;
  excluded?: boolean;
}

export type PrintColorProfile = "rgb" | "cmyk";

export interface PrintSpec {
  unit: "px" | "mm";
  dpi: number;
  bleedMm?: number;
  marginMm?: number;
  fold?: "none" | "bifold" | "trifold";
  colorProfile?: PrintColorProfile;
  /** Optional ICC profile name or path (e.g. WAN-IFRAnewspaper26v5 for newspaper print). */
  iccProfile?: string;
  /** Force 100% K-only black (C0 M0 Y0 K100) for black text/strokes in CMYK PDF output. */
  pureBlackText?: boolean;
  /** Total Area Coverage limit percentage (e.g. 240 for newspaper CMYK). */
  maxTacPercent?: number;
}

export interface DocumentPage {
  id: string;
  name: string;
  kind?: "page" | "slide";
  width?: number;
  height?: number;
  background?: string;
  layers: Layer[];
  speakerNotes?: string;
  transition?: SceneTransition;
}
export type AnimationValue = number | string | boolean | AnimationTuple;
export type BasicAnimationPreset =
  | "fade"
  | "slide-left"
  | "slide-right"
  | "slide-up"
  | "slide-down"
  | "zoom-in"
  | "zoom-out"
  | "pop"
  | "spin"
  | "blur"
  | "wipe-left"
  | "wipe-right"
  | "bounce"
  | "pulse"
  | "float"
  | "shake";
export type LayerAnimationPhase = "in" | "out" | "loop";
export interface LayerAnimationEffect {
  preset: BasicAnimationPreset;
  /** Duration in seconds for in/out transitions, or cycle period in seconds for loop effects. */
  duration: number;
  /** Delay in seconds from clip start (in/loop) or offset before clip end (out). */
  delay?: number;
  easing?: Easing;
  /** Relative distance or amplitude multiplier (default 1). */
  intensity?: number;
}
export interface LayerAnimations {
  in?: LayerAnimationEffect;
  out?: LayerAnimationEffect;
  loop?: LayerAnimationEffect;
}
export type Easing =
  "linear" | "ease-in" | "ease-out" | "ease-in-out" | "step-start" | "step-end" | "cubic-bezier";
export type InterpolationMode = "linear" | "discrete" | "cubic-bezier";
export type ColorInterpolationSpace = "srgb" | "linear-srgb" | "oklab" | "oklch";
export interface EasingParameters {
  mode: Easing;
  bezier?: [number, number, number, number];
}
export interface InterpolationOptions {
  mode?: InterpolationMode;
  easing?: EasingParameters;
  colorSpace?: ColorInterpolationSpace;
}
export interface AnimationKeyframe<T extends AnimationValue = AnimationValue> {
  id: string;
  time: number;
  value: T;
  interpolation?: InterpolationOptions;
}
export interface KeyframeGroup {
  id: string;
  time: number;
  keyframeIds: string[];
}
export interface AnimationTrack<T extends AnimationValue = AnimationValue> {
  id: string;
  targetId: string;
  property: string;
  keyframes: AnimationKeyframe<T>[];
  groupIds?: string[];
}
export type AnimatedProperty =
  "x" | "y" | "width" | "height" | "rotation" | "opacity" | "scaleX" | "scaleY" | "textPathStartOffset";
export interface Track extends AnimationTrack<number> {
  layerId: string;
  property: AnimatedProperty;
}
export type Keyframe = AnimationKeyframe<number>;
export type Graphics3DAnimatedProperty =
  | "positionX"
  | "positionY"
  | "positionZ"
  | "rotationX"
  | "rotationY"
  | "rotationZ"
  | "scaleX"
  | "scaleY"
  | "scaleZ"
  | "fov"
  | "opacity"
  | "visibility"
  | "materialColor"
  | "materialOpacity"
  | "intensity"
  | "distance"
  | "angle"
  | "penumbra"
  | "worldTimeOffset"
  | "worldTimeRate";
/** "view" targets a Graphics3DView and is only used on the main scene timeline. */
export type Graphics3DAnimationTarget = "mesh" | "camera" | "light" | "view";
export interface Graphics3DTrack {
  id: string;
  targetType: Graphics3DAnimationTarget;
  targetId: string;
  property: Graphics3DAnimatedProperty;
  keyframes: AnimationKeyframe[];
}
export interface Graphics3DWorldTimeline {
  duration?: number;
  tracks: Graphics3DTrack[];
  loop?: boolean;
}
export type LayerClip = { id: string; layerId: string; start: number; duration: number };
export type SceneTransitionType =
  "cut" | "fade" | "dissolve" | "slide-left" | "slide-right" | "slide-up" | "slide-down";
export interface SceneTransition {
  type: SceneTransitionType;
  duration: number;
}
export interface Scene {
  id: string;
  name: string;
  /** Composition shown during the scene; without one, the document's own layers are shown. */
  compositionId?: string;
  start: number;
  duration: number;
  transition?: SceneTransition;
  provenance?: Provenance;
}
export interface SceneTimeline {
  scenes: Scene[];
  currentSceneId: string;
  currentTime: number;
  tracks: Track[];
  /** Presentation tracks for 3D views (see docs/WORLD-TIME-MODEL.md). */
  tracks3d?: Graphics3DTrack[];
  clips?: LayerClip[];
  loop?: boolean;
}
export interface WorldTimeMapping {
  offset: number;
  rate: number;
  loop?: boolean;
  inPoint?: number;
  outPoint?: number;
}
export interface MediaTimeMapping {
  offset: number;
  rate: number;
  loop?: boolean;
  inPoint?: number;
  outPoint?: number;
}
export interface CompositionTime {
  output: number;
  composition: number;
}
export interface EvaluationTime {
  output: number;
  composition: number;
  media?: number;
  world?: number;
}
export interface EvaluatedVideo {
  layerId: string;
  assetId: string;
  mediaTime: number;
  playing: boolean;
  sourceIn?: number;
  sourceOut?: number;
}

export type ProvenanceSource = "user" | "generated" | "imported" | "derived" | "ai";
export interface Provenance {
  source: ProvenanceSource;
  createdBy?: string;
  sourceId?: string;
  sourceUri?: string;
  parentIds?: string[];
  createdAt?: string;
  contentHash?: string;
  lastModifiedBy?: string;
  lastModifiedAt?: string;
  aiProvider?: string;
  aiModel?: string;
  reviewStatus?: "unreviewed" | "accepted" | "rejected";
  reviewedBy?: string;
  reviewedAt?: string;
}
export interface Graphics3DTransform {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}
export interface Graphics3DMaterial {
  id?: string;
  name?: string;
  color?: string;
  opacity?: number;
  metalness?: number;
  roughness?: number;
  wireframe?: boolean;
  /** Interpolate normals across faces. Defaults to flat shading, which shows the modelled topology. */
  smoothShading?: boolean;
  textureAssetId?: string;
  normalAssetId?: string;
  roughnessAssetId?: string;
  emissiveAssetId?: string;
  emissiveColor?: string;
  emissiveIntensity?: number;
  uvScale?: [number, number];
  uvOffset?: [number, number];
  uvRotation?: number;
}
export interface Graphics3DMeshGeometry {
  vertices: number[];
  indices: number[];
  normals?: number[];
  uv?: number[];
  /** UV pair for every index occurrence, allowing texture seams on indexed meshes. */
  faceUv?: number[];
  /** One material-slot index per triangular face, aligned with the index buffer. */
  faceMaterials?: number[];
}
export interface Graphics3DMesh {
  id: string;
  name?: string;
  geometry: Graphics3DMeshGeometry;
  transform: Graphics3DTransform;
  opacity?: number;
  visible?: boolean;
  material?: Graphics3DMaterial;
  /** IDs from the world's materials array; `faceMaterials` indexes into this array. */
  materialSlots?: string[];
  provenance?: Provenance;
}
export interface Graphics3DLight {
  id: string;
  type: "ambient" | "directional" | "point" | "spot";
  position?: [number, number, number];
  rotation?: [number, number, number];
  color?: string;
  intensity?: number;
  distance?: number;
  angle?: number;
  penumbra?: number;
}
export interface Graphics3DCamera {
  id: string;
  name?: string;
  position: [number, number, number];
  rotation: [number, number, number];
  projection: "perspective" | "orthographic";
  fov?: number;
  near?: number;
  far?: number;
  zoom?: number;
}
export interface Graphics3DVisibility {
  mode: "all" | "include" | "exclude";
  objects: string[];
}
export type Graphics3DRenderMode = "auto" | "prerender" | "live";
export type Graphics3DResolutionMode = "auto" | "custom";
export interface Graphics3DRenderSettings {
  resolutionMode?: Graphics3DResolutionMode;
  resolutionWidth?: number;
  resolutionHeight?: number;
  resolutionScale?: number;
  maxPixelRatio?: number;
  background?: string;
  backgroundOpacity?: number;
  shadows?: boolean;
  environmentColor?: string;
  environmentIntensity?: number;
}
export interface Graphics3DWorld {
  id: string;
  name?: string;
  meshes: Graphics3DMesh[];
  materials?: Graphics3DMaterial[];
  lights?: Graphics3DLight[];
  cameras: Graphics3DCamera[];
  timeline?: Graphics3DWorldTimeline;
  provenance?: Provenance;
}
export interface Graphics3DView {
  id: string;
  name?: string;
  worldId: string;
  cameraId: string;
  visibility?: Graphics3DVisibility;
  renderMode?: Graphics3DRenderMode;
  renderSettings?: Graphics3DRenderSettings;
  /** Asset holding pre-rendered frames for this view, once rendered. */
  renderAssetId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
  provenance?: Provenance;
  worldTime?: WorldTimeMapping;
}
export type OutputPlaybackMode = "static" | "automatic" | "user" | "live";
export type OutputBackgroundMode = "transparent" | "opaque";
export type OutputTransitionType = SceneTransitionType;
export interface OutputTransition {
  type: OutputTransitionType;
  duration: number;
}
export interface GraphicsOutput {
  id: string;
  name: string;
  viewportId?: string;
  playback: OutputPlaybackMode;
  background: OutputBackgroundMode;
  inTransition?: OutputTransition;
  outTransition?: OutputTransition;
  loop?: boolean;
  autoplay?: boolean;
  editable?: boolean;
  liveControl?: boolean;
  defaultTime?: number;
  /** Length of the output's program in seconds; looping outputs wrap at this time. */
  duration?: number;
  createdAt?: string;
  updatedAt?: string;
  provenance?: Provenance;
}
export type TemplateFieldKind = "text" | "hymn" | "person" | "multiline";

/** A value a template takes at fill time. `key` matches a layer's `binding`. */
export interface TemplateField {
  key: string;
  label: string;
  kind: TemplateFieldKind;
  placeholder?: string;
  required?: boolean;
}

export interface GraphicsDocument {
  width: number;
  height: number;
  background?: string;
  layers: Layer[];
  /** Multi-page print documents or multi-slide presentation/projector decks. */
  pages?: DocumentPage[];
  /** Print dimensions, DPI, bleed/fold guides, and CMYK/K-black output settings. */
  print?: PrintSpec;
  /** Fill-in fields of a template document. Omitted when the document has none. */
  fields?: TemplateField[];
  compositions?: Composition[];
  viewports?: Viewport[];
  timeline?: SceneTimeline;
  assets?: GraphicsAsset[];
  worlds3d?: Graphics3DWorld[];
  views3d?: Graphics3DView[];
  /** Reversible edit payloads for embedded worlds; main history may reference operation IDs. */
  worldHistories?: import("./history/worldOperations").WorldHistory[];
  outputs?: GraphicsOutput[];
}
export interface GraphicsAsset {
  id: string;
  name: string;
  url: string;
  type: "image" | "video" | "font" | "other";
  mimeType?: string;
  size?: number;
  metadata?: Record<string, string | number>;
}
export type EditorMode = "design" | "slides" | "motion" | "template-fill";
export type WorkspaceDimension = "2d" | "3d";
export type WorkspaceMode = "2d" | "timeline" | "3d" | "3d-timeline";

export interface GraphicsEditorProps {
  document: GraphicsDocument;
  mode?: EditorMode;
  /** Controlled workspace mode (2d, timeline, 3d, 3d-timeline). */
  workspaceMode?: WorkspaceMode;
  /** Called when the user switches workspace mode from the editor toolbar. */
  onWorkspaceModeChange?: (mode: WorkspaceMode) => void;
  /** Whether 3D modes can be toggled by the user (defaults to true). */
  allow3DModes?: boolean;
  assets?: GraphicsAsset[];
  mediaLibrary?: MediaLibrary;
  onMediaLibraryStatusChange?: (status: MediaLibraryStatus) => void;
  onUploadAsset?: AssetUploadHost;
  /** Base URL of the trusted render host used for server-side background removal. */
  backgroundRemovalUrl?: string;
  /** Enables 3D creation/workspace controls in host modes that are not explicitly "motion". */
  enable3D?: boolean;
  actor?: import("./history/operations").Actor;
  initialHistory?: import("./history/store").DocumentHistory;
  initialActors?: import("./history/operations").ActorVocabulary;
  onHistoryChange?: (
    history: import("./history/store").DocumentHistory,
    actors: import("./history/operations").ActorVocabulary,
  ) => void;
  onChange: (document: GraphicsDocument) => void;
}
