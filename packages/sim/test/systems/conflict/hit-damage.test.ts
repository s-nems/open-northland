import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Anger,
  Building,
  diplomacyStance,
  Health,
  Monster,
  Owner,
  Position,
  SettlerProgress,
  setCustomRules,
  setDiplomacyStance,
  WALK_DIRECTION,
  type WalkDirection,
  WalkFacing,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, Simulation } from '../../../src/index.js';
import {
  HEX_HEADING,
  hexHeadingBetween,
  hexNeighboursOf,
  positionOfNode,
} from '../../../src/nav/halfcell.js';
import { targetMaterial, weaponDamageVsTarget } from '../../../src/systems/conflict/weapons.js';
import {
  ARMOR_MATERIAL,
  MONSTER_DAMAGE_COLUMN,
  WEAPON_MAIN_TYPE,
  WILDLIFE_DAMAGE_COLUMN,
} from '../../../src/systems/index.js';
import { landedDamage } from '../../../src/systems/settlers/atomics/effects/combat/hit/damage.js';
import type { PendingHitReaction } from '../../../src/systems/settlers/atomics/effects/combat/hit/reaction.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import {
  ARMOR_BLOCKING,
  CHAIN_CLASS,
  combatCadenceContent,
  ctxOf,
  fighterAtNode,
  grass,
  OTHER,
  SAXON,
  VIKING,
  WOLF_TRIBE,
  WOMAN,
} from './combat-cadence/support.js';

// The victim stands on an even-row node; its six map-point neighbours, in `hexNeighboursOf` order.
const VICTIM = { hx: 4, hy: 4 } as const;
const [EAST, WEST, NORTH_WEST, NORTH_EAST, SOUTH_WEST, SOUTH_EAST] = hexNeighboursOf(VICTIM.hx, VICTIM.hy);
const BASE = 1000;
/** A provoked beast's anger span in ticks. */
const ANGRY_TICKS = 10;

function setup(): { sim: Simulation; striker: Entity } {
  const sim = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(6, 6) });
  return { sim, striker: fighterAtNode(sim, 0, 0, VIKING, WOMAN) };
}

function facing(sim: Simulation, e: Entity, direction: WalkDirection): void {
  sim.world.add(e, WalkFacing, { direction, target: direction });
}

function blowFrom(
  sim: Simulation,
  striker: Entity,
  victim: Entity,
  node: { hx: number; hy: number } | undefined,
) {
  if (node === undefined) throw new Error('missing neighbour');
  return landedDamage(sim.world, ctxOf(sim), striker, victim, BASE, positionOfNode(node.hx, node.hy), true)
    .damage;
}

describe('hexHeadingBetween - the map-point heading toward another node', () => {
  // Even rows, and odd rows on both column parities, where the half-node shift moves the diagonals.
  for (const centre of [VICTIM, { hx: 4, hy: 5 }, { hx: 7, hy: 3 }]) {
    it(`reads each neighbour of (${centre.hx}, ${centre.hy}) as its own heading`, () => {
      const headings = hexNeighboursOf(centre.hx, centre.hy).map((n) =>
        hexHeadingBetween(centre.hx, centre.hy, n.hx, n.hy),
      );
      expect(headings).toEqual([
        HEX_HEADING.E,
        HEX_HEADING.W,
        HEX_HEADING.NW,
        HEX_HEADING.NE,
        HEX_HEADING.SW,
        HEX_HEADING.SE,
      ]);
    });
  }

  it('reads straight north as NE, straight south as SW and the same node as E', () => {
    expect(hexHeadingBetween(4, 4, 4, 2)).toBe(HEX_HEADING.NE);
    expect(hexHeadingBetween(4, 4, 4, 6)).toBe(HEX_HEADING.SW);
    expect(hexHeadingBetween(4, 4, 4, 4)).toBe(HEX_HEADING.E);
  });
});

describe('landedDamage - a person struck from each side', () => {
  it('lands x1 from the front and front sides, x1.25 from the back sides, x1.5 from behind', () => {
    const { sim, striker } = setup();
    const victim = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, OTHER, null);
    facing(sim, victim, WALK_DIRECTION.E);
    expect(blowFrom(sim, striker, victim, EAST)).toBe(BASE);
    expect(blowFrom(sim, striker, victim, NORTH_EAST)).toBe(BASE);
    expect(blowFrom(sim, striker, victim, SOUTH_EAST)).toBe(BASE);
    expect(blowFrom(sim, striker, victim, NORTH_WEST)).toBe(1250);
    expect(blowFrom(sim, striker, victim, SOUTH_WEST)).toBe(1250);
    expect(blowFrom(sim, striker, victim, WEST)).toBe(1500);
  });

  it('bins the difference wrapped around the ring, so both sides count alike', () => {
    const { sim, striker } = setup();
    const victim = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, OTHER, null);
    facing(sim, victim, WALK_DIRECTION.NE); // heading 5: E (0) is one step away across the wrap
    expect(blowFrom(sim, striker, victim, EAST)).toBe(BASE);
    expect(blowFrom(sim, striker, victim, SOUTH_EAST)).toBe(1250);
    expect(blowFrom(sim, striker, victim, SOUTH_WEST)).toBe(1500);
  });

  it('reads a north facing as NE and a south facing as SW', () => {
    const { sim, striker } = setup();
    const north = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, OTHER, null);
    facing(sim, north, WALK_DIRECTION.N);
    expect(blowFrom(sim, striker, north, SOUTH_WEST)).toBe(1500);
    sim.world.mut(north, WalkFacing).direction = WALK_DIRECTION.S;
    expect(blowFrom(sim, striker, north, NORTH_EAST)).toBe(1500);
  });

  it('counts a person that never turned as facing SW, where every person starts', () => {
    const { sim, striker } = setup();
    const victim = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, OTHER, null);
    expect(blowFrom(sim, striker, victim, SOUTH_WEST)).toBe(BASE);
    expect(blowFrom(sim, striker, victim, EAST)).toBe(1250);
    expect(blowFrom(sim, striker, victim, NORTH_EAST)).toBe(1500);
  });

  it("takes the armor's blockingValue off after the direction multiplier, and nothing lands at or below 0", () => {
    const { sim, striker } = setup();
    const victim = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, OTHER, null, { armorClass: CHAIN_CLASS });
    facing(sim, victim, WALK_DIRECTION.E);
    expect(blowFrom(sim, striker, victim, WEST)).toBe((BASE * 3) / 2 - ARMOR_BLOCKING);
    const from = positionOfNode(VICTIM.hx + 1, VICTIM.hy);
    expect(landedDamage(sim.world, ctxOf(sim), striker, victim, ARMOR_BLOCKING, from, true).damage).toBe(0);
  });
});

describe('landedDamage - animals and buildings', () => {
  it('an animal presents the leather material and takes a blow from any side with no blockingValue', () => {
    const { sim, striker } = setup();
    const wolf = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, WOLF_TRIBE, null, { armorClass: CHAIN_CLASS });
    expect(targetMaterial(sim.world, ctxOf(sim), wolf)).toBe(ARMOR_MATERIAL.LEATHER);
    expect(blowFrom(sim, striker, wolf, WEST)).toBe(BASE);
  });

  it("an animal takes a weapon's animal column, the leather one where the weapon has none", () => {
    const { sim } = setup();
    const wolf = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, WOLF_TRIBE, null);
    const leather = targetMaterial(sim.world, ctxOf(sim), wolf);
    const bow = { damage: { [String(ARMOR_MATERIAL.LEATHER)]: 245, [String(WILDLIFE_DAMAGE_COLUMN)]: 525 } };
    expect(weaponDamageVsTarget(sim.world, sim.content, bow, wolf, leather)).toBe(525);
    expect(
      weaponDamageVsTarget(
        sim.world,
        sim.content,
        { damage: { [String(ARMOR_MATERIAL.LEATHER)]: 245 } },
        wolf,
        leather,
      ),
    ).toBe(245);
  });

  it("a monster with a hide takes a weapon's monster column, the column of its armour otherwise", () => {
    const WERESNAKE = 5;
    const DRAGON = 42;
    const SOLDIER_JOB = 31;
    const [SNAKE_SPECIES, DRAGON_SPECIES] = [1, 2];
    const formOf = (species: string) => ({ forms: [{ jobType: SOLDIER_JOB, species }] });
    const base = combatCadenceContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        tribes: [
          ...base.tribes,
          {
            typeId: WERESNAKE,
            id: 'weresnake',
            kind: 'monster',
            monster: { ...formOf('weresnake'), hide: true },
          },
          { typeId: DRAGON, id: 'dragon', kind: 'monster', monster: formOf('dragon') },
        ],
        species: [
          {
            typeId: SNAKE_SPECIES,
            id: 'weresnake',
            tribe: WERESNAKE,
            playedJob: SOLDIER_JOB,
            fights: true,
            hide: true,
          },
          { typeId: DRAGON_SPECIES, id: 'dragon', tribe: DRAGON, playedJob: SOLDIER_JOB, fights: true },
        ],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grass(6, 6) });
    const snake = fighterAtNode(sim, VICTIM.hx, VICTIM.hy, WERESNAKE, null);
    sim.world.add(snake, Monster, { species: SNAKE_SPECIES });
    const dragon = fighterAtNode(sim, 0, 4, DRAGON, null);
    sim.world.add(dragon, Monster, { species: DRAGON_SPECIES });
    const bare = targetMaterial(sim.world, ctxOf(sim), snake);
    const spear = { damage: { [String(bare)]: 500, [String(MONSTER_DAMAGE_COLUMN)]: 750 } };
    expect(weaponDamageVsTarget(sim.world, content, spear, snake, bare)).toBe(750);
    expect(weaponDamageVsTarget(sim.world, content, { damage: { [String(bare)]: 500 } }, snake, bare)).toBe(
      500,
    );
    expect(weaponDamageVsTarget(sim.world, content, spear, dragon, bare)).toBe(500);
  });

  it('a building takes the house column, a zero base does nothing, and no side or armor counts', () => {
    const { sim, striker } = setup();
    const house = sim.world.create();
    sim.world.add(house, Position, positionOfNode(VICTIM.hx, VICTIM.hy));
    sim.world.add(house, Building, {
      ...standingHouse(sim.content, 1, VIKING),
      built: fx.fromInt(0),
      level: 0,
    });
    sim.world.add(house, Health, { hitpoints: BASE, max: BASE });
    expect(targetMaterial(sim.world, ctxOf(sim), house)).toBe(ARMOR_MATERIAL.HOUSE);
    expect(blowFrom(sim, striker, house, WEST)).toBe(BASE);
    const from = positionOfNode(VICTIM.hx + 1, VICTIM.hy);
    expect(landedDamage(sim.world, ctxOf(sim), striker, house, 0, from, true).damage).toBe(0);
  });
});

describe('resolveCombatHit - a blow that does no damage', () => {
  const ATTACKER_PLAYER = 0;
  const VICTIM_PLAYER = 1;
  const swing = (damage: number) => ({ damage, weaponMainType: WEAPON_MAIN_TYPE.SPEAR, hitSoundType: 1 });

  function armoredPair(): { sim: Simulation; striker: Entity; victim: Entity } {
    const { sim, striker } = setup();
    const victim = fighterAtNode(sim, 1, 0, OTHER, null, { armorClass: CHAIN_CLASS, hitpoints: BASE });
    sim.world.add(striker, Owner, { player: ATTACKER_PLAYER });
    sim.world.add(victim, Owner, { player: VICTIM_PLAYER });
    setDiplomacyStance(sim.world, VICTIM_PLAYER, ATTACKER_PLAYER, 'neutral');
    return { sim, striker, victim };
  }

  it('is silent, earns nothing and is no attack when the armor takes it all', () => {
    const { sim, striker, victim } = armoredPair();
    const landed = resolveCombatHit(
      sim.world,
      ctxOf(sim),
      striker,
      victim,
      swing(ARMOR_BLOCKING),
      [],
      'melee',
    );
    expect(landed).toBeNull();
    expect(sim.world.get(victim, Health).hitpoints).toBe(BASE);
    expect(sim.events.current().filter((ev) => ev.kind === 'combatHit')).toEqual([]);
    expect(sim.world.get(striker, SettlerProgress).experience.size).toBe(0);
    expect(diplomacyStance(sim.world, VICTIM_PLAYER, ATTACKER_PLAYER)).toBe('neutral');

    expect(
      resolveCombatHit(sim.world, ctxOf(sim), striker, victim, swing(ARMOR_BLOCKING + 1), [], 'melee'),
    ).toEqual({ damage: 1, targetMaxHealth: BASE, targetIdentity: { tribe: OTHER, jobType: null } });
    expect(sim.events.current().filter((ev) => ev.kind === 'combatHit')).toMatchObject([
      { damage: 1, targetMaxHealth: BASE },
    ]);
    expect(diplomacyStance(sim.world, VICTIM_PLAYER, ATTACKER_PLAYER)).toBe('enemy');
  });

  it('still angers a beast and makes a person react, as the original does whatever the damage', () => {
    const { sim, striker } = setup();
    // A civilian, whose tribe binds the stagger clip a blow plays on it.
    const civilian = fighterAtNode(sim, 1, 0, SAXON, WOMAN, { armorClass: CHAIN_CLASS, hitpoints: BASE });
    const reactions: PendingHitReaction[] = [];
    resolveCombatHit(sim.world, ctxOf(sim), striker, civilian, swing(ARMOR_BLOCKING), reactions, 'melee');
    expect(sim.world.get(civilian, Health).hitpoints).toBe(BASE);
    expect(reactions).toHaveLength(1);

    const base = combatCadenceContent();
    const provokable = parseContentSet({
      ...base,
      animals: base.animals.map((a) => ({ ...a, getAngry: true, angryGameTime: ANGRY_TICKS })),
    });
    const wild = new Simulation({ seed: 1, content: provokable, map: grass(6, 6) });
    const hunter = fighterAtNode(wild, 0, 0, VIKING, WOMAN);
    const wolf = fighterAtNode(wild, 1, 0, WOLF_TRIBE, null, { hitpoints: BASE });
    resolveCombatHit(wild.world, ctxOf(wild), hunter, wolf, swing(0), [], 'melee');
    expect(wild.world.get(wolf, Health).hitpoints).toBe(BASE);
    expect(wild.world.has(wolf, Anger)).toBe(true);
  });

  it('does nothing at all to a building whose column is zero', () => {
    const { sim, striker } = setup();
    const house = sim.world.create();
    sim.world.add(house, Position, positionOfNode(1, 0));
    sim.world.add(house, Building, {
      ...standingHouse(sim.content, 1, VIKING),
      built: fx.fromInt(0),
      level: 0,
    });
    sim.world.add(house, Health, { hitpoints: BASE, max: BASE });
    expect(resolveCombatHit(sim.world, ctxOf(sim), striker, house, swing(0), [], 'melee')).toBeNull();
    expect(sim.world.get(house, Health).hitpoints).toBe(BASE);
    expect(sim.events.current()).toEqual([]);
  });
});

describe('resolveCombatHit - the damage rules', () => {
  const HUMAN_SEAT = 0;
  const AI_SEAT = 1;
  const VICTIM_SEAT = 2;
  const AI_DAMAGE_PCT = 50;
  const PLAYER_DAMAGE_PCT = 200;
  const LOWEST_DAMAGE_PCT = 10;
  const VICTIM_POOL = 5000;
  const swing = (damage: number, side?: number | null) => ({
    damage,
    weaponMainType: WEAPON_MAIN_TYPE.SPEAR,
    hitSoundType: 1,
    ...(side === undefined ? {} : { side }),
  });

  function ruled(): { sim: Simulation; striker: Entity; victim: () => Entity } {
    const { sim, striker } = setup();
    setCustomRules(sim.world, {
      aiDamagePct: AI_DAMAGE_PCT,
      playerDamagePct: PLAYER_DAMAGE_PCT,
      aiSeats: [AI_SEAT],
    });
    const victim = (): Entity => {
      const e = fighterAtNode(sim, 1, 0, OTHER, null, { hitpoints: VICTIM_POOL });
      sim.world.add(e, Owner, { player: VICTIM_SEAT });
      return e;
    };
    return { sim, striker, victim };
  }

  const taken = (sim: Simulation, victim: Entity): number =>
    VICTIM_POOL - sim.world.get(victim, Health).hitpoints;

  it("scales a melee blow by its striker's seat: the AI rule for a machine seat, the player rule otherwise", () => {
    // A fresh striker each, since a landed blow trains him.
    const dealtBy = (seat: number): number => {
      const { sim, striker, victim } = ruled();
      sim.world.add(striker, Owner, { player: seat });
      const struck = victim();
      resolveCombatHit(sim.world, ctxOf(sim), striker, struck, swing(BASE), [], 'melee');
      return taken(sim, struck);
    };
    expect(dealtBy(AI_SEAT)).toBe((BASE * AI_DAMAGE_PCT) / 100);
    expect(dealtBy(HUMAN_SEAT)).toBe((BASE * PLAYER_DAMAGE_PCT) / 100);
  });

  it('scales a shot by the side it flies for, whoever is named as its striker, and an ownerless one not at all', () => {
    const { sim, striker, victim } = ruled();
    sim.world.add(striker, Owner, { player: HUMAN_SEAT });
    const byAi = victim();
    resolveCombatHit(sim.world, ctxOf(sim), striker, byAi, swing(BASE, AI_SEAT), [], 'projectile');
    expect(taken(sim, byAi)).toBe((BASE * AI_DAMAGE_PCT) / 100);
    const unowned = victim();
    resolveCombatHit(sim.world, ctxOf(sim), striker, unowned, swing(BASE, null), [], 'projectile');
    expect(taken(sim, unowned)).toBe(BASE);
  });

  it('keeps a blow that lands at least one hitpoint, so it still provokes', () => {
    const { sim, striker } = setup();
    setCustomRules(sim.world, { playerDamagePct: LOWEST_DAMAGE_PCT });
    const victim = fighterAtNode(sim, 1, 0, OTHER, null, { armorClass: CHAIN_CLASS, hitpoints: BASE });
    sim.world.add(striker, Owner, { player: HUMAN_SEAT });
    sim.world.add(victim, Owner, { player: VICTIM_SEAT });
    setDiplomacyStance(sim.world, VICTIM_SEAT, HUMAN_SEAT, 'neutral');
    // One hitpoint past the armor at the standard; a tenth of it would round to nothing.
    const wound = resolveCombatHit(
      sim.world,
      ctxOf(sim),
      striker,
      victim,
      swing(ARMOR_BLOCKING + 1),
      [],
      'melee',
    );
    expect(wound).toMatchObject({ damage: 1 });
    expect(diplomacyStance(sim.world, VICTIM_SEAT, HUMAN_SEAT)).toBe('enemy');
  });

  it('lands on a building by the same rule', () => {
    const { sim, striker } = ruled();
    sim.world.add(striker, Owner, { player: AI_SEAT });
    const house = sim.world.create();
    sim.world.add(house, Position, positionOfNode(1, 0));
    sim.world.add(house, Building, {
      ...standingHouse(sim.content, 1, VIKING),
      built: fx.fromInt(1),
      level: 0,
    });
    sim.world.add(house, Health, { hitpoints: VICTIM_POOL, max: VICTIM_POOL });
    resolveCombatHit(sim.world, ctxOf(sim), striker, house, swing(BASE), [], 'melee');
    expect(sim.world.get(house, Health).hitpoints).toBe(VICTIM_POOL - (BASE * AI_DAMAGE_PCT) / 100);
  });
});
