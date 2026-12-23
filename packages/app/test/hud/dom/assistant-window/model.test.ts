import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import {
  audienceWith,
  birthNotes,
  counterFace,
  counterFromFace,
  gearMoved,
  PressHold,
  trainingNotes,
  UNLIMITED_FACE,
} from '../../../../src/hud/dom/assistant-window/model.js';
import { assistantBookingsOf } from '../../../../src/view/assistant/bookings.js';

const finite = (value: number) => ({ value, infinite: false });
const endless = (value = 0) => ({ value, infinite: true });

describe('assistant counter faces', () => {
  it('shows ∞ over the retained value and keeps that value when ∞ is set', () => {
    expect(counterFace(endless(7))).toBe(UNLIMITED_FACE);
    expect(counterFace(finite(7))).toBe(7);
    expect(counterFromFace(finite(7), UNLIMITED_FACE)).toEqual(endless(7));
    expect(counterFromFace(endless(7), 0)).toEqual(finite(0));
  });
});

describe('assistant status notes', () => {
  it('splits a birth counter into children on the way and orders waiting for a couple', () => {
    expect(birthNotes(finite(3), 2)).toEqual([
      { key: 'expected', count: 2 },
      { key: 'needsCouple', count: 1 },
    ]);
    expect(birthNotes(finite(2), 2)).toEqual([{ key: 'expected', count: 2 }]);
  });

  it('follows recruits from the barracks to the weapon, then names what blocks the rest', () => {
    const facts = { drilling: 1, arming: 1, weaponStock: 5 };
    // A class counter's rest waits for a bare soldier before a free man.
    expect(trainingNotes(finite(4), facts)).toEqual([
      { key: 'drilling', count: 1 },
      { key: 'fetchingWeapon', count: 1 },
      { key: 'needsSoldierOrMan', count: 2 },
    ]);
    expect(trainingNotes(endless(), { drilling: 0, arming: 0, weaponStock: 5 })).toEqual([
      { key: 'needsSoldierOrMan', count: null },
    ]);
    expect(trainingNotes(finite(2), { ...facts, weaponStock: 0 })).toEqual([
      { key: 'drilling', count: 1 },
      { key: 'needsWeapon', count: 1 },
    ]);
  });

  it('says the rest waits for a weapon while the stock holds none past the booked recruits', () => {
    // Free men stand idle then: the dispatcher drafts nobody a weapon does not wait for.
    expect(trainingNotes(endless(), { drilling: 0, arming: 0, weaponStock: 0 })).toEqual([
      { key: 'needsRecruitWeapon', count: null },
    ]);
    expect(trainingNotes(endless(), { drilling: 0, arming: 2, weaponStock: 1 })).toEqual([
      { key: 'fetchingWeapon', count: 2 },
      { key: 'needsRecruitWeapon', count: null },
    ]);
    expect(trainingNotes(finite(3), { drilling: 1, arming: 0, weaponStock: 1 })).toEqual([
      { key: 'drilling', count: 1 },
      { key: 'needsRecruitWeapon', count: 2 },
    ]);
  });
});

const SEAT = 1;
const OTHER = 2;

const wife = (id: number, player: number, sex: 'female' | 'male'): Ent => ({
  id,
  components: { Owner: { player }, AssistantChildOrder: { sex } },
});
const recruit = (id: number, player: number, intent: string, armed: boolean, drilling: boolean): Ent => ({
  id,
  components: {
    Owner: { player },
    AssistantRecruit: { intent, armed },
    ...(drilling ? { TrainingOrder: { house: 0 } } : {}),
  },
});

describe('assistant bookings off the snapshot', () => {
  it("counts only the seat's own bookings, by sex and by stage", () => {
    const snapshot = snapshotOf([
      wife(1, SEAT, 'female'),
      wife(2, SEAT, 'female'),
      wife(3, SEAT, 'male'),
      wife(4, OTHER, 'female'),
      recruit(5, SEAT, 'trainSword', false, true),
      recruit(6, SEAT, 'trainSword', false, false),
      recruit(7, SEAT, 'trainSword', true, false), // armed: only the armor leg is left
      recruit(8, SEAT, 'trainSoldiers', false, true),
      recruit(9, OTHER, 'trainBow', false, true),
      recruit(10, SEAT, 'trainSoldiers', false, false), // drilled: the counter was paid at enlistment
      recruit(11, SEAT, 'mystery', false, true),
    ]);
    const bookings = assistantBookingsOf(snapshot, SEAT);
    expect(bookings.daughters).toBe(2);
    expect(bookings.sons).toBe(1);
    expect(bookings.drilling).toEqual({ trainSoldiers: 1, trainSword: 1, trainSpear: 0, trainBow: 0 });
    expect(bookings.arming).toEqual({ trainSoldiers: 0, trainSword: 1, trainSpear: 0, trainBow: 0 });
  });
});

describe("a drink or amulet row's group switches", () => {
  it("turns one group on or off, leaves the others as they were and keeps the window's order", () => {
    expect(audienceWith([], 'workers', true)).toEqual(['workers']);
    expect(audienceWith(['soldiers'], 'civilians', true)).toEqual(['civilians', 'soldiers']);
    expect(audienceWith(['civilians', 'workers', 'soldiers'], 'workers', false)).toEqual([
      'civilians',
      'soldiers',
    ]);
    expect(audienceWith(['workers'], 'workers', false)).toEqual([]);
  });
});

describe('assistant press hold', () => {
  it('lets a second quick press step on from the first before the sim shows either', () => {
    const hold = new PressHold<string, number>((a, b) => a === b);
    hold.hold('men', 1, 0, 10);
    expect(hold.shown('men', 0, 11)).toBe(1); // the first press is still travelling
    hold.hold('men', hold.shown('men', 0, 11) + 1, 0, 11);
    expect(hold.shown('men', 1, 12)).toBe(2); // the first landed, the second has not
    expect(hold.shown('men', 2, 13)).toBe(2);
    expect(hold.shown('men', 5, 14)).toBe(5); // matched once: the live value leads again
  });

  it('holds a press made away and back until both commands have landed', () => {
    const hold = new PressHold<string, boolean>((a, b) => a === b);
    hold.hold('mead', true, false, 0);
    hold.hold('mead', false, false, 1); // pressed again before the first landed
    expect(hold.shown('mead', false, 2)).toBe(false);
    expect(hold.shown('mead', true, 3)).toBe(false); // the first command landed, the second not yet
    expect(hold.shown('mead', false, 4)).toBe(false);
    expect(hold.shown('mead', true, 5)).toBe(true); // answered: the live value leads again
  });
});

describe('a gear line', () => {
  const choice = { order: [4, 3, 1, 2], off: [3] };

  it('moves a good to a place, clamped to the ends, and keeps what is off', () => {
    expect(gearMoved(choice, 2, 0)).toEqual({ order: [2, 4, 3, 1], off: [3] });
    expect(gearMoved(choice, 4, 9)).toEqual({ order: [3, 1, 2, 4], off: [3] });
    expect(gearMoved(choice, 4, -1)).toEqual(choice);
  });
});
