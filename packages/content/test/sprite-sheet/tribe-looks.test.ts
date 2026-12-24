import { describe, expect, it } from 'vitest';
import {
  JOB_CIVILIST,
  JOB_DRUID,
  JOB_SOLDIER_SPEAR_WOODEN,
  JOB_SOLDIER_UNARMED,
} from '../../src/catalog/jobs.js';
import type { ContentIr, JobGraphicsRow } from '../../src/ir/rows.js';
import { tribeLooks } from '../../src/settler-gfx/index.js';
import { resolveLooks } from '../../src/sprite-sheet/character-looks.js';

/**
 * The per-tribe `[jobbasegraphics]` join: which bob sets each civilization composes a character look from.
 * A spec names the jobs whose record draws it, best first, so a tribe that authors no record for a soldier
 * class degrades to its plain soldier rather than to another tribe's body.
 */

const VIKING = 1;
const FRANK = 2;

const BOBS = 'data/engine2d/bin/bobs';

function row(tribe: number, job: number, body: string, over: Partial<JobGraphicsRow> = {}): JobGraphicsRow {
  return { tribe, job, body: `${BOBS}/${body}.bmd`, heads: [], randomPalettes: [], ...over };
}

const ir: ContentIr = {
  jobGraphics: [
    row(VIKING, JOB_CIVILIST, 'cr_hum_body_00', {
      heads: [`${BOBS}/cr_hum_head_00.bmd`, `${BOBS}/cr_hum_head_01.bmd`],
      bodyPalette: 'test_human_00',
      headPalette: 'test_human_00',
    }),
    row(VIKING, JOB_SOLDIER_UNARMED, 'cr_hum_body_05'),
    // The druid record: the civilian body under the capped heads.
    row(VIKING, JOB_DRUID, 'cr_hum_body_00', {
      heads: [`${BOBS}/cr_hum_head_90.bmd`, `${BOBS}/cr_hum_head_91.bmd`],
      bodyPalette: 'test_human_00',
      headPalette: 'test_human_00',
    }),
    row(FRANK, JOB_CIVILIST, 'cr_hum_body_30', {
      // The source repeats a head slot per variant; the join keeps one entry per distinct look.
      heads: [`${BOBS}/cr_hum_head_30.bmd`, `${BOBS}/cr_hum_head_31.bmd`, `${BOBS}/cr_hum_head_30.bmd`],
    }),
    row(FRANK, JOB_SOLDIER_UNARMED, 'cr_hum_body_32'),
    row(FRANK, JOB_SOLDIER_SPEAR_WOODEN, 'cr_hum_body_52', { headPalette: 'human_special' }),
  ],
};

describe('tribeLooks', () => {
  it('resolves a soldier class to its own record, then degrades to the tribe plain soldier', () => {
    const frank = tribeLooks(ir, FRANK);
    // The frank spearman has its own record; the chain still carries the plain soldier behind it, which
    // the loader falls to when the first body has no decoded atlas.
    expect(frank.get('warrior-spear')?.map((l) => l.bodyBmd)).toEqual(['cr_hum_body_52', 'cr_hum_body_32']);
    // No frank record for the archer class (`logicjob 40`), so it draws the plain soldier body.
    expect(frank.get('warrior-shortbow')?.map((l) => l.bodyBmd)).toEqual(['cr_hum_body_32']);
  });

  it('composes the druid from its own head record, then the civilian behind it', () => {
    const viking = tribeLooks(ir, VIKING).get('druid');
    expect(viking?.map((l) => l.headBmds)).toEqual([
      ['cr_hum_head_90', 'cr_hum_head_91'],
      ['cr_hum_head_00', 'cr_hum_head_01'],
    ]);
    // A tribe with no druid record has only its civilian in the chain, so its druids read as civilians.
    expect(
      tribeLooks(ir, FRANK)
        .get('druid')
        ?.map((l) => l.headBmds),
    ).toEqual([['cr_hum_head_30', 'cr_hum_head_31']]);
  });

  it('keeps an animal-body look assigned to a monster soldier job, and every monster look its own skin', () => {
    const monsterIr: ContentIr = {
      tribes: [{ typeId: 5, ownSkin: true }],
      jobGraphics: [
        row(5, JOB_SOLDIER_UNARMED, 'cr_hum_body_70', { bodyPalette: 'house_byzantine01' }),
        row(5, 35, 'cr_ani_body_00', { bodyPalette: 'bear01' }),
      ],
    };
    const monster = tribeLooks(monsterIr, 5);
    expect(monster.get('warrior-broadsword')?.[0]).toMatchObject({
      bodyBmd: 'cr_ani_body_00',
      bodyPalette: 'bear01',
    });
    const looks = resolveLooks(monsterIr, [5], 'indexed');
    expect(looks.get(5)?.get('warrior-broadsword')?.[0]?.bodyStem).toBe('cr_ani_body_00.bear01');
    expect(looks.get(5)?.get('warrior')?.[0]?.bodyStem).toBe('cr_hum_body_70.house_byzantine01');
  });

  it("keeps a settler body imported by a map in its people's looks", () => {
    const customIr: ContentIr = {
      jobGraphics: [
        {
          tribe: 9001,
          job: JOB_CIVILIST,
          body: 'custom/42a1e3a0534c0883.bmd',
          heads: ['custom/6c4f7d50d9dfd0d8.bmd'],
          randomPalettes: [],
          bodyPalette: 'test_human_00',
          headPalette: 'test_human_00',
        },
        {
          tribe: 9001,
          job: JOB_SOLDIER_UNARMED,
          body: 'custom/abcdef0123456789.bmd',
          heads: [],
          randomPalettes: [],
        },
      ],
    };
    const looks = tribeLooks(customIr, 9001);
    expect(looks.get('civilian')?.[0]).toMatchObject({
      bodyBmd: '42a1e3a0534c0883',
      headBmds: ['6c4f7d50d9dfd0d8'],
    });
    expect(looks.get('warrior')?.[0]?.bodyBmd).toBe('abcdef0123456789');
    const resolved = resolveLooks(customIr, [9001], 'indexed').get(9001);
    expect(resolved?.get('civilian')?.[0]).toMatchObject({
      bodyStem: '42a1e3a0534c0883.indexed',
      headStems: ['6c4f7d50d9dfd0d8.indexed'],
      indexed: true,
    });
  });

  it('loads a look indexed or baked as one, the heads following the body', () => {
    const mixedIr: ContentIr = {
      jobGraphics: [
        // The frank spearman: a default-skinned body under heads authored on another palette.
        row(FRANK, JOB_SOLDIER_SPEAR_WOODEN, 'cr_hum_body_52', {
          heads: [`${BOBS}/cr_hum_head_33.bmd`],
          bodyPalette: 'test_human_00',
          headPalette: 'human_special',
        }),
        // An animal body under human heads, which only its baked skins can draw.
        row(FRANK, JOB_SOLDIER_UNARMED, 'cr_ani_body_00', {
          heads: [`${BOBS}/cr_hum_head_53.bmd`],
          bodyPalette: 'bear01',
          headPalette: 'test_human_00',
        }),
      ],
    };
    const looks = resolveLooks(mixedIr, [FRANK], 'indexed').get(FRANK);
    expect(looks?.get('warrior-spear')?.[0]).toMatchObject({
      bodyStem: 'cr_hum_body_52.indexed',
      headStems: ['cr_hum_head_33.indexed'],
      indexed: true,
    });
    expect(looks?.get('warrior')?.[0]).toMatchObject({
      bodyStem: 'cr_ani_body_00.bear01',
      headStems: ['cr_hum_head_53.test_human_00'],
      indexed: false,
    });
    const baked = resolveLooks(mixedIr, [FRANK], undefined).get(FRANK)?.get('warrior-spear')?.[0];
    expect(baked).toMatchObject({
      bodyStem: 'cr_hum_body_52.test_human_00',
      headStems: ['cr_hum_head_33.human_special'],
      indexed: false,
    });
  });
});
