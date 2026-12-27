// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../editor/test/fixtures/map.js';
import type { MapPick } from '../../../../src/shell/map/armed.js';
import { click, openObjectsStage, pressEscape, useObjectsStageDom } from '../../../support/objects-stage.js';

useObjectsStageDom();

describe('a building’s workers and a person’s home and work', () => {
  /** The fixture with a headquarters of player 0 on node (3, 3), which employs carriers. */
  const withHeadquarters = () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units,
          { id: 'u9', kind: 'building', hx: 3, hy: 3, seat: 0, houseType: 'hq', set: 'viking' },
        ],
      },
      ['units'],
    );
    return model;
  };
  const buttonNamed = (root: HTMLElement | null | undefined, text: string) =>
    [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (each) => each.textContent === text,
    );
  const pickAt = (pick: MapPick | null, col: number, row: number): void => {
    if (pick === null || pick.tool === true) throw new Error('no banner pick armed');
    pick.picked({ col, row }, 0, { alt: false, clientX: col, clientY: row });
  };

  it('assigns a person picked on the map, draws the line, removes him, and refuses another player’s', async () => {
    const model = withHeadquarters();
    const { stage, history, seen, canvas } = await openObjectsStage(model);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 3, 3);
    expect(props()?.textContent).toContain('Pracownicy');
    expect(props()?.textContent).toContain('Nikt tu nie pracuje.');
    buttonNamed(props(), 'Przypisz…')?.click();
    pickAt(seen.pick, 1, 1);
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ work: 'u9' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.link');
    expect(seen.links.at(-1)).toBe(1);
    const row = props()?.querySelector('.editor-objects__linked');
    expect(row?.textContent).toContain('carrier (nie ma w grze)');
    // „Pokaż na mapie” beside the worker moves the view to him and makes no step.
    const worker = model.main.script.units.find((unit) => unit.id === 'u1');
    const step = history.nextUndo;
    row?.querySelector<HTMLButtonElement>('.editor-show-on-map')?.click();
    expect([seen.placesShown.at(-1), history.nextUndo]).toEqual([
      { kind: 'node', hx: worker?.hx, hy: worker?.hy },
      step,
    ]);
    row?.querySelector<HTMLButtonElement>('.editor-objects__link-remove')?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).not.toHaveProperty('work');
    // The carrier on (4, 2) is player 1's: the game would not post him at player 0's headquarters.
    buttonNamed(props(), 'Przypisz…')?.click();
    pickAt(seen.pick, 4, 2);
    expect(model.main.script.units.find((unit) => unit.id === 'u2')).not.toHaveProperty('work');
    expect(props()?.textContent).toContain('Nie zmieniono: budynek należy do innego gracza.');
    stage.dispose();
  });

  it('adds a worker beside the door in one undo step, and edits a person’s workplace from his panel', async () => {
    const model = withHeadquarters();
    const { stage, history, seen, canvas } = await openObjectsStage(model);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 3, 3);
    const before = model.main.script.units.length;
    buttonNamed(props(), 'Dodaj pracownika')?.click();
    const added = model.main.script.units.at(-1);
    expect(model.main.script.units).toHaveLength(before + 1);
    expect(added).toMatchObject({ kind: 'person', seat: 0, profession: 'carrier', work: 'u9' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.addWorker');
    history.undo();
    expect(model.main.script.units).toHaveLength(before);
    pressEscape();
    click(canvas, 1, 1);
    expect(props()?.textContent).toContain('Bez pracy.');
    const work = [...(props()?.querySelectorAll<HTMLElement>('.editor-objects__field') ?? [])].find((each) =>
      each.textContent?.startsWith('Praca'),
    );
    buttonNamed(work, 'Przypisz…')?.click();
    pickAt(seen.pick, 3, 3);
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ work: 'u9' });
    expect(seen.links.at(-1)).toBe(1);
    stage.dispose();
  });
});
