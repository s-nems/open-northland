import type { MunitionBinding, ParticleRef, ShotShape, ShotShapeLookup } from '@open-northland/render';
import { arrowShapeById, DEFAULT_ARROW_SHAPE } from '../catalog/arrow-shapes.js';
import type { ContentIr } from '../ir/rows.js';
import { particleRef } from './particles.js';
import { SNOWBALL_MUNITION, SNOWBALL_PARTICLE } from './snowball.js';

/** The particle the engine raises where a `createsmoke` weapon's shot lands: it names this record
 *  itself rather than through any table (original behavior). */
export const IMPACT_SMOKE_PARTICLE = 'Smoke.org';

/** The shot sprite of every munition, the puff it leaves behind (its `spawnParticle`, when that is not
 *  the shot itself), and the landing smoke, before the atlas load decides which ones bind. */
export function resolveMunitionRefs(ir: ContentIr | null): MunitionBinding {
  const particles = ir?.particles ?? [];
  const byIndex = new Map(particles.map((p) => [p.index, p] as const));
  const byMunition: Record<number, ParticleRef> = {};
  const trailByMunition: Record<number, ParticleRef> = {};
  for (const record of particles) {
    if (record.munitionType === undefined) continue;
    const shot = particleRef(record);
    // The original's `snow ball` particle carries no bob art, so draw the cropped snowball sheet's ball
    // instead of leaving the munition to the placeholder marker.
    const ref = shot ?? (record.munitionType === SNOWBALL_MUNITION ? SNOWBALL_PARTICLE : undefined);
    if (ref === undefined) continue;
    byMunition[record.munitionType] ??= ref;
    if (shot === undefined) continue;
    const spawned = record.spawnParticle === undefined ? undefined : byIndex.get(record.spawnParticle);
    const trail = spawned === undefined || spawned === record ? undefined : particleRef(spawned);
    if (trail !== undefined) trailByMunition[record.munitionType] ??= trail;
  }
  const smokeRecord = particles.find((p) => p.name === IMPACT_SMOKE_PARTICLE);
  const impactSmoke = smokeRecord === undefined ? undefined : particleRef(smokeRecord);
  return { byMunition, trailByMunition, ...(impactSmoke !== undefined ? { impactSmoke } : {}) };
}

export function munitionAtlasStems(refs: MunitionBinding): Set<string> {
  const stems = new Set<string>();
  for (const ref of Object.values(refs.byMunition)) stems.add(ref.layer);
  for (const ref of Object.values(refs.trailByMunition)) stems.add(ref.layer);
  if (refs.impactSmoke !== undefined) stems.add(refs.impactSmoke.layer);
  return stems;
}

/** The binding over exactly the sprites whose atlas loaded; `undefined` when no shot sprite did, so a
 *  shot draws the placeholder marker. */
export function buildMunitionBinding(
  refs: MunitionBinding,
  loaded: ReadonlySet<string>,
): MunitionBinding | undefined {
  const keep = (byType: Readonly<Record<number, ParticleRef>>): Record<number, ParticleRef> =>
    Object.fromEntries(Object.entries(byType).filter(([, ref]) => loaded.has(ref.layer)));
  const byMunition = keep(refs.byMunition);
  if (Object.keys(byMunition).length === 0) return undefined;
  const impactSmoke =
    refs.impactSmoke !== undefined && loaded.has(refs.impactSmoke.layer) ? refs.impactSmoke : undefined;
  return {
    byMunition,
    trailByMunition: keep(refs.trailByMunition),
    ...(impactSmoke !== undefined ? { impactSmoke } : {}),
  };
}

/** The drawn arrow of each `(tribe, job)` whose weapon row draws an arrow of its own. */
export function shotShapeLookup(ir: ContentIr | null): ShotShapeLookup {
  const shapes = new Map<string, ShotShape>();
  for (const { tribeType, jobType, id } of ir?.weapons ?? []) {
    const shape = id === undefined ? undefined : arrowShapeById(id);
    if (shape !== undefined) shapes.set(`${tribeType}:${jobType}`, shape);
  }
  return (tribe, job) => shapes.get(`${tribe}:${job}`) ?? DEFAULT_ARROW_SHAPE;
}
