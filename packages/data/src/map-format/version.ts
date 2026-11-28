/** The format version every document of a map is written in, independent of `IR_VERSION`. Version 1
 *  changes without a migration step until release 0.9.0 ships it; from then on, a release that
 *  changes the format raises this and adds the step from the version before (`migrate/steps.ts`). */
export const MAP_FORMAT_VERSION = 1;
