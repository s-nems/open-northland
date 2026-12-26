// @vitest-environment jsdom

import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { IN_SET, NO_OBJECT, NO_OWNER, openMapModel, scopeOf } from '@open-northland/editor/model';
import { eraseObjects, type LandscapeKind, landscapeKinds } from '@open-northland/editor/objects';
import { MAX_LONG_LIST_ENTRIES } from '@open-northland/map-format';
import { describe, expect, it, vi } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { openGround, uniformGround } from '../../../../editor/test/support/ground.js';
import type { LandscapeEntry } from '../../../src/stages/objects/catalogue/entries.js';
import { OPTION_KEYS } from '../../../src/stages/objects/options/options.js';
import { REPLACE_KEY } from '../../../src/stages/objects/stage.js';
import {
  brushSizeSlider,
  chooseChip,
  chooseFound,
  chooseTile,
  ERASE_TOOL,
  FAR_NODE,
  FREE_NODE,
  MEADOW_SIZE,
  modeShown,
  openObjectsStage,
  POINTER_TOOL,
  placingStage,
  press,
  replacing,
  row,
  SECOND_TREE,
  STROKE_SEED,
  TREE,
  toolTile,
  useObjectsStageDom,
} from '../../support/objects-stage.js';
import { CHOICES, HQ } from '../../support/players-stage.js';

useObjectsStageDom();

/** A node of the meadow nothing stands on. */
const OPEN_MEADOW = { col: 6, row: 6 };

describe('the Objects stage', () => {
  it('erases the objects a stroke of Gumka crossed, as one undo step, ground left alone', async () => {
    const { stage, model, history, canvas, seen } = await placingStage();
    const eraser = toolTile(stage.element, ERASE_TOOL);
    eraser?.click();
    expect(seen.released).toBe(true);
    const { lanes } = model.main.terrain;
    const ground = [...lanes.groundA];
    // The fixture's tree stands on node 2 of row 0; a one-cell eraser takes its node alone.
    const narrower = brushSizeSlider(stage.element);
    if (narrower === null) throw new Error('no eraser size');
    narrower.value = '1';
    narrower.dispatchEvent(new Event('input'));
    press(canvas, 'pointerdown', 1, 0);
    press(canvas, 'pointermove', 2, 0);
    expect(seen.erasing.at(-1)).toEqual([2]);
    expect(lanes.objectType[2]).toBe(0);
    press(canvas, 'pointerup', 2, 0, 0);
    expect(lanes.objectType[2]).toBe(NO_OBJECT);
    expect([...lanes.groundA]).toEqual(ground);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.erase', params: { count: 1 } });
    expect(seen.erasing.at(-1)).toBeNull();
    history.undo();
    expect(lanes.objectType[2]).toBe(0);
    stage.dispose();
  });

  it('opens the list of a chip at its top, not on the kind the chip chose', async () => {
    const { stage } = await placingStage();
    const list = stage.element.querySelector<HTMLElement>('.editor-objects__catalogue');
    if (list === null) throw new Error('no catalogue');
    // As a browser does for a tile below the view.
    const scrolled = 240;
    const intoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {
      list.scrollTop = scrolled;
    });
    chooseChip(stage.element, 'Zwierzęta');
    expect(list.scrollTop).toBe(0);
    // Pressed again, the chip shows the kind chosen since.
    chooseChip(stage.element, 'Zwierzęta');
    expect(list.scrollTop).toBe(scrolled);
    intoView.mockRestore();
    stage.dispose();
  });

  it('scrolls the list to its top for another search alone', async () => {
    const { stage } = await placingStage();
    const list = stage.element.querySelector<HTMLElement>('.editor-objects__catalogue');
    const field = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (list === null || field === null) throw new Error('no catalogue');
    const scrolled = 240;
    const scroll = (): void => {
      list.scrollTop = scrolled;
      list.dispatchEvent(new Event('scroll'));
    };
    const type = (text: string): void => {
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // The chip of the chosen kind, whose tile is in view, leaves the list where it is.
    const intoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    chooseChip(stage.element, 'Zwierzęta');
    scroll();
    chooseChip(stage.element, 'Zwierzęta');
    expect(list.scrollTop).toBe(scrolled);
    type('j');
    expect(list.scrollTop).toBe(0);
    scroll();
    type('j ');
    expect(list.scrollTop).toBe(scrolled);
    type('');
    expect(list.scrollTop).toBe(scrolled);
    intoView.mockRestore();
    stage.dispose();
  });

  it('counts the map by section and finds a section’s objects one by one, in reading order', async () => {
    const { stage, seen } = await openObjectsStage();
    const foot = stage.element.querySelector('.editor-objects__foot');
    // The fixture's tree, stone and wall are kinds the catalogue lacks, so „Inne ozdoby”; one shoal; two
    // people.
    expect(foot?.querySelector('.editor-objects__count')?.textContent).toBe(
      'Na mapie: 1 ławica, 3 inne ozdoby, 2 osoby.',
    );
    chooseFound(stage.element, 'Inne ozdoby');
    expect([seen.centred.at(-1), seen.found.at(-1)]).toEqual([
      { hx: 2, hy: 0 },
      { hx: 2, hy: 0 },
    ]);
    const steps = foot?.querySelectorAll<HTMLButtonElement>('.editor-objects__steps button');
    steps?.[1]?.click();
    expect(seen.centred.at(-1)).toEqual({ hx: 3, hy: 1 });
    expect(foot?.querySelector('.editor-objects__found')?.textContent).toBe('2 z 3');
    stage.left();
    expect(seen.found.at(-1)).toBeNull();
    stage.dispose();
  });

  it('puts „Próbnik” of „Barwa” away with its tool, armed twice over', async () => {
    const { stage, seen } = await openObjectsStage();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    const sampler = stage.element.querySelector<HTMLButtonElement>('.editor-tints__sampler');
    sampler?.click();
    sampler?.click();
    expect(seen.released).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    expect(seen.released).toBe(true);
    stage.dispose();
  });

  it('places a person of „Ludzie” for the chosen player, one undo step, and names the unit in the way', async () => {
    const { stage, model, history, seen } = await placingStage();
    const picker = '.editor-objects__picker:not([hidden])';
    chooseChip(stage.element, 'Ludzie');
    [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        `${picker} .editor-objects__group:not([hidden]) .editor-objects__tile`,
      ),
    ]
      .find((tile) => tile.textContent === 'Kobieta')
      ?.click();
    const pick = seen.pick;
    if (pick === null) throw new Error('the stage armed nothing');
    // Without „niczyje”, the first player is chosen.
    const owners = [...stage.element.querySelectorAll('.editor-objects__owner')].map(
      (chip) => chip.textContent,
    );
    expect(owners).toEqual(['0', '1']);
    const units = model.main.script.units.length;
    pick.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units).toHaveLength(units + 1);
    expect(model.main.script.units.at(-1)).toMatchObject({
      kind: 'person',
      seat: 0,
      profession: 'civilian',
      sex: 'female',
      hx: 5,
      hy: 5,
    });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.place', params: { kind: 'Kobieta' } });
    // The fixture's carrier of player 0 stands on node (1, 1): „Zastępuj” would take him off, and off it
    // names him in the way.
    pick.hovering?.({ col: 1, row: 1 }, false);
    expect(seen.ghosts.at(-1)).toBe('zastąpi: carrier (nie ma w grze)');
    replacing(stage.element)?.control.click();
    pick.hovering?.({ col: 1, row: 1 }, false);
    expect(seen.ghosts.at(-1)).toBe('zajęte: carrier (nie ma w grze), gracz 0 (niebieski)');
    pick.picked({ col: 1, row: 1 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units).toHaveLength(units + 1);
    stage.dispose();
  });

  it('offers no closed player as the owner of a unit to place, and places for an open one once the chosen one closes', async () => {
    const { stage, model, seen } = await placingStage();
    const picker = '.editor-objects__picker:not([hidden])';
    chooseChip(stage.element, 'Ludzie');
    [
      ...stage.element.querySelectorAll<HTMLButtonElement>(
        `${picker} .editor-objects__group:not([hidden]) .editor-objects__tile`,
      ),
    ]
      .find((tile) => tile.textContent === 'Kobieta')
      ?.click();
    const owners = () => [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__owner')];
    owners()[1]?.click();
    stage.left();
    model.setDocument(
      null,
      'script',
      {
        ...model.main.script,
        seats: model.main.script.seats.map((row) => (row.seat === 1 ? { ...row, control: 'none' } : row)),
      },
      ['seats'],
    );
    stage.opened();
    expect(owners().map((chip) => chip.textContent)).toEqual(['0']);
    seen.pick?.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ kind: 'person', seat: 0, hx: 5, hy: 5 });
    stage.dispose();
  });

  it('leads from the search onto the first tile with the down arrow, but not with an input method’s', async () => {
    const { stage } = await placingStage();
    const search = stage.element.querySelector<HTMLInputElement>(
      '.editor-objects__picker:not([hidden]) input[type="search"]',
    );
    search?.focus();
    const down = (isComposing: boolean) =>
      search?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, isComposing }));
    down(true);
    expect(document.activeElement).toBe(search);
    down(false);
    expect(document.activeElement?.className).toContain('editor-objects__tile');
    stage.dispose();
  });

  it('lays a wall that belongs to nobody once the player it was chosen for is deleted', async () => {
    const { stage, model, seen } = await placingStage();
    chooseChip(stage.element, 'Palisady');
    chooseTile(stage.element, 'Palisada');
    const owners = () => [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__owner')];
    owners()
      .find((chip) => chip.textContent === '1')
      ?.click();
    stage.left();
    const { script } = model.main;
    const seats = script.seats.filter(({ seat }) => seat !== 1);
    model.setDocument(null, 'script', { ...script, seats }, ['seats']);
    stage.opened();
    const chosen = owners().filter((chip) => chip.getAttribute('aria-checked') === 'true');
    expect(chosen.map((chip) => chip.textContent)).toEqual(['niczyje']);
    seen.pick?.picked(FREE_NODE, 1, { alt: false, clientX: 0, clientY: 0 });
    const { objectOwner, objectType } = model.main.terrain.lanes;
    const width = model.main.terrain.width * HALF_CELLS_PER_CELL;
    const node = FREE_NODE.row * width + FREE_NODE.col;
    expect(objectType[node]).not.toBe(NO_OBJECT);
    expect(objectOwner[node]).toBe(NO_OWNER);
    stage.dispose();
  });

  it('brings into view a script edit that replaced every one of the most units a script holds', async () => {
    const { stage, model, seen } = await openObjectsStage();
    // Every animal of a herd on one node: the first on (0, 0), the one replacing it on (5, 3).
    const herd = (offset: number, hx: number, hy: number) =>
      Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, at) => ({
        id: `u${offset + at}` as const,
        kind: 'animal' as const,
        hx,
        hy,
        seat: 'wild' as const,
        species: 'deer',
      }));
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, units: herd(1, 0, 0) }, ['units']);
    model.setDocument(null, 'script', { ...script, units: herd(1 + MAX_LONG_LIST_ENTRIES, 5, 3) }, ['units']);
    stage.travelled();
    expect(seen.revealed.at(-1)).toEqual({ x0: 0, x1: 5, y0: 0, y1: 3 });
    stage.dispose();
  });

  it('brings an object and a unit into view that one undo brought back', async () => {
    const { stage, model, history, seen } = await openObjectsStage();
    // The fixture's tree stands on node 2 of row 0, its person `u2` on (4, 2).
    const both = { nodes: new Set([2]), shoals: new Set<number>(), units: new Set(['u2'] as const) };
    eraseObjects(model, history, null, both, { name: { key: 'erase', params: {} }, stage: 'objects' });
    await Promise.resolve();
    history.undo();
    stage.travelled();
    expect(seen.revealed.at(-1)).toEqual({ x0: 2, x1: 4, y0: 0, y1: 2 });
    stage.dispose();
  });

  it('opens on the pointer, brushes „Buki” chosen from the sets and sows a stroke as one undo step, each ghost drawn once while it lasts', async () => {
    // Every stroke draws from one seed, so its stamps sow the same things each run.
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, history, canvas, seen } = await openObjectsStage(
      openGround(uniformGround(MEADOW_SIZE, MEADOW_SIZE, 'meadow green', 'meadow 01')).model,
    );
    const pressed = () => toolTile(stage.element, POINTER_TOOL)?.ariaPressed;
    expect([
      stage.element.querySelector('.editor-objects__tool[aria-pressed="true"]')?.textContent,
      seen.tools.at(-1),
    ]).toEqual(['Wskaźnik', null]);
    chooseTile(stage.element, 'Buki');
    // The brush takes the left button itself: the map waits for no click.
    expect([modeShown(stage.element), seen.tools.at(-1), pressed(), seen.released]).toEqual([
      'Pędzlem',
      'Postaw',
      'false',
      true,
    ]);
    stage.hover({ col: 1, row: 1 });
    expect(seen.ghosts.at(-1)).toMatch(/^około \d+ roślin/);
    press(canvas, 'pointerdown', 1, 1);
    // Far enough for the brush to leave the nodes it began on, which are decided as it leaves them.
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    const drawn = seen.sown.reduce((sum, added) => sum + added, 0);
    expect(drawn).toBeGreaterThan(0);
    // Each stamp draws only what it added: the ghosts drawn are as many as the label counts.
    expect(seen.ghosts.at(-1)).toMatch(new RegExp(`^${drawn} roślin`));
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    expect(seen.sowing.at(-1)).toBeNull();
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.scatter',
      params: { set: 'Buki', count: expect.any(Number) },
    });
    const beech = model.main.terrain.names.objects.indexOf('beech 01');
    expect([...model.main.terrain.lanes.objectType]).toContain(beech);
    history.undo();
    expect([...model.main.terrain.lanes.objectType]).not.toContain(beech);
    stage.dispose();
  });
});

describe('placing singly and brushing with „Postaw”', () => {
  const meadow = () => openGround(uniformGround(MEADOW_SIZE, MEADOW_SIZE, 'meadow green', 'meadow 01')).model;
  const key = (pressed: string, shiftKey = false): void => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, shiftKey }));
  };
  const variantLine = (stage: HTMLElement) =>
    stage.querySelector<HTMLElement>('.editor-objects__variant:not([hidden])')?.textContent ?? null;

  /** Enough draws of a set of two things for both to show. */
  const DRAWS = 16;
  it('places singly a thing of a set, the one the pointer showed, R drawing another', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const { stage, model, history, seen } = await openObjectsStage(meadow());
    chooseTile(stage.element, 'Buki');
    expect(modeShown(stage.element)).toBe('Pędzlem');
    key('p');
    const { pick } = seen;
    if (pick === null) throw new Error('single placing armed nothing');
    expect(modeShown(stage.element)).toBe('Pojedynczo');
    pick.hovering?.(OPEN_MEADOW, false);
    const drawn: (string | undefined)[] = [];
    for (let draw = 0; draw < DRAWS; draw++) {
      drawn.push(seen.mouse.at(-1) ?? undefined);
      key('r');
    }
    // Each R shows another item than the one before.
    expect(drawn.filter((shown, at) => at > 0 && shown === drawn[at - 1])).toEqual([]);
    expect([...new Set(drawn)].sort()).toEqual(['stawia: Buk 1', 'stawia: Buk 2']);
    const shown = seen.mouse.at(-1)?.replace('stawia: ', '');
    expect(variantLine(stage.element)).toBe(`Z zestawu wylosowane: ${shown}. Inne: R.`);
    pick.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    const { names, lanes } = model.main.terrain;
    const node = OPEN_MEADOW.row * MEADOW_SIZE * 2 + OPEN_MEADOW.col;
    const placed = names.objects[lanes.objectType[node] ?? NO_OBJECT];
    const level = lanes.objectLevel[node];
    expect([placed, level]).toEqual(
      shown === 'Buk 1' ? ['beech 01', TREE?.highest] : ['beech 02', SECOND_TREE?.highest],
    );
    // The step holds what the draw placed, which a redo puts back.
    history.undo();
    expect(lanes.objectType[node]).toBe(NO_OBJECT);
    history.redo();
    expect([names.objects[lanes.objectType[node] ?? NO_OBJECT], lanes.objectLevel[node]]).toEqual([
      placed,
      level,
    ]);
    stage.dispose();
  });

  it('shows one „Zastępuj” for both ways of placing, on for a click and off for the brush until the author changes either, the brush sowing over trees once on', async () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) array.fill(STROKE_SEED);
      return array;
    });
    const model = meadow();
    const edit = model.editTerrain(null);
    const beech = edit.nameIndex('objects', 'beech 01');
    const nodes = model.main.terrain.lanes.objectType.length;
    for (let node = 0; node < nodes; node++) edit.set('objectType', node, beech);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const { stage, history, canvas, seen } = await openObjectsStage(model);
    chooseTile(stage.element, 'Buk 2');
    const hint = () => replacing(stage.element)?.control.parentElement?.textContent;
    expect(stage.element.querySelectorAll(`[data-key="${REPLACE_KEY}"]`)).toHaveLength(1);
    expect([replacing(stage.element)?.on, hint()]).toEqual([true, 'Zastępujwszystko, co przeszkadza']);
    key('b');
    expect([replacing(stage.element)?.on, hint()]).toEqual([false, 'Zastępujtylko obiekty krajobrazu']);
    // Off, a stroke over the wood sows nothing: every node holds a tree.
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    expect(history.nextUndo).toBeNull();
    replacing(stage.element)?.control.click();
    expect(replacing(stage.element)?.on).toBe(true);
    press(canvas, 'pointerdown', 1, 1);
    press(canvas, 'pointermove', FAR_NODE, FAR_NODE);
    press(canvas, 'pointerup', FAR_NODE, FAR_NODE, 0);
    const { names, lanes } = model.main.terrain;
    const second = [...lanes.objectType].filter((type) => names.objects[type] === 'beech 02').length;
    expect(second).toBeGreaterThan(0);
    expect(history.nextUndo?.name.key).toBe('objects.steps.scatter');
    expect(seen.toasts.at(-1)).toMatch(new RegExp(`^Zastąpiono ${second} obiekt`));
    history.undo();
    expect([...lanes.objectType].every((type) => type === beech)).toBe(true);
    // Single placing kept its own switch.
    key('p');
    expect(replacing(stage.element)?.on).toBe(true);
    stage.dispose();
  });

  it('asks before a tree placed over the last headquarters takes it, cancels to nothing, then places and takes it off as one step', async () => {
    const model = meadow();
    const headquarters = {
      id: 'u7',
      kind: 'building',
      seat: 0,
      houseType: HQ,
      set: 'viking',
      ...{ hx: 6, hy: 6 },
    } as const;
    model.setDocument(
      null,
      'script',
      { ...model.main.script, units: [...model.main.script.units, headquarters] },
      ['units'],
    );
    const units = model.main.script.units;
    const { stage, history, seen } = await openObjectsStage(model);
    chooseTile(stage.element, 'Buk 1');
    seen.pick?.hovering?.(OPEN_MEADOW, false);
    expect(seen.ghosts.at(-1)).toMatch(/^zastąpi: /);
    seen.pick?.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    const dialog = document.querySelector('dialog[open]');
    expect(dialog?.textContent).toContain('zostaje bez kwatery głównej');
    // The question offers no way to keep the building and place over it all the same.
    const buttons = [...(dialog?.querySelectorAll('button') ?? [])].map((button) => button.textContent);
    expect(buttons).not.toContain('Tylko te spoza grup');
    const node = OPEN_MEADOW.row * MEADOW_SIZE * 2 + OPEN_MEADOW.col;
    expect([model.main.script.units, model.main.terrain.lanes.objectType[node]]).toEqual([units, NO_OBJECT]);
    const answer = (label: string) =>
      [...(document.querySelectorAll('dialog[open] button') ?? [])]
        .find((button): button is HTMLButtonElement => button.textContent === label)
        ?.click();
    answer('Anuluj');
    expect([model.main.script.units, model.main.terrain.lanes.objectType[node], history.nextUndo]).toEqual([
      units,
      NO_OBJECT,
      null,
    ]);
    seen.pick?.picked(OPEN_MEADOW, 0, { alt: false, clientX: OPEN_MEADOW.col, clientY: OPEN_MEADOW.row });
    answer('Usuń wszystkie');
    const { names, lanes } = model.main.terrain;
    const replaced = () => [
      names.objects[lanes.objectType[node] ?? NO_OBJECT],
      model.main.script.units.includes(headquarters),
    ];
    expect(replaced()).toEqual(['beech 01', false]);
    history.undo();
    expect([model.main.script.units, lanes.objectType[node], history.nextUndo]).toEqual([
      units,
      NO_OBJECT,
      null,
    ]);
    history.redo();
    expect(replaced()).toEqual(['beech 01', false]);
    stage.dispose();
  });

  it('places an animal singly on the sub-map the view shows, the main map left alone', async () => {
    const model = openMapModel(openedFixture().map);
    const { stage, seen } = await openObjectsStage(model, undefined, undefined, SUB_MAP);
    chooseChip(stage.element, 'Zwierzęta');
    chooseTile(stage.element, 'Jeleń');
    key('p');
    const animals = (subMap: typeof SUB_MAP | null) =>
      scopeOf(model, subMap).script.units.filter((unit) => unit.kind === 'animal').length;
    seen.pick?.picked(FREE_NODE, 0, { alt: false, clientX: FREE_NODE.col, clientY: FREE_NODE.row });
    expect([animals(SUB_MAP), animals(null)]).toEqual([1, 0]);
    stage.dispose();
  });

  it('places an infinite deposit from a set of deposits on meadow with full level and ∞ badge', async () => {
    const irons = landscapeKinds({
      goods: [],
      landscape: [{ typeId: 17, id: 'iron_mine', maxValency: 6, allowedOnEverything: true }],
      landscapeGfx: ['iron 01', 'iron 02'].map((editName) => ({
        editName,
        logicType: 17,
        maxValency: 6,
        frames: [0, 1, 2, 3, 4, 5],
      })),
    });
    const ironKind = irons.get('iron 01');
    const otherIron = irons.get('iron 02');
    if (ironKind === undefined || otherIron === undefined) throw new Error('missing iron kind');
    const ironEntry = (kind: LandscapeKind, label: string): LandscapeEntry => ({
      thing: 'landscape',
      kind,
      label,
      gameName: null,
      level: { kind: 'amount', good: 'Żelazo', goodId: 'iron' },
      size: null,
      bodyCells: 0,
      alike: null,
      drawnAs: null,
      wall: null,
      search: { name: ['złoże', 'żelaza'], graphic: [kind.name], place: [] },
    });
    const model = openMapModel(openedFixture().map);
    const { stage, seen } = await openObjectsStage(
      model,
      undefined,
      undefined,
      null,
      CHOICES,
      [ironEntry(ironKind, 'Złoże żelaza 1'), ironEntry(otherIron, 'Złoże żelaza 2')],
      [
        row('Iron ore', [
          ['iron 01', 2, 1],
          ['iron 02', 2, 1],
        ]),
      ],
    );
    chooseChip(stage.element, 'Złoża');
    chooseTile(stage.element, 'Złoża żelaza');
    key('p');
    // Single placing of a set of deposits shows the infinite toggle.
    const infiniteSwitch = stage.element.querySelector<HTMLButtonElement>(
      `.editor-objects__card [data-key="${OPTION_KEYS.infinite}"]`,
    );
    expect(infiniteSwitch).not.toBeNull();
    expect(infiniteSwitch?.closest('[hidden]')).toBeNull();
    infiniteSwitch?.click();
    const { pick } = seen;
    if (pick === null) throw new Error('the stage armed nothing');
    pick.picked(FREE_NODE, 1, { alt: false, clientX: 0, clientY: 0 });
    const at = FREE_NODE.row * model.main.terrain.width * HALF_CELLS_PER_CELL + FREE_NODE.col;
    expect(model.main.terrain.lanes.objectInfinite[at]).toBe(IN_SET);
    expect(model.main.terrain.lanes.objectLevel[at]).toBe(ironKind.highest);
    stage.dispose();
  });
});
