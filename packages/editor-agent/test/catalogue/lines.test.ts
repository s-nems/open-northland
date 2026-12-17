import { readFileSync } from 'node:fs';
import {
  ActionLine,
  ConditionLine,
  GOAL_FIELDS,
  MAP_FORMAT_VERSION,
  RESULT_FIELDS,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { agentPorts } from '../support/agent-map.js';

/** The format's contract: every line kind with its fields, as `field: value`. */
const CONTRACT = JSON.parse(
  readFileSync(new URL('../../../map-format/test/fixtures/v2/contract.json', import.meta.url), 'utf8'),
) as { readonly lines: { readonly conditions: object; readonly actions: object } };

const entries = catalogueIndex(agentPorts()).entries.map((item) => item.entry);
const section = (name: string) => entries.filter((entry) => entry.section === name);

describe('line kinds', () => {
  it('has one entry for every condition and action kind of the format and its contract', () => {
    const conditions = section('conditions').map((entry) => entry.name);
    const actions = section('actions').map((entry) => entry.name);
    expect(conditions.toSorted()).toEqual(Object.keys(GOAL_FIELDS).toSorted());
    expect(actions.toSorted()).toEqual(Object.keys(RESULT_FIELDS).toSorted());
    expect(conditions.toSorted()).toEqual(Object.keys(CONTRACT.lines.conditions).toSorted());
    expect(actions.toSorted()).toEqual(Object.keys(CONTRACT.lines.actions).toSorted());
  });

  it('gives every kind an example the line schema takes as it is written', () => {
    for (const [name, schema] of [
      ['conditions', ConditionLine],
      ['actions', ActionLine],
    ] as const) {
      for (const entry of section(name)) {
        const example: unknown = JSON.parse(entry.example ?? 'null');
        const parsed = schema.safeParse(example);
        expect(parsed.success, `${entry.name}: ${entry.example}`).toBe(true);
        expect(parsed.data).toEqual(example);
        expect(Object.values(example as object)).not.toContain(null);
      }
    }
  });

  it('names every field with its value type and marks the optional ones with their neutral value', () => {
    const spawn = entries.find((entry) => entry.name === 'spawnPeople');
    expect(spawn?.signature).toBe(
      `{seat: seat, figure: figure, point: point, into?: newPeople = "none", behavior?: personTraits = [], count: count}`,
    );
    expect(spawn?.sentence).toContain('{figure}');
    const vehicle = entries.find((entry) => entry.name === 'spawnVehicle');
    expect(vehicle?.signature).toContain(`tribe?: tribe = the seat's tribe`);
    expect(spawn?.legend).toContain('value:newPeople');
    for (const entry of section('conditions')) {
      for (const field of GOAL_FIELDS[entry.name as keyof typeof GOAL_FIELDS])
        expect(entry.signature).toContain(`${field.name}`);
    }
  });

  it('writes an example the content takes, reading the sentence of that example', () => {
    const ports = agentPorts();
    const names = {
      ...ports.content.names,
      jobs: ['soldier_sword_short'],
      buildings: ['barracks'],
      buildingSets: ['viking'],
      buildingLooks: [{ houseType: 'barracks', set: 'viking', stages: 2 }],
    };
    const index = catalogueIndex({ ...ports, content: { ...ports.content, names } });
    const example = (name: string): unknown => {
      const entry = index.entries.find((item) => item.entry.name === name)?.entry;
      return JSON.parse(entry?.example ?? 'null');
    };
    expect(example('spawnBuilding')).toMatchObject({ houseType: 'barracks', set: 'viking' });
    expect(example('spawnBuilding')).not.toHaveProperty('stage');
    expect(example('tradedGoodsAmount')).toMatchObject({ seat: 2, from: 0 });
    expect(example('regroupVehicles')).toMatchObject({ vehicles: 'gv1', into: 'gv2' });
    expect(example('unlockMap')).toEqual({ kind: 'unlockMap', map: { campaign: 1, mission: 3 } });
    // A profession line names no weapon, which the loader refuses there.
    for (const kind of ['professionDiscovered', 'allowProfession', 'discoverProfession'])
      expect(example(kind)).not.toHaveProperty('figure.weapon');
    expect(example('spawnPeople')).toHaveProperty('figure.weapon', 'sword_short');
    const behavior = entries.find((entry) => entry.name === 'setBuildingBehavior');
    expect(JSON.parse(behavior?.example ?? 'null')).toMatchObject({ trait: 'indestructible', active: true });
    expect(behavior?.sentence).toBe('setBuildingBehavior buildings={buildings} trait={trait} (shielded)');
  });

  it('says which of the editor shortcuts write a kind', () => {
    const stance = entries.find((entry) => entry.name === 'setStance');
    expect(stance?.notes.join(' ')).toContain('"bothWays"');
    const allow = entries.find((entry) => entry.name === 'allowHouseType');
    expect(allow?.notes.join(' ')).toContain('allowHouseType and discoverHouseType');
  });
});
