import type { ScriptDocument } from '@open-northland/data/map-format';
import { mapChecks } from '../../../src/check/catalogue/index.js';
import { createProblemChecker } from '../../../src/check/checker.js';
import { subjectKey } from '../../../src/check/subject.js';
import type { MapModel } from '../../../src/model/index.js';
import { openWithScript } from '../../fixtures/rules.js';

/** A building of `house` at level 0 is a headquarters. */
const HQ = 'viking hq';

/** The fixture map holding `script` as its main script. */
export const mapOf = (script: ScriptDocument): MapModel => openWithScript(script).model;

/** The findings of the editor's own checks on `model`. */
export const findingsOf = (model: MapModel) =>
  createProblemChecker(mapChecks(model, { isHeadquarters: (house) => house === HQ })).refresh(model);

/** What the editor's own checks find on `model`: each finding's check, subject key, message key and
 *  parameters, and where its fix lands. */
export function checked(model: MapModel, only?: string) {
  return findingsOf(model)
    .filter((finding) => only === undefined || finding.check === only)
    .map((finding) => ({
      check: finding.check,
      subject: subjectKey(finding.subject),
      message: finding.message.key.replace('check.problems.', ''),
      params: finding.message.params,
      to: finding.fix?.to ?? null,
    }));
}
