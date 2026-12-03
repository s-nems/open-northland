import { LANGUAGES } from '@open-northland/data';
import type { PlanRefusal } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { planRefusalText } from '../../../../../src/editor/stages/players/plan/refusals.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const REFUSALS: readonly PlanRefusal[] = [
  { refused: 'slotsFull' },
  { refused: 'tasksFull' },
  { refused: 'nameLong' },
  { refused: 'nameTaken', name: 'Brama' },
  { refused: 'combinedFull' },
  { refused: 'combinedLast' },
];

describe("the plan's refusals", () => {
  it('fill every placeholder in every language, naming the cap and the name', async () => {
    for (const language of LANGUAGES) {
      const words = await loadEditorMessages(language);
      for (const refusal of REFUSALS) {
        const text = planRefusalText(words.players.plan.refusals, refusal);
        expect(text, `${language} ${refusal.refused}`).not.toMatch(/[{}]/);
      }
    }
    const pol = (await loadEditorMessages('pol')).players.plan.refusals;
    const said = (refusal: PlanRefusal) => planRefusalText(pol, refusal);
    expect(said({ refused: 'nameTaken', name: 'Brama' })).toBe('Ten gracz ma już warunek „Brama”.');
    expect(said({ refused: 'slotsFull' })).toBe('Plan ma już 100 warunków, najwięcej, ile gra czyta.');
  });
});
