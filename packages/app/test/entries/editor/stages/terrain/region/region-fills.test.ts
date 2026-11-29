// @vitest-environment jsdom

import { createHistory } from '@open-northland/editor/history';
import { scopeOf } from '@open-northland/editor/model';
import { groundRules } from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bakedGround,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
} from '../../../../../../../editor/test/support/ground.js';
import { createRegionFills } from '../../../../../../src/entries/editor/stages/terrain/region/region-fills.js';
import { editorText, loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const MUD = RULES.rankOf('mud 2x2');
const PLASTER = RULES.rankOf('plaster 1x1');
/** The selection: columns 1 to 3 of rows 2 to 5, twelve cells. */
const BOX: CellBox = { minCol: 1, maxCol: 3, minRow: 2, maxRow: 5 };

/** The fills over a `side x side` map of mud with plaster down its first column, at height 20. */
async function fills(side = 8) {
  const cells = Array.from({ length: side * side }, (_, cell) => (cell % side === 0 ? PLASTER : MUD));
  const { model, terrain } = openGround({
    ...bakedGround(RULES, side, side, cells),
    elevation: new Array<number>(side * side).fill(20),
  });
  const words = await loadEditorMessages('pol');
  const history = createHistory();
  const seen = {
    said: [] as string[],
    asking: false,
    chosen: {} as Record<string, unknown>,
    held: [] as boolean[],
    homes: 0,
  };
  let selection: CellBox | null = null;
  const tool = createRegionFills({
    words: words.terrain,
    shell: words.shell,
    model,
    scope: scopeOf(model, null),
    history,
    rules: RULES,
    swatches: Promise.resolve(new Map()),
    choices: {
      grounds: ['meadow green', 'plaster 1x1', 'mud 2x2', 'misc'],
      play: () => '',
      recent: () => [],
      ground: () => 'meadow green',
      height: () => 50,
      protect: () => true,
      choose: (next) => Object.assign(seen.chosen, next),
    },
    selection: () => selection,
    scale: () => 1,
    asking: (open) => {
      seen.asking = open;
    },
    hold: (held) => seen.held.push(held),
    home: () => {
      seen.homes++;
    },
    say: (text) => seen.said.push(text),
    quiet: () => {},
  });
  document.body.append(tool.element);
  const select = (box: CellBox | null): void => {
    selection = box;
    tool.update();
  };
  const press = (kind: string): void =>
    tool.element.querySelector<HTMLButtonElement>(`[data-fill="${kind}"]`)?.click();
  const dialog = () => document.querySelector<HTMLDialogElement>('dialog');
  const inDialog = (selector: string) => dialog()?.querySelector<HTMLElement>(selector) ?? null;
  const count = (): string => inDialog('.editor-fill__count')?.textContent ?? '';
  const confirm = (): void => inDialog('.on-button--primary')?.click();
  const stepName = (): string | null =>
    history.nextUndo === null ? null : editorText(words, history.nextUndo.name, 'pl');
  const materialAt = (column: number, row: number): string =>
    terrain.names.materials[terrain.lanes.materials[row * side + column] ?? 0] ?? '';
  return {
    tool,
    model,
    terrain,
    history,
    seen,
    select,
    press,
    dialog,
    inDialog,
    count,
    confirm,
    stepName,
    materialAt,
  };
}

const pickGround = (dialog: HTMLDialogElement | null, ground: string): void =>
  dialog?.querySelector<HTMLButtonElement>(`.editor-swatch[data-ground="${ground}"]`)?.click();

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the fills of a selection', () => {
  it('wait for a selection to fill a ground or a height and say why, and replace over the whole map without one', async () => {
    const { tool, press, dialog, select } = await fills();
    const button = (kind: string) => tool.element.querySelector<HTMLElement>(`[data-fill="${kind}"]`);
    expect(button('ground')?.getAttribute('aria-disabled')).toBe('true');
    expect(button('height')?.dataset.tip ?? button('height')?.title).toContain('Najpierw zaznacz fragment');
    press('replace');
    expect(dialog()?.textContent).toContain('Nic nie jest zaznaczone, więc cała mapa: 8 x 8 pól.');
    dialog()?.close();
    select(BOX);
    expect(button('ground')?.getAttribute('aria-disabled')).toBeNull();
  });

  it('fills the selection with the chosen ground as one step, saying how many cells change and holding where none would', async () => {
    const { press, dialog, select, count, confirm, stepName, materialAt, seen } = await fills();
    select(BOX);
    press('ground');
    expect(count()).toBe('Zmieni się 12 pól.');
    pickGround(dialog(), 'mud 2x2');
    expect(count()).toBe('Nic się nie zmieni: całe zaznaczenie ma już to podłoże.');
    confirm();
    expect(dialog()).not.toBeNull();
    pickGround(dialog(), 'misc');
    confirm();
    expect(dialog()).toBeNull();
    expect(stepName()).toBe('wypełnienie podłożem (Pustka)');
    expect([materialAt(1, 2), materialAt(3, 5), materialAt(4, 2), materialAt(1, 6)]).toEqual([
      'misc',
      'misc',
      'mud 2x2',
      'mud 2x2',
    ]);
    expect(seen.chosen).toEqual({ ground: 'misc', protect: true });
    expect(seen.asking).toBe(false);
  });

  it('replaces the ground chosen among those the area holds, each with its count', async () => {
    const { press, dialog, select, count, confirm, stepName, materialAt, inDialog } = await fills();
    select({ ...BOX, minCol: 0 });
    press('replace');
    const listed = [...(dialog()?.querySelectorAll('.editor-fill__ground') ?? [])].map(
      (node) => node.textContent,
    );
    expect(listed).toEqual(['Błoto: 12', 'Bruk: 4']);
    // One tab stop, walked with the arrows: right steps to the next ground and takes it.
    const first = inDialog('.editor-fill__ground[aria-checked="true"]');
    first?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement?.textContent).toBe('Bruk: 4');
    expect(inDialog('.editor-fill__ground[tabindex="0"]')?.textContent).toBe('Bruk: 4');
    expect(count()).toBe('Zmienią się 4 pola.');
    confirm();
    expect(stepName()).toBe('zamiana podłoża (Bruk na Łąka)');
    expect([materialAt(0, 2), materialAt(0, 6), materialAt(1, 2)]).toEqual([
      'meadow green',
      'plaster 1x1',
      'mud 2x2',
    ]);
  });

  it('says before a fill how many units the chosen ground takes the land from, and names the whole map', async () => {
    // The map's two people stand on plaster at (0, 0) and on mud at (1, 1).
    const { press, select, dialog, inDialog } = await fills();
    const stranded = (): string | null => {
      const line = inDialog('.editor-fill__stranded');
      return line === null || line.hidden ? null : line.textContent;
    };
    select({ minCol: 0, maxCol: 3, minRow: 0, maxRow: 5 });
    press('ground');
    expect(stranded()).toBeNull();
    pickGround(dialog(), 'misc');
    expect(stranded()).toBe(
      'Na polach, które się zmienią, stoją 2 jednostki, które nie staną na tym podłożu: zostaną na miejscu. „Sprawdzenie” je wymieni.',
    );
    dialog()?.close();
    select(null);
    press('replace');
    expect(dialog()?.getAttribute('aria-label')).toBe('Zamień podłoże na całej mapie');
    pickGround(dialog(), 'misc');
    // Mud, the commonest ground, under one of them.
    expect(stranded()).toBe(
      'Na polach, które się zmienią, stoi 1 jednostka, która nie stanie na tym podłożu: zostanie na miejscu. „Sprawdzenie” ją wymieni.',
    );
  });

  it('sets the height typed in its dialog and refuses one outside 0 to 250 on its own line', async () => {
    const { press, select, count, confirm, stepName, terrain, inDialog } = await fills();
    select(BOX);
    press('height');
    const field = inDialog('.editor-number') as HTMLInputElement | null;
    if (field === null) throw new Error('the dialog has no height field');
    field.value = '300';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(inDialog('.editor-fieldnote')?.textContent).toBe('Wysokość to liczba całkowita od 0 do 250.');
    field.value = '20';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(count()).toBe('Nic się nie zmieni: całe zaznaczenie ma już tę wysokość.');
    field.value = '133';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(count()).toBe('Zmieni się 12 pól.');
    confirm();
    expect(stepName()).toBe('ustawienie wysokości zaznaczenia (133)');
    expect([terrain.lanes.elevation[2 * 8 + 1], terrain.lanes.elevation[2 * 8 + 4]]).toEqual([133, 20]);
  });

  it('closes its dialog when the map changes under it', async () => {
    const { press, select, dialog, history, confirm, seen } = await fills();
    select(BOX);
    press('height');
    confirm();
    press('ground');
    expect(seen.asking).toBe(true);
    history.undo();
    expect(dialog()).toBeNull();
    expect(seen.asking).toBe(false);
  });

  it('writes a fill larger than a band a frame under a dialog that says how far it is, and „Anuluj” takes it back', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    const side = 300;
    const { press, select, dialog, confirm, history, terrain, seen } = await fills(side);
    select({ minCol: 0, maxCol: side - 1, minRow: 0, maxRow: side - 1 });
    const flat = (height: number) => Array.from(terrain.lanes.elevation).every((at) => at === height);
    for (const ending of ['cancel', 'end'] as const) {
      press('height');
      confirm();
      expect(dialog()?.textContent).toContain('Zrobione: 0%.');
      // The editor holds still while the fill runs: no shell key, save or switch reaches the map.
      expect(seen.held).toEqual([true]);
      vi.advanceTimersToNextFrame();
      expect(history.nextUndo).toBeNull();
      expect(flat(20)).toBe(false);
      if (ending === 'cancel') {
        [...(dialog()?.querySelectorAll('button') ?? [])]
          .find((node) => node.textContent === 'Anuluj')
          ?.click();
        expect(flat(20)).toBe(true);
        expect(seen.said).toEqual(['Anulowano: mapa jest taka jak przed zmianą.']);
      } else {
        for (let frame = 0; frame < side && dialog() !== null; frame++) vi.advanceTimersToNextFrame();
        expect(dialog()).toBeNull();
        expect(flat(50)).toBe(true);
        expect(history.nextUndo?.name.key).toBe('terrain.steps.fillHeight');
      }
      // Let go, and the keyboard handed to the stage's panel, never left on the page.
      expect(seen.held).toEqual([true, false]);
      expect(seen.homes).toBe(1);
      seen.held.length = 0;
      seen.homes = 0;
    }
  });
});
