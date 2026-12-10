import { PLACED_SCALE_FULL_PCT } from '@open-northland/data';
import { FIGHT_TRACK, type PersonTrait, type ScriptDocument, type UnitId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { fittedToJob } from '../../src/objects/owned.js';
import {
  setBody,
  setExperience,
  setGathers,
  setSwitch,
  sharedBody,
  sharedSwitch,
} from '../../src/objects/person-fields.js';
import { JOB_OF, PEOPLE } from '../fixtures/people.js';
import { scriptWithUnits } from '../fixtures/players.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<Unit, { readonly kind: 'person' }>;

const SOLDIER: Person = {
  id: 'u1',
  kind: 'person',
  hx: 4,
  hy: 4,
  seat: 0,
  profession: 'soldier',
};
const CHILD: Person = { ...SOLDIER, id: 'u3', profession: 'civilian', stage: 'child' };
const POOL = 9999;
const SCALE_PCT = 150;
const IGNORES_ORDERS: PersonTrait = 'uncontrollable';
const grown = (job: string) => !job.startsWith('child');
const people = (script: ScriptDocument) =>
  script.units.filter((unit): unit is Person => unit.kind === 'person');

describe('person fields', () => {
  it('gives every selected grown person his own hit points in one script, and his people’s back', () => {
    const second: Person = { ...SOLDIER, id: 'u2', hitpoints: 300 };
    const script = scriptWithUnits([SOLDIER, second, CHILD]);
    const all: ReadonlySet<UnitId> = new Set(['u1', 'u2', 'u3']);
    expect(sharedBody(people(script), 'hitpoints')).toEqual({ kind: 'mixed' });
    const bosses = setBody(script, all, 'hitpoints', POOL, grown, JOB_OF);
    // A child keeps his stage's pool.
    expect(people(bosses).map((person) => person.hitpoints)).toEqual([POOL, POOL, undefined]);
    expect(sharedBody(people(bosses).slice(0, 2), 'hitpoints')).toEqual({ kind: 'same', value: POOL });
    expect(setBody(bosses, all, 'hitpoints', POOL, grown, JOB_OF)).toBe(bosses);
    expect(people(setBody(bosses, all, 'hitpoints', undefined, grown, JOB_OF))).toEqual([
      SOLDIER,
      { ...SOLDIER, id: 'u2' },
      CHILD,
    ]);
  });

  it('leaves full size out, as the format keeps it', () => {
    const one: ReadonlySet<UnitId> = new Set(['u1']);
    const tall = setBody(scriptWithUnits([SOLDIER]), one, 'scalePct', SCALE_PCT, grown, JOB_OF);
    expect(people(tall)[0]?.scalePct).toBe(SCALE_PCT);
    expect(people(setBody(tall, one, 'scalePct', PLACED_SCALE_FULL_PCT, grown, JOB_OF))).toEqual([SOLDIER]);
  });

  it('gives and takes one trait, keeping the others in bit order, the behavior left out once empty', () => {
    const guarded: Person = { ...SOLDIER, behavior: ['passive', 'bit10'] };
    const script = scriptWithUnits([guarded, CHILD]);
    const both: ReadonlySet<UnitId> = new Set(['u1', 'u3']);
    const on = setSwitch(script, both, IGNORES_ORDERS, true);
    expect(people(on).map((person) => person.behavior)).toEqual([
      ['passive', IGNORES_ORDERS, 'bit10'],
      [IGNORES_ORDERS],
    ]);
    expect(sharedSwitch(people(on), IGNORES_ORDERS)).toEqual({ kind: 'same', value: true });
    expect(sharedSwitch(people(script), IGNORES_ORDERS)).toEqual({ kind: 'same', value: false });
    expect(people(setSwitch(on, both, IGNORES_ORDERS, false))).toEqual([guarded, CHILD]);
  });

  it('gives and takes frost blows as a field of the person, his traits untouched', () => {
    const guarded: Person = { ...SOLDIER, behavior: ['passive'] };
    const script = scriptWithUnits([guarded, CHILD]);
    const one: ReadonlySet<UnitId> = new Set(['u1']);
    const on = setSwitch(script, one, 'frostBlows', true);
    expect(people(on)).toEqual([{ ...guarded, frostBlows: true }, CHILD]);
    expect(sharedSwitch(people(on), 'frostBlows')).toEqual({ kind: 'mixed' });
    expect(setSwitch(on, one, 'frostBlows', true)).toBe(on);
    expect(people(setSwitch(on, one, 'frostBlows', false))).toEqual([guarded, CHILD]);
  });

  it('takes off with a change of trade the body the new trade may not take', () => {
    const boss: Person = { ...SOLDIER, hitpoints: POOL, scalePct: SCALE_PCT };
    const rules = { holds: () => true, takesBody: grown, people: PEOPLE };
    expect(fittedToJob(boss, 'child_male', rules)).toEqual(SOLDIER);
    expect(fittedToJob(boss, 'carrier', rules)).toEqual(boss);
  });

  it('holds a gatherer to one good and frees him again, leaving his other fields', () => {
    const collector: Person = { ...SOLDIER, profession: 'collector', behavior: [IGNORES_ORDERS] };
    const script = scriptWithUnits([collector]);
    const held = setGathers(script, 'u1' as UnitId, 'wood');
    expect(people(held)).toEqual([{ ...collector, gathers: 'wood' }]);
    expect(setGathers(held, 'u1' as UnitId, 'wood')).toBe(held);
    expect(people(setGathers(held, 'u1' as UnitId, undefined))).toEqual([collector]);
  });

  it('sets a track of starting experience, folds a track written twice, and drops an emptied list', () => {
    const FIGHT = FIGHT_TRACK;
    const veteran: Person = {
      ...SOLDIER,
      experience: [
        { track: FIGHT, amount: 3 },
        { track: 'collector_wood', amount: 5 },
        { track: FIGHT, amount: 4 },
      ],
    };
    const script = scriptWithUnits([veteran]);
    const id = 'u1' as UnitId;
    const trained = setExperience(script, id, FIGHT, 50);
    expect(people(trained)[0]?.experience).toEqual([
      { track: FIGHT, amount: 50 },
      { track: 'collector_wood', amount: 5 },
    ]);
    expect(setExperience(trained, id, FIGHT, 50)).toBe(trained);
    const added = setExperience(trained, id, 'collector_stone', 7);
    expect(people(added)[0]?.experience?.at(-1)).toEqual({ track: 'collector_stone', amount: 7 });
    const none = setExperience(setExperience(trained, id, FIGHT, 0), id, 'collector_wood', 0);
    expect(people(none)).toEqual([SOLDIER]);
  });
});
