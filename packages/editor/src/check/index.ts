export {
  type GroundContent,
  groundFindings,
  type HouseWater,
  type HouseWaterOf,
  type MapGround,
  mapGround,
} from './catalogue/ground.js';
export { type CheckContent, mapChecks } from './catalogue/index.js';
export { filmsInRoom } from './catalogue/texts.js';
export { type Check, createProblemChecker, type Finding } from './checker.js';
export {
  type ConversionChange,
  type ConversionLoss,
  type ConversionNotes,
  conversionCheck,
  conversionNotes,
  conversionText,
} from './conversion.js';
export { type FixPlace, scopeToShow, stageOfFix } from './fix.js';
export { headquartersKeys, housesInWater } from './headquarters.js';
export {
  CHECKS,
  type CheckId,
  definitionOf,
  type EditorCheckId,
  type ProblemStage,
} from './ids.js';
export { keptIntendedMarks, setIntendedMarks } from './intended.js';
export {
  buildProblemReport,
  countProblems,
  intendedMark,
  intendedMarksToSave,
  markKey,
  type ProblemRow,
  type ProblemSection,
  problemRowKey,
} from './report.js';
export { type ProblemSubject, subjectKey } from './subject.js';
export { type GameStageFindings, gameStageFindings } from './validation.js';
