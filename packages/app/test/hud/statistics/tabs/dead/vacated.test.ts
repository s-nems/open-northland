import type { DeathLogEntry, Entity } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { vacatedPosts } from '../../../../../src/hud/statistics/tabs/dead/vacated.js';

const SMITH = 20;
const MINER = 21;
const APPRENTICE = 22;
const FORGE = 5;
const BIG_FORGE = 6;
const MINE = 7;
const FORGE_ID = 100;
const MINE_ID = 101;

/** An apprentice smith is played as a smith; a forge offers two smiths, the upgraded forge three. */
const index = {
  professionOf: (job: number) => (job === APPRENTICE ? SMITH : job),
  postsByType: new Map([
    [FORGE, new Map([[SMITH, 2]])],
    [BIG_FORGE, new Map([[SMITH, 3]])],
    [MINE, new Map([[MINER, 1]])],
  ]),
};

let nextSettler = 1;
const death = (tick: number, jobType: number | null, workplace?: number): DeathLogEntry => ({
  tick,
  settler: nextSettler++ as Entity,
  tribe: 0,
  jobType,
  kind: 'civilian',
  cause: 'starvation',
  ...(workplace === undefined ? {} : { workplace: workplace as Entity, workplaceType: FORGE }),
});

describe('vacated posts', () => {
  it('collapses the dead of one building and trade into one row, newest first', () => {
    const older = death(10, SMITH, FORGE_ID);
    const newer = death(30, APPRENTICE, FORGE_ID);
    const miner = death(20, MINER, MINE_ID);
    const posts = vacatedPosts(
      index,
      [older, miner, newer, death(40, null)],
      [
        { id: FORGE_ID, type: FORGE, staff: [] },
        { id: MINE_ID, type: MINE, staff: [] },
      ],
    );
    expect(posts.map((post) => [post.key, post.dead.map((entry) => entry.tick)])).toEqual([
      [`${FORGE_ID}:${SMITH}`, [30, 10]],
      [`${MINE_ID}:${MINER}`, [20]],
    ]);
  });

  it('takes off a dead person for each post filled again, and the row with the last', () => {
    const deaths = [death(10, SMITH, FORGE_ID), death(30, SMITH, FORGE_ID)];
    const refilled = (smiths: number) =>
      vacatedPosts(index, deaths, [{ id: FORGE_ID, type: FORGE, staff: Array(smiths).fill(SMITH) }]);
    expect(refilled(1).map((post) => post.dead.map((entry) => entry.tick))).toEqual([[30]]);
    expect(refilled(2)).toEqual([]);
  });

  it('drops the row of a building gone, and reads an upgraded one under its new posts', () => {
    const deaths = [death(10, SMITH, FORGE_ID)];
    expect(vacatedPosts(index, deaths, [])).toEqual([]);
    const upgraded = vacatedPosts(index, deaths, [{ id: FORGE_ID, type: BIG_FORGE, staff: [SMITH, SMITH] }]);
    expect(upgraded.map((post) => [post.buildingType, post.dead.length])).toEqual([[BIG_FORGE, 1]]);
  });

  it('ignores a death whose trade the building does not offer', () => {
    expect(
      vacatedPosts(index, [death(10, MINER, FORGE_ID)], [{ id: FORGE_ID, type: FORGE, staff: [] }]),
    ).toEqual([]);
  });
});
