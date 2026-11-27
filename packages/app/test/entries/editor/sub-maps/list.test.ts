// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { createSubMapList } from '../../../../src/entries/editor/sub-maps/list.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const REMOVE = { name: { key: 'rules.steps.deleteSubMap', params: {} }, stage: 'rules' } as const;

afterEach(() => document.body.replaceChildren());

async function listOf(shown: typeof SUB_MAP | null) {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(openedFixture().map);
  const opened: string[] = [];
  const list = createSubMapList({ words, model, shown, open: (id) => opened.push(id) });
  document.body.append(list.element);
  const rows = () => [...list.element.querySelectorAll('li')].map((row) => row.textContent);
  const edit = () => list.element.querySelector<HTMLButtonElement>('.editor-submaps__edit');
  return { model, opened, rows, edit };
}

describe('the sub-map list', () => {
  it('lists each sub-map by its name and size, and „Edytuj” opens it', async () => {
    const { rows, edit, opened } = await listOf(null);
    expect(rows()).toEqual(['Jaskinia3 x 2 pólEdytuj']);
    edit()?.click();
    expect(opened).toEqual([SUB_MAP]);
  });

  it('holds „Edytuj” of the sub-map shown, and follows the meta document as a sub-map goes', async () => {
    const { model, rows, edit, opened } = await listOf(SUB_MAP);
    expect(edit()?.getAttribute('aria-disabled')).toBe('true');
    edit()?.click();
    expect(opened).toEqual([]);
    const step = model.removeSubMap({ ...model.meta, subMaps: [] }, SUB_MAP, REMOVE);
    expect(rows()).toEqual(['Ta mapa nie ma map podrzędnych.']);
    step.revert();
    expect(rows()).toHaveLength(1);
  });
});
