import { describe, expect, it } from 'vitest';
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
});
