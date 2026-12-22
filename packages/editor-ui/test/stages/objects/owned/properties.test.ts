// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../editor/test/fixtures/map.js';
import { JOB_OF } from '../../../../../editor/test/fixtures/people.js';
import type { PlayerChoices } from '../../../../src/units/choices.js';
import {
  click,
  NODE_WIDTH,
  openObjectsStage,
  POINTER_TOOL,
  pickIn,
  pressEscape,
  toolTile,
  useObjectsStageDom,
} from '../../../support/objects-stage.js';
import { CHOICES, MONSTER } from '../../../support/players-stage.js';

useObjectsStageDom();

describe('the properties of a unit a seat owns', () => {
  it('selects a unit with „Zaznacz”, edits its owner and its node as one undo step each, and lets it go on Esc', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    // The fixture's carrier of player 0 lives in a house and has fought.
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units.map((unit) =>
            unit.id === 'u1' && unit.kind === 'person'
              ? {
                  ...unit,
                  home: 'u9' as const,
                  experience: [{ track: 'fight', amount: 3 }],
                  behavior: ['imported' as const],
                }
              : unit,
          ),
          { id: 'u9', kind: 'building', hx: 9, hy: 9, seat: 0, houseType: 'hq', set: 'viking' },
        ],
      },
      ['units'],
    );
    const { stage, history, seen, canvas } = await openObjectsStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    click(canvas, 1, 1);
    expect(
      ['.editor-objects__title', '.editor-inspector__kind', '.editor-inspector__owner'].map(
        (part) => props()?.querySelector(part)?.textContent,
      ),
    ).toEqual(['carrier (nie ma w grze)', 'człowiek', '0niebieski']);
    expect(seen.selected.at(-1)).toEqual([NODE_WIDTH + 1]);
    expect(props()?.textContent).toContain('W żadnej grupie.');
    // The map's fight experience stands in „Walka”, and its trait no switch offers stays the map's.
    expect(props()?.querySelector<HTMLInputElement>('[data-key="unit.experience.fight.count"]')?.value).toBe(
      '3',
    );
    expect(props()?.querySelector('.editor-objects__kept')?.textContent).toBe('Z mapy: zachowanie');
    const chips = () => [...(props()?.querySelectorAll<HTMLButtonElement>('.editor-objects__owner') ?? [])];
    expect(chips().map((chip) => [chip.textContent, chip.getAttribute('aria-checked')])).toEqual([
      ['0', 'true'],
      ['1', 'false'],
    ]);
    chips()[1]?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u1')?.seat).toBe(1);
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.owner');
    // The author's label is one step to write and one to take off again.
    const label = () => props()?.querySelector<HTMLInputElement>('input[data-key="unit.label"]');
    const type = (text: string): void => {
      const field = label();
      if (field === null || field === undefined) throw new Error('no label field');
      field.value = text;
      field.dispatchEvent(new Event('change'));
    };
    type('  Bjarni  ');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')?.label).toBe('Bjarni');
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.label');
    expect(label()?.value).toBe('Bjarni');
    type('');
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).not.toHaveProperty('label');
    const x = props()?.querySelector<HTMLInputElement>('input[data-key="unit.x"]');
    if (x === null || x === undefined) throw new Error('no position field');
    x.value = '3';
    x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(model.main.script.units.find((unit) => unit.id === 'u1')).toMatchObject({ hx: 3, hy: 1, seat: 1 });
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.move', params: { count: 1 } });
    // The carrier of player 1 stands on node (4, 2): a move there is refused, naming it.
    const y = props()?.querySelector<HTMLInputElement>('input[data-key="unit.y"]');
    const xNow = props()?.querySelector<HTMLInputElement>('input[data-key="unit.x"]');
    if (xNow === null || xNow === undefined || y === null || y === undefined) throw new Error('no position');
    xNow.value = '4';
    xNow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const y2 = props()?.querySelector<HTMLInputElement>('input[data-key="unit.y"]');
    if (y2 === null || y2 === undefined) throw new Error('no position');
    y2.value = '2';
    y2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(props()?.textContent).toContain(
      'Nie zmieniono: carrier (nie ma w grze) · zajęte: carrier (nie ma w grze), gracz 1 (czerwony).',
    );
    // Another unit selected says nothing of it.
    click(canvas, 4, 2);
    expect(props()?.querySelector<HTMLInputElement>('input[data-key="unit.x"]')?.value).toBe('4');
    expect(props()?.textContent).not.toContain('Nie zmieniono');
    pressEscape();
    expect(props()?.closest('section')?.hidden).toBe(true);
    expect(seen.selected.at(-1)).toBeNull();
    stage.dispose();
  });

  it("says that another owner breaks a vehicle's crew, drops the broken ties in the same step, and offers no closed player", async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const cart = {
      id: 'u8',
      kind: 'vehicle',
      hx: 5,
      hy: 5,
      seat: 0,
      tribe: 'viking',
      vehicleType: 'handcart',
    } as const;
    model.setDocument(
      null,
      'script',
      {
        ...script,
        units: [
          ...script.units.map((unit) =>
            unit.id === 'u1' && unit.kind === 'person'
              ? { ...unit, crews: { vehicle: 'u8' as const, inside: true as const } }
              : unit,
          ),
          cart,
        ],
      },
      ['units'],
    );
    const { stage, history, canvas } = await openObjectsStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, 5, 5);
    const props = () => stage.element.querySelector<HTMLElement>('.editor-objects__props');
    expect(props()?.querySelector('.editor-objects__crew')?.textContent).toBe(
      'W załodze jest 1 osoba. Gra sadza w wehikule tylko ludzi jego właściciela: po zmianie właściciela osoba innego gracza opuści załogę.',
    );
    const chips = () => [...(props()?.querySelectorAll<HTMLButtonElement>('.editor-objects__owner') ?? [])];
    chips()[1]?.click();
    const crewman = () => model.main.script.units.find((unit) => unit.id === 'u1');
    expect(model.main.script.units.find((unit) => unit.id === 'u8')?.seat).toBe(1);
    expect(crewman()).not.toHaveProperty('crews');
    history.undo();
    expect(crewman()).toHaveProperty('crews', { vehicle: 'u8', inside: true });
    // Player 1 closed: no unit is given to it.
    model.setDocument(
      null,
      'script',
      {
        ...model.main.script,
        seats: model.main.script.seats.map((row) => (row.seat === 1 ? { ...row, control: 'none' } : row)),
      },
      ['seats'],
    );
    expect(chips().map((chip) => chip.textContent)).toEqual(['0']);
    stage.dispose();
  });

  it('names a man of no people and offers him no trade, which would leave his tribe of no people alone', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const units = script.units.map((unit): ScriptDocument['units'][number] => {
      if (unit.id !== 'u1' || unit.kind !== 'person') return unit;
      const { id, kind, hx, hy, seat } = unit;
      return { id, kind, hx, hy, seat, noPeople: true as const };
    });
    model.setDocument(null, 'script', { ...script, units }, ['units']);
    const { stage, canvas } = await openObjectsStage(model);
    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, 1, 1);
    const props = stage.element.querySelector<HTMLElement>('.editor-objects__props');
    expect([
      props?.querySelector('.editor-objects__title')?.textContent,
      props?.querySelector('[data-key="unit.job"]'),
      props?.querySelector('.editor-objects__fixed')?.textContent,
    ]).toEqual(['Człowiek bez ludu', null, 'Człowiek bez ludu']);
    stage.dispose();
  });
});

describe('the inspector of the kinds a map rarely holds', () => {
  const CART_AT = { col: 7, row: 7 };
  /** The fixture's content with a cart of twenty units and one carrier's seat, a carrier who gathers wood,
   *  and the headquarters read as a wonder where a test asks. */
  const choicesWith = (extra: Partial<PlayerChoices> = {}): PlayerChoices => ({
    ...CHOICES,
    goods: [...CHOICES.goods, { slug: 'stone', name: 'Kamień' }],
    gatherGoods: (job) => (job === 'carrier' ? [{ slug: 'wood', name: 'Drewno' }] : []),
    cargo: (vehicle) => (vehicle === 'cart' ? { room: 20, goods: new Set(['wood', 'stone']) } : undefined),
    crewRules: {
      vehicle: (vehicle) =>
        vehicle === 'cart' ? { seats: 1, admits: (job) => job === 'carrier', boarded: false } : undefined,
      jobOf: JOB_OF,
    },
    ...extra,
  });
  const modelWith = (
    units: readonly ScriptDocument['units'][number][],
    placed: (unit: ScriptDocument['units'][number]) => ScriptDocument['units'][number] = (unit) => unit,
  ) => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, units: [...script.units.map(placed), ...units] }, [
      'units',
    ]);
    return model;
  };
  const inspector = (stage: { readonly element: HTMLElement }) =>
    [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__properties')].find(
      (view) => !view.hidden,
    ) ?? null;
  const person = (model: ReturnType<typeof modelWith>, id: string) =>
    model.main.script.units.find(
      (unit): unit is Extract<typeof unit, { kind: 'person' }> => unit.id === id && unit.kind === 'person',
    );

  it('writes a person’s people only where it is not his seat’s, and turns him into a monster and back', async () => {
    const model = modelWith([]);
    const { stage, history, canvas } = await openObjectsStage(
      model,
      undefined,
      undefined,
      null,
      choicesWith(),
    );
    const first = () => model.main.script.units.find((unit) => unit.id === 'u1');
    click(canvas, 1, 1);
    pickIn(inspector(stage), 'unit.people', 'Frank');
    expect(first()).toMatchObject({ kind: 'person', tribe: 'frank', profession: 'carrier' });
    // The seat is a viking's, so a viking of it names no people.
    pickIn(inspector(stage), 'unit.people', 'Wiking');
    expect(first()).toEqual({ id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' });
    pickIn(inspector(stage), 'unit.people', 'Wężołak');
    expect(first()).toEqual({ id: 'u1', kind: 'monster', hx: 1, hy: 1, seat: 0, species: MONSTER });
    expect(inspector(stage)?.querySelector('.editor-objects__title')?.textContent).toBe('Wężołak');
    pickIn(inspector(stage), 'unit.people', 'Wiking');
    expect(first()).toMatchObject({ kind: 'person', seat: 0 });
    expect(first()).not.toHaveProperty('tribe');
    for (let step = 0; step < 4; step++) history.undo();
    expect(first()).toEqual({ id: 'u1', kind: 'person', hx: 1, hy: 1, seat: 0, profession: 'carrier' });
    stage.dispose();
  });

  it('counts a cart’s room in the order the game loads, and seats and unseats its crew', async () => {
    const model = modelWith([
      {
        id: 'u8',
        kind: 'vehicle',
        hx: CART_AT.col,
        hy: CART_AT.row,
        seat: 0,
        tribe: 'viking',
        vehicleType: 'cart',
        stock: [
          { good: 'wood', amount: 15 },
          { good: 'stone', amount: 10 },
          { good: 'iron', amount: 1 },
        ],
      },
    ]);
    const { stage, history, seen, canvas } = await openObjectsStage(
      model,
      undefined,
      undefined,
      null,
      choicesWith(),
    );
    click(canvas, CART_AT.col, CART_AT.row);
    const cargo = () => inspector(stage)?.querySelector<HTMLElement>('[data-section="cargo"]');
    // The wood loads whole, five of the stone, and the cart does not carry iron.
    expect(cargo()?.textContent).toContain('Gra załaduje 20 z 20');
    expect(
      [...(cargo()?.querySelectorAll('.editor-players__converted') ?? [])].map((note) => note.textContent),
    ).toEqual([
      'Zmieści się 5: reszty gra nie załaduje.',
      'Ten wehikuł tego nie wozi: gra pominie ten towar.',
    ]);
    cargo()?.querySelector<HTMLButtonElement>('[data-key="unit.cargo.iron.remove"]')?.click();
    expect(model.main.script.units.find((unit) => unit.id === 'u8')).toMatchObject({
      stock: [
        { good: 'wood', amount: 15 },
        { good: 'stone', amount: 10 },
      ],
    });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.cargo');

    const crew = () => inspector(stage)?.querySelector<HTMLElement>('[data-section="crew"]');
    const pickAt = (col: number, row: number): void => {
      const { pick } = seen;
      if (pick === null || pick.tool === true) throw new Error('no banner pick armed');
      pick.picked({ col, row }, 0, { alt: false, clientX: col, clientY: row });
    };
    expect(crew()?.textContent).toContain('Nikt nie jest w załodze.');
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.add"]')?.click();
    pickAt(1, 1);
    expect(person(model, 'u1')?.crews).toEqual({ vehicle: 'u8' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.crew');
    expect(crew()?.textContent).toContain('Zajęte miejsca: 1 z 1.');
    // The carrier on (4, 2) is player 1's: the game seats only people of the cart's owner.
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.add"]')?.click();
    pickAt(4, 2);
    expect(person(model, 'u2')).not.toHaveProperty('crews');
    expect(crew()?.textContent).toContain('Nie zmieniono: wehikuł należy do innego gracza.');
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.inside.0"]')?.click();
    expect(person(model, 'u1')?.crews?.inside).toBe(true);
    crew()?.querySelector<HTMLButtonElement>('[data-key="unit.crew.remove.0"]')?.click();
    expect(person(model, 'u1')).not.toHaveProperty('crews');
    stage.dispose();
  });
});
