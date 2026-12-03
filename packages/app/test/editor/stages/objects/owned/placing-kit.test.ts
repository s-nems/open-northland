import { describe, expect, it } from 'vitest';
import { takenKit, withKit } from '../../../../../src/editor/stages/objects/owned/placing-kit.js';

const MAIL = { armor: 'armor_chain' } as const;

describe('the kit „Postaw” places people with', () => {
  it('leaves a soldier the weapon of his class beside the goods, and a civilian only the goods', () => {
    const archer = {
      kind: 'person',
      seat: 0,
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    } as const;
    expect(withKit(archer, { equipment: MAIL })).toEqual({
      ...archer,
      equipment: { weapon: 'bow_long', ...MAIL },
    });
    // A kit taken off a swordsman never hands his sword to another class.
    const taken = takenKit({
      id: 'u1',
      kind: 'person',
      hx: 1,
      hy: 1,
      seat: 0,
      profession: 'soldier',
      equipment: { weapon: 'sword_long', ...MAIL },
      behavior: ['uncontrollable', 'idle'],
    });
    expect(taken).toMatchObject({ equipment: MAIL, behavior: ['uncontrollable'] });
    expect(withKit(archer, { equipment: taken.equipment })).toMatchObject({
      equipment: { weapon: 'bow_long', ...MAIL },
    });
    const carrier = { kind: 'person', seat: 0, profession: 'carrier' } as const;
    expect(withKit(carrier, {})).toEqual(carrier);
  });

  it('gives a monster the body and the orders, never goods', () => {
    const monster = { kind: 'monster', seat: 0, species: 'werewolf' } as const;
    expect(withKit(monster, { equipment: MAIL, hitpoints: 9000, behavior: ['uncontrollable'] })).toEqual({
      ...monster,
      hitpoints: 9000,
      behavior: ['uncontrollable'],
    });
    expect(
      takenKit({ id: 'u2', kind: 'monster', hx: 2, hy: 2, seat: 0, species: 'werewolf', scalePct: 150 }),
    ).toMatchObject({ equipment: undefined, scalePct: 150 });
  });
});
