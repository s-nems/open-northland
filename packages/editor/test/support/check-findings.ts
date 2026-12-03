import type { ScriptDocument } from '@open-northland/map-format';
import { type CheckContent, mapChecks } from '../../src/check/catalogue/index.js';
import { createProblemChecker } from '../../src/check/checker.js';
import { subjectKey } from '../../src/check/subject.js';
import type { MapModel } from '../../src/model/index.js';
import type { LinkRules } from '../../src/objects/links.js';
import { JOB_OF } from '../fixtures/people.js';
import { openWithScript } from '../fixtures/rules.js';

/** The house type of a headquarters. */
const HQ = 'viking hq';
/** The people whose buildings each set of the fixture holds; `walls` is every nation's. */
const SET_TRIBES: Readonly<Record<string, string | undefined>> = {
  viking: 'viking',
  frank: 'frank',
  walls: undefined,
};
/** The monster people of the fixture. */
export const MONSTER = 'weresnake';

/** Links that know no building: the checks of a fixture without content read none of them. */
export const UNKNOWN_LINKS: LinkRules = {
  jobOf: JOB_OF,
  building: () => undefined,
  person: () => ({ home: false, work: false }),
};

/** The fixture map holding `script` as its main script. */
export const mapOf = (script: ScriptDocument): MapModel => openWithScript(script).model;

/** What the checks read of the fixture's content, its links `links`. */
export const checkContent = (links: LinkRules = UNKNOWN_LINKS): CheckContent => ({
  isHeadquarters: ({ houseType }) => houseType === HQ,
  links,
  houseNation: ({ set }) => SET_TRIBES[set],
  houseType: (house, level) => `${house} ${level}`,
  isMonster: (tribe) => tribe === MONSTER,
});

/** The findings of the editor's own checks on `model`. */
export const findingsOf = (model: MapModel, links: LinkRules = UNKNOWN_LINKS) =>
  createProblemChecker(mapChecks(model, checkContent(links))).refresh(model);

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
