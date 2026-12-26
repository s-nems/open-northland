// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { takenKit, withKit } from '../../../../src/stages/objects/owned/placing-kit.js';
import {
  ARMED_AT,
  armedStage,
  BARE_AT,
  chooseChip,
  choosePerson,
  chooseTile,
  click,
  POINTER_TOOL,
  pickIn,
  SWORD,
  toolTile,
  useObjectsStageDom,
  WOMAN_AT,
} from '../../../support/objects-stage.js';

const MAIL = { armor: 'armor_chain' } as const;

describe('the kit „Postaw” places people with', () => {
  it('leaves a soldier the weapon of his class beside the goods, and a civilian only the goods', () => {
    const archer = {
      kind: 'person',
      seat: 0,
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    } as const;
    expect(withKit(archer, { equipment: MAIL })).toEqual({
      ...archer,
      equipment: { weapon: 'bow_long', ...MAIL },
    });
    // A kit taken off a swordsman never hands his sword to another class.
    const taken = takenKit({
      id: 'u1',
      kind: 'person',
      hx: 1,
      hy: 1,
      seat: 0,
      profession: 'soldier',
      equipment: { weapon: 'sword_long', ...MAIL },
      behavior: ['uncontrollable', 'idle'],
    });
    expect(taken).toMatchObject({ equipment: MAIL, behavior: ['uncontrollable'] });
    expect(withKit(archer, { equipment: taken.equipment })).toMatchObject({
      equipment: { weapon: 'bow_long', ...MAIL },
    });
    const carrier = { kind: 'person', seat: 0, profession: 'carrier' } as const;
    expect(withKit(carrier, {})).toEqual(carrier);
  });

  it('gives a monster the body and the orders, never goods', () => {
    const monster = { kind: 'monster', seat: 0, species: 'werewolf' } as const;
    expect(withKit(monster, { equipment: MAIL, hitpoints: 9000, behavior: ['uncontrollable'] })).toEqual({
      ...monster,
      hitpoints: 9000,
      behavior: ['uncontrollable'],
    });
    expect(
      takenKit({ id: 'u2', kind: 'monster', hx: 2, hy: 2, seat: 0, species: 'werewolf', scalePct: 150 }),
    ).toMatchObject({ equipment: undefined, scalePct: 150 });
  });
});

useObjectsStageDom();

describe('the kit of „Postaw” in the stage', () => {
  it('places people with the goods chosen for their kind, takes them with Alt + click and equips a selection at once', async () => {
    const { stage, model, history, canvas, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const armour = (at: { col: number; row: number }) =>
      model.main.script.units.find(
        (unit) => unit.hx === at.col && unit.hy === at.row && unit.kind === 'person',
      );
    const PRESS = { alt: false, clientX: 0, clientY: 0 };
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    for (const at of ARMED_AT) pick.picked(at, 1, PRESS);
    // A soldier holds his class's weapon beside the goods chosen.
    expect(ARMED_AT.map((at) => armour(at))).toEqual(
      ARMED_AT.map(() =>
        expect.objectContaining({
          profession: 'soldier',
          equipment: { weapon: SWORD, armor: 'armor_chain' },
        }),
      ),
    );
    // A kind that holds nothing shows no goods to choose and places nobody armed.
    chooseTile(stage.element, 'Kobieta');
    expect(kit()?.querySelector('[data-key^="unit.equipment"]')).toBeNull();
    pick.picked(WOMAN_AT, 1, PRESS);
    expect(armour(WOMAN_AT)).not.toHaveProperty('equipment');
    // Back on the soldier's tile his weapon and goods stand; emptied, Alt + click on an armed one takes
    // them again.
    chooseTile(stage.element, 'Żołnierz');
    pickIn(kit(), 'unit.equipment.armor', 'brak');
    pick.picked(BARE_AT, 1, PRESS);
    expect(armour(BARE_AT)).toMatchObject({ equipment: { weapon: SWORD } });
    const [first] = ARMED_AT;
    if (first === undefined) throw new Error('no node');
    pick.picked(first, 1, { ...PRESS, alt: true });
    expect(kit()?.querySelector('[data-key="unit.equipment.armor"]')?.textContent).toContain('Kolczuga');

    toolTile(stage.element, POINTER_TOOL)?.click();
    const block = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__selected .editor-objects__properties',
        ),
      ].find((view) => !view.hidden) ?? null;
    const soldiers = [...ARMED_AT, BARE_AT];
    for (const [at, node] of soldiers.entries()) click(canvas, node.col, node.row, at > 0);
    click(canvas, WOMAN_AT.col, WOMAN_AT.row, true);
    // The woman holds no armour, so the block names the slot she lacks.
    expect(block()?.querySelector('[data-key="unit.equipment.armor"]')).toBeNull();
    expect(block()?.textContent).toContain('Zbroja: nie każdy z zaznaczonych może to nosić.');
    click(canvas, WOMAN_AT.col, WOMAN_AT.row, true);
    expect(block()?.querySelector('[data-key="unit.equipment.armor"]')?.textContent).toContain('różne');
    pickIn(block(), 'unit.equipment.armor', 'Kolczuga');
    expect(soldiers.map((at) => armour(at))).toEqual(
      soldiers.map(() => expect.objectContaining({ equipment: { weapon: SWORD, armor: 'armor_chain' } })),
    );
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.equipment', params: { count: 3 } });
    history.undo();
    expect(armour(BARE_AT)).toMatchObject({ equipment: { weapon: SWORD } });
    stage.dispose();
  });

  it('places a boss with his own hit points, size and orders, and sets them on a selection in one step', async () => {
    const { stage, model, history, canvas, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const personAt = (at: { col: number; row: number }) =>
      model.main.script.units.find(
        (unit): unit is Extract<typeof unit, { kind: 'person' }> =>
          unit.hx === at.col && unit.hy === at.row && unit.kind === 'person',
      );
    const type = (root: HTMLElement | null, key: string, value: string): void => {
      const field = root?.querySelector<HTMLInputElement>(`input[data-key="${key}"]`);
      if (field === null || field === undefined) throw new Error(`no field ${key}`);
      field.value = value;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    };
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    // Empty, each field names the people's own.
    expect(kit()?.querySelector<HTMLInputElement>('input[data-key="unit.hitpoints"]')?.placeholder).toBe(
      '5000',
    );
    type(kit(), 'unit.hitpoints', '9999');
    type(kit(), 'unit.scale', '200');
    kit()?.querySelector<HTMLButtonElement>('[data-key="unit.behaviour.ignoresOrders"]')?.click();
    // „Postaw” offers that one behaviour; the others are a placed person's.
    expect(kit()?.querySelectorAll('[data-key^="unit.behaviour."]')).toHaveLength(1);
    const [first, second] = ARMED_AT;
    if (first === undefined || second === undefined) throw new Error('no node');
    pick.picked(first, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(personAt(first)).toMatchObject({
      hitpoints: 9999,
      scalePct: 200,
      behavior: ['uncontrollable'],
    });
    // Past its bounds a field refuses and keeps what it held.
    type(kit(), 'unit.scale', '300');
    expect(kit()?.textContent).toContain('Od 50 do 200 procent.');
    pick.picked(second, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(personAt(second)).toMatchObject({ scalePct: 200 });

    toolTile(stage.element, POINTER_TOOL)?.click();
    click(canvas, first.col, first.row);
    click(canvas, second.col, second.row, true);
    const block = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__selected .editor-objects__properties',
        ),
      ].find((view) => !view.hidden) ?? null;
    type(block(), 'unit.hitpoints', '300');
    expect([personAt(first)?.hitpoints, personAt(second)?.hitpoints]).toEqual([300, 300]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.hitpoints', params: { count: 2 } });
    history.undo();
    expect([personAt(first)?.hitpoints, personAt(second)?.hitpoints]).toEqual([9999, 9999]);
    // Emptied, the field gives them their people's again.
    type(block(), 'unit.scale', '');
    expect([personAt(first), personAt(second)].map((person) => person?.scalePct)).toEqual([
      undefined,
      undefined,
    ]);
    // A behaviour's switch gives its trait to both and keeps the traits they have.
    block()?.querySelector<HTMLButtonElement>('[data-key="unit.behaviour.ghost"]')?.click();
    expect([personAt(first), personAt(second)].map((person) => person?.behavior)).toEqual([
      ['uncontrollable', 'ghost'],
      ['uncontrollable', 'ghost'],
    ]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.behaviour', params: { count: 2 } });
    stage.dispose();
  });

  it('drops the goods a pick of another weapon may not hold, and says so', async () => {
    const { stage, model, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    pickIn(kit(), 'unit.weapon', 'Krótki miecz');
    expect(kit()?.textContent).toContain('Zdjęto wyposażenie, którego nowy zawód nie nosi.');
    // The long sword's armour went with the pick.
    pickIn(kit(), 'unit.weapon', 'Długi miecz');
    pick.picked({ col: 5, row: 5 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ equipment: { weapon: SWORD } });
    expect(model.main.script.units.at(-1)).not.toHaveProperty('equipment.armor');
    // A search hit and „Ostatnie” pick another person of the tile as its list does.
    const dropped = 'Zdjęto wyposażenie, którego nowy zawód nie nosi.';
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    search.value = 'krótki miecz';
    search.dispatchEvent(new Event('input'));
    chooseTile(stage.element, 'Żołnierz: Krótki miecz');
    expect(kit()?.textContent).toContain(dropped);
    pick.picked({ col: 7, row: 7 }, 1, { alt: false, clientX: 0, clientY: 0 });
    expect(model.main.script.units.at(-1)).toMatchObject({ equipment: { weapon: 'sword_short' } });
    expect(model.main.script.units.at(-1)).not.toHaveProperty('equipment.armor');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    const recent = (label: string) =>
      [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__recent-kind')]
        .find((kind) => kind.getAttribute('aria-label') === label)
        ?.click();
    recent('Żołnierz: Długi miecz');
    pickIn(kit(), 'unit.equipment.armor', 'Kolczuga');
    recent('Żołnierz: Krótki miecz');
    expect(kit()?.textContent).toContain(dropped);
    stage.dispose();
  });
});
