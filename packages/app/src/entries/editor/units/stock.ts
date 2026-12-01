import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { createStepper, type StepperRange } from '../controls/stepper.js';
import { KEY_ATTRIBUTE } from '../shell/control-key.js';
import { countedLabel } from '../stages/players/context.js';
import { type ListChoice, listAdder, listHead, listRow } from './list.js';

/** The goods a stock holds of one kind where the content names no slots for its building, and the step
 *  of every stock's stepper. Editor design values. */
const STOCK: StepperRange = { max: 999, step: 5 };

/** A building's stock as a list shows and edits it. */
export interface StockListSpec {
  readonly words: EditorMessages;
  readonly title: string;
  /** The keys of the list's controls: `key.<good>` for a good's row and `key.add` for „Dodaj towar…”. */
  readonly key: string;
  readonly stock: readonly { readonly good: string; readonly amount: number }[];
  readonly enabled: boolean;
  /** Every good, by name. */
  readonly goods: readonly ListChoice[];
  /** What the building stores, each good with what its slot holds; undefined where the content lacks the
   *  building, which then takes any good up to the editor's bound. */
  readonly slots: ReadonlyMap<string, number> | undefined;
  readonly goodName: (slug: string) => string;
  readonly goodIcons: GoodIconPainter;
  /** What the last edit said beside the control of key `at`. */
  readonly told: (at: string) => string;
  /** Ask for `count` of `good`, `said` beside the control of key `at` once it is taken; 0 takes the good
   *  out. The words of why the map refused it, or null. */
  readonly set: (good: string, count: number, at: string, said: string) => string | null;
  /** What the game does with a good that has no slot here, or more of it than `max`, where the holder is
   *  no building; a building's words without it. */
  readonly misfitText?: (
    fit: { readonly kind: 'noSlot' } | { readonly kind: 'over'; readonly max: number },
  ) => string;
}

/** How a stock row stands against its building's slot for the good. */
type Fit =
  | { readonly kind: 'fits'; readonly max: number }
  | { readonly kind: 'noSlot' }
  | { readonly kind: 'over'; readonly max: number };

function fitOf(slots: ReadonlyMap<string, number> | undefined, good: string, count: number): Fit {
  if (slots === undefined) return { kind: 'fits', max: STOCK.max };
  const max = slots.get(good);
  if (max === undefined) return { kind: 'noSlot' };
  return count > max ? { kind: 'over', max } : { kind: 'fits', max };
}

/**
 * A building's stock: its title with how many goods it holds and beside it „Dodaj towar…”, which adds
 * one step of a good the building stores and has not; then a row per good with the good's icon and a
 * stepper up to the good's slot, 0 taking the good out. A good with no slot there, or more than its slot
 * holds, keeps its row, marked with what the game does with it, counted down only and with a remove
 * button: the game keeps such stock as the map gives it and brings no more of the good.
 */
export function stockList(spec: StockListSpec): HTMLElement[] {
  const own = spec.words.players.start;
  const title = countedLabel(
    spec.title,
    spec.stock.reduce((sum, row) => sum + row.amount, 0),
  );
  const list = element('ul', 'editor-players__items');
  for (const { good, amount: count } of spec.stock) {
    const name = spec.goodName(good);
    const key = `${spec.key}.${good}`;
    const fit = fitOf(spec.slots, good, count);
    const max = fit.kind === 'fits' ? fit.max : count;
    const atMost = formatMessage(own.atMost, { max });
    const stepper = createStepper(own, {
      key,
      name,
      range: { max, step: STOCK.step },
      value: count,
      enabled: spec.enabled,
      said: spec.told(key),
      // A step onto the slot's bound says why the plus stops there.
      set: (next, said) =>
        spec.set(good, next, key, said === '' && next === max && next > count ? atMost : said),
    });
    const row = listRow(name, stepper, { slug: good, goodIcons: spec.goodIcons });
    if (fit.kind !== 'fits') misfit(row, spec, fit, { good, name, key });
    list.append(row);
  }
  const key = `${spec.key}.add`;
  const offered = spec.goods.filter(
    (good) =>
      (spec.slots === undefined || spec.slots.has(good.slug)) &&
      !spec.stock.some((row) => row.good === good.slug),
  );
  const adder = listAdder(
    key,
    own.addGood,
    offered,
    !spec.enabled,
    (good) => spec.set(good, Math.min(STOCK.step, spec.slots?.get(good) ?? STOCK.step), key, ''),
    spec.goodIcons,
  );
  return spec.stock.length > 0 ? [listHead(title, adder), list] : [listHead(title, adder)];
}

/** Mark `row`, a good the building cannot hold as much of, with what the game does with it, and give it a
 *  button that takes the good out. */
function misfit(
  row: HTMLElement,
  spec: StockListSpec,
  fit: Exclude<Fit, { kind: 'fits' }>,
  good: { readonly good: string; readonly name: string; readonly key: string },
): void {
  const own = spec.words.players.start;
  row.classList.add('editor-players__item--misfit');
  const note = element('small', 'editor-players__converted');
  write(
    note,
    spec.misfitText?.(fit) ??
      (fit.kind === 'noSlot' ? own.misfitNoSlot : formatMessage(own.misfitOver, { max: fit.max })),
  );
  row.querySelector('.editor-players__paper')?.append(note);
  const remove = button('editor-players__remove', GLYPH.close);
  remove.setAttribute(KEY_ATTRIBUTE, `${good.key}.remove`);
  const label = formatMessage(own.removeGood, { name: good.name });
  remove.setAttribute('aria-label', label);
  setTip(remove, label);
  remove.disabled = !spec.enabled;
  remove.addEventListener('click', () => spec.set(good.good, 0, good.key, ''));
  row.append(remove);
}
