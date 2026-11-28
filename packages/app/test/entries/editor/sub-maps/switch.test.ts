// @vitest-environment jsdom

import type { SubMapId } from '@open-northland/data/map-format';
import { openMapModel } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { createScopeSwitch } from '../../../../src/entries/editor/sub-maps/switch.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const REMOVE = { name: { key: 'rules.steps.deleteSubMap', params: {} }, stage: 'rules' } as const;

afterEach(() => document.body.replaceChildren());

async function switchOf(shown: SubMapId | null) {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(openedFixture().map);
  const frame = document.createElement('div');
  const anchor = document.createElement('button');
  frame.append(anchor);
  document.body.append(frame);
  const asked: string[] = [];
  const scope = createScopeSwitch(frame, anchor, {
    words,
    model,
    shown,
    choose: (subMap) => asked.push(`show ${subMap ?? 'main'}`),
    add: () => asked.push('add'),
  });
  const label = () => anchor.querySelector('.editor-scope__label')?.textContent;
  const choices = () => [...scope.popover.body.querySelectorAll<HTMLButtonElement>('.editor-scope__item')];
  const choice = (text: string): HTMLButtonElement => {
    const found = choices().find((each) => each.textContent === text);
    if (found === undefined) throw new Error(`no choice „${text}”`);
    return found;
  };
  return { model, anchor, scope, asked, label, choices, choice };
}

describe('the sub-map switch', () => {
  it('shows only while the map has sub-maps, naming the map shown', async () => {
    const { model, anchor, label } = await switchOf(SUB_MAP);
    expect([anchor.hidden, label()]).toEqual([false, 'Jaskinia']);
    const step = model.removeSubMap({ ...model.meta, subMaps: [] }, SUB_MAP, REMOVE);
    expect(anchor.hidden).toBe(true);
    step.revert();
    expect(anchor.hidden).toBe(false);
  });

  it('asks to show the scope picked, nothing for the one shown, and adds from its last entry', async () => {
    const { scope, asked, choices, choice } = await switchOf(null);
    scope.popover.toggle();
    expect(choices().map((each) => [each.textContent, each.getAttribute('aria-current')])).toEqual([
      ['Mapa główna', 'true'],
      ['Jaskinia', null],
      ['Dodaj mapę podrzędną', null],
    ]);
    choice('Jaskinia').click();
    expect([asked, scope.popover.open]).toEqual([[`show ${SUB_MAP}`], false]);
    scope.popover.toggle();
    choice('Mapa główna').click();
    expect([asked, scope.popover.open]).toEqual([[`show ${SUB_MAP}`], false]);
    scope.popover.toggle();
    choice('Dodaj mapę podrzędną').click();
    expect(asked).toEqual([`show ${SUB_MAP}`, 'add']);
  });
});
