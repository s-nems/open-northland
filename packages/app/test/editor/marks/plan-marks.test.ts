import type { ComputerSeat, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { planMarks } from '../../../src/editor/marks/plan-marks.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';

const RED = 0xc4161c;
const words = { map: editorMessages.players.plan.map, vocabulary: editorMessages.rules.vocabulary };
const script: Pick<ScriptDocument, 'places'> = {
  places: [
    { id: 'a1', kind: 'area', hx: 10, hy: 12, range: 4 },
    { id: 'a2', kind: 'area', hx: 40, hy: 30, range: 6 },
    { id: 'p1', kind: 'point', hx: 20, hy: 18 },
  ],
};

describe('the marks of a computer plan', () => {
  it('outlines defended and attacked areas with their soldier bounds, badges a conditional task with its condition and leaves out what never runs', () => {
    const plan: ComputerSeat = {
      seat: 2,
      idleArea: 'a2',
      conditions: [
        { id: 'c0', kind: 'always' },
        { id: 'c4', kind: 'timeSinceStart', seconds: 60, label: 'Wave' },
      ],
      tasks: [
        { kind: 'defend', weight: 1, condition: 'always', area: 'a1', soldiers: { min: 2, max: 4 } },
        { kind: 'defend', weight: 1, condition: 'never', area: 'a2', soldiers: { min: 1 } },
        {
          kind: 'attack',
          weight: 1,
          condition: 'c4',
          area: 'a2',
          rally: 'p1',
          orders: 'attack',
          soldiers: { min: 3 },
        },
        {
          kind: 'spawnPeople',
          weight: 1,
          condition: 'c0',
          figure: { tribe: 't', profession: 'j' },
          point: 'p1',
          into: 'none',
          count: 5,
        },
      ],
    };
    const shared = { colour: RED };
    expect(planMarks(plan, script, RED, words)).toEqual([
      {
        ...shared,
        kind: 'area',
        place: 'a2',
        hx: 40,
        hy: 30,
        range: 6,
        look: 'post',
        label: null,
        badge: null,
      },
      {
        ...shared,
        kind: 'area',
        place: 'a1',
        hx: 10,
        hy: 12,
        range: 4,
        look: 'standing',
        label: '2-4',
        badge: null,
      },
      {
        ...shared,
        kind: 'area',
        place: 'a2',
        hx: 40,
        hy: 30,
        range: 6,
        look: 'conditional',
        label: '3+',
        badge: '"Wave"',
      },
      {
        ...shared,
        kind: 'arrow',
        from: { hx: 20, hy: 18 },
        to: { hx: 40, hy: 30, range: 6 },
        look: 'conditional',
      },
      {
        ...shared,
        kind: 'point',
        role: 'rally',
        hx: 20,
        hy: 18,
        look: 'conditional',
        label: null,
        badge: null,
      },
      {
        ...shared,
        kind: 'point',
        role: 'spawn',
        hx: 20,
        hy: 18,
        look: 'conditional',
        label: '+5',
        badge: 'condition 1',
      },
    ]);
  });
});
