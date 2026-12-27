/**
 * The package's composition & timeline evaluator, bundled by scripts/build-evaluator.mjs.
 * Run `npm run build:evaluator` (or `npm start`, which runs it first) before importing.
 */
export {
  evaluateComposition,
  evaluateDocumentAtTime,
  evaluateSceneTimelineLayers,
  documentAnimationDuration,
} from "./vendor/composition-evaluator.mjs";
