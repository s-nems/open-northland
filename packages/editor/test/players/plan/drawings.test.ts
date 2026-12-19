import type { ComputerSeat, Place } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { planDrawings } from '../../../src/players/plan/drawings.js';

const places: readonly Place[] = [
  { id: 'a1', kind: 'area', hx: 10, hy: 12, range: 4 },
  { id: 'a2', kind: 'area', hx: 40, hy: 30, range: 6 },
  { id: 'p1', kind: 'point', hx: 20, hy: 18 },
  {
    id: 'rt1',
    kind: 'route',
    nodes: [
      { hx: 2, hy: 4 },
      { hx: 14, hy: 4 },
      { hx: 14, hy: 16 },
    ],
  },
];

const soldiers = { min: 2, max: 4 };

describe('a computer plan on the map', () => {
  it('draws the post, then each task on a place, with when it runs', () => {
    const plan: ComputerSeat = {
      seat: 3,
      idleArea: 'a2',
      conditions: [],
      tasks: [
        { kind: 'defend', weight: 1, condition: 'always', area: 'a1', soldiers },
        {
          kind: 'attack',
          weight: 1,
          condition: 'c5',
          area: 'a2',
          rally: 'p1',
          orders: 'attack',
          soldiers: { min: 3 },
        },
        {
          kind: 'spawnPeople',
          condition: 'always',
          figure: { tribe: 't', profession: 'j' },
          point: 'p1',
          into: 'none',
          count: 6,
        },
        { kind: 'setStance', condition: 'always', to: 1, stance: 'enemy' },
        { kind: 'disband', condition: 'c5' },
        {
          kind: 'attackSeat',
          weight: 1,
          condition: 'always',
          rally: 'p1',
          target: 1,
          orders: 'attack',
          soldiers,
        },
        {
          kind: 'patrol',
          weight: 1,
          condition: 'c5',
          route: 'rt1',
          orders: 'attack',
          soldiers,
        },
        { kind: 'build', condition: 'always', houseType: 'h', area: 'a1' },
        {
          kind: 'landing',
          weight: 1,
          condition: 'always',
          area: 'a2',
          rally: null,
          landAt: 'p1',
          orders: 'attack',
          soldiers,
        },
      ],
    };
    expect(planDrawings(plan, places)).toEqual([
      { kind: 'idleArea', area: { place: 'a2', hx: 40, hy: 30, range: 6 } },
      {
        kind: 'defend',
        task: 0,
        hold: { kind: 'standing' },
        area: { place: 'a1', hx: 10, hy: 12, range: 4 },
        soldiers,
      },
      {
        kind: 'attack',
        task: 1,
        hold: { kind: 'conditional', condition: 'c5' },
        rally: { place: 'p1', hx: 20, hy: 18, range: 0 },
        target: { place: 'a2', hx: 40, hy: 30, range: 6 },
        soldiers: { min: 3 },
      },
      {
        kind: 'spawnPeople',
        task: 2,
        hold: { kind: 'standing' },
        point: { place: 'p1', hx: 20, hy: 18, range: 0 },
        count: 6,
      },
      {
        kind: 'attackSeat',
        task: 5,
        hold: { kind: 'standing' },
        rally: { place: 'p1', hx: 20, hy: 18, range: 0 },
        soldiers,
      },
      {
        kind: 'patrol',
        task: 6,
        hold: { kind: 'conditional', condition: 'c5' },
        points: [
          { place: 'rt1', hx: 2, hy: 4, range: 0 },
          { place: 'rt1', hx: 14, hy: 4, range: 0 },
          { place: 'rt1', hx: 14, hy: 16, range: 0 },
        ],
        soldiers,
      },
      {
        kind: 'build',
        task: 7,
        hold: { kind: 'standing' },
        area: { place: 'a1', hx: 10, hy: 12, range: 4 },
        count: 1,
      },
      {
        kind: 'landing',
        task: 8,
        hold: { kind: 'standing' },
        rally: null,
        landAt: { place: 'p1', hx: 20, hy: 18, range: 0 },
        target: { place: 'a2', hx: 40, hy: 30, range: 6 },
        soldiers,
      },
    ]);
  });

  it('marks a task that never runs inactive and an unfilled condition conditional', () => {
    const plan: ComputerSeat = {
      seat: 3,
      conditions: [],
      tasks: [
        { kind: 'defend', weight: 1, condition: 'always', inactive: true, area: 'a1', soldiers },
        { kind: 'defend', weight: 1, condition: 'never', area: 'a1', soldiers },
        { kind: 'defend', weight: 1, condition: null, area: 'a1', soldiers },
      ],
    };
    expect(planDrawings(plan, places).map((drawing) => 'hold' in drawing && drawing.hold)).toEqual([
      { kind: 'inactive' },
      { kind: 'inactive' },
      { kind: 'conditional', condition: null },
    ]);
  });

  it('leaves out a task whose place is unfilled or gone, and keeps an attack without its rally', () => {
    const plan: ComputerSeat = {
      seat: 3,
      idleArea: null,
      conditions: [],
      tasks: [
        { kind: 'defend', weight: 1, condition: 'always', area: null, soldiers },
        { kind: 'defend', weight: 1, condition: 'always', area: 'a99', soldiers },
        { kind: 'patrol', weight: 1, condition: 'always', route: null, orders: 'attack', soldiers },
        { kind: 'patrol', weight: 1, condition: 'always', route: 'rt9', orders: 'attack', soldiers },
        {
          kind: 'attack',
          weight: 1,
          condition: 'always',
          area: null,
          rally: 'p1',
          orders: 'none',
          soldiers,
        },
        {
          kind: 'attack',
          weight: 1,
          condition: 'always',
          area: 'a1',
          rally: null,
          orders: 'none',
          soldiers,
        },
      ],
    };
    expect(planDrawings(plan, places)).toEqual([
      {
        kind: 'attack',
        task: 5,
        hold: { kind: 'standing' },
        rally: null,
        target: { place: 'a1', hx: 10, hy: 12, range: 4 },
        soldiers,
      },
    ]);
  });
});
