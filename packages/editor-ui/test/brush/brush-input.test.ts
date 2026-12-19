// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBrushInput } from '../../src/brush/brush-input.js';
import { stampsAlong, type Vertex } from '../../src/brush/path.js';

interface Options {
  readonly grabs?: boolean;
  readonly paints?: boolean;
  readonly repeatMs?: number;
  /** How many columns the map has slid under the screen. */
  readonly slide?: { by: number };
  readonly spacing?: number;
  readonly reachesPointer?: boolean;
  /** Whether the tool has an opposite, which the right button paints. */
  readonly opposite?: boolean;
  /** Whether a click of the right button does something of its own, in place of a stroke. */
  readonly rightClicks?: boolean;
}

/** One client px a vertex, so a pointer's client point is the vertex it stands on. */
function brush(options: Options = {}) {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.setPointerCapture = () => {};
  const told: string[] = [];
  const input = createBrushInput({
    canvas,
    vertexAt: (x, y) => (x < 0 ? null : { column: x + (options.slide?.by ?? 0), row: y }),
    spaceGrabs: () => options.grabs === true,
    paints: (button) => options.paints !== false && (button === 'main' || options.opposite === true),
    pick: (at: Vertex) => void told.push(`pick ${at.column},${at.row}`),
    begin(button) {
      told.push(button === 'main' ? 'begin' : 'begin opposite');
      return {
        stroke: { stamp: () => {}, end: () => told.push('end'), cancel: () => told.push('cancel') },
        stamp: (at) => told.push(`stamp ${at.column},${at.row}`),
        along: (from, to) => stampsAlong(from, to, options.spacing ?? 1),
        reachesPointer: options.reachesPointer !== false,
        repeatMs: options.repeatMs ?? null,
      };
    },
    stroking: (state) => told.push(state),
    clickOf: (button) =>
      button === 'opposite' && options.rightClicks === true
        ? (client) => void told.push(`click ${client.x},${client.y}`)
        : null,
  });
  /** A pointer event with the left button held, unless `init` says which buttons are. */
  const pointer = (type: string, column: number, row: number, init: MouseEventInit = {}) =>
    canvas.dispatchEvent(
      new MouseEvent(type, { clientX: column, clientY: row, bubbles: true, buttons: 1, ...init }),
    );
  return { input, canvas, told, pointer };
}

afterEach(() => document.body.replaceChildren());

describe('the brush on the map', () => {
  it('paints one stroke from the press to the release, a stamp at each vertex of the way', () => {
    const { told, pointer } = brush();
    pointer('pointerdown', 2, 3);
    pointer('pointermove', 4, 3);
    pointer('pointerup', 4, 3);
    expect(told).toEqual(['begin', 'began', 'stamp 2,3', 'stamp 3,3', 'stamp 4,3', 'end', 'ended']);
  });

  it('keeps a wide brush to its spacing and still reaches the vertex the pointer came up on', () => {
    const { told, pointer } = brush({ spacing: 3 });
    pointer('pointerdown', 0, 0);
    pointer('pointermove', 7, 0);
    pointer('pointerup', 7, 0);
    expect(told.filter((line) => line.startsWith('stamp'))).toEqual([
      'stamp 0,0',
      'stamp 3,0',
      'stamp 6,0',
      'stamp 7,0',
    ]);
  });

  it('adds no stamp on the release for a tool whose stamps add up', () => {
    const { told, pointer } = brush({ spacing: 3, reachesPointer: false });
    pointer('pointerdown', 0, 0);
    pointer('pointermove', 7, 0);
    pointer('pointerup', 7, 0);
    expect(told.filter((line) => line.startsWith('stamp'))).toEqual(['stamp 0,0', 'stamp 3,0', 'stamp 6,0']);
  });

  it('leaves the other buttons, a Space grab and a press off the map to the camera', () => {
    const grabbed = brush({ grabs: true });
    grabbed.pointer('pointerdown', 2, 3);
    const middle = brush();
    middle.pointer('pointerdown', 2, 3, { button: 1, buttons: 4 });
    middle.pointer('pointerdown', -1, 3);
    const closed = brush({ paints: false });
    closed.pointer('pointerdown', 2, 3);
    expect([grabbed.told, middle.told, closed.told]).toEqual([[], [], []]);
  });

  it('picks with Alt and never paints with it', () => {
    const { told, pointer } = brush();
    pointer('pointerdown', 2, 3, { altKey: true });
    pointer('pointerup', 2, 3, { altKey: true });
    expect(told).toEqual(['pick 2,3']);
  });

  it('ends the stroke when the left button came up unheard: a move without it, a lost capture, a window left', () => {
    // The middle button went down and the left came up: a move, never a `pointerup`.
    const chorded = brush();
    chorded.pointer('pointerdown', 2, 3);
    chorded.pointer('pointermove', 3, 3, { buttons: 5 });
    chorded.pointer('pointermove', 4, 3, { buttons: 4 });
    chorded.pointer('pointermove', 6, 3, { buttons: 4 });
    expect(chorded.told).toEqual(['begin', 'began', 'stamp 2,3', 'end', 'ended']);

    const captured = brush();
    captured.pointer('pointerdown', 2, 3);
    captured.pointer('lostpointercapture', 2, 3, { buttons: 0 });
    captured.pointer('pointermove', 5, 3);
    expect(captured.told).toEqual(['begin', 'began', 'stamp 2,3', 'end', 'ended']);

    const left = brush();
    left.pointer('pointerdown', 2, 3);
    window.dispatchEvent(new Event('blur'));
    left.pointer('pointermove', 5, 3, { buttons: 0 });
    expect(left.told).toEqual(['begin', 'began', 'stamp 2,3', 'end', 'ended']);
  });

  it('waits through a capture the camera took while the left button stays down, and takes it back', () => {
    const { told, pointer, canvas } = brush();
    const capture = vi.spyOn(canvas, 'setPointerCapture');
    pointer('pointerdown', 2, 3);
    pointer('lostpointercapture', 2, 3, { buttons: 5 });
    pointer('pointermove', 6, 3, { buttons: 5 });
    pointer('pointermove', 8, 4);
    pointer('pointermove', 9, 4);
    pointer('pointerup', 9, 4);
    expect(told).toEqual(['begin', 'began', 'stamp 2,3', 'stamp 8,4', 'stamp 9,4', 'end', 'ended']);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it('ends a stroke whose capture was lost on a release over the panel, with no stamp there', () => {
    const { told, pointer } = brush();
    pointer('pointerdown', 2, 3);
    pointer('lostpointercapture', 2, 3, { buttons: 1 });
    const panel = document.body.appendChild(document.createElement('aside'));
    panel.dispatchEvent(new MouseEvent('pointerup', { clientX: 9, clientY: 3, bubbles: true, buttons: 0 }));
    expect(told).toEqual(['begin', 'began', 'stamp 2,3', 'end', 'ended']);
  });

  it('cancels a stroke in progress on Esc and on the right button, and leaves Esc alone otherwise', () => {
    const escaped = brush();
    escaped.pointer('pointerdown', 2, 3);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    escaped.pointer('pointermove', 5, 3);
    expect(escaped.told).toEqual(['begin', 'began', 'stamp 2,3', 'cancel', 'cancelled']);

    const right = brush();
    right.pointer('pointerdown', 2, 3);
    right.pointer('pointermove', 3, 3, { buttons: 3 });
    expect(right.told).toEqual(['begin', 'began', 'stamp 2,3', 'cancel', 'cancelled']);

    const idle = brush();
    const escapeKey = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escapeKey);
    expect(escapeKey.defaultPrevented).toBe(false);
    expect(idle.told).toEqual([]);
  });

  it('paints the opposite with the right button where the tool has one, and nothing where it has none', () => {
    const opposite = brush({ opposite: true });
    opposite.pointer('pointerdown', 2, 3, { button: 2, buttons: 2 });
    opposite.pointer('pointermove', 3, 3, { buttons: 2 });
    opposite.pointer('pointerup', 3, 3, { button: 2, buttons: 0 });
    expect(opposite.told).toEqual(['begin opposite', 'began', 'stamp 2,3', 'stamp 3,3', 'end', 'ended']);
    // The left button joining a stroke of the right takes it back, as the right does the left's.
    opposite.pointer('pointerdown', 2, 3, { button: 2, buttons: 2 });
    opposite.pointer('pointermove', 3, 3, { buttons: 3 });
    expect(opposite.told.slice(-2)).toEqual(['cancel', 'cancelled']);

    const none = brush();
    none.pointer('pointerdown', 2, 3, { button: 2, buttons: 2 });
    none.pointer('pointerup', 2, 3, { button: 2, buttons: 0 });
    expect(none.told).toEqual([]);
  });

  it('answers a click of a button with a click of its own, and strokes from its press once it drags', () => {
    const { told, pointer } = brush({ opposite: true, rightClicks: true });
    // Within the click's few px the press strokes nothing, and the click is where it was pressed.
    pointer('pointerdown', 2, 3, { button: 2, buttons: 2 });
    pointer('pointermove', 4, 3, { buttons: 2 });
    pointer('pointerup', 4, 3, { button: 2, buttons: 0 });
    expect(told).toEqual(['click 2,3']);
    told.length = 0;
    pointer('pointerdown', 2, 3, { button: 2, buttons: 2 });
    pointer('pointermove', 12, 3, { buttons: 2 });
    pointer('pointerup', 12, 3, { button: 2, buttons: 0 });
    expect(told.slice(0, 3)).toEqual(['begin opposite', 'began', 'stamp 2,3']);
    expect(told.slice(-3)).toEqual(['stamp 12,3', 'end', 'ended']);
    expect(told.some((line) => line.startsWith('click'))).toBe(false);
  });

  it('stamps nothing while another button grabs the view, and goes on where the pointer then stands', () => {
    vi.useFakeTimers();
    const { told, pointer } = brush({ repeatMs: 100 });
    pointer('pointerdown', 2, 3);
    pointer('pointermove', 5, 3, { buttons: 5 });
    pointer('pointermove', 9, 3, { buttons: 5 });
    vi.advanceTimersByTime(350);
    pointer('pointermove', 9, 4);
    pointer('pointerup', 9, 4);
    expect(told).toEqual(['begin', 'began', 'stamp 2,3', 'stamp 9,4', 'end', 'ended']);
    vi.useRealTimers();
  });

  it('does not repeat while the map slides under a still pointer', () => {
    vi.useFakeTimers();
    const slide = { by: 0 };
    const { told, pointer } = brush({ repeatMs: 100, reachesPointer: false, slide });
    pointer('pointerdown', 2, 3);
    slide.by = 1;
    vi.advanceTimersByTime(100);
    slide.by = 2;
    vi.advanceTimersByTime(100);
    // The view came to rest: the vertex now under the pointer takes the repeat.
    vi.advanceTimersByTime(200);
    pointer('pointerup', 2, 3);
    expect(told.filter((line) => line.startsWith('stamp'))).toEqual(['stamp 2,3', 'stamp 4,3', 'stamp 4,3']);
    vi.useRealTimers();
  });

  it('repeats an adding tool under a held pointer at its rate, and not while the drag stamps', () => {
    vi.useFakeTimers();
    const { told, pointer } = brush({ repeatMs: 100, reachesPointer: false });
    pointer('pointerdown', 2, 3);
    vi.advanceTimersByTime(250);
    pointer('pointermove', 3, 3);
    vi.advanceTimersByTime(60);
    pointer('pointerup', 3, 3);
    vi.advanceTimersByTime(300);
    // The press, two repeats in place, the drag's own stamp, and none within 100 ms of it.
    expect(told).toEqual([
      'begin',
      'began',
      'stamp 2,3',
      'stamp 2,3',
      'stamp 2,3',
      'stamp 3,3',
      'end',
      'ended',
    ]);
    vi.useRealTimers();
  });

  it('ends a held stroke when the stage is left', () => {
    const { input, told, pointer } = brush();
    pointer('pointerdown', 2, 3);
    input.end();
    pointer('pointermove', 5, 3);
    expect(told).toEqual(['begin', 'began', 'stamp 2,3', 'end', 'ended']);
  });
});
