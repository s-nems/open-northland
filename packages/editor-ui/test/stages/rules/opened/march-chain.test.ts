// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

/** The fixture with vehicle group `gv400` sent to point `p1` by rule `r1`, then to `p2` by `r2`. */
function vehicleMarches(): ScriptDocument {
  const script = rulesScript();
  const [start, end] = script.folders;
  const [r1, r2, ...rest] = start?.rules ?? [];
  if (start === undefined || end === undefined || r1 === undefined || r2 === undefined)
    throw new Error('no rules');
  const march = (destination: 'p1' | 'p2') => ({ kind: 'sendGroup', group: 'gv400', destination }) as const;
  return {
    ...script,
    places: [...script.places, { id: 'p2', kind: 'point', hx: 14, hy: 16 }],
    groups: [...script.groups, { id: 'gv400', kind: 'vehicles', label: 'Tabor' }],
    folders: [
      {
        ...start,
        rules: [
          { ...r1, actions: [...r1.actions, march('p1')] },
          { ...r2, actions: [...r2.actions, march('p2')] },
          ...rest,
        ],
      },
      end,
    ],
  };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('„Scal marsze w trasę”', () => {
  it('merges the marches of a vehicle group into one line along a new route, which the map draws', async () => {
    const { model, history, map } = await openRulesStage(vehicleMarches());
    click(ruleRow(1));
    const tool = document.querySelector<HTMLElement>('[data-focus="actions:3:tool"]');
    click(tool as Element);
    const dialog = document.querySelector('dialog[open]');
    expect(dialog?.textContent).toContain('Ten wiersz zmieni się w „wyślij grupę trasą”.');
    click(buttonNamed('Scal'));
    const route = model.main.script.places.at(-1);
    expect(route).toMatchObject({
      kind: 'route',
      nodes: [
        { hx: 10, hy: 12 },
        { hx: 14, hy: 16 },
      ],
    });
    expect(rulesOf(model)[0]?.actions[3]).toEqual({
      kind: 'sendGroup',
      group: 'gv400',
      destination: route?.id,
    });
    expect(rulesOf(model)[1]?.actions.some((line) => line.kind === 'sendGroup')).toBe(false);
    const line = document.querySelector('[data-line="actions:3:line"]')?.textContent;
    expect(line).toContain('wyślij wehikuły z grupy „Tabor” trasą „Trasa 1”; zostają na końcu trasy');
    // The open rule's marks draw the route its line names.
    expect(map.marks()?.routes).toEqual([expect.objectContaining({ kind: 'route', label: 'Trasa 1' })]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.marchChainMerged');
  });

  it('says in one toast which rule went and which waits for nothing without it', async () => {
    const script = vehicleMarches();
    const { toasts } = await openRulesStage({
      ...script,
      folders: script.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) => {
          // The second march is all its rule does, and the third rule waits for that rule alone.
          if (rule.id === 'r2') return { ...rule, actions: rule.actions.slice(-1) };
          if (rule.id === 'r3') return { ...rule, conditions: [{ kind: 'ruleLastHeld', rule: 'r2' }] };
          return rule;
        }),
      })),
    });
    click(ruleRow(1));
    click(document.querySelector('[data-focus="actions:3:tool"]') as Element);
    click(buttonNamed('Scal'));
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toContain('Scalono w trasę Trasa 1.');
    expect(toasts[0]).toContain('Te reguły czekały na usuniętą regułę');
  });
});
