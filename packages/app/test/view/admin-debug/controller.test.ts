// @vitest-environment jsdom

import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { messages } from '@open-northland/i18n';
import type { Command } from '@open-northland/sim';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { HOLD_REPEAT_DELAY_MS, HOLD_REPEAT_INTERVAL_MS } from '../../../src/view/admin-debug/hold-repeat.js';
import { mountAdminDebug } from '../../../src/view/admin-debug/index.js';

const copy = messages().admin;
const goods = messages().goods;
const TILE = { col: 12, row: 34 };
const PICKED = 42;
const SEAT_TRIBE = 3;
const LONG_BOW_GOOD = 38;
const SWORD_GOOD = 41;
const CHAIN = { armorClass: 3, good: 35, id: 'armor_chain' };
const LEARNED: readonly (readonly [number, number])[] = [[7, 500]];
const HALL = { typeId: 1, label: 'Hala' };

afterEach(() => {
  document.body.replaceChildren();
});

function mount() {
  const canvas = document.createElement('canvas');
  const plane = document.createElement('div');
  document.body.append(canvas, plane);
  const sent: Command[] = [];
  const enterStanding = vi.fn(() => true);
  const cancelPlacement = vi.fn();
  const handle = mountAdminDebug({
    canvas,
    plane,
    enqueue: (command) => sent.push(command),
    clientToTile: () => TILE,
    pickEntity: () => PICKED,
    claimPointer: () => false,
    seatTribeOf: () => SEAT_TRIBE,
    enterStanding,
    cancelPlacement,
    buildings: [HALL],
    goods: [
      { good: SWORD_GOOD, id: 'sword_short' },
      { good: LONG_BOW_GOOD, id: 'bow_long' },
    ],
    armors: [CHAIN],
    learnedExperience: LEARNED,
    geometryEnabled: () => false,
    setGeometryEnabled: () => undefined,
    zoomOutUnlocked: () => false,
    setZoomOutUnlocked: () => undefined,
  });
  plane.append(handle.toggle);
  // Its window listeners outlive the DOM a test clears: an armed tool would keep eating Escape.
  onTestFinished(() => handle.dispose());
  const tile = (label: string): HTMLButtonElement => {
    const found = [...plane.querySelectorAll<HTMLButtonElement>('.on-admin__tile')].find((b) =>
      b.textContent?.startsWith(label),
    );
    if (found === undefined) throw new Error(`missing tile ${label}`);
    return found;
  };
  const press = (target: EventTarget, button = 0): MouseEvent => {
    const down = new MouseEvent('mousedown', { button, bubbles: true, cancelable: true });
    target.dispatchEvent(down);
    target.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
    return down;
  };
  const footer = (): string => plane.querySelector('.on-admin__status-text b')?.textContent ?? '';
  const option = (knob: string, label: string): HTMLButtonElement => {
    const strip = plane.querySelector(`.on-admin__choices[aria-label="${knob}"]`);
    const found = [...(strip?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (b) => b.getAttribute('aria-label') === label,
    );
    if (found === undefined) throw new Error(`missing ${knob} option ${label}`);
    return found;
  };
  return { canvas, plane, sent, enterStanding, cancelPlacement, handle, tile, press, footer, option };
}

describe('debug tools controller', () => {
  it('drops the armed unit where the map is clicked, and a second press on its tile puts it away', () => {
    const { handle, tile, press, canvas, sent } = mount();
    handle.toggle.click();
    tile(copy.soldier).click();
    expect(canvas.style.cursor).not.toBe('');
    press(canvas);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'spawnSettler', x: TILE.col, y: TILE.row, tribe: SEAT_TRIBE });

    tile(copy.soldier).click();
    press(canvas);
    expect(sent).toHaveLength(1);
    expect(canvas.style.cursor).toBe('');
  });

  it('puts the tool away on a right click, on Esc and when the panel closes', () => {
    const { handle, tile, press, canvas, footer } = mount();
    handle.toggle.click();
    tile(copy.soldier).click();
    const right = press(canvas, 2);
    expect(right.defaultPrevented).toBe(true);
    expect(footer()).toBe(copy.idle);

    tile(copy.soldier).click();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    expect(footer()).toBe(copy.idle);

    tile(copy.soldier).click();
    handle.toggle.click();
    expect(footer()).toBe(copy.idle);
  });

  it('arms a soldier with the picked weapon and armor, both in its equipment', () => {
    const { handle, tile, press, canvas, sent, option } = mount();
    handle.toggle.click();
    tile(copy.soldier).click();
    press(canvas);
    expect(sent[0]).toMatchObject({ jobType: JOB_SOLDIER, equipment: { weapon: { goodType: SWORD_GOOD } } });
    expect(sent[0]).not.toHaveProperty('armorClass');

    option(copy.weapon, goods.bow_long).click();
    option(copy.armor, goods.armor_chain).click();
    press(canvas);
    expect(sent[1]).toMatchObject({
      jobType: JOB_SOLDIER,
      armorClass: CHAIN.armorClass,
      equipment: { weapon: { goodType: LONG_BOW_GOOD }, armor: { goodType: CHAIN.good } },
    });
  });

  it('drops a held HUD placement whenever a map tool is armed, never as one is put away', () => {
    const { handle, tile, cancelPlacement } = mount();
    handle.toggle.click();
    tile(copy.soldier).click();
    tile(copy.people.man).click();
    tile(copy.people.man).click();
    expect(cancelPlacement).toHaveBeenCalledTimes(2);
  });

  it('keeps erasing under a held press, and acts once on a plain click', () => {
    vi.useFakeTimers();
    const { handle, tile, canvas, sent } = mount();
    handle.toggle.click();
    tile(copy.actions.erase).click();
    canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    expect(sent).toEqual([{ kind: 'debugErase', target: PICKED }]);
    vi.advanceTimersByTime(HOLD_REPEAT_DELAY_MS + HOLD_REPEAT_INTERVAL_MS);
    expect(sent).toHaveLength(3);
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    vi.advanceTimersByTime(HOLD_REPEAT_INTERVAL_MS);
    expect(sent).toHaveLength(3);
    vi.useRealTimers();
  });
});
