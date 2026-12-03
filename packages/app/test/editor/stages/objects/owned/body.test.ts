// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../../../../../editor/test/fixtures/people.js';
import { oneSeatScript } from '../../../../../../editor/test/fixtures/players.js';
import { bodyBlock, peopleBody } from '../../../../../src/editor/stages/objects/owned/body.js';
import type { Person } from '../../../../../src/editor/stages/objects/owned/equipment.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { CHOICES } from '../../../support/players-stage.js';

const POOL = 9999;
const SOLDIER: Person = { id: 'u1', kind: 'person', hx: 4, hy: 4, seat: 0, profession: 'soldier' };
const choices = {
  ...CHOICES,
  played: PEOPLE,
  body: { ...CHOICES.body, takes: (job: string) => !job.startsWith('child') },
};

describe("a selection's hit points and size", () => {
  it('reads what the grown people hold, a child saying nothing, and gives all their own back at once', async () => {
    const words = await loadEditorMessages('pol');
    const people: Person[] = [
      { ...SOLDIER, hitpoints: POOL },
      { ...SOLDIER, id: 'u2', hitpoints: POOL },
      { ...SOLDIER, id: 'u3', profession: 'civilian', stage: 'child' },
    ];
    let script: ScriptDocument = { ...oneSeatScript([]), units: people };
    const commits: string[] = [];
    const holder = peopleBody(
      people,
      choices,
      () => script,
      (next, step) => {
        script = next;
        commits.push(step);
      },
    );
    expect(holder.held('hitpoints')).toEqual({ kind: 'same', value: POOL });
    const block = document.createElement('div');
    block.append(...bodyBlock({ words, choices }, holder));
    expect(block.querySelector<HTMLInputElement>('input[data-key="unit.hitpoints"]')?.value).toBe(
      String(POOL),
    );
    block.querySelector<HTMLButtonElement>('[data-key="unit.hitpoints.reset"]')?.click();
    expect(script.units.map((unit) => (unit.kind === 'person' ? unit.hitpoints : null))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(commits).toEqual(['hitpoints']);
  });
});
