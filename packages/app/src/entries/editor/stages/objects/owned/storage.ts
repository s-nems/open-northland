import type { ScriptDocument } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { OwnedUnit } from '@open-northland/editor/objects';
import { setStock } from '@open-northland/editor/players';
import type { GoodIconPainter } from '../../../../../hud/dom/good-art.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { createOffersBlock } from '../../../units/offers.js';
import { stockList } from '../../../units/stock.js';
import type { PlayerChoices } from '../../players/choices.js';
import { controlName } from '../../players/seat-row.js';
import { buildingName, contentName } from '../../players/view.js';
import type { InspectorNotes, Section } from '../inspector/parts.js';

/** The key of the stock's controls, which the keyboard finds again once they are drawn anew. */
const STOCK_KEY = 'unit.stock';

export interface StorageDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the sections edit. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly goodIcons: GoodIconPainter;
  /** Put `next` in place as one undo step named `step` of `unit`. */
  readonly commit: (next: ScriptDocument, step: 'stock' | 'offer', unit: OwnedUnit) => void;
}

/** Whether `unit` is a building that stores and trades: a wonder is only built, it holds no goods and
 *  makes no offers. */
function stores(deps: StorageDeps, unit: OwnedUnit): unit is Extract<OwnedUnit, { kind: 'building' }> {
  if (unit.kind !== 'building') return false;
  const type = deps.choices.houseType(unit.house, unit.level)?.building;
  return !deps.choices.wonders.some((wonder) => wonder.slug === type);
}

const stockCount = (stock: readonly { readonly count: number }[]): number =>
  stock.reduce((sum, row) => sum + row.count, 0);

/** „Zapasy w budynku”: the goods a building starts with, each up to what its slot holds. */
export function stockSection(deps: StorageDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  return (unit) => {
    if (!stores(deps, unit)) return null;
    const stock = unit.stock ?? [];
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
  return (unit) => {
    if (!stores(deps, unit) || unit.seat === 'wild') return null;
    const seat = scope.script.seats.find((row) => row.seat === unit.seat);
    if (seat === undefined) return null;
    shown = unit;
    offers.show(scope.script, { seat, building: unit });
    return { id: 'offers', title: deps.words.players.offers.title, rows: [offers.element] };
  };
}
