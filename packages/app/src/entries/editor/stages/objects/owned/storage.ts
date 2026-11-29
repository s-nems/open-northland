import type { ScriptDocument } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { OwnedUnit } from '@open-northland/editor/objects';
import { setStock } from '@open-northland/editor/players';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createOffersBlock } from '../../../units/offers.js';
import { stockList } from '../../../units/stock.js';
import type { PlayerChoices } from '../../players/choices.js';
import { controlName } from '../../players/seat-row.js';
import { buildingName, contentName } from '../../players/view.js';
import { type InspectorNotes, inspectorNote, type Section } from '../inspector/parts.js';

/** The key of the stock's controls, which the keyboard finds again once they are drawn anew. */
const STOCK_KEY = 'unit.stock';
const CARGO_KEY = 'unit.cargo';

export interface StorageDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the sections edit. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly goodIcons: GoodIconPainter;
  /** Put `next` in place as one undo step named `step` of `unit`. */
  readonly commit: (next: ScriptDocument, step: 'stock' | 'offer' | 'cargo', unit: OwnedUnit) => void;
}

/** Whether `unit` is a building that stores and trades: a wonder is only built, it holds no goods and
 *  makes no offers. */
function stores(deps: StorageDeps, unit: Extract<OwnedUnit, { kind: 'building' }>): boolean {
  const type = deps.choices.houseType(unit.house, unit.level)?.building;
  return !deps.choices.wonders.some((wonder) => wonder.slug === type);
}

const stockCount = (stock: readonly { readonly count: number }[]): number =>
  stock.reduce((sum, row) => sum + row.count, 0);

/** „Zapasy w budynku”: the goods a building starts with, each up to what its slot holds. */
export function stockSection(deps: StorageDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  return (unit) => {
    if (unit.kind !== 'building') return null;
    const stock = unit.stock ?? [];
    // What a map already keeps in a wonder stays in view, so the author can take it out.
    if (!stores(deps, unit) && stock.length === 0) return null;
    return {
      id: 'stock',
      title: deps.words.objects.properties.stock,
      count: stockCount(stock),
      rows: stockList({
        words: deps.words,
        title: deps.words.objects.properties.stock,
        key: STOCK_KEY,
        stock,
        enabled: true,
        goods: deps.choices.goods,
        slots: deps.choices.stockSlots(unit.house, unit.level),
        goodName: (good) => contentName(deps.words, deps.choices, 'good', good),
        goodIcons: deps.goodIcons,
        told: notes.told,
        set(good, count, at, note) {
          deps.commit(setStock(scope.script, unit.id, good, count), 'stock', unit);
          if (note !== '') notes.keep(at, note);
          return null;
        },
      }),
    };
  };
}

/**
 * „Ładunek”: the goods a vehicle starts with, among those its type carries, up to the room it has for all
 * of them together. Original behavior: the game stows a map's cargo in order until the vehicle is full and
 * drops the rest, and takes nothing of a good the type does not carry.
 */
export function cargoSection(deps: StorageDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties;
  return (unit) => {
    if (unit.kind !== 'vehicle') return null;
    const cargo = deps.choices.cargo(unit.vehicle);
    const stock = unit.stock ?? [];
    if (cargo === undefined && stock.length === 0) return null;
    const room = cargo?.room ?? 0;
    // The game stows the rows in order: each takes what those before it left of the room, and a good the
    // type does not carry takes none.
    const slots = new Map<string, number>();
    let aboard = 0;
    for (const row of stock) {
      if (cargo?.goods.has(row.good) !== true) continue;
      const left = room - aboard;
      slots.set(row.good, left);
      aboard += Math.min(row.count, left);
    }
    // A good not aboard yet is offered while any room is left.
    for (const good of cargo?.goods ?? [])
      if (!slots.has(good) && aboard < room) slots.set(good, room - aboard);
    return {
      id: 'cargo',
      title: own.cargo,
      count: stockCount(stock),
      rows: [
        ...stockList({
          words: deps.words,
          title: own.cargo,
          key: CARGO_KEY,
          stock,
          enabled: true,
          goods: deps.choices.goods,
          slots,
          goodName: (good) => contentName(deps.words, deps.choices, 'good', good),
          goodIcons: deps.goodIcons,
          told: notes.told,
          misfitText: (fit) =>
            fit.kind === 'noSlot'
              ? own.cargoNotCarried
              : fit.max === 0
                ? own.cargoNoRoom
                : formatMessage(own.cargoOver, { max: fit.max }),
          set(good, next, at, note) {
            deps.commit(setStock(scope.script, unit.id, good, next), 'cargo', unit);
            if (note !== '') notes.keep(at, note);
            return null;
          },
        }),
        inspectorNote(
          cargo === undefined ? own.cargoNone : formatMessage(own.cargoRoom, { count: aboard, most: room }),
        ),
      ],
    };
  };
}

/** „Oferty handlowe” of a building whose owner is a player of the map. */
export function offersSection(deps: StorageDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  let shown: OwnedUnit | null = null;
  const offers = createOffersBlock({
    words: deps.words,
    script: () => scope.script,
    commit: (_seat, next) => {
      if (shown !== null) deps.commit(next, 'offer', shown);
    },
    goods: deps.choices.goods,
    goodIcons: deps.goodIcons,
    buildingName: (building) => buildingName(deps, building),
    trades: (building) => !deps.choices.isVehicleHouse(building.house, building.level),
    controlName: (control) => controlName(deps, control),
    tell: notes.keep,
    told: notes.told,
  });
  /** Whether the map already has `building` trade: its group holds an offer. */
  const trades = (building: Extract<OwnedUnit, { kind: 'building' }>): boolean => {
    const group = scope.script.groups.find((each) => each.id === building.group);
    return group?.kind === 'buildings' && (group.trades?.length ?? 0) > 0;
  };
  return (unit) => {
    if (unit.kind !== 'building' || unit.seat === 'wild') return null;
    if (!stores(deps, unit) && !trades(unit)) return null;
    const seat = scope.script.seats.find((row) => row.seat === unit.seat);
    if (seat === undefined) return null;
    shown = unit;
    offers.show(scope.script, { seat, building: unit });
    return { id: 'offers', title: deps.words.players.offers.title, rows: [offers.element] };
  };
}
