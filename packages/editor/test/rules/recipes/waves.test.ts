import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type AttackWaves,
  attackWaves,
  MAX_WAVES,
  MIN_WAVE_SECONDS,
} from '../../../src/rules/recipes/waves.js';
import { ownGroups } from '../../../src/rules/script/people.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = {
  folder: 'Fale ataków',
  wave: 'Fala',
  first: 'Pierwsza fala',
  numbered: (n: number) => `Fala ${n}`,
  armed: (job: string) => `Fala: ${job}`,
};
const TEN_MINUTES = 600;
const FIVE_MINUTES = 300;
const WAVES: AttackWaves = {
  attacker: 1,
  tribe: 'viking',
  troops: [
    { job: 'soldier_sword_long', amount: 8 },
    { job: 'soldier_bow_long', amount: 4 },
  ],
  spawn: { place: { kind: 'point', hx: 50, hy: 60 }, label: 'Przystań' },
  target: { held: 'p1' },
  group: { label: 'Fala', members: [] },
  first: TEN_MINUTES,
  pace: 'time',
  interval: TEN_MINUTES,
  waves: 'endless',
};

describe('„Fale ataków”', () => {
  it('writes endless waves as one repeating rule that gives the men and sends their group', () => {
    const { model } = openWithScript(rulesScript());
    const { script } = swapped(model, attackWaves(model, null, WAVES, NAMES, PEOPLE));
    const spawn = script.places.at(-1);
    const group = script.groups.at(-1);
    expect(spawn).toMatchObject({ kind: 'point', hx: 50, hy: 60, label: 'Przystań' });
    expect(group).toMatchObject({ kind: 'people', label: 'Fala' });
    const spawned = {
      kind: 'spawnPeople',
      seat: 1,
      point: spawn?.id,
      into: group?.id,
      behavior: [],
    };
    expect(script.folders.at(-1)?.rules).toEqual([
      {
        id: 'r6',
        label: 'Fala',
        active: true,
        require: 'all',
        repeat: true,
        conditions: [{ kind: 'timePassed', seconds: TEN_MINUTES }],
        actions: [
          { ...spawned, figure: { profession: 'soldier', weapon: 'sword_long' }, count: 8 },
          { ...spawned, figure: { profession: 'soldier', weapon: 'bow_long' }, count: 4 },
          { kind: 'sendGroup', group: group?.id, destination: 'p1' },
        ],
      },
    ]);
  });

  it("arms a troop's men in a group of their own, right after they come, and marches it with the wave", () => {
    const { model } = openWithScript(rulesScript());
    const troops = [
      {
        job: 'soldier_sword_long',
        amount: 8,
        arming: ['armor_chain', 'potion_heal_small', 'potion_heal_small'],
      },
      { job: 'soldier_bow_long', amount: 4 },
    ];
    const { script } = swapped(model, attackWaves(model, null, { ...WAVES, troops }, NAMES, PEOPLE));
    const [wave, armed] = script.groups.slice(-2);
    expect([wave?.label, armed?.label]).toEqual(['Fala', 'Fala: soldier_sword_long']);
    const actions = script.folders.at(-1)?.rules[0]?.actions ?? [];
    // Read back: the goods follow their troop's spawn line, each line naming the troop's own group.
    const arming = (people: string | undefined) =>
      actions.flatMap((line) => (line.kind === 'equipPeople' && line.people === people ? [line.good] : []));
    expect(actions.map((line) => line.kind)).toEqual([
      'spawnPeople',
      'equipPeople',
      'equipPeople',
      'equipPeople',
      'spawnPeople',
      'sendGroup',
      'sendGroup',
    ]);
    expect(arming(armed?.id)).toEqual(troops[0]?.arming);
    expect(arming(wave?.id)).toEqual([]);
    // The opened rule reads the arming as the equipment of the troop's line.
    expect(actionRows(actions, ownGroups(script)).map(({ index, count }) => [index, count])).toEqual([
      [0, 4],
      [4, 1],
      [5, 1],
      [6, 1],
    ]);
    expect(actions.filter((line) => line.kind === 'sendGroup').map((line) => line.group)).toEqual([
      armed?.id,
      wave?.id,
    ]);
  });

  it('leads endless waves with a first wave of its own time, which switches the repeating rule on', () => {
    const { model } = openWithScript(rulesScript());
    const { script } = swapped(
      model,
      attackWaves(model, null, { ...WAVES, first: FIVE_MINUTES }, NAMES, PEOPLE),
    );
    const [first, wave] = script.folders.at(-1)?.rules ?? [];
    expect(first).toMatchObject({
      label: 'Pierwsza fala',
      active: true,
      conditions: [{ kind: 'timePassed', seconds: FIVE_MINUTES }],
    });
    expect(first?.actions.at(-1)).toEqual({ kind: 'switchOnRule', rule: wave?.id });
    expect(wave).toMatchObject({
      label: 'Fala',
      repeat: true,
      conditions: [{ kind: 'timePassed', seconds: TEN_MINUTES }],
    });
  });

  it('writes a set number of waves as a chain, each switching on the next', () => {
    const { model } = openWithScript(rulesScript());
    const { script } = swapped(
      model,
      attackWaves(model, null, { ...WAVES, first: FIVE_MINUTES, waves: 3 }, NAMES, PEOPLE),
    );
    const rules = script.folders.at(-1)?.rules ?? [];
    expect(rules.map((rule) => [rule.label, rule.active, rule.repeat, rule.conditions])).toEqual([
      ['Fala 1', true, undefined, [{ kind: 'timePassed', seconds: FIVE_MINUTES }]],
      ['Fala 2', undefined, undefined, [{ kind: 'timePassed', seconds: TEN_MINUTES }]],
      ['Fala 3', undefined, undefined, [{ kind: 'timePassed', seconds: TEN_MINUTES }]],
    ]);
    expect(rules.map((rule) => rule.actions.at(-1))).toEqual([
      { kind: 'switchOnRule', rule: rules[1]?.id },
      { kind: 'switchOnRule', rule: rules[2]?.id },
      { kind: 'sendGroup', group: script.groups.at(-1)?.id, destination: 'p1' },
    ]);
    expect(() => attackWaves(model, null, { ...WAVES, waves: MAX_WAVES + 1 }, NAMES, PEOPLE)).toThrow(
      RangeError,
    );
  });

  it('sends a wave along a new route in place of a march to a point, and refuses both at once', () => {
    const { model } = openWithScript(rulesScript());
    const route = {
      place: {
        kind: 'route' as const,
        nodes: [
          { hx: 50, hy: 60 },
          { hx: 40, hy: 30 },
        ],
      },
      label: 'Szlak',
    };
    const { script } = swapped(
      model,
      attackWaves(model, null, { ...WAVES, target: null, route }, NAMES, PEOPLE),
    );
    const made = script.places.at(-1);
    expect(made).toMatchObject({ id: 'rt1', kind: 'route', label: 'Szlak' });
    expect(script.folders.at(-1)?.rules[0]?.actions.at(-1)).toEqual({
      kind: 'sendGroup',
      group: script.groups.at(-1)?.id,
      destination: 'rt1',
    });
    expect(() => attackWaves(model, null, { ...WAVES, route }, NAMES, PEOPLE)).toThrow(RangeError);
  });

  it('refuses a wave of more men than one brings, or waves closer than the map can hold', () => {
    const { model } = openWithScript(rulesScript());
    const crowd = [
      { job: 'soldier_sword_long', amount: MISSION_SPAWN_HUMANS },
      { job: 'soldier_bow_long', amount: 1 },
    ];
    expect(() => attackWaves(model, null, { ...WAVES, troops: crowd }, NAMES, PEOPLE)).toThrow(RangeError);
    expect(() =>
      attackWaves(model, null, { ...WAVES, interval: MIN_WAVE_SECONDS - 1 }, NAMES, PEOPLE),
    ).toThrow(RangeError);
    expect(
      attackWaves(model, null, { ...WAVES, interval: MIN_WAVE_SECONDS }, NAMES, PEOPLE).refused,
    ).toBeNull();
  });

  it('leaves a wave without a target where it appears, and sends the next once nobody of the last lives', () => {
    const { model } = openWithScript(rulesScript());
    const values = { ...WAVES, target: null, pace: 'died' } as const;
    const { script } = swapped(model, attackWaves(model, null, values, NAMES, PEOPLE));
    const group = script.groups.at(-1)?.id;
    const [first, wave] = script.folders.at(-1)?.rules ?? [];
    expect(first?.actions.map((line) => line.kind)).toEqual(['spawnPeople', 'spawnPeople', 'switchOnRule']);
    expect(first?.conditions).toEqual([{ kind: 'timePassed', seconds: TEN_MINUTES }]);
    // The repeating rule waits for the wave's group to die, paced by the editor's pause.
    expect(wave).toMatchObject({
      repeat: true,
      conditions: [
        { kind: 'groupGone', group: group },
        { kind: 'timePassed', seconds: 60 },
      ],
    });
    const counted = swapped(model, attackWaves(model, null, { ...values, waves: 2 }, NAMES, PEOPLE)).script;
    const rules = counted.folders.at(-1)?.rules ?? [];
    expect(rules.map((rule) => [rule.active, rule.repeat, rule.conditions[0]?.kind])).toEqual([
      [true, undefined, 'timePassed'],
      [undefined, undefined, 'groupGone'],
    ]);
  });
});
