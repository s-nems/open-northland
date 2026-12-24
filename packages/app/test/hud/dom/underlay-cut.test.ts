// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientRect } from '../../../src/hud/dom/portrait-hole.js';
import { createSelectionPanel } from '../../../src/hud/dom/selection-panel.js';
import { createTradeWindow } from '../../../src/hud/dom/trade-window/window.js';
import { createUnderlayCut } from '../../../src/hud/dom/underlay-cut.js';
import { ownRoute } from '../../support/trade-route.js';

/** A hole the renderer paints under is cut out of the HUD regions below its owner too, so none of them
 *  shows in it. jsdom has no layout, so each region's box is stubbed. */

const HOLE: ClientRect = { left: 100, top: 100, width: 50, height: 40 };
const BOOK_Z = '250';
const ABOVE_BOOK_Z = '300';

const boxes = new Map<Element, DOMRect>();

function region(plane: HTMLElement, box: DOMRect, zIndex?: string): HTMLElement {
  const element = document.createElement('section');
  if (zIndex !== undefined) element.style.zIndex = zIndex;
  boxes.set(element, box);
  plane.append(element);
  return element;
}

/** Lays `element` out as a portrait frame over {@link HOLE}. */
function framed<E extends Element>(element: E): E {
  boxes.set(element, DOMRect.fromRect({ x: HOLE.left, y: HOLE.top }));
  Object.defineProperty(element, 'clientWidth', { value: HOLE.width });
  Object.defineProperty(element, 'clientHeight', { value: HOLE.height });
  return element;
}

const OVER_HOLE = DOMRect.fromRect({ x: 80, y: 80, width: 200, height: 200 });
const AWAY = DOMRect.fromRect({ x: 600, y: 600, width: 100, height: 100 });

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return boxes.get(this) ?? DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  boxes.clear();
  document.body.replaceChildren();
});

describe('underlay cut', () => {
  function scene(): { plane: HTMLElement; book: HTMLElement } {
    const plane = document.createElement('div');
    document.body.append(plane);
    const book = region(plane, DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 800 }), BOOK_Z);
    return { plane, book };
  }

  it('masks a region under the book over the hole, and leaves the rest alone', () => {
    const { plane, book } = scene();
    const under = region(plane, OVER_HOLE);
    const away = region(plane, AWAY);
    const above = region(plane, OVER_HOLE, ABOVE_BOOK_Z);
    const cut = createUnderlayCut(book);
    cut.cut([HOLE]);
    expect(under.style.getPropertyValue('mask-image')).not.toBe('');
    expect(under.style.getPropertyValue('mask-position')).toContain('20px 20px');
    expect(away.style.getPropertyValue('mask-image')).toBe('');
    expect(above.style.getPropertyValue('mask-image')).toBe('');
    cut.cut([]);
    expect(under.style.getPropertyValue('mask-image')).toBe('');
    expect(under.style.getPropertyValue('mask-composite')).toBe('');
  });

  it('keeps the holes of every owner over a region until each closes its own', () => {
    const { plane, book } = scene();
    const under = region(plane, OVER_HOLE);
    const panel = region(plane, OVER_HOLE);
    const bookCut = createUnderlayCut(book);
    const panelCut = createUnderlayCut(panel);
    bookCut.cut([HOLE]);
    panelCut.cut([{ ...HOLE, left: 180 }]);
    const position = (): string => under.style.getPropertyValue('mask-position');
    expect(position()).toContain('20px 20px');
    expect(position()).toContain('100px 20px');
    bookCut.dispose();
    expect(position()).not.toContain('20px 20px');
    expect(position()).toContain('100px 20px');
    panelCut.cut([]);
    expect(position()).toBe('');
  });
});

describe('selection panel portrait', () => {
  it('cuts its hole out of the region under the panel while it shows', () => {
    const plane = document.createElement('div');
    document.body.append(plane);
    const tracker = region(plane, OVER_HOLE);
    const none = (): void => {};
    const panel = createSelectionPanel(
      plane,
      { onBrowse: none, onOrders: none, onKickerDoubleClick: none, onRename: none, onClose: none },
      { show: none, hide: none },
    );
    const frame = framed(document.createElement('div'));
    panel.body.append(frame);
    panel.setHole(frame);
    const masked = (): boolean => tracker.style.getPropertyValue('mask-image') !== '';

    panel.show();
    panel.holeClientRect();
    expect(masked()).toBe(true);
    panel.hide();
    expect(masked()).toBe(false);
    panel.show();
    panel.holeClientRect();
    expect(masked()).toBe(true);
    panel.dispose();
    expect(masked()).toBe(false);
  });
});

describe('trade window portraits', () => {
  it('cuts the houses out of the region under the window while it is open', () => {
    const plane = document.createElement('div');
    document.body.append(plane);
    const tracker = region(plane, OVER_HOLE);
    const none = (): void => {};
    const trade = createTradeWindow({
      plane,
      icons: none,
      tooltip: { show: none, hide: none },
      hoverCard: { show: none, hide: none, showing: () => null, dispose: none },
      buildingHover: () => null,
      actions: { show: none, centre: none, setTradeMarks: none, setTradeImportLimits: none },
    });
    for (const portrait of plane.querySelectorAll('.on-trade-house__portrait')) framed(portrait);
    const masked = (): boolean => tracker.style.getPropertyValue('mask-image') !== '';

    trade.open({ entityId: 5, name: 'Ada', trade: ownRoute() });
    trade.portraits();
    expect(masked()).toBe(true);
    trade.dismiss();
    expect(masked()).toBe(false);
    trade.open({ entityId: 5, name: 'Ada', trade: ownRoute() });
    trade.portraits();
    trade.close();
    expect(masked()).toBe(false);
    trade.dispose();
  });
});
