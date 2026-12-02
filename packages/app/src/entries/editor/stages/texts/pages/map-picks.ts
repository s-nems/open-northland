import type { PageView } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { type MoveTarget, setBlockMove, setBlockView, type TextEdit } from '@open-northland/editor/texts';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { MapPick } from '../../../shell/armed.js';
import type { OpenPage } from './open-page.js';
import type { Sheet, SheetEvents } from './sheet/sheet.js';

export interface MapPicksDeps {
  readonly words: EditorMessages['texts']['pages']['sheet'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose map the armed pick takes. */
  readonly scope: MapScopeModel;
  readonly page: OpenPage;
  /** The sheet the author types into. */
  readonly sheet: () => Sheet;
  readonly commit: (edit: TextEdit) => void;
  readonly toast: (text: string) => void;
  readonly arm: (pick: MapPick) => void;
  readonly release: () => void;
  /** The row waiting for what it shows has its answer and goes. */
  readonly settle: () => void;
  readonly focusList: () => void;
  /** Draw the open page again. */
  readonly redraw: () => void;
}

export interface MapPicks {
  /** What the sheet asks of a map view's or a move's place. */
  readonly events: Pick<SheetEvents, 'view' | 'moveView' | 'pickPlace'>;
  /** The armed map stops waiting for a row the open page no longer holds as a map view or a move:
   *  its click would land nowhere. */
  endStale(): void;
  /** The row whose place the armed map waits for; null while it waits for none. */
  picking(): string | null;
}

/** A map view's or a move's place on the open page, chosen from the panel or picked on the armed map. */
export function createMapPicks(deps: MapPicksDeps): MapPicks {
  const { words, model, page } = deps;
  /** The map view or move whose place the armed map waits for: its page's key and its row's. */
  let picking: { readonly page: string; readonly key: string } | null = null;

  /** The map view of row `key`, or the one waiting for what it shows, shows `shows`: the keyboard lands
   *  on it. False when the map refused the change and the page stands as it was. */
  function setView(key: string, shows: PageView): boolean {
    const target = page.targetOf(key);
    const where = target?.kind === 'view' ? page.blockAt(target.at) : null;
    if (target?.kind !== 'view' || where === null) return false;
    const edit = setBlockView(model, where, shows, target.adds);
    if (edit === 'severalViews') deps.toast(words.view.severalViews);
    if (edit === null || edit === 'severalViews') return false;
    // The waiting row goes before the step draws the page.
    if (target.adds) deps.settle();
    deps.commit(edit);
    const landed = target.adds ? page.keyAt(where.at) : key;
    if (landed === null || !deps.sheet().focus(landed)) deps.focusList();
    return true;
  }

  /** The move of the game's view of row `key`, or the one waiting for where it goes, goes to `target`:
   *  the keyboard lands on it. False when the map refused the change and the page stands as it was. */
  function setMove(key: string, target: MoveTarget): boolean {
    const held = page.targetOf(key);
    const where = held?.kind === 'move' ? page.blockAt(held.at) : null;
    if (held?.kind !== 'move' || where === null) return false;
    const edit = setBlockMove(model, where, target, held.adds);
    if (edit === null) return false;
    // The waiting row goes before the step draws the page.
    if (held.adds) deps.settle();
    deps.commit(edit);
    const landed = held.adds ? page.keyAt(where.at) : key;
    if (landed === null || !deps.sheet().focus(landed)) deps.focusList();
    return true;
  }

  /** „Wskaż na mapie” of the map view or the move of row `key`: the map arms, and the place clicked is
   *  the one the view shows or the move goes to; until then the row shows a place as its choice and says
   *  where to click. A page of another map than the one the view shows says so instead. */
  function pickPlace(key: string): void {
    const row = page.row();
    if (row === undefined) return;
    if (row.subMap !== deps.scope.subMap) {
      deps.toast(words.view.otherScope);
      return;
    }
    const moves = page.targetOf(key)?.kind === 'move';
    const own = moves ? words.move : words.view;
    const waits = { page: row.key, key };
    const place = (at: { readonly col: number; readonly row: number }): void => {
      if (picking === waits) picking = null;
      const node = { kind: 'node', hx: at.col, hy: at.row } as const;
      if (!(moves ? setMove(key, node) : setView(key, node))) deps.redraw();
    };
    deps.arm({
      purpose: own.banner,
      mouse: own.mouse,
      drag: null,
      stays: false,
      picked: place,
      enter: place,
      cancelled: () => {
        if (picking === waits) {
          picking = null;
          deps.redraw();
        }
        if (!deps.sheet().focus(key)) deps.focusList();
      },
    });
    picking = waits;
    deps.redraw();
  }

  /** The armed map stops waiting for the place of row `key` of the open page, or of any row for null. */
  function endPick(key: string | null = null): void {
    if (picking === null || (key !== null && (picking.key !== key || picking.page !== page.row()?.key)))
      return;
    picking = null;
    deps.release();
  }

  return {
    events: {
      // A group chosen in the panel is the row's answer: the map waits for its place no longer.
      view(key, shows) {
        endPick(key);
        if (!setView(key, shows)) deps.redraw();
      },
      moveView(key, target) {
        endPick(key);
        if (!setMove(key, target)) deps.redraw();
      },
      pickPlace,
    },
    endStale() {
      const target =
        picking !== null && picking.page === page.row()?.key ? page.targetOf(picking.key) : undefined;
      if (target?.kind !== 'view' && target?.kind !== 'move') endPick();
    },
    picking: () => picking?.key ?? null,
  };
}
