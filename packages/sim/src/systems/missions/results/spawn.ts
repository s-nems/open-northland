import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import { isYoungAnimalJob } from '../../readviews/index.js';
import { spawnAnimalHerd, spawnedWho, spawnSettler } from '../../spawn/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

type HumanSpawn = Extract<MissionResultOp, { opcode: 'SetHuman' | 'SetHumanX' }>;

/** Spawn `count` humans on one point through the `spawnSettler` seam: `SetHuman` places one,
 *  `SetHumanX` repeats itself. Each carries the line's object id and behaviour mask, a soldier the
 *  weapon good the line names, a civilian the stage and sex and a hero the hero it names, and each wears
 *  the look of the group it joins; a monster is of the species the line names, and holds no profession.
 *  A line that names no people makes people of its seat's. */
export function spawnScriptedHumans(pass: MissionPass, op: HumanSpawn, count: number): void {
  const wanted = Math.min(Math.max(count, 0), MISSION_SPAWN_HUMANS);
  for (let i = 0; i < wanted; i++) {
    spawnSettler(pass.world, pass.ctx, {
      kind: 'spawnSettler',
      ...spawnedWho(op.job, op.species),
      tribe: op.tribe,
      x: op.point.hx,
      y: op.point.hy,
      owner: op.player,
      membership: op.pinned === true ? 'pinned' : 'seat',
      missionId: op.humanId,
      behaviourFlags: op.behaviour,
      ...(op.weapon === undefined ? {} : { equipment: { weapon: { goodType: op.weapon } } }),
      ...(op.stage === undefined ? {} : { stage: op.stage }),
      ...(op.female === true ? { female: true } : {}),
      ...(op.hero === undefined ? {} : { hero: op.hero }),
      ...(op.palettes === undefined ? {} : { paletteRecipes: op.palettes }),
    });
  }
}

/** Spawn one animal, not a whole `maximumgroupsize` herd - a script places creatures one line at a
 *  time, as the authored `setanimal` records do, and like them it carries the line's flags word. The
 *  line's age job makes it young at `baby_animal` and grown at any other. */
export function spawnScriptedAnimal(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SetAnimal' }>,
): void {
  const age = isYoungAnimalJob(pass.ctx.content, op.job) ? 'young' : 'adult';
  const animal = {
    kind: 'spawnAnimalHerd',
    tribe: op.tribe,
    x: op.point.hx,
    y: op.point.hy,
    count: 1,
    owner: op.player,
    missionId: op.objectId,
    flags: op.behaviour,
  } as const;
  spawnAnimalHerd(pass.world, pass.ctx, animal, age);
}
