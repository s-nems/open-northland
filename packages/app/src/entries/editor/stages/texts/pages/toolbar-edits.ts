import type { HypertextColor, Language } from '@open-northland/data';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { setTextLook, type TextEdit, type TextLook } from '@open-northland/editor/texts';
import type { PageEditorEvents } from './editor.js';
import type { OpenPage } from './open-page.js';
import { PENDING_KEY, type PendingObject } from './sheet/rows.js';
import type { ActiveRow, Sheet } from './sheet/sheet.js';
import { styleOf } from './sheet/tools.js';

export interface ToolbarEditsDeps {
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose map a new map view's place is picked on. */
  readonly scope: MapScopeModel;
  readonly page: OpenPage;
  /** The sheet the author types into. */
  readonly sheet: () => Sheet;
  readonly commit: (edit: TextEdit | null) => boolean;
  /** Writes the words of row `key` in `language`. */
  readonly writeText: (key: string, language: Language, value: string) => void;
  /** Wait on the open page for the picture, recording, map view or move the toolbar added. */
  readonly wait: (next: PendingObject) => void;
  /** Draw the tab from the map as it stands. */
  readonly show: () => void;
  /** Arm the map for the place the map view or move of row `key` shows or goes to. */
  readonly pickPlace: (key: string) => void;
}

/** What the sheet's toolbar does to the rows it acts on, each one undo step. */
export function createToolbarEdits(deps: ToolbarEditsDeps): PageEditorEvents['toolbar'] {
  const { model, page } = deps;
  /** Sets `look` on the rows the toolbar acts on, as one step, the caret left where it was. */
  const set = (look: TextLook): void => {
    const sheet = deps.sheet();
    sheet.flush();
    const row = page.row();
    const lead = page.lead();
    const acted = sheet.acted();
    // An alignment or an ink goes to the plain paragraphs alone: the book sets the rest its own way.
    const takes = (each: ActiveRow): boolean =>
      each.row.kind === 'text' && (look.style !== undefined || styleOf(each) === 'text');
    const ats = acted.flatMap((each) => (takes(each) ? (each.row.at ?? []) : []));
    if (row === undefined || lead === null || ats.length === 0) return;
    deps.commit(setTextLook(model, { subMap: row.subMap, page: row.id, lead }, ats, look));
    refocus();
  };
  /** The caret goes back to its row after a control that took the keyboard. */
  const refocus = (): void => {
    const sheet = deps.sheet();
    const active = sheet.active();
    if (active !== null && !sheet.element.contains(document.activeElement))
      sheet.focus(active.key, active.side);
  };
  return {
    style(choice) {
      const sheet = deps.sheet();
      sheet.flush();
      const active = sheet.active();
      const lead = page.lead();
      if (active === null || active.row.kind !== 'text' || lead === null) return;
      const { key } = active;
      const titled = active.row.style === 'title';
      const heading: HypertextColor | null = choice === 'solemn' ? 'red' : null;
      // An editor page states what each paragraph is and keeps its words as typed. A converted
      // page's words tell the book: a signature or a spoken line gives its plain words back before
      // it takes another style, and a signature it takes writes them between tildes.
      const made = page.sheet()?.view.made === true;
      if (!made && active.mode !== 'plain' && choice !== active.mode)
        deps.writeText(key, lead, sheet.valueAs(key, 'plain'));
      const untitled = titled ? { color: null } : {};
      if (choice === 'heading' || choice === 'solemn') set({ style: 'title', color: heading, align: null });
      else if (made) set({ style: choice === 'text' ? 'body' : choice, ...untitled });
      else if (titled) set({ style: 'body', color: null });
      if (!made && choice === 'signature') {
        const signed = sheet.valueAs(key, 'signature');
        if (signed !== '') deps.writeText(key, lead, signed);
      }
      if (choice === 'speech' || choice === 'signature') sheet.restyle(key, choice);
      else if (choice === 'text') sheet.restyle(key, 'plain');
      else refocus();
    },
    align: (choice) => set({ align: choice }),
    colour: (choice) => set({ color: choice === 'ink' ? null : choice }),
    insert(kind) {
      const sheet = deps.sheet();
      sheet.flush();
      const row = page.row();
      const active = sheet.active();
      const drawn = page.sheet();
      if (row === undefined || drawn === null) return;
      // Under the caret's row, or at the page's end with the caret in none.
      const under = active === null ? null : (page.targetOf(active.key)?.at ?? null);
      deps.wait({ page: row.key, at: under === null ? drawn.view.length : under + 1, kind });
      deps.show();
      if (kind !== 'view' && kind !== 'move') {
        sheet.focusSlot(PENDING_KEY, kind === 'picture' ? null : page.lead(), 'near');
        return;
      }
      // A new view or move starts with its place, picked on the map; its panel offers a group instead.
      sheet.focus(PENDING_KEY);
      if (row.subMap === deps.scope.subMap) deps.pickPlace(PENDING_KEY);
    },
  };
}
