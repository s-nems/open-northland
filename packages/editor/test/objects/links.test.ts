import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { freePosts, type LinkRules, linkIndex, linkTo, unlink } from '../../src/objects/links.js';
import { withoutUnits } from '../../src/players/units.js';
import { findingsOf, mapOf } from '../check/catalogue/support.js';
import { playersScript, seatRow } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];

/** A hut houses one family; a farm employs two farmers and a carrier. */
const RULES: LinkRules = {
  building(house) {
    if (house === 'hut') return { kind: 'home', families: 1 };
    if (house === 'farm')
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
  house,
  level: 0,
});
const person = (id: Unit['id'], job: string, attachedTo?: Unit['id'][], seat = 0): Unit => ({
  id,
  kind: 'person',
  hx: 20,
  hy: 20,
  seat,
  tribe: 'viking',
  job,
  ...(attachedTo === undefined ? {} : { attachedTo }),
});
const scriptOf = (units: readonly Unit[]) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units });
const attached = (script: ScriptDocument, id: string) => {
  const unit = script.units.find((each) => each.id === id);
  return unit?.kind === 'person' ? unit.attachedTo : undefined;
};
const changed = (change: ReturnType<typeof linkTo>): ScriptDocument => {
  if ('refused' in change) throw new Error(`refused: ${change.refused}`);
  return change.script;
};

describe('a person’s home and workplace', () => {
  it('reads the first home and the first workplace, in units order, as the game binds them', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm'),
      building('u3', 'hut'),
      person('u4', 'farmer', ['u2', 'u1', 'u3']),
      person('u5', 'farmer', ['u1']),
    ]);
    const index = linkIndex(script, RULES);
    expect(index.of('u4').map((link) => [link.building, link.role, link.refused])).toEqual([
      ['u2', 'work', null],
      ['u1', 'home', null],
      ['u3', 'home', 'secondOfRole'],
    ]);
    // The hut houses one family, which the earlier person took.
    expect(index.of('u5')[0]?.refused).toBe('full');
    expect(index.at('u2').map(({ person, role }) => [person.id, role])).toEqual([['u4', 'work']]);
  });

  it('links a workplace in place of the one before, one change of the script', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm'),
      building('u3', 'farm'),
      person('u4', 'farmer', ['u1', 'u2']),
    ]);
    const next = changed(linkTo(script, 'u4', 'u3', RULES));
    expect(attached(next, 'u4')).toEqual(['u1', 'u3']);
    expect(changed(linkTo(next, 'u4', 'u3', RULES))).toBe(next);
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
      person('u8', 'carrier', ['u2']),
      person('u10', 'carrier'),
    ]);
    expect(linkTo(script, 'u4', 'u2', RULES)).toEqual({ refused: 'notWorker' });
    expect(linkTo(script, 'u5', 'u2', RULES)).toEqual({ refused: 'notWorker' });
    expect(linkTo(script, 'u6', 'u1', RULES)).toEqual({ refused: 'notHomeable' });
    expect(linkTo(script, 'u7', 'u3', RULES)).toEqual({ refused: 'otherOwner' });
    expect(linkTo(script, 'u7', 'u9', RULES)).toEqual({ refused: 'unknownHouse' });
    expect(linkTo(script, 'u7', 'u4', RULES)).toEqual({ refused: 'notBuilding' });
    // The farm's one carrier post is held by the earlier carrier.
    expect(linkTo(script, 'u10', 'u2', RULES)).toEqual({ refused: 'full' });
    expect(freePosts(script, 'u2', RULES)).toEqual([{ job: 'farmer', posts: 2 }]);
  });

  it('unlinks one role, or every link the game ignores, and drops the field once empty', () => {
    const script = scriptOf([
      building('u1', 'hut'),
      building('u2', 'farm', 1),
      person('u4', 'farmer', ['u1', 'u2']),
    ]);
    expect(attached(unlink(script, 'u4', 'ignored', RULES), 'u4')).toEqual(['u1']);
    const homeless = unlink(script, 'u4', 'home', RULES);
    expect(attached(homeless, 'u4')).toEqual(['u2']);
    expect(attached(unlink(homeless, 'u4', 'work', RULES), 'u4')).toBeUndefined();
    expect(unlink(homeless, 'u4', 'home', RULES)).toBe(homeless);
  });

  it('loses its links with the building taken off the map', () => {
    const script = scriptOf([building('u1', 'hut'), person('u4', 'farmer', ['u1'])]);
    expect(attached(withoutUnits(script, new Set(['u1'])), 'u4')).toBeUndefined();
  });

  it('is a warning of the check where the game ignores a link, whose fix shows the person', () => {
    const findings = findingsOf(
      mapOf(scriptOf([building('u2', 'farm', 1), person('u4', 'farmer', ['u2'])])),
      RULES,
    ).filter((finding) => finding.check === 'objects.ignoredLink');
    expect(findings.map((finding) => [finding.message.key, finding.fix?.to])).toEqual([
      ['check.problems.objects.ignoredLink', { kind: 'unit', unit: 'u4' }],
    ]);
  });
});
