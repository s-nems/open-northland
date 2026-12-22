// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  createNoticeColumn,
  type NoticeCardView,
  type NoticeMemberView,
  type NoticeStackView,
} from '../../../../src/hud/dom/notices/column.js';
import type { NoticeThumb } from '../../../../src/hud/tool-panel/messages/cards.js';
import type { MessagePriorityLevel } from '../../../../src/hud/tool-panel/messages/types.js';

const ROUTINE: MessagePriorityLevel = 0;
const SCROLL: NoticeThumb = { kind: 'glyph', glyph: 'scroll', dim: false, seat: null };
const STACK_KEY = 'hungry';

const card = (id: number, canGo: boolean): NoticeCardView => ({
  id,
  level: ROUTINE,
  short: `note ${id}`,
  full: `the whole note ${id}`,
  thumb: SCROLL,
  canGo,
  fresh: false,
});
const member = (id: number): NoticeMemberView => ({
  id,
  level: ROUTINE,
  label: `settler ${id}`,
  detail: '',
  age: '',
  full: `settler ${id} is hungry`,
  thumb: SCROLL,
  canGo: true,
});
/** A two-note stack and a lone note with no place to go, whose card press pins its bubble. */
const stacksFor = (open: string | null): NoticeStackView[] => [
  {
    key: STACK_KEY,
    lead: card(1, true),
    count: 2,
    breakdown: '2 hungry',
    members: open === STACK_KEY ? [member(1), member(2)] : null,
  },
  { key: 'found', lead: card(3, false), count: 1, breakdown: '', members: null },
];

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A column on the page over stubbed painters; `open` follows the stack the column asks to list. */
function mountColumn(paintBuilding: (image: HTMLImageElement, look: number) => boolean = () => false) {
  const plane = document.createElement('div');
  document.body.append(plane);
  const asked: { open: string | null } = { open: null };
  const column = createNoticeColumn({
    plane,
    bottomInset: 0,
    paintBuilding,
    paintGlyph: () => false,
    onLevel: () => {},
    onGo: () => {},
    onDismiss: () => {},
    onDismissGroup: () => {},
    onDismissAll: () => {},
    onOpen: (key) => {
      asked.open = key;
    },
  });
  const find = (selector: string): Element => {
    const found = plane.querySelector(selector);
    if (found === null) throw new Error(`${selector} missing`);
    return found;
  };
  return { plane, column, asked, find };
}

/** One lone note's card. */
const lone = (lead: NoticeCardView): NoticeStackView[] => [
  { key: 'lone', lead, count: 1, breakdown: '', members: null },
];

it('a press off the column closes the open stack and the pinned bubble, and keeps the notes', () => {
  const { plane, column, asked, find } = mountColumn();
  const map = document.createElement('canvas');
  document.body.append(map);
  const render = (): void => column.render(stacksFor(asked.open), [2, 0, 0], ROUTINE, asked.open);
  const press = (target: Element): void => {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    render();
  };
  const rowsListed = (): boolean => plane.querySelector('.on-members') !== null;
  const bubble = find('.on-notices__full');
  render();

  press(find('.on-notice__toggle'));
  expect(rowsListed()).toBe(true);
  press(find('.on-member'));
  expect(rowsListed()).toBe(true);
  press(map);
  expect(rowsListed()).toBe(false);

  press(find('[data-key="found"] .on-notice__card'));
  expect(bubble.hasAttribute('hidden')).toBe(false);
  press(map);
  expect(bubble.hasAttribute('hidden')).toBe(true);
  expect(plane.querySelectorAll('.on-notice')).toHaveLength(2);
  column.dispose();
});

it('a card shows the picture its note has now, though the note is the same', () => {
  const { column, find } = mountColumn((image, look) => {
    image.dataset.look = String(look);
    return true;
  });
  const showing = (look: number): void =>
    column.render(lone({ ...card(1, true), thumb: { kind: 'building', look } }), [1, 0, 0], ROUTINE, null);
  const pictured = (): string | null => find('.on-notice__preview').getAttribute('data-look');
  showing(4);
  expect(pictured()).toBe('4');
  showing(5);
  expect(pictured()).toBe('5');
  column.dispose();
});

it('an open bubble follows its note as the note is revised', () => {
  const { column, find } = mountColumn();
  const render = (full: string): void =>
    column.render(lone({ ...card(1, false), full }), [1, 0, 0], ROUTINE, null);
  render('one hit');
  find('.on-notice__card').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const bubble = find('.on-notices__full');
  expect(bubble.textContent).toBe('one hit');
  render('two hits');
  expect(bubble.textContent).toBe('two hits');
  column.dispose();
});
