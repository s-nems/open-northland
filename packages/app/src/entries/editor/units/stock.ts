import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { element } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { createStepper, type StepperRange } from '../controls/stepper.js';
import { countedLabel } from '../stages/players/context.js';
import { type ListChoice, listAdder, listRow } from './list.js';

/** The goods a building's stock holds of one kind (UI.md „Zapasy”). Editor design values. */
const STOCK: StepperRange = { max: 999, step: 5 };

/** A building's stock as a list shows and edits it. */
export interface StockListSpec {
  readonly words: EditorMessages;
  readonly title: string;
  /** The keys of the list's controls: `key.<good>` for a good's row and `key.add` for „Dodaj towar…”. */
  readonly key: string;
  readonly stock: readonly { readonly good: string; readonly count: number }[];
  readonly enabled: boolean;
  /** Every good, by name. */
  readonly goods: readonly ListChoice[];
  readonly goodName: (slug: string) => string;
  readonly goodIcons: GoodIconPainter;
  /** What the last edit said beside the control of key `at`. */
  readonly told: (at: string) => string;
  /** Ask for `count` of `good`, `said` beside the control of key `at` once it is taken; 0 takes the good
   *  out. The words of why the map refused it, or null. */
  readonly set: (good: string, count: number, at: string, said: string) => string | null;
}

/**
 * A building's stock (UI.md „Zapasy”, „Zapasy w budynku”): its title with how many goods it holds, a row
 * per good with the good's icon and a stepper, 0 taking the good out, and „Dodaj towar…”, which adds a
 * good it has not with one step of the stepper.
 */
export function stockList(spec: StockListSpec): HTMLElement[] {
  const own = spec.words.players.start;
  const nodes: HTMLElement[] = [
    countedLabel(
      spec.title,
      spec.stock.reduce((sum, row) => sum + row.count, 0),
    ),
  ];
  const list = element('ul', 'editor-players__items');
  for (const { good, count } of spec.stock) {
    const name = spec.goodName(good);
    const key = `${spec.key}.${good}`;
    list.append(
      listRow(
        name,
        createStepper(own, {
          key,
          name,
          range: STOCK,
          value: count,
          enabled: spec.enabled,
          said: spec.told(key),
          set: (next, said) => spec.set(good, next, key, said),
        }),
        { slug: good, goodIcons: spec.goodIcons },
      ),
    );
  }
  if (spec.stock.length > 0) nodes.push(list);
  const key = `${spec.key}.add`;
  nodes.push(
    listAdder(
      key,
      own.addGood,
      spec.goods.filter((good) => !spec.stock.some((row) => row.good === good.slug)),
      !spec.enabled,
      (good) => spec.set(good, STOCK.step, key, ''),
      spec.goodIcons,
    ),
  );
  return nodes;
}
