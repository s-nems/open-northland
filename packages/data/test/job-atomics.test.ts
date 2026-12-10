import { describe, expect, it } from 'vitest';
import { inheritedAtomicBinding, type JobType, resolveJobAtomics } from '../src/index.js';

/**
 * The base-job chain (`jobtypes` `baseatomics`) resolution both the sim's permission gate and the
 * app's gather menu read. The shapes below mirror the real table: a root with the general grants, a
 * child that adds its trade atomics, a child that denies part of what it inherits, and a leaf that
 * grants nothing of its own (the armed soldiers 32..41 are exactly this).
 */
const job = (typeId: number, fields: Partial<JobType> = {}): JobType => ({
  typeId,
  id: `job_${typeId}`,
  allowedAtomics: [],
  forbiddenAtomics: [],
  ...fields,
});

const setOf = (map: ReadonlyMap<number, ReadonlySet<number>>, typeId: number): number[] =>
  [...(map.get(typeId) ?? [])].sort((a, b) => a - b);

describe('resolveJobAtomics', () => {
  it('gives a root job its own grants and a child the base plus its own', () => {
    const map = resolveJobAtomics([
      job(6, { allowedAtomics: [10, 22, 23] }),
      job(18, { allowedAtomics: [29, 34], baseJob: 6 }),
    ]);
    expect(setOf(map, 6)).toEqual([10, 22, 23]);
    expect(setOf(map, 18)).toEqual([10, 22, 23, 29, 34]);
  });

  it('lets forbidatomic deny an inherited atomic, and passes the denial down the chain', () => {
    const map = resolveJobAtomics([
      job(6, { allowedAtomics: [10, 12, 20] }),
      job(31, { allowedAtomics: [81], forbiddenAtomics: [12, 20], baseJob: 6 }),
      job(32, { baseJob: 31 }), // grants nothing of its own - its set is its base's
    ]);
    expect(setOf(map, 31)).toEqual([10, 81]);
    expect(setOf(map, 32)).toEqual([10, 81]);
  });

  it('re-grants an atomic a base denied when the child allows it again', () => {
    const map = resolveJobAtomics([
      job(6, { allowedAtomics: [10] }),
      job(31, { forbiddenAtomics: [10], baseJob: 6 }),
      job(42, { allowedAtomics: [10], baseJob: 31 }),
    ]);
    expect(setOf(map, 31)).toEqual([]);
    expect(setOf(map, 42)).toEqual([10]);
  });

  it('keeps the first row of a duplicated typeId, like the other content tables', () => {
    const map = resolveJobAtomics([job(6, { allowedAtomics: [10] }), job(6, { allowedAtomics: [99] })]);
    expect(setOf(map, 6)).toEqual([10]);
  });

  it('inherits nothing from an absent base rather than throwing', () => {
    const map = resolveJobAtomics([job(7, { allowedAtomics: [12], baseJob: 404 })]);
    expect(setOf(map, 7)).toEqual([12]);
  });

  // `validateCrossReferences` rejects a cycle at load; the resolver still must not hang on one. Which
  // end of a mutual cycle keeps the union is an artefact of file order, so only termination is pinned.
  it('terminates on a base-job cycle', () => {
    const map = resolveJobAtomics([
      job(1, { allowedAtomics: [10], baseJob: 2 }),
      job(2, { allowedAtomics: [20], baseJob: 1 }),
      job(3, { allowedAtomics: [30], baseJob: 3 }),
    ]);
    expect(setOf(map, 1)).toContain(10);
    expect(setOf(map, 2)).toContain(20);
    expect(setOf(map, 3)).toEqual([30]); // a self-cycle inherits nothing, keeping its own grants
  });
});

describe('inheritedAtomicBinding', () => {
  const SLEEP = 8;
  const PRAY = 12;
  const ATTACK = 81;
  /** The real chain's shape: civilian 6, the unarmed soldier 31 under it denying prayer, an armed soldier
   *  33 and a hero 43 under the soldier class 33. */
  const jobs = [
    job(6, { allowedAtomics: [SLEEP, PRAY, ATTACK] }),
    job(31, { baseJob: 6, allowedAtomics: [ATTACK], forbiddenAtomics: [PRAY] }),
    job(33, { baseJob: 31 }),
    job(43, { baseJob: 33 }),
  ];
  const rows = new Map([
    ['6/8', 'civilist_sleep'],
    ['6/12', 'civilist_pray'],
    ['6/81', 'civilist_attack'],
    ['31/8', 'soldier_sleep'],
    ['33/81', 'spear_attack'],
  ]);
  const clipOf = (jobType: number, atomicId: number) =>
    inheritedAtomicBinding(jobs, jobType, atomicId, (bound) => rows.get(`${bound}/${atomicId}`));

  it('plays the nearest binding up the chain: a soldier and a hero each through their own parents', () => {
    expect(clipOf(33, SLEEP)).toBe('soldier_sleep');
    expect(clipOf(43, ATTACK)).toBe('spear_attack');
    expect(clipOf(43, SLEEP)).toBe('soldier_sleep');
    expect(clipOf(31, ATTACK)).toBe('civilist_attack');
  });

  it("retries a parent only where the parent's allow flag admits the atomic", () => {
    // The civilian allows prayer, so the unarmed soldier, who may not pray himself, still finds its clip;
    // his class inherits his ban, so the hero stops at it.
    expect(clipOf(31, PRAY)).toBe('civilist_pray');
    expect(clipOf(43, PRAY)).toBeUndefined();
  });

  it('ends a chain at a missing parent or a cycle without choosing an unrelated clip', () => {
    const broken = [
      job(6, { allowedAtomics: [SLEEP] }),
      job(40, { baseJob: 99 }),
      job(1, { baseJob: 2 }),
      job(2, { baseJob: 1 }),
    ];
    const clip = (jobType: number) =>
      inheritedAtomicBinding(broken, jobType, SLEEP, (bound) => (bound === 6 ? 'civilist_sleep' : undefined));
    expect(clip(40)).toBeUndefined();
    expect(clip(1)).toBeUndefined();
  });
});
