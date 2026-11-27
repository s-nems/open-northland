// @vitest-environment jsdom

import type { SubMapId } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { describeSubMap, renameSubMap } from '@open-northland/editor/sub-maps';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { createSubMapList } from '../../../../src/entries/editor/sub-maps/list.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const REMOVE = { name: { key: 'rules.steps.deleteSubMap', params: {} }, stage: 'rules' } as const;

afterEach(() => document.body.replaceChildren());

async function listOf(shown: SubMapId | null) {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const done: string[] = [];
  const list = createSubMapList({
    words,
    model,
    shown,
    open: (id) => done.push(`open ${id}`),
    actions: {
      addRefusal: () => (model.meta.subMaps.length > 0 ? 'pełna' : null),
      add: () => done.push('add'),
      rename: (id, typed) => (renameSubMap(model, history, id, typed) === null ? null : 'odrzucona'),
      describe: (id, typed) => describeSubMap(model, history, id, typed),
      remove: (id) => done.push(`remove ${id}`),
      dialogOpen: () => false,
    },
  });
  document.body.append(list.element);
  const find = <Found extends Element>(selector: string): Found => {
    const found = list.element.querySelector<Found>(selector);
    if (found === null) throw new Error(`no ${selector}`);
    return found;
  };
  const sizes = () =>
    [...list.element.querySelectorAll('.editor-submaps__size')].map((size) => size.textContent);
  const note = () =>
    [...list.element.querySelectorAll('.editor-fieldnote:not([hidden])')].map((each) => each.textContent);
  return { model, history, done, find, sizes, note };
}

describe('the sub-map list', () => {
  it('lists each sub-map by its name as a field and its size, and „Edytuj” and „Usuń” act on it', async () => {
    const { find, sizes, done } = await listOf(null);
    expect(find<HTMLInputElement>('.editor-submaps__title').value).toBe('Jaskinia');
    expect(sizes()).toEqual(['3 x 2 pól']);
    find<HTMLButtonElement>('.editor-submaps__edit').click();
    find<HTMLButtonElement>('.editor-submaps__remove').click();
    expect(done).toEqual([`open ${SUB_MAP}`, `remove ${SUB_MAP}`]);
  });

  it('renames a sub-map from its field, says beside it why a name is refused and keeps the name', async () => {
    const { model, find, note } = await listOf(null);
    const title = find<HTMLInputElement>('.editor-submaps__title');
    title.focus();
    title.value = '';
    title.dispatchEvent(new Event('change'));
    expect(note()).toEqual(['odrzucona']);
    expect(title.value).toBe('Jaskinia');
    title.value = 'Grota';
    title.dispatchEvent(new Event('change'));
    expect(model.meta.subMaps[0]?.title).toEqual({ pol: 'Grota' });
    expect(note()).toEqual([]);
    // The row stays, so the keyboard stays in the field it renamed.
    expect(document.activeElement).toBe(title);
  });

  it('describes a sub-map from its field, takes an emptied description off, and shows an undo', async () => {
    const { model, history, find } = await listOf(null);
    const description = find<HTMLTextAreaElement>('.editor-submaps__description');
    expect([description.value, description.placeholder]).toEqual([
      '',
      'Bez opisu. Księga misji pokazuje opis, gdy mapa podrzędna nie otwiera odprawy.',
    ]);
    description.value = '  Ciemna grota pod górą.  ';
    description.dispatchEvent(new Event('change'));
    expect(model.meta.subMaps[0]?.description).toEqual({ pol: 'Ciemna grota pod górą.' });
    expect(description.value).toBe('Ciemna grota pod górą.');
    description.value = '';
    description.dispatchEvent(new Event('change'));
    expect(model.meta.subMaps[0]).not.toHaveProperty('description');
    history.undo();
    expect(description.value).toBe('Ciemna grota pod górą.');
  });

  it('says beside „Dodaj mapę podrzędną” why the map takes no further sub-map', async () => {
    const { find, note, done } = await listOf(null);
    find<HTMLButtonElement>('.editor-submaps__add').click();
    expect(note()).toEqual(['pełna']);
    expect(done).toEqual([]);
  });

  it('holds „Edytuj” of the sub-map shown, and follows the meta document as a sub-map goes', async () => {
    const { model, find, done, sizes } = await listOf(SUB_MAP);
    const edit = find<HTMLButtonElement>('.editor-submaps__edit');
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    edit.click();
    expect(done).toEqual([]);
    const step = model.removeSubMap({ ...model.meta, subMaps: [] }, SUB_MAP, REMOVE);
    expect(sizes()).toEqual([]);
    expect(find('.editor-submaps li').textContent).toBe('Ta mapa nie ma map podrzędnych.');
    step.revert();
    expect(sizes()).toEqual(['3 x 2 pól']);
  });
});
