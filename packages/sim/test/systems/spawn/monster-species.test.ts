import { type ContentSet, MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Health, Monster, Position, playerTally, Settler, Stance } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { nodeOfPosition } from '../../../src/nav/halfcell.js';
import { reap } from '../../../src/systems/lifecycle/death.js';
import {
  heldJobOf,
  isFighter,
  isMonster,
  isSoldier,
  MILITARY_MODE,
  personJobOf,
  playedJobOf,
} from '../../../src/systems/readviews/index.js';
import { GossipCandidates } from '../../../src/systems/social/gossip/candidates.js';
import { spawnSettler } from '../../../src/systems/spawn/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * A monster is a person of a monster tribe holding a species and no profession: the forms of one tribe
 * are its species, each played as its own job, the weresnake's lion, wolf and bear as soldier classes
 * and its sheep and chicken as trades. What a form is (fighter, soldier, start stance, pool, hide) is its
 * species' row; what it draws and swings with is its played job's rows.
 */

const WERESNAKE_TRIBE = 5;
const OTHER_MONSTER_TRIBE = 16;
const VIKING = 1;
const P0 = 0;
const IDLE = 0;
const SOLDIER = 31;
const SPEAR_CLASS = 32;
const BREEDER = 16;
const FARMER = 18;
const SNAKE_HITPOINTS = 9000;
const SPECIES = { weresnake: 2, lion: 3, sheep: 4, chicken: 5 } as const;

function formContent(): ContentSet {
  const base = testContent();
  const snake = { tribe: WERESNAKE_TRIBE, startsInAttack: true, hide: true, hitpoints: SNAKE_HITPOINTS };
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [
        ...base.jobs,
        { typeId: SPEAR_CLASS, id: 'soldier_spear_wooden', baseJob: SOLDIER },
        { typeId: BREEDER, id: 'breeder' },
      ],
      tribes: [
        ...base.tribes,
        {
          typeId: WERESNAKE_TRIBE,
          id: 'weresnake',
          kind: 'monster',
          monster: {
            startsInAttack: true,
            hide: true,
            hitpoints: SNAKE_HITPOINTS,
            forms: [
              { jobType: SOLDIER, species: 'weresnake' },
              { jobType: SPEAR_CLASS, species: 'weresnake_lion' },
              { jobType: BREEDER, species: 'weresnake_sheep' },
              { jobType: FARMER, species: 'weresnake_chicken' },
            ],
          },
        },
      ],
      species: [
        ...base.species,
        { typeId: SPECIES.weresnake, id: 'weresnake', playedJob: SOLDIER, fights: true, ...snake },
        { typeId: SPECIES.lion, id: 'weresnake_lion', playedJob: SPEAR_CLASS, fights: true, ...snake },
        { typeId: SPECIES.sheep, id: 'weresnake_sheep', playedJob: BREEDER, fights: false, ...snake },
        { typeId: SPECIES.chicken, id: 'weresnake_chicken', playedJob: FARMER, fights: false, ...snake },
      ],
    }),
  );
}

function sim(): Simulation {
  return new Simulation({ seed: 3, content: formContent(), map: grassNodeMap(8, 8) });
}

function spawn(
  s: Simulation,
  fields: { jobType?: number; tribe: number; species?: number; stage?: 'child'; behaviourFlags?: number },
  x = 2,
): Entity | null {
  return spawnSettler(s.world, ctxOf(s), { kind: 'spawnSettler', x, y: 2, owner: P0, ...fields });
}

describe('a monster of a species', () => {
  it('refuses a species beside a job or a stage, one of another tribe or unknown, and a monster tribe without one', () => {
    const s = sim();
    expect(spawn(s, { jobType: SOLDIER, tribe: WERESNAKE_TRIBE, species: SPECIES.weresnake })).toBeNull();
    expect(spawn(s, { jobType: IDLE, tribe: WERESNAKE_TRIBE, species: SPECIES.weresnake })).toBeNull();
    expect(spawn(s, { tribe: WERESNAKE_TRIBE, species: SPECIES.weresnake, stage: 'child' })).toBeNull();
    expect(spawn(s, { tribe: OTHER_MONSTER_TRIBE, species: SPECIES.weresnake })).toBeNull();
    expect(spawn(s, { tribe: WERESNAKE_TRIBE, species: 99 })).toBeNull();
    expect(spawn(s, { jobType: SOLDIER, tribe: WERESNAKE_TRIBE })).toBeNull();
    expect(spawn(s, { tribe: VIKING, species: SPECIES.weresnake })).toBeNull();
    expect(spawn(s, { tribe: VIKING })).toBeNull();
  });

  it('holds its species and no profession, and plays and rules as its species says', () => {
    const s = sim();
    const forms = Object.values(SPECIES).map((species, at) => {
      const e = spawn(s, { tribe: WERESNAKE_TRIBE, species }, 1 + at);
      if (e === null) throw new Error(`species ${species} refused`);
      return e;
    });
    const [snake, lion, sheep, chicken] = forms as [Entity, Entity, Entity, Entity];
    const read = (e: Entity) => ({
      job: s.world.get(e, Settler).jobType,
      species: s.world.get(e, Monster).species,
      played: playedJobOf(s.world, s.content, e),
      person: personJobOf(s.world, s.content, e),
      held: heldJobOf(s.world, s.content, e),
      fighter: isFighter(s.world, s.content, e),
      soldier: isSoldier(s.world, s.content, e),
      stance: s.world.get(e, Stance).mode,
      pool: s.world.get(e, Health).max,
    });
    const fighting = {
      job: null,
      fighter: true,
      soldier: true,
      stance: MILITARY_MODE.ATTACK,
      pool: SNAKE_HITPOINTS,
    };
    const harmless = {
      job: null,
      fighter: false,
      soldier: false,
      stance: MILITARY_MODE.IGNORE,
      pool: SNAKE_HITPOINTS,
    };
    expect(read(snake)).toEqual({
      ...fighting,
      species: SPECIES.weresnake,
      played: SOLDIER,
      person: SOLDIER,
      held: SOLDIER,
    });
    expect(read(lion)).toEqual({
      ...fighting,
      species: SPECIES.lion,
      played: SPEAR_CLASS,
      person: SPEAR_CLASS,
      held: SPEAR_CLASS,
    });
    expect(read(sheep)).toEqual({
      ...harmless,
      species: SPECIES.sheep,
      played: BREEDER,
      person: BREEDER,
      held: BREEDER,
    });
    expect(read(chicken)).toEqual({
      ...harmless,
      species: SPECIES.chicken,
      played: FARMER,
      person: FARMER,
      held: FARMER,
    });
    expect(forms.every((e) => isMonster(s.world, e))).toBe(true);
    expect(s.checkInvariants()).toEqual([]);
  });

  it('starts a fighting form in DEFEND when its map asks, and counts only the fighting forms as dead soldiers', () => {
    const s = sim();
    const defending = spawn(s, {
      tribe: WERESNAKE_TRIBE,
      species: SPECIES.lion,
      behaviourFlags: MISSION_BEHAVIOUR.SPAWNS_DEFENDING,
    });
    const sheep = spawn(s, { tribe: WERESNAKE_TRIBE, species: SPECIES.sheep }, 4);
    if (defending === null || sheep === null) throw new Error('form refused');
    expect(s.world.get(defending, Stance).mode).toBe(MILITARY_MODE.DEFEND);
    reap(s.world, ctxOf(s), defending);
    reap(s.world, ctxOf(s), sheep);
    expect(playerTally(s.world, P0)).toMatchObject({ humansDied: 2, soldiersDied: 1, humansKilled: 0 });
  });

  it('gossips as a man of the job its species is played as: a harmless form chats, a fighting one does not', () => {
    const s = sim();
    const sheep = spawn(s, { tribe: WERESNAKE_TRIBE, species: SPECIES.sheep }, 2);
    const lion = spawn(s, { tribe: WERESNAKE_TRIBE, species: SPECIES.lion }, 2);
    if (sheep === null || lion === null) throw new Error('form refused');
    const at = s.world.get(sheep, Position);
    const node = nodeOfPosition(at.x, at.y);
    const seen: Entity[] = [];
    new GossipCandidates(s.world, s.content).ensure().nearest(node.hx, node.hy, 0, 0, (e) => {
      seen.push(e);
      return false;
    });
    expect(seen).toEqual([sheep]);
  });
});
