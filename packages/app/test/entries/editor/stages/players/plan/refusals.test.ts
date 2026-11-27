import { LANGUAGES } from '@open-northland/data';
import type { ComputerSeat } from '@open-northland/data/map-format';
import type { PlanRefusal } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { planRefusalText } from '../../../../../../src/entries/editor/stages/players/plan/refusals.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

const plan: ComputerSeat = {
  seat: 1,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: [],
  conditions: [{ slot: 4, kind: 'true' }],
  tasks: [],
  unparsed: [],
};
const REFUSALS: readonly PlanRefusal[] = [
  { refused: 'slotsFull' },
  { refused: 'tasksFull' },
  { refused: 'nameLong' },
  { refused: 'nameTaken', name: 'Brama' },
  { refused: 'countedFrom', by: [0] },
  { refused: 'noSource' },
  { refused: 'combinedFull' },
  { refused: 'combinedLast' },
];

describe("the plan's refusals", () => {
  it('fill every placeholder in every language, naming the cap, the name and the delays', async () => {
    for (const language of LANGUAGES) {
      const words = await loadEditorMessages(language);
      for (const refusal of REFUSALS) {
        const text = planRefusalText(
          words.players.plan.refusals,
          refusal,
          plan,
          { condition: () => 'W5' },
          ', ',
        );
        expect(text, `${language} ${refusal.refused}`).not.toMatch(/[{}]/);
      }
    }
    const pol = (await loadEditorMessages('pol')).players.plan.refusals;
    const said = (refusal: PlanRefusal) =>
      planRefusalText(pol, refusal, plan, { condition: () => 'W5' }, ', ');
    expect(said({ refused: 'nameTaken', name: 'Brama' })).toBe('Ten gracz ma już warunek „Brama”.');
    expect(said({ refused: 'slotsFull' })).toBe('Plan ma już 100 warunków, najwięcej, ile gra czyta.');
    expect(said({ refused: 'countedFrom', by: [0] })).toBe(
      'Najpierw zmień warunki, które liczą czas od tego: W5.',
    );
  });
});
