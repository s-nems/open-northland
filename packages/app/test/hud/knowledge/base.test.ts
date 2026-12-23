import { describe, expect, it } from 'vitest';
import {
  COLLECTOR_JOB,
  GOOD,
  knowledgeContent,
  SPEAR_CLIP_TICKS,
  VIKING,
} from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeBase } from '../../../src/hud/knowledge/base.js';

const base = () => createKnowledgeBase(knowledgeContent());

describe('the knowledge base goods', () => {
  it('answers a meal type with its dish, in lookups and in the recipes that name it', () => {
    const knowledge = base();
    expect(knowledge.goodByType.get(GOOD.food_simple)?.id).toBe('bread');
    expect(knowledge.goodByType.get(GOOD.food_extra)?.id).toBe('candy');
    const amulet = knowledge.buildingById.get('work_bakery_00')?.recipes[1];
    expect(amulet?.inputs[0]?.goodType).toBe(GOOD.bread);
    expect(knowledge.buildingById.get('work_druid_00')?.tech?.goods[0]?.id).toBe(GOOD.bread);
  });

  it('reads a dish meal off the eat clips, doubled at home, candy on its own clip', () => {
    const knowledge = base();
    expect(knowledge.goodById.get('bread')?.meal).toEqual({
      hungerPct: 40,
      homeHungerPct: 80,
      leisurePct: 0,
    });
    expect(knowledge.goodById.get('candy')?.meal).toEqual({
      hungerPct: 60,
      homeHungerPct: 120,
      leisurePct: 40,
    });
    expect(knowledge.goodById.get('wood')?.meal).toBeNull();
  });
});

describe('the knowledge base jobs', () => {
  it('keeps a civil trade school course, unnamed marker dropped, and refuses a fighter one', () => {
    const knowledge = base();
    expect(knowledge.jobById.get('smith')?.requirements.map((r) => [r.route, r.experience.length])).toEqual([
      ['need', 1],
      ['train', 0],
    ]);
    expect(knowledge.jobById.get('soldier_spear_wooden')?.requirements).toEqual([]);
  });

  it('files tech edges by kind, skipping vehicles, and collects the gatherers', () => {
    const knowledge = base();
    expect(Object.keys(knowledge.jobById.get('smith')?.enables ?? {})).toEqual(['house']);
    expect(knowledge.gatheredBy.get(GOOD.wood)?.map((w) => w.jobType)).toEqual([COLLECTOR_JOB]);
    expect(knowledge.goodRequirements.get(GOOD.iron)?.[0]?.amount).toBe(5);
  });
});

describe('the knowledge base fighters', () => {
  it('counts a weapon clip and its blows, and marks a row no tribe may field', () => {
    const rows = base().weapons.get(VIKING) ?? [];
    expect(rows.find((w) => w.id === 'wooden_spear')).toMatchObject({
      clipTicks: SPEAR_CLIP_TICKS,
      blows: 2,
      usable: true,
    });
    expect(rows.find((w) => w.id === 'unpermitted_blade')).toMatchObject({
      clipTicks: null,
      blows: 1,
      usable: false,
    });
  });
});
