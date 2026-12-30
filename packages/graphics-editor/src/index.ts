export type {
  GraphicsAsset,
  GraphicsDocument,
  GraphicsEditorProps,
  Layer,
  LayerType,
  PathCommand,
  PathNode,
  Point,
  Provenance,
  ProvenanceSource,
  Composition,
  CompositionTimeline,
  MediaTimeMapping,
  CompositionTime,
  EvaluationTime,
  EvaluatedVideo,
  Viewport,
  ViewportOverride,
  Scene,
  SceneTimeline,
  WorldTimeMapping,
  Graphics3DTransform,
  Graphics3DMaterial,
  Graphics3DMeshGeometry,
  Graphics3DMesh,
  Graphics3DLight,
  Graphics3DCamera,
  Graphics3DWorld,
  Graphics3DVisibility,
  Graphics3DRenderMode,
  Graphics3DView,
  Graphics3DAnimatedProperty,
  Graphics3DAnimationTarget,
  Graphics3DTrack,
  GraphicsOutput,
  OutputPlaybackMode,
  OutputBackgroundMode,
  OutputTransition,
  OutputTransitionType,
  OutputCategory,
  PrintColorProfile,
  PrintSpec,
  DocumentPage,
  EventItem,
  EditorMode,
  WorkspaceDimension,
  WorkspaceMode,
  PersonalInfoCategory,
  PersonalInfoMarker,
  PhotoFramePreset,
  ImageCrop,
  BasicAnimationPreset,
  LayerAnimationPhase,
  LayerAnimationEffect,
  LayerAnimations,
} from "./types";
export { REDACTED_PERSONAL_INFO, isPersonalInfoLayer, redactLayerForAi, redactDocumentForAi } from "./pii";
export { generateQrMatrix, generateQrSvg, generateQrDataUrl, createQrLayer } from "./qr";
export type { QrErrorCorrectionLevel, QrSvgOptions } from "./qr";
export {
  PHOTO_FRAME_PRESETS,
  photoFrameClipPath,
  createPhotoFrameLayer,
} from "./components/canvas/photoFrames";
export type { PhotoFrameDefinition } from "./components/canvas/photoFrames";
export {
  ImageLayerRenderer,
  imageLayerStyle,
  recolorSvgDataUrl,
  resolveImageClipPath,
} from "./components/canvas/renderers/ImageLayerRenderer";
export { CanvasContextMenu } from "./components/canvas/CanvasContextMenu";
export type { CanvasContextMenuProps, CanvasContextMenuState } from "./components/canvas/CanvasContextMenu";
export {
  ImageCropOverlay,
  DEFAULT_IMAGE_CROP,
  normalizeImageCrop,
} from "./components/canvas/ImageCropOverlay";
export type { ImageCropOverlayProps } from "./components/canvas/ImageCropOverlay";
export { TEXT_PAIRINGS, createTextPairingLayers } from "./components/studio/textPairings";
export type { TextPairingId, TextPairingDefinition } from "./components/studio/textPairings";
export {
  resolveComposition,
  resolveViewportComposition,
  resolveScene,
  resolveOutput,
  findComposition,
  findViewport,
  sceneAtTime as presentationSceneAtTime,
  viewportOverride,
} from "./presentation";
export type { ResolvedLayer, ResolvedComposition, ResolvedScene } from "./presentation";
export { removeImageBackground } from "./background-removal";
export type { BackgroundRemovalFetch } from "./background-removal";
export {
  evaluateComposition,
  evaluateCompositionAtTime,
  evaluateScene,
  evaluateDocumentAtTime,
  evaluateSceneTimelineLayers,
  documentAnimationDuration,
  compositionForEvaluation,
  sceneForEvaluation,
} from "./composition-evaluator";
export {
  BASIC_ANIMATION_PRESETS,
  getAnimationPresetDefinition,
  createLayerAnimationEffect,
  resolveLayerAnimations,
  evaluateLayerAnimations,
  hasDocumentAnimations,
} from "./layer-animations";
export type { BasicAnimationDefinition } from "./layer-animations";
export type { CompositionEvaluation, SceneEvaluation } from "./composition-evaluator";
export { composeDocumentAtTime, composeOutput } from "./compositor";
export type { CompositorFrame } from "./compositor";
export { GraphicsEditor, defaultGraphicsDocument } from "./GraphicsEditor";
export {
  WORKSPACE_MODES,
  workspaceModeFlags,
  workspaceModeFromFlags,
  hasDocument3DContent,
  deriveInitialWorkspaceMode,
} from "./workspace-mode";
export type { WorkspaceModeDefinition } from "./workspace-mode";
export {
  GRAPHICS_DOCUMENT_VERSION,
  serializeGraphicsDocument,
  deserializeGraphicsDocument,
} from "./serialization";
export { validateDocumentReferences, assertValidDocumentReferences } from "./validate-references";
export type { DocumentValidationResult } from "./validate-references";
export {
  serializeWegra,
  deserializeWegra,
  canonicalJson,
  migrateWegraManifest,
  WEGRA_FORMAT,
  WEGRA_VERSION,
  SUPPORTED_WEGRA_VERSIONS,
  WEGRA_MIGRATIONS,
} from "./wegra";
export type { WegraManifest, WegraProject, SupportedWegraVersion } from "./wegra";
export {
  linePath,
  orthogonalPoint,
  pathCommandsToD,
  roundedRectPath,
  nodesToD,
  mirrorHandle,
} from "./geometry";
export { roundedPolygonNodes } from "./geometry/rounded";
export { exportSvg, importSvg } from "./svg";
export { buildRenderTree, flattenRenderTree } from "./render-model";
export type { RenderNode } from "./render-model";
export { snapPosition, guidesForPosition } from "./snapping";
export type { SnapResult, SnapGuides } from "./snapping";
export {
  create3DWorld,
  update3DWorld,
  remove3DWorld,
  add3DMesh,
  update3DMesh,
  remove3DMesh,
  add3DCamera,
  update3DCamera,
  remove3DView,
  set3DViewVisibility,
  setProvenance,
} from "./3d";
export {
  ThreeGraphics3DRenderer,
  createThreeCamera,
  createThreeGeometry,
  createThreeScene,
} from "./3d-renderer";
export type { Graphics3DRenderer, Graphics3DRenderOptions } from "./3d-renderer";
export {
  render3DOffscreen,
  release3DOffscreenRenderer,
  shared3DOffscreenContextCount,
} from "./3d-offscreen-renderer";
export {
  createBoxMesh,
  createCylinderMesh,
  createSphereMesh,
  createConeMesh,
  createPlaneMesh,
  createTorusMesh,
} from "./3d-primitives";
export {
  projectBoxUV,
  projectPlanarUV,
  projectCylindricalUV,
  projectSphericalUV,
  projectUV,
  projectFaceUV,
  transformUV,
} from "./mesh/uv";
export { TextureCache, textureAssetsForMaterials } from "./3d-texture-cache";
export type { TexturePurpose } from "./3d-texture-cache";
export { moveMeshVertices, deleteMeshFaces, mergeMeshVertices, extrudeMeshFace } from "./3d-mesh";
export {
  graphicsMeshToHalfEdge,
  halfEdgeToGraphicsMesh,
  updateGraphicsMeshTopology,
  graphicsMeshFaces,
  insetGraphicsMeshFace,
  addGraphicsMeshFace,
  deleteGraphicsMeshFace,
} from "./mesh";
export { export3DWorld, import3DWorld, import3DWorldDetailed } from "./3d-interchange";
export type { Graphics3DInterchangeResult, Graphics3DImportResult } from "./3d-interchange";
export { serializeWegra3D, deserializeWegra3D, WEGRA3D_FORMAT, WEGRA3D_VERSION } from "./wegra3d";
export type { Wegra3DManifest, Wegra3DProject } from "./wegra3d";
export { ThreeDWorkspace } from "./ThreeDWorkspace";
export type { ThreeDWorkspaceProps } from "./ThreeDWorkspace";
export { evaluate3DProperty, evaluate3DWorldAtTime, evaluate3DViewAtTime } from "./3d-animation";
export {
  add3DTrack,
  remove3DTrack,
  upsert3DKeyframe,
  remove3DKeyframe,
  move3DKeyframe,
  tracks3DForTarget,
  set3DKeyframeAtTime,
} from "./3d-timeline";
export { OutputRenderer, outputRenderPath } from "./OutputRenderer";
export type { OutputRendererProps } from "./OutputRenderer";
export {
  createOutputRuntime,
  outputTransitionProgress,
  tickOutputRuntime,
  takeOutput,
  takeOffOutput,
  playOutput,
  pauseOutput,
  seekOutput,
  resetOutput,
  dispatchOutputRuntime,
} from "./outputs-runtime";
export type { OutputCommand, OutputEvent } from "./output-protocol";
export { isOutputCommand, outputStateEvent } from "./output-protocol";

export { compositionTime, mapMediaTime, mapWorldTime, map3DViewTime } from "./time";
export { embedLibraryImages, requestPngExport, parseServiceUrl, rasterScale } from "./png-export";
export type {
  LibraryImageEncoder,
  PngExportRequest,
  PngExportOptions,
  RasterExportFormat,
} from "./png-export";
export { requestBatchExport, exportBatch, createBatchExportZip, zipBatchExport } from "./batch-export";
export type {
  BatchExportItem,
  BatchExportProgress,
  BatchExportTarget,
  BatchExportRequest,
  BatchExportOptions,
} from "./batch-export";
export {
  documentPresets,
  DOCUMENT_PRESETS,
  dimensionsToPixels,
  presetDocumentPatch,
  presetPixels,
} from "./presets";
export type { DocumentPreset, DocumentPresetCategory } from "./presets";
export { listSissiScreens, pushToSissi, parseSissiUrl, SissiRequestError } from "./connectors/sissi";
export type {
  SissiScreen,
  SissiSchedule,
  SissiPushPage,
  SissiPublishRequest,
  SissiClientOptions,
  SissiPublishResult,
} from "./connectors/sissi";
export {
  pushSlidesToPiGateway,
  getPiGatewayTaskStatus,
  pollPiGatewayTask,
  pushPiGatewayDeckAndWait,
  importPigraphicsTemplate,
  pushToPiGateway,
  pollPiGatewayPush,
  importPiGraphicsTemplate,
  parsePigraphicsUrl,
  PigraphicsRequestError,
} from "./connectors/pigraphics-client";
export type {
  PigraphicsClientOptions,
  PiGatewaySlide,
  PiGatewayUseRange,
  PiGatewayPushRequest,
  PiGatewayTask,
  PiGatewayPollOptions,
  PigraphicsImportOptions,
  PigraphicsImportResult,
} from "./connectors/pigraphics-client";
export { DocumentSettingsPanel } from "./components/studio/DocumentSettingsPanel";
export type {
  DocumentSettingsPanelProps,
  DocumentSettingsPatch,
} from "./components/studio/DocumentSettingsPanel";
export { BrandColorPicker } from "./components/studio/BrandColorPicker";
export type { BrandColorPickerProps } from "./components/studio/BrandColorPicker";
export { BrandKitPanel, MEDIA_LIBRARY_ASSET_DRAG_TYPE } from "./components/studio/BrandKitPanel";
export type { BrandKitPanelProps, BrandKitLoadResult } from "./components/studio/BrandKitPanel";
export { AssetBrowserPanel } from "./components/studio/AssetBrowserPanel";
export type { AssetBrowserPanelProps, AssetKindFilter } from "./components/studio/AssetBrowserPanel";
export { requestVideoExport } from "./video-export";
export type { VideoExportRequest } from "./video-export";
export { uploadImageForLayer } from "./asset-upload";
export type { AssetUploadHost } from "./asset-upload";
export {
  createMediaLibraryClient,
  brandFontCss,
  isMediaLibraryAsset,
  mediaLibraryAssetToGraphicsAsset,
  parseMediaLibraryUrl,
  resolveBrandFontFamilies,
  resolveBrandFontFamily,
  resolveMediaLibraryBrandFontFamilies,
} from "./media-library";
export type {
  MediaLibrary,
  MediaLibraryClient,
  MediaLibraryAsset,
  MediaLibraryAssetUploadMetadata,
  MediaLibraryAssetUploadRequest,
  MediaLibraryAssetPage,
  MediaLibraryAssetQuery,
  MediaLibraryAssetVariant,
  MediaLibraryBrandFont,
  MediaLibraryBrandKit,
  MediaLibraryClientOptions,
  MediaLibraryCollection,
  MediaLibraryStatus,
} from "./media-library";
export { wegraToPigraphics } from "./wegra-to-pigraphics";
export type {
  PigraphicsImportBody,
  PigraphicsFieldBody,
  SkippedLayer,
  WegraToPigraphicsResult,
} from "./wegra-to-pigraphics";
export {
  bindPlaceholders,
  deriveFields,
  fieldsOf,
  normaliseFields,
  placeholderKey,
  unboundFieldKeys,
  validateFields,
} from "./template-fields";
export type { FieldIssue } from "./template-fields";
export type { TemplateField, TemplateFieldKind } from "./types";

export { FillInPreviewContext, previewLayer } from "./fill-in-preview";
export type { FillInPreview } from "./fill-in-preview";

export {
  addPage,
  duplicatePage,
  removePage,
  reorderPages,
  updatePageNotes,
  activePageLayers,
  documentPages,
} from "./pages";
export type { PageReference } from "./pages";
export {
  mmToPx,
  pxToMm,
  foldPanelCount,
  foldPanelGeometry,
  foldLinePositions,
  foldPanels,
  getFoldLines,
} from "./print-units";
export type { FoldType, FoldPanel } from "./print-units";
export { requestPdfExport } from "./pdf-export";
export type { PdfExportRequest, PdfExportOptions } from "./pdf-export";
export {
  viewportReflowTransform,
  reflowViewportOverride,
  reflowLayer,
  reflowLayerForViewport,
  reflowLayersForViewport,
  reflowDocumentViewports,
  applyViewportReflow,
} from "./viewport-reflow";
export type { ViewportDimensions, ReflowViewportOptions } from "./viewport-reflow";
export {
  isLayerTemplateLocked,
  canEditTemplateLayer,
  canTransformLayer,
  canStyleLayer,
  canDeleteLayer,
  guardTemplateLayerCommand,
} from "./template-lock";
export type { TemplateEditAction } from "./template-lock";
export {
  SipsiRequestError,
  parseSipsiUrl,
  uploadPdfToSipsi,
  createSipsiClient,
  publishPdfToSipsi,
  uploadToSipsi,
} from "./connectors/sipsi";
export type {
  SipsiUploadRequest,
  SipsiUploadResult,
  SipsiClientOptions,
  SipsiClient,
  CreateSipsiClientOptions,
} from "./connectors/sipsi";
export {
  EventConnectorRequestError,
  parseEventServiceUrl,
  fetchSieveEvents,
  fetchSieveMapSvg,
  fetchAnnoDate,
  createSieveClient,
  createAnnoClient,
  eventDate,
  eventTime,
  filterEventsByDateRange,
  groupEventsByDate,
  groupEventsByCategory,
  groupEventsByDateAndCategory,
  filterSieveEvents,
  formatFinnishDate,
  formatFinnishWeekdayDate,
  formatFinnishTime,
  formatFinnishEventDateTime,
  enrichEventsWithAnno,
  filterEventsInRange,
  filterEvents,
  groupEventsByDay,
  formatEventDateFi,
  formatEventDateTimeFi,
  enrichEventsWithLiturgy,
  fetchEventMapSvg,
  listEvents,
  getEventMapSvg,
  getAnnoDate,
  getAnnoLiturgyDate,
  createSiEveClient,
  createSiEvEClient,
} from "./connectors/events";
export type {
  SieveEventQuery,
  SieveEvent,
  AnnoDateInfo,
  EnrichedEvent,
  EventClientRequestOptions,
  SieveClientOptions,
  SieveClient,
  AnnoClientOptions,
  AnnoClient,
} from "./connectors/events";
export { PageStrip, createStripPage } from "./components/studio/PageStrip";
export type { PageStripProps } from "./components/studio/PageStrip";
export { PrintGuidesOverlay, printGuideGeometry } from "./components/studio/PrintGuidesOverlay";
export type { PrintGuidesOverlayProps, PrintGuideGeometry } from "./components/studio/PrintGuidesOverlay";
export {
  PresentationViewer,
  PresentationViewerView,
  presentationKeyboardAction,
} from "./components/studio/PresentationViewer";
export type {
  PresentationViewerProps,
  PresentationViewerViewProps,
  PresentationKeyboardAction,
} from "./components/studio/PresentationViewer";
export { ViewportSwitcher } from "./components/studio/ViewportSwitcher";
export type { ViewportSwitcherProps } from "./components/studio/ViewportSwitcher";
export { TemplateLockBanner } from "./components/studio/TemplateLockBanner";
export type { TemplateLockBannerProps } from "./components/studio/TemplateLockBanner";
export {
  DEFAULT_EVENT_TYPOGRAPHY,
  eventColumnCount,
  eventColumnGap,
  visibleEventItems,
  formatEventDateHeading,
  groupEventFlow,
  eventTypographyForLayer,
  estimateEventBlockHeight,
  layoutEventFlow,
  eventFlowOverflows,
} from "./event-flow";
export type {
  EventTypographyRole,
  EventTypographyStyle,
  EventTypography,
  EventFlowBlock,
  EventFlowLayout,
  EventFlowOptions,
} from "./event-flow";
export {
  EventListRenderer,
  detectEventListOverflow,
  eventRoleStyle,
  eventListRootStyle,
  eventRoleTypography,
} from "./components/canvas/renderers/EventListRenderer";
export type {
  EventListRendererProps,
  EventListOverflowMetrics,
} from "./components/canvas/renderers/EventListRenderer";
export {
  EventsPanel,
  EventsPanelView,
  monthDateRange,
  loadEventsPanelData,
  filterEventsPanelItems,
  updateCuratedEvent,
  applyChurchYearToggles,
  curatedEventItems,
  createEventListLayer,
  eventServiceFields,
  svgDataUrl,
  createEventMapLayer,
} from "./components/studio/EventsPanel";
export type {
  EventsPanelProps,
  EventsPanelViewProps,
  EventsPanelSieveClient,
  EventsPanelAnnoClient,
  ChurchYearToggles,
  EventServiceFields,
  EventsPanelLoadOptions,
  EventsPanelData,
  CuratedEvent,
} from "./components/studio/EventsPanel";
export { createHistory, appendHistory, reconstructVersion, mergeDocumentHistory } from "./history/store";
export type { DocumentHistory, HistoryCheckpoint } from "./history/store";
export { applyOperation, invertOperation, diffOperations } from "./history/operations";
export type {
  Actor,
  ActorType,
  ActorVocabulary,
  ActorVocabularyEntry,
  DocumentOperation,
  HistoryEntry,
} from "./history/operations";
export {
  canonicalizeLayerContent,
  hashLayerContent,
  hashDocumentContent,
  actorIdForActor,
  upsertActor,
  extractAffectedLayerIds,
  verifyHashChain,
  summarizeLayerProvenance,
  summarizeDocumentProvenance,
  buildC2PAProvenanceManifest,
} from "./provenance";
export type {
  LayerProvenanceEventType,
  LayerProvenanceEvent,
  LayerProvenanceRecord,
  LayerProvenanceSummary,
  DocumentProvenanceSummary,
  C2PAAction,
  LayerC2PAReference,
  DocumentProvenanceManifest,
} from "./provenance";
