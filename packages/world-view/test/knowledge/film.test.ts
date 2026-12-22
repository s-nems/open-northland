import { ATTACK_ATOMIC, SLEEP_ATOMIC } from '@open-northland/content/catalog/atomics';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { describe, expect, it } from 'vitest';
import { knowledgeFilm } from '../../src/knowledge/film.js';

const TRIBE = 2;
const CIVILIST = 6;
const SMITH = 13;
const SMITH_ACTION = 60;
const SEQ_START = 100;
const FACINGS = 8;
const SE_DIR = 1;
const BLOCK = 4;

/** Eight blocks, each list inside its own: direction `d` plays `d * BLOCK..`. */
const dirLists = Array.from({ length: FACINGS }, (_, dir) =>
  Array.from({ length: BLOCK }, (_, step) => dir * BLOCK + step),
);

function smithIr(): ContentIr {
  return {
    jobs: [
      { typeId: CIVILIST, id: 'civilian' },
      { typeId: SMITH, id: 'smith', baseJob: CIVILIST },
    ],
    jobGraphics: [
      {
        tribe: TRIBE,
        job: CIVILIST,
        body: 'bobs/cr_hum_body_30.bmd',
        heads: ['bobs/cr_hum_head_30.bmd'],
        randomPalettes: [],
      },
    ],
    bobSequences: [
      {
        imagelib: 'cr_hum_body_30.bmd',
        sequences: [
          { name: 'fight', start: SEQ_START, length: BLOCK * FACINGS },
          { name: 'anvil', start: SEQ_START * 2, length: BLOCK },
        ],
      },
    ],
    gfxAtomics: [
      { tribe: TRIBE, job: CIVILIST, action: SLEEP_ATOMIC, bodySeq: 'anvil', dirFrames: [[0, 1]] },
      { tribe: TRIBE, job: CIVILIST, action: ATTACK_ATOMIC, bodySeq: 'fight', dirFrames: dirLists },
      { tribe: TRIBE, job: SMITH, action: SMITH_ACTION, subId: 1, bodySeq: 'anvil', dirFrames: [[3, 2, 1]] },
    ],
  } as unknown as ContentIr;
}

describe('knowledgeFilm', () => {
  it('plays the record at the south-east view, whose source direction is not its list index', () => {
    const film = knowledgeFilm(smithIr(), undefined, {
      kind: 'job',
      jobType: SMITH,
      tribe: TRIBE,
      action: 'attack',
    });
    const offset = SE_DIR * BLOCK;
    expect(film?.layers[0]?.bobs).toEqual([0, 1, 2, 3].map((step) => SEQ_START + offset + step));
    expect(film?.layers[0]?.stems[0]).toBe('cr_hum_body_30.test_human_00');
    expect(film?.layers[1]?.stems[0]).toBe('cr_hum_head_30.test_human_00');
  });

  it("takes a worker's own trade, not the daily life he inherits", () => {
    const film = knowledgeFilm(smithIr(), undefined, {
      kind: 'job',
      jobType: SMITH,
      tribe: TRIBE,
      action: 'work',
    });
    expect(film?.layers[0]?.bobs).toEqual([203, 202, 201]);
  });
});
