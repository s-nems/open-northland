import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { freePosts, type LinkRules, linkIndex, linkTo, unlink } from '../../src/objects/links.js';
import { withoutUnits } from '../../src/players/unit-removal.js';
import { JOB_OF, playedAs } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { findingsOf, mapOf } from '../support/check-findings.js';

type Unit = ScriptDocument['units'][number];

/** A hut houses one family; a farm employs two farmers and a carrier. */
const RULES: LinkRules = {
  jobOf: JOB_OF,
  building({ houseType }) {
    if (houseType === 'hut') return { kind: 'home', families: 1 };
    if (houseType === 'farm')
      return {
        kind: 'work',
        posts: new Map([
          ['farmer', 2],
          ['carrier', 1],
        ]),
      };
    return undefined;
  },
  person: (job) => ({ home: job !== 'child_male', work: job === 'farmer' || job === 'carrier' }),
};
const building = (id: Unit['id'], house: string, seat = 0): Unit => ({
  id,
  kind: 'building',
  hx: 10,
  hy: 10,
  seat,
  houseType: house,
  set: 'viking',
});
type Links = { readonly home?: Unit['id']; readonly work?: Unit['id'] };
const person = (id: Unit['id'], job: string, links: Links = {}, seat = 0): Unit => ({
  id,
  kind: 'person',
  hx: 20,
  hy: 20,
  seat,
  ...playedAs(job),
  ...links,
});
const scriptOf = (units: readonly Unit[]) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units });
/** The links a person holds: the fields he stores, and none other. */
const attached = (script: ScriptDocument, id: string): Links | undefined => {
  const unit = script.units.find((each) => each.id === id);
  if (unit?.kind !== 'person') return undefined;
  const { home, work } = unit;
  return { ...(home === undefined ? {} : { home }), ...(work === undefined ? {} : { work }) };
};
const changed = (change: ReturnType<typeof linkTo>): ScriptDocument => {
  if ('refused' in change) throw new Error(`refused: ${change.refused}`);
  return change.script;
};

describe('a person’s home and workplace', () => {
  it('reads the home and then the work, in units order, each in the role its field names', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm'),
      person('u4', 'farmer', { home: 'u1', work: 'u2' }),
      person('u5', 'farmer', { home: 'u1' }),
      person('u6', 'farmer', { home: 'u2', work: 'u1' }),
    ]);
    const index = linkIndex(script, RULES);
    expect(index.of('u4').map((link) => [link.building, link.role, link.refused])).toEqual([
      ['u1', 'home', null],
      ['u2', 'work', null],
    ]);
    // The hut houses one family, which the earlier person took.
    expect(index.of('u5')[0]?.refused).toBe('full');
    // A home link to a farm and a work link to a hut attach nothing.
    expect(index.of('u6').map((link) => [link.role, link.refused])).toEqual([
      ['home', 'notHome'],
      ['work', 'homeAsWork'],
    ]);
    expect(index.at('u2').map(({ person, role }) => [person.id, role])).toEqual([['u4', 'work']]);
  });

  it('links a workplace in place of the one before, one change of the script', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm'),
      building('u3', 'farm'),
      person('u4', 'farmer', { home: 'u1', work: 'u2' }),
    ]);
    const next = changed(linkTo(script, 'u4', 'u3', 'work', RULES));
    expect(attached(next, 'u4')).toEqual({ home: 'u1', work: 'u3' });
    expect(changed(linkTo(next, 'u4', 'u3', 'work', RULES))).toBe(next);
  });

  it('refuses a home link to no home and a work link to a home', () => {
    const script = scriptOf([building('u1', 'hut'), building('u2', 'farm'), person('u4', 'farmer')]);
    expect(linkTo(script, 'u4', 'u2', 'home', RULES)).toEqual({ refused: 'notHome' });
    expect(linkTo(script, 'u4', 'u1', 'work', RULES)).toEqual({ refused: 'homeAsWork' });
  });

  it('refuses what the game would ignore: wrong trade, a woman’s workplace, a child’s home, another player, a full one', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm'),
      building('u3', 'farm', 1),
      building('u9', 'tower'),
      person('u4', 'smith'),
      person('u5', 'woman'),
      person('u6', 'child_male'),
      person('u7', 'farmer'),
      person('u8', 'carrier', { work: 'u2' }),
      person('u10', 'carrier'),
    ]);
    expect(linkTo(script, 'u4', 'u2', 'work', RULES)).toEqual({ refused: 'notWorker' });
    expect(linkTo(script, 'u5', 'u2', 'work', RULES)).toEqual({ refused: 'notWorker' });
    expect(linkTo(script, 'u6', 'u1', 'home', RULES)).toEqual({ refused: 'notHomeable' });
    expect(linkTo(script, 'u7', 'u3', 'work', RULES)).toEqual({ refused: 'otherOwner' });
    expect(linkTo(script, 'u7', 'u9', 'work', RULES)).toEqual({ refused: 'unknownHouse' });
    expect(linkTo(script, 'u7', 'u4', 'work', RULES)).toEqual({ refused: 'notBuilding' });
    // The farm's one carrier post is held by the earlier carrier.
    expect(linkTo(script, 'u10', 'u2', 'work', RULES)).toEqual({ refused: 'full' });
    expect(freePosts(script, 'u2', RULES)).toEqual([{ job: 'farmer', posts: 2 }]);
  });

  it('unlinks one role, or every link the game ignores, and drops the field once empty', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm', 1),
      person('u4', 'farmer', { home: 'u1', work: 'u2' }),
    ]);
    expect(attached(unlink(script, 'u4', 'ignored', RULES), 'u4')).toEqual({ home: 'u1' });
    const homeless = unlink(script, 'u4', 'home', RULES);
    expect(attached(homeless, 'u4')).toEqual({ work: 'u2' });
    expect(attached(unlink(homeless, 'u4', 'work', RULES), 'u4')).toEqual({});
    expect(unlink(homeless, 'u4', 'home', RULES)).toBe(homeless);
  });

  it('loses its links with the building taken off the map', () => {
    const script = scriptOf([building('u1', 'hut'), person('u4', 'farmer', { home: 'u1' })]);
    expect(attached(withoutUnits(script, new Set(['u1'])), 'u4')).toEqual({});
  });

  it('is a warning of the check where the game ignores a link, whose fix shows the person', () => {
    const findings = findingsOf(
      mapOf(scriptOf([building('u2', 'farm', 1), person('u4', 'farmer', { work: 'u2' })])),
      RULES,
    ).filter((finding) => finding.check === 'objects.ignoredLink');
    expect(findings.map((finding) => [finding.message.key, finding.fix?.to])).toEqual([
      ['check.problems.objects.ignoredLink', { kind: 'unit', unit: 'u4' }],
    ]);
  });
});
