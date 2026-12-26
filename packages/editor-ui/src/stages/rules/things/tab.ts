import type { MapScopeModel } from '@open-northland/editor/model';
import {
  computerUsers,
  deleteFromScript,
  type LabelRefusal,
  type NamingLine,
  rulesNaming,
  type ScriptEdit,
  type ScriptIndex,
  type ScriptThing,
  setThingLabel,
  type ThingLine,
} from '@open-northland/editor/rules';
import { bcp47Tag, countText, formatMessage, type PluralForms } from '@open-northland/i18n';
import {
  GOAL_FIELDS,
  RESULT_FIELDS,
  type RuleId,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { clearNotes, type Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { RuleReading } from '../../../reading/reading.js';
import type { UseCandidate } from '../list/use-candidates.js';
import { openThingDeleteDialog } from './delete-dialog.js';
import { computerSeats } from './lines.js';
import { createThingLists, type ThingSection } from './lists.js';
import './things.css';

/** A thing a tab of the Reguły stage lists: a place, a group, a tribute or a signal. */
export interface ListedThing {
  readonly id: ScriptThing;
  readonly label?: string | undefined;
}

/** What an undo or redo changed among a tab's things: the thing it made or changed, with what that was
 *  before (undefined for one it made), or the thing that went. */
export type ThingChange<Thing> =
  | { readonly now: Thing; readonly was: Thing | undefined }
  | { readonly gone: Thing | undefined };

/** What a step changed in one list of things: the first thing of `is` that `was` lacks, a new one or one
 *  changed, else the first of `was` that went. */
export function listChange<Thing extends ListedThing>(
  was: readonly Thing[],
  is: readonly Thing[],
): ThingChange<Thing> {
  const old = new Set(was);
  const made = is.find((each) => !old.has(each));
  if (made !== undefined) return { now: made, was: was.find((each) => each.id === made.id) };
  const kept = new Set(is.map((each) => each.id));
  return { gone: was.find((each) => !kept.has(each.id)) };
}

/** The right column of a tab: the chosen thing's form, or a card while the tab lists nothing. */
export interface ThingDetail<Thing> {
  readonly element: HTMLElement;
  show(thing: Thing | null): void;
  /** Put the keyboard in the name of `thing`, a new one, its text selected for typing over. */
  focusName(thing: Thing): void;
  /** Put the keyboard where the form of `thing`, opened from elsewhere, takes it: its name, as a rule. */
  focusOpened(thing: Thing): void;
  /** After an undo or redo took `was` to `thing`, put the keyboard on what changed. */
  focusChanged(was: Thing | undefined, thing: Thing): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/** The form of one kind of thing. */
export interface ThingForm<Thing> {
  readonly element: HTMLElement;
  show(thing: Thing): void;
  /** Put the keyboard in the name, its text selected for typing over. */
  focusName(): void;
  /** Put the keyboard on the link to rule `rule`; whether the form lists it. */
  focusRule(rule: RuleId): boolean;
}

/** The right column of a tab with one form: `intro` while the tab lists nothing, else `form`, whose name
 *  takes the keyboard whatever opened or changed the thing. */
export function formDetail<Thing>(intro: HTMLElement, form: ThingForm<Thing>): ThingDetail<Thing> {
  const root = element('div', 'editor-thing-detail');
  root.append(intro, form.element);
  const focusName = (): void => form.focusName();
  return {
    element: root,
    show(thing) {
      setHidden(intro, thing !== null);
      setHidden(form.element, thing === null);
      if (thing !== null) form.show(thing);
    },
    focusName,
    focusOpened: focusName,
    focusChanged: focusName,
    focusRule: (rule) => form.focusRule(rule),
  };
}

/** What deleting a thing says: the dialog's title and button, the toast after it, the dialog's count of
 *  the lines that name it, what else the deletion leaves as it is, and what it says of the computer
 *  plans that name the thing, with `{seats}`. */
export interface ThingDeleting {
  readonly title: string;
  readonly confirm: string;
  readonly deleted: string;
  readonly lines: PluralForms;
  readonly notes: readonly string[];
  readonly computer?: string;
}

/** What a row of a tab says of a thing beside the rules that use it: its name and a line of detail. */
export interface ThingRowFace {
  readonly name: string;
  readonly detail: string;
}

/** The main script before a step and after it. */
export interface MainScripts {
  readonly before: ScriptDocument;
  readonly now: ScriptDocument;
}

/** The edits of a tab whose things other maps share. */
export interface ThingEdits {
  /** Thing `id` named as typed, or why the map refuses the name. */
  rename(id: ScriptThing, typed: string): ReturnType<typeof setThingLabel> | LabelRefusal;
  /** Commit the map without thing `id`. */
  delete(id: ScriptThing): void;
}

/** What a tab's own things are and how it shows them. */
export interface ThingTabSpec<Kind extends string, Thing extends ListedThing> {
  /** The list's accessible name. */
  readonly label: string;
  readonly kinds: readonly Kind[];
  readonly sections: Readonly<Record<Kind, ThingSection>>;
  /** The lists of the script the tab's things stand in, in order: the same lists while they stay.
   *  What other maps share stands in `main`, the main script now without it. */
  readonly sources: (script: ScriptDocument, main?: ScriptDocument) => readonly (readonly Thing[])[];
  readonly kindOf: (thing: Thing) => Kind;
  /** The order of the things of a kind in the list; the script's own without it. */
  readonly order?: (a: Thing, b: Thing) => number;
  readonly row: (thing: Thing) => ThingRowFace;
  /** Why „Dodaj” of `kind` makes nothing now, or null. */
  readonly refusal: (script: ScriptDocument, kind: Kind) => string | null;
  /** Make a thing of `kind`: `made` hears of it once it is in the script, `note` says beside „Dodaj” why
   *  none was made, and `back` gives „Dodaj” the keyboard again. */
  readonly add: (kind: Kind, note: Note, made: (id: Thing['id']) => void, back: () => void) => void;
  readonly detail: ThingDetail<Thing>;
  /** What a step from `before` to `now` changed among the tab's things; null for nothing. */
  readonly changed: (
    before: ScriptDocument,
    now: ScriptDocument,
    mains: MainScripts,
  ) => ThingChange<Thing> | null;
  /** How the tab renames and deletes its things; in the shown map's script without it. */
  readonly edits?: ThingEdits;
  readonly deleting: (thing: Thing) => ThingDeleting;
  /** Put the deletion `edit` of `thing` in place with what else it takes away; `commit` of the tab's
   *  deps without it. */
  readonly commitDeletion?: (thing: Thing, edit: ScriptEdit) => void;
  /** What the lists and the form read beside the script: a new one among them draws them anew. */
  readonly documents: () => readonly unknown[];
  /** The tab shows `thing`, chosen `anew` when it is another one than before; null for none. */
  readonly shown?: (thing: Thing | null, anew: boolean) => void;
  /** `thing` goes: what the form held for it goes too. */
  readonly forget?: (thing: Thing) => void;
  /** A dialog the tab's own picks opened, while one is open. */
  readonly dialog?: () => { close(): void } | null;
}

/** What a tab's forms ask of the tab. */
export interface ThingActions {
  /** The things of `kind` in the script now, in list order. */
  listed(kind: string): readonly ListedThing[];
  /** The thing the tab has chosen, or null. */
  chosen(): ListedThing | null;
  /** Write the typed name of thing `id`; why the map refused it, or null. */
  rename(id: ScriptThing, typed: string): LabelRefusal | null;
  /** Delete thing `id`, through the dialog while something names it. */
  delete(id: ScriptThing): void;
  /** Show thing `id`, which an edit of the form made in place of the one shown. */
  choose(id: ScriptThing): void;
}

export interface ThingTabDeps {
  readonly words: EditorMessages;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
}

/** What a tab's list of a kind of thing is made with beside {@link ThingTabDeps}: the map it edits and
 *  the ways it leads out of the tab. */
export interface ScopedTabDeps extends Omit<ThingTabDeps, 'script'> {
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
}

/** A tab of things in the left column with the chosen one's form in the right. */
export interface ThingTab<Thing> {
  readonly list: HTMLElement;
  readonly detail: HTMLElement;
  /** Keep up with the map; draw only while `visible`. */
  show(visible: boolean): void;
  /** The thing chosen, or null while the tab lists none. */
  chosen(): Thing | null;
  /** Open thing `id`, the keyboard in its form; whether the tab lists it. */
  open(id: string): boolean;
  /**
   * After an undo or redo that took the script from `before` to `now`, where `rule` is the first rule
   * it changed: open the thing it made, changed or brought back, or, on this tab (`here`), the one shown
   * again when the step changed a rule that names it, and put the keyboard there. Whether it did; a step
   * that also changed a rule leaves that rule to the Reguły tab while the author is elsewhere.
   */
  travelled(
    before: ScriptDocument,
    now: ScriptDocument,
    mains: MainScripts,
    here: boolean,
    rule: RuleId | null,
  ): boolean;
  /** The tab's dialog while one is open. */
  dialog(): { close(): void } | null;
  dispose(): void;
}

/**
 * A tab of the Reguły stage that lists things of the main map: one list per kind, a row the name, a line
 * of detail and „14 reguł” or „bez reguł”, and the chosen one's form beside them. A thing that goes
 * leaves the next one in its list chosen; deleting one that lines name asks first. Every change is one
 * undo step; the tab follows the script, undo included.
 */
export function createThingTab<Kind extends string, Thing extends ListedThing>(
  deps: ThingTabDeps,
  build: (actions: ThingActions) => ThingTabSpec<Kind, Thing>,
): ThingTab<Thing> {
  const { words, reading, index } = deps;
  const script = deps.script;
  let chosen: string | null = null;
  let dialog: { close(): void } | null = null;

  /** The things of each kind and each thing by id, read again only when a source list is new. */
  let held: readonly (readonly Thing[])[] = [];
  let byKind = new Map<Kind, Thing[]>();
  let byId = new Map<string, Thing>();
  const none: readonly Thing[] = [];
  const ids = new WeakMap<readonly Thing[], readonly string[]>();
  const listsOf = (of: ScriptDocument): readonly (readonly Thing[])[] => {
    const sources = spec.sources(of);
    if (sources.length !== held.length || sources.some((list, at) => list !== held[at])) {
      held = sources;
      byKind = kindLists(sources);
      byId = new Map(sources.flat().map((thing) => [thing.id, thing]));
    }
    return spec.kinds.map((kind) => byKind.get(kind) ?? none);
  };
  /** The things of `sources` by kind, each kind in the list's order. */
  const kindLists = (sources: readonly (readonly Thing[])[]): Map<Kind, Thing[]> => {
    const lists = new Map<Kind, Thing[]>();
    for (const thing of sources.flat()) {
      const kind = spec.kindOf(thing);
      const kin = lists.get(kind);
      if (kin === undefined) lists.set(kind, [thing]);
      else kin.push(thing);
    }
    if (spec.order !== undefined) for (const kin of lists.values()) kin.sort(spec.order);
    return lists;
  };
  const idsOf = (list: readonly Thing[]): readonly string[] => {
    const known = ids.get(list);
    if (known !== undefined) return known;
    const made = list.map((thing) => thing.id);
    ids.set(list, made);
    return made;
  };
  const thingOf = (id: string): Thing | undefined => {
    listsOf(script());
    return byId.get(id);
  };

  const actions: ThingActions = {
    listed(kind) {
      const at = spec.kinds.indexOf(kind as Kind);
      return listsOf(script())[at] ?? none;
    },
    chosen: () => (chosen === null ? null : (thingOf(chosen) ?? null)),
    rename(id, typed) {
      const edit = spec.edits?.rename(id, typed) ?? setThingLabel(script(), id, typed);
      if (typeof edit === 'string') return edit;
      if (edit.refused === null) deps.commit(edit);
      return edit.refused;
    },
    delete: (id) => askToDelete(id),
    choose(id) {
      chosen = id;
      draw();
    },
  };
  const spec = build(actions);
  const tag = bcp47Tag();
  /** „14 reguł” or „bez reguł”. */
  const stateOf = (id: string): string => {
    const count = rulesNaming(index, id);
    return count === 0 ? words.rules.things.noRules : countText(words.rules.list.rules, count, tag);
  };

  const { things } = words.rules;
  const lists = createThingLists<Kind>({
    frame: deps.frame,
    kinds: spec.kinds,
    sections: spec.sections,
    words: {
      label: spec.label,
      search: { placeholder: things.search, label: things.searchLabel, tip: things.searchTip },
      add: { add: things.add, tip: things.addTip },
      noMatch: things.noMatch,
      shownOf: words.rules.list.folderShown,
    },
    row: (_kind, id) => {
      const thing = thingOf(id);
      return thing === undefined
        ? { name: id, detail: '', state: '' }
        : { ...spec.row(thing), state: stateOf(id) };
    },
    choose(id) {
      chosen = id;
      draw();
    },
    add: (kind, note) =>
      spec.add(
        kind,
        note,
        (id) => {
          chosen = id;
          draw();
          const made = thingOf(id);
          if (made !== undefined) spec.detail.focusName(made);
        },
        () => lists.focusAdd(true),
      ),
  });

  /** The row beside `id` in its list, else null, which leaves the first row of the tab chosen. */
  function besides(id: string): string | null {
    for (const list of listsOf(script())) {
      const at = list.findIndex((each) => each.id === id);
      if (at >= 0) return list[at + 1]?.id ?? list[at - 1]?.id ?? null;
    }
    return null;
  }

  function askToDelete(id: ScriptThing): void {
    const thing = thingOf(id);
    if (thing === undefined) return;
    const said = spec.deleting(thing);
    const seats = computerUsers(index, id);
    const notes =
      said.computer === undefined || seats.length === 0
        ? said.notes
        : [
            ...said.notes,
            formatMessage(said.computer, { seats: computerSeats(seats, reading.names, words.rules) }),
          ];
    const lines: NamingLine[] = index
      .usesOf(id)
      .flatMap((use) => (use.where === 'line' ? [{ rule: use.rule, list: use.list, index: use.index }] : []));
    const run = (): void => {
      const next = besides(id);
      spec.forget?.(thing);
      chosen = next;
      if (spec.edits !== undefined) spec.edits.delete(id);
      else if (spec.commitDeletion === undefined) deps.commit(deleteFromScript(script(), id));
      else spec.commitDeletion(thing, deleteFromScript(script(), id));
      draw();
      deps.toastUndo(said.deleted);
      if (next === null || !lists.focusRow(next)) lists.focusAdd();
    };
    if (lines.length === 0 && notes.length === 0) {
      run();
      return;
    }
    dialog = openThingDeleteDialog({
      words: words.rules,
      localeTag: bcp47Tag(),
      scale: deps.scale(),
      title: said.title,
      confirm: said.confirm,
      lines,
      counted: said.lines,
      line: reading.namingLine,
      notes,
      deleted: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  /** What the lists and the form were drawn from. */
  let drawnFrom: readonly unknown[] = [];
  function draw(): void {
    const current = script();
    const all = listsOf(current);
    // A thing that went leaves the first one of the tab chosen.
    if (chosen === null || !byId.has(chosen)) chosen = all.find((list) => list.length > 0)?.[0]?.id ?? null;
    const from = [current, ...spec.documents(), chosen];
    if (from.length === drawnFrom.length && from.every((each, at) => each === drawnFrom[at])) return;
    const anew = chosen !== drawnFrom.at(-1);
    drawnFrom = from;
    lists.show((kind) => {
      const at = spec.kinds.indexOf(kind);
      return { ids: idsOf(all[at] ?? none), refusal: spec.refusal(current, kind) };
    }, chosen);
    // A row chosen anew, a new one among them, scrolls into its list's view.
    if (anew && chosen !== null) lists.reveal(chosen);
    const thing = chosen === null ? null : (byId.get(chosen) ?? null);
    // A value refused or cut as the author left the field for this thing was another one's.
    if (anew) clearNotes(spec.detail.element);
    spec.detail.show(thing);
    spec.shown?.(thing, anew);
  }

  /** The thing that stands where `id` stood among the things of `kind` in `of`, or before it, in the
   *  script now; null when that list is empty now. */
  function besideIn(of: ScriptDocument, main: ScriptDocument, kind: Kind, id: string): string | null {
    const was = kindLists(spec.sources(of, main)).get(kind) ?? none;
    const at = was.findIndex((each) => each.id === id);
    const is = listsOf(script())[spec.kinds.indexOf(kind)] ?? none;
    return (is[at] ?? is[at - 1] ?? is.at(-1))?.id ?? null;
  }

  /** The first rule of `before` that `now` lacks. */
  function goneRule(before: ScriptDocument, now: ScriptDocument): RuleId | null {
    const kept = new Set(now.folders.flatMap((folder) => folder.rules.map((each) => each.id)));
    return before.folders.flatMap((folder) => folder.rules).find((each) => !kept.has(each.id))?.id ?? null;
  }

  const list = element('div', 'editor-rules__panel editor-things');
  list.append(lists.element);

  return {
    list,
    detail: spec.detail.element,
    show(visible) {
      if (visible) draw();
    },
    chosen: () => (chosen === null ? null : (thingOf(chosen) ?? null)),
    open(id) {
      const thing = thingOf(id);
      if (thing === undefined) return false;
      chosen = thing.id;
      deps.reveal();
      draw();
      spec.detail.focusOpened(thing);
      return true;
    },
    travelled(before, now, mains, here, rule) {
      const change = spec.changed(before, now, mains);
      if (change !== null) {
        if (!here && rule !== null) return false;
        if ('now' in change) {
          chosen = change.now.id;
          deps.reveal();
          draw();
          spec.detail.focusChanged(change.was, change.now);
          return true;
        }
        if (!here) return false;
        // The thing that went leaves the one beside it in its list chosen, as a deletion does.
        const { gone } = change;
        if (gone !== undefined) chosen = besideIn(before, mains.before, spec.kindOf(gone), gone.id);
        draw();
        if (chosen === null || !lists.focusRow(chosen)) lists.focusAdd();
        return true;
      }
      const thing = chosen === null ? undefined : thingOf(chosen);
      if (!here || thing === undefined) return false;
      // An undo that took a rule away changed no rule of `now`.
      const touched = rule ?? goneRule(before, now);
      if (touched === null) return false;
      if (!ruleNames(before, touched, thing.id) && !ruleNames(now, touched, thing.id)) return false;
      draw();
      if (!spec.detail.focusRule(touched)) spec.detail.focusOpened(thing);
      return true;
    },
    dialog: () => dialog ?? spec.dialog?.() ?? lists.popover(),
    dispose() {
      (dialog ?? spec.dialog?.() ?? null)?.close();
      lists.dispose();
    },
  };
}

/** Whether rule `rule` of `of` has a line with a field that names `id`. */
function ruleNames(of: ScriptDocument, rule: RuleId, id: string): boolean {
  const found = of.folders.flatMap((folder) => folder.rules).find((each) => each.id === rule);
  if (found === undefined) return false;
  const conditions = found.conditions.some((line) =>
    GOAL_FIELDS[line.kind].some((field) => storedIn(line, field) === id),
  );
  return (
    conditions ||
    found.actions.some((line) => RESULT_FIELDS[line.kind].some((field) => storedIn(line, field) === id))
  );
}
