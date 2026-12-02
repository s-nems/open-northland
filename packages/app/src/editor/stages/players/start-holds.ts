import type { Seat } from '@open-northland/data';
import { playerStep, setStock, startEdit, unitsStart } from '@open-northland/editor/players';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { noteLine } from '../../shell/note.js';
import { countedLabel, listHead } from '../../units/list.js';
import { buildingName, contentName } from '../../units/names.js';
import { stockList } from '../../units/stock.js';
import type { PlayersContext } from './context.js';
import type { PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];
type Unit = ScriptDocument['units'][number];

/** The key of „Edytuj w Obiektach”. */
export const OBJECTS_KEY = 'start.objects';
/** The keys of the stock's controls, `start.stock.<good>` and its „Dodaj towar…”. */
const STOCK_KEY = 'start.stock';
/** The key of the stock's „Dodaj towar…”, which an undo of a stock step hands the keyboard to. */
export const STOCK_ADD_KEY = `${STOCK_KEY}.add`;

/** A thing the start holds and how many of it. */
interface Held {
  readonly name: string;
  readonly count: number;
}

/** `names` counted, in the order each first comes. */
function tally(names: readonly string[]): Held[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count }));
}

/**
 * What a start holds: its people by trade and its buildings read only, since placing and removing them
 * belong to Obiekty, where „Edytuj w Obiektach” selects the headquarters; then „Zapasy”, the
 * headquarters' stock, edited here. A player without a headquarters starts with every unit it owns, the
 * first of them selected there, and keeps its stock in its buildings, which Obiekty edits.
 */
export function startHolds(ctx: PlayersContext, view: PlayersView, entry: SeatEntry): HTMLElement[] {
  const own = ctx.words.players.start;
  const { seat } = entry;
  const start = view.starts.get(seat);
  if (start === undefined) {
    const units = view.script.units.filter((unit) => unit.seat === seat);
    const first = unitsStart(units);
    return [
      ...(first === undefined ? [] : summary(ctx, units, first.id, own.toObjectsNoteNone)),
      noteLine(own.stockInBuildings),
    ];
  }
  return [
    ...summary(ctx, start.units, start.headquarters.id, own.toObjectsNote),
    ...stockList({
      words: ctx.words,
      title: own.stock,
      key: STOCK_KEY,
      stock: start.headquarters.stock ?? [],
      enabled: true,
      goods: ctx.choices.goods,
      slots: ctx.choices.stockSlots(start.headquarters.house, start.headquarters.level),
      goodName: (good) => contentName(ctx.words, ctx.choices, 'good', good),
      goodIcons: ctx.goodIcons,
      told: ctx.told,
      set: (good, count, at, said) => stockEdit(ctx, seat, good, count, at, said),
    }),
  ];
}

/** `count` of `good` in the stock of `seat`'s headquarters, `said` beside `at` once it is taken. */
function stockEdit(
  ctx: PlayersContext,
  seat: Seat,
  good: string,
  count: number,
  at: string,
  said: string,
): string | null {
  const now = ctx.read();
  const start = now.starts.get(seat);
  if (start === undefined) return ctx.words.players.start.stockInBuildings;
  const next = setStock(now.script, start.headquarters.id, good, count);
  ctx.commit(startEdit(playerStep('stock', { seat }), now.script, next));
  if (said !== '') ctx.tell(at, said);
  return null;
}

/** The people by trade and the buildings of `units`, each with its count, and the way to Obiekty, which
 *  selects unit `opened` there, with `note` under them. */
function summary(ctx: PlayersContext, units: readonly Unit[], opened: UnitId, note: string): HTMLElement[] {
  const own = ctx.words.players.start;
  const people = tally(
    units.flatMap((unit) =>
      unit.kind !== 'person'
        ? []
        : [
            unit.noPeople === true
              ? ctx.words.objects.properties.noPeople
              : contentName(ctx.words, ctx.choices, 'job', unit.job),
          ],
    ),
  );
  const buildings = tally(
    units.flatMap((unit) => (unit.kind === 'building' ? [buildingName(ctx, unit)] : [])),
  );
  const holds = element('dl', 'editor-players__holds');
  const row = (title: string, held: readonly Held[]): void => {
    const term = element('dt', '');
    write(term, title);
    const counted = element('span', 'editor-players__count');
    write(counted, String(held.reduce((sum, item) => sum + item.count, 0)));
    term.append(' ', counted);
    const text = element('dd', '');
    write(
      text,
      held.length === 0
        ? own.none
        : held
            .map((item) => formatMessage(own.heldItem, { name: item.name, count: item.count }))
            .join(ctx.words.players.list.joiner),
    );
    holds.append(term, text);
  };
  row(own.people, people);
  row(own.buildings, buildings);

  const edit = button('editor-players__link');
  edit.setAttribute(KEY_ATTRIBUTE, OBJECTS_KEY);
  write(edit, own.toObjects);
  edit.addEventListener('click', () => ctx.openUnit(opened));
  return [listHead(countedLabel(own.holds), edit), holds, noteLine(note)];
}
