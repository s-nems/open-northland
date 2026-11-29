import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { VIKING } from '../../../../../src/catalog/buildings.js';
import { BYZANTINE, FRANK } from '../../../../../src/catalog/civilizations.js';
import { JOB_HERO_SWORD, JOB_HEROINE_BOW } from '../../../../../src/catalog/jobs.js';
import { playerChoices } from '../../../../../src/entries/editor/stages/players/choices.js';
import { sandboxContent } from '../../../../../src/game/sandbox/content/index.js';

/** Every record by its slug, but the two bakeries under one name, as two real records may be. */
const names = {
  content: (_: string, slug: string) => (slug.startsWith('work_bakery') ? 'Piekarnia' : slug),
  stance: (stance: string) => stance,
};

describe('playerChoices', () => {
  it('offers a ban only what it acts on, and tells two records of one name apart by their slugs', () => {
    const offered = playerChoices(sandboxContent(), names).bansOf('viking');
    const jobs = offered.job.map((choice) => choice.slug);
    expect(jobs).toEqual(
      expect.arrayContaining(['builder', 'collector', 'trader', 'soldier_unarmed', 'soldier_bow']),
    );
    for (const untaken of [
      'baby_male',
      'child_female',
      'woman',
      'civilist',
      'adult_animal',
      'vehicle_catapult',
    ])
      expect(jobs).not.toContain(untaken);
    // A gathered good is offered beside the made ones.
    expect(offered.good.map((choice) => choice.slug)).toContain('wood');
    expect(offered.house.filter((choice) => choice.name === 'Piekarnia')).toEqual([
      { slug: 'work_bakery_00', name: 'Piekarnia', detail: 'work_bakery_00' },
      { slug: 'work_bakery_01', name: 'Piekarnia', detail: 'work_bakery_01' },
    ]);
  });

  it("offers a start's people the trades a ban names and the stages a start holds, no baby or hero", () => {
    const people = playerChoices(sandboxContent(), names).people.map((choice) => choice.slug);
    expect(people).toEqual(
      expect.arrayContaining(['builder', 'collector', 'woman', 'child_male', 'civilist']),
    );
    for (const left of ['baby_female', 'baby_male', 'hero_unarmed', 'adult_animal'])
      expect(people).not.toContain(left);
  });

  it('offers each people the heroes it draws with their own figure, never the Frankish heroine’s Santa', () => {
    const base = sandboxContent();
    const figure = (tribe: number, job: number): ContentSet['jobGraphics'][number] => ({
      tribe,
      job,
      body: 'data/engine2d/bin/bobs/cr_hum_body_00.bmd',
      heads: [],
      randomPalettes: [],
    });
    const [viking] = base.tribes;
    const [soldier] = base.jobs.filter((job) => job.id === 'soldier_sword');
    if (viking === undefined || soldier === undefined)
      throw new Error('the sandbox lacks a viking or a soldier');
    const content: ContentSet = {
      ...base,
      tribes: [
        ...base.tribes,
        { ...viking, typeId: FRANK, id: 'frank' },
        { ...viking, typeId: BYZANTINE, id: 'byzantine' },
      ],
      jobs: [
        ...base.jobs,
        { ...soldier, typeId: JOB_HERO_SWORD, id: 'hero_sword_bjarni' },
        { ...soldier, typeId: JOB_HEROINE_BOW, id: 'heroine_bow_xena' },
      ],
      jobGraphics: [
        figure(VIKING, JOB_HERO_SWORD),
        figure(BYZANTINE, JOB_HEROINE_BOW),
        figure(FRANK, JOB_HEROINE_BOW),
      ],
    };
    const choices = playerChoices(content, names);
    const heroes = (tribe: string) => choices.heroesOf(tribe).map((choice) => choice.slug);
    expect(heroes('viking')).toEqual(['hero_sword_bjarni']);
    expect(heroes('byzantine')).toEqual(['heroine_bow_xena']);
    expect(heroes('frank')).toEqual([]);
    expect(heroes('martian')).toEqual([]);
  });
});
