import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type FollowUp, followUp } from '../../../src/rules/recipes/follow-up.js';
import { NO_OUTCOME } from '../../../src/rules/recipes/outcome.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Gracz pokonany', rule: 'Gracz pokonany', page: 'Gracz pokonany' };

/** The rules fixture with rule `r2`, off at the start, listed in the mission objectives. */
const withNextGoal = () => {
  const script = rulesScript();
  return ScriptDocument.parse({
    ...script,
    folders: script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, goalText: 't1' } : rule)),
    })),
  });
};

describe('„Gracz pokonany”, „Zabij grupę” and „Wiadomość po czasie”', () => {
  it('reveals, switches the next goal on and shows the page once a seat is out of the game', () => {
    const { model } = openWithScript(withNextGoal());
    const values: FollowUp = {
      trigger: { kind: 'defeated', player: 2 },
      after: { reveal: { player: 0, area: { held: 'a2' } }, next: 'r2', page: { held: 'pg1' } },
    };
    const [rule] = swapped(model, followUp(model, null, values, NAMES)).script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      active: true,
      conditions: [{ op: 'PlayerDied', player: 2 }],
      actions: [
        { op: 'ExploreArea', player: 0, area: 'a2' },
        { op: 'ActivateMission', rule: 'r2' },
        { op: 'SetVisible', rule: 'r2', visible: true },
        { op: 'PlayCutscene', page: 'pg1', replay: false },
      ],
    });
  });

  it('waits for a group killed or a time, and refuses an outcome that does nothing', () => {
    const { model } = openWithScript(rulesScript());
    const page = { title: 'Wieść', body: 'Nadchodzi zima.' };
    const triggers: readonly FollowUp['trigger'][] = [
      { kind: 'died', people: { held: 'g1' } },
      { kind: 'time', seconds: 900 },
    ];
    const rules = triggers.map((trigger) => {
      const written = followUp(model, null, { trigger, after: { ...NO_OUTCOME, page } }, NAMES);
      const { script, strings, briefing } = swapped(model, written);
      const rule = script.folders.at(-1)?.rules[0];
      // The rule shows the new page, which holds the typed title and text in the map's language.
      const made = briefing.pages.at(-1);
      expect(rule?.actions).toEqual([{ op: 'PlayCutscene', page: made?.id, replay: false }]);
      const layout = made !== undefined && 'layout' in made ? made.layout : [];
      const words = (kind: string) =>
        layout.flatMap((block) =>
          block.kind === kind && 'text' in block ? [strings.texts[block.text]] : [],
        );
      expect([words('title'), words('body')]).toEqual([[{ pol: page.title }], [{ pol: page.body }]]);
      return rule;
    });
    expect(rules.map((rule) => rule?.conditions)).toEqual([
      [{ op: 'HumansDied', people: 'g1' }],
      [{ op: 'TimeGone', seconds: 900 }],
    ]);
    expect(() => followUp(model, null, { trigger: { kind: 'start' }, after: NO_OUTCOME }, NAMES)).toThrow(
      RangeError,
    );
  });
});
