import {
  type Folder,
  type FolderId,
  Label,
  type RuleId,
  type ScriptDocument,
  type SignalId,
  storedIn,
  type TributeId,
} from '@open-northland/data/map-format';
import { freeLabel, type MapModel } from '@open-northland/editor/model';
import {
  addRuleWith,
  addSignal,
  addTribute,
  addTributeOpening,
  deleteFromScript,
  hasFreeSlot,
  type LinedRuleStep,
  type ListedLine,
  type ScriptEdit,
  type ScriptIndex,
  setSlotThingLabel,
  type TextScriptEdit,
  type TributeOpening,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { keyboardFocusWithin, lineWalk } from '../../../shell/keys.js';
import { notBuiltCard } from '../../../shell/panels.js';
import type { TributeGoodChoice } from '../addons/choices.js';
import { createNote } from '../addons/fields.js';
import type { NamingLine } from '../deletion.js';
import type { RuleReading } from '../reading.js';
import type { UseCandidate } from '../uses.js';
import { openThingDeleteDialog } from './delete-dialog.js';
import { rulesNaming, signalWaits, type ThingLine } from './links.js';
import { createSignalForm } from './signal-form.js';
import { createTributeForm } from './tribute-form.js';
import './signals.css';

/** The two kinds the tab lists, in its order, and the script list of each. */
type Kind = 'tribute' | 'signal';
const KINDS: readonly Kind[] = ['tribute', 'signal'];
const LISTS = { tribute: 'tributes', signal: 'signals' } as const satisfies Record<
  Kind,
  keyof ScriptDocument
>;
/** The fields a line names a tribute or a signal in (FORMAT.md "Typed lines"). */
const THING_FIELDS: readonly string[] = ['tribute', 'signal'];

type Thing = ScriptDocument['tributes'][number] | ScriptDocument['signals'][number];
type ThingId = TributeId | SignalId;

export interface SignalsTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The goods a tribute may ask for. */
  readonly goods: readonly TributeGoodChoice[];
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** How the rule list names folder `folder`, the `at`-th. */
  readonly folderName: (folder: Folder, at: number) => string;
}

/** The „Trybuty i sygnały” tab: its two lists in the left column, the chosen one's form in the right. */
export interface SignalsTab {
  readonly list: HTMLElement;
  readonly detail: HTMLElement;
  /** Keep up with the map; draw only while `visible`. */
  show(visible: boolean): void;
  /** Open tribute or signal `id`, the keyboard in its form: on the opening rule's first field for a
   *  tribute no rule opens yet, else on its name. */
  open(id: ThingId): void;
  /**
   * After an undo or redo that took the script from `before` to `now`, where `rule` is the first rule
   * it changed: open the tribute or signal it made, renamed or brought back, or, on this tab (`here`),
   * the one shown again when the step changed a rule that names it, and put the keyboard there. Whether
   * it did; a step that also changed a rule leaves that rule to the Reguły tab while the author is
   * elsewhere.
   */
  travelled(before: ScriptDocument, now: ScriptDocument, here: boolean, rule: RuleId | null): boolean;
  /** The tab's dialog while one is open. */
  dialog(): { close(): void } | null;
}

/**
 * The tributes and the signals of the main map (UI.md "Reguły", „Trybuty i sygnały”): each list with
 * „Dodaj” and, per row, the name, the number the game knows it by and „14 reguł” or „bez reguł”, one
 * tab stop walked with the arrows once the keyboard put the focus there; the chosen one's form beside
 * them. Every change is one undo step; the tab follows the script, undo included.
 */
export function createSignalsTab(deps: SignalsTabDeps): SignalsTab {
  const { words, model, reading, index } = deps;
  const own = words.rules.signals;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const tag = bcp47Tag();
  const scope = model.main;
  const script = (): ScriptDocument => scope.script;
  let chosen: ThingId | null = null;
  let dialog: { close(): void } | null = null;

  const kindOf = (id: ThingId): Kind | undefined =>
    script().tributes.some((each) => each.id === id)
      ? 'tribute'
      : script().signals.some((each) => each.id === id)
        ? 'signal'
        : undefined;
  const thingOf = (id: ThingId): Thing | undefined =>
    script().tributes.find((each) => each.id === id) ?? script().signals.find((each) => each.id === id);
  /** A tribute or a signal as running text names it: „„Okup””, or „nr 3” without a name. */
  const nameOf = (thing: Thing): string =>
    thing.label === undefined
      ? formatMessage(slots.slot, { slot: thing.slot })
      : formatMessage(values.quoted, { text: thing.label });

  // ---------- the lists ----------
  const list = element('div', 'editor-rules__panel editor-signals');
  const kindWords = {
    tribute: {
      title: own.tributes,
      label: own.tributesLabel,
      add: slots.addTribute,
      none: own.noTributes,
      full: slots.noFreeTribute,
      proposed: slots.tributeProposed,
      unnamed: slots.tributeUnnamed,
    },
    signal: {
      title: own.signals,
      label: own.signalsLabel,
      add: slots.addSignal,
      none: own.noSignals,
      full: slots.noFreeSignal,
      proposed: slots.signalProposed,
      unnamed: slots.signalUnnamed,
    },
  } as const satisfies Record<Kind, unknown>;
  /** One list of the tab: its heading with „Dodaj”, the note a refused press says, its rows. */
  const section = (kind: Kind) => {
    const said = kindWords[kind];
    const box = element('section', 'editor-signals__section');
    const head = element('div', 'editor-signals__head');
    const title = element('h3', 'on-section');
    write(title, said.title);
    const add = button('on-button', GLYPH.plus);
    add.append(own.add);
    add.setAttribute('aria-label', said.add);
    const note = createNote();
    note.clearsOnLeaving(add);
    add.addEventListener('click', () => addThing(kind, note));
    head.append(title, add);
    const rows = element('ul', 'editor-signals__list');
    rows.setAttribute('aria-label', said.label);
    const empty = element('p', 'editor-note');
    write(empty, said.none);
    box.append(head, note.element, rows, empty);
    list.append(box);
    const keyboard = keyboardFocusWithin(rows);
    rows.addEventListener('keydown', (event) => {
      if (!keyboard(event)) return;
      const ids = script()[LISTS[kind]].map((each) => each.id);
      const at = chosen === null ? -1 : ids.indexOf(chosen);
      const next = ids[lineWalk(event.key, at, ids.length) ?? -1];
      if (next === undefined) return;
      event.preventDefault();
      choose(next);
      rowOf(next)?.focus();
    });
    return { add, rows, empty };
  };
  const sections = { tribute: section('tribute'), signal: section('signal') } as const;

  const rowOf = (id: string): HTMLButtonElement | null =>
    [...list.querySelectorAll<HTMLButtonElement>('.editor-signals__row')].find(
      (row) => row.dataset.id === id,
    ) ?? null;

  /** The rows of `kind`, the chosen one current and the list's one tab stop. */
  function drawRows(kind: Kind): void {
    const { rows, empty, add } = sections[kind];
    const things: readonly Thing[] = script()[LISTS[kind]];
    const focused =
      document.activeElement instanceof HTMLElement ? document.activeElement.dataset.id : undefined;
    const stop = things.some((each) => each.id === chosen) ? chosen : things[0]?.id;
    rows.replaceChildren(
      ...things.map((thing) => {
        const row = button('editor-signals__row');
        row.dataset.id = thing.id;
        const name = element('b', '');
        write(name, thing.label ?? kindWords[kind].unnamed);
        const slot = element('small', '');
        write(slot, formatMessage(slots.slot, { slot: thing.slot }));
        const count = rulesNaming(index, thing.id);
        const state = element('span', 'editor-signals__state');
        write(
          state,
          count === 0
            ? own.noRules
            : formatMessage(pluralForm(count, words.rules.list.rules, tag), { count }),
        );
        row.append(name, slot, state);
        setAttribute(row, 'aria-current', String(thing.id === chosen));
        row.tabIndex = thing.id === stop ? 0 : -1;
        row.addEventListener('click', () => choose(thing.id));
        const item = element('li', '');
        item.append(row);
        return item;
      }),
    );
    setHidden(empty, things.length > 0);
    // Every slot taken refuses „Dodaj”, its reason in the tooltip and in the note a press says.
    const full = !hasFreeSlot(script(), LISTS[kind]);
    setDisabled(add, full);
    setTip(add, full ? kindWords[kind].full : kindWords[kind].add);
    if (focused !== undefined) rowOf(focused)?.focus({ preventScroll: true });
  }

  // ---------- the forms ----------
  const detail = element('div', 'editor-signals__detail');
  const intro = notBuiltCard(own.introTitle, own.intro).card;
  const tributes = createTributeForm({
    words: words.rules,
    reading,
    index,
    goods: deps.goods,
    script,
    languageTag: bcp47Tag(model.meta.language).toUpperCase(),
    rename,
    delete: askToDelete,
    open: deps.openLine,
    showAll: (tribute) => showAll('tribute', tribute),
    folder: deps.folder,
    folderName: deps.folderName,
    addOpening,
    addWaiting: (tribute) =>
      addLinedRule(
        formatMessage(own.paidRuleName, { name: nameOf(tribute) }),
        { list: 'conditions', line: { op: 'PayTribute', tribute: tribute.id } },
        'paidRule',
      ),
  });
  const signals = createSignalForm({
    words: words.rules,
    reading,
    index,
    script,
    rename,
    delete: askToDelete,
    open: deps.openLine,
    showAll: (signal) => showAll('signal', signal),
    addSending: (signal) =>
      addLinedRule(
        formatMessage(own.sendingRuleName, { name: nameOf(signal) }),
        { list: 'actions', line: { op: 'SetExternalFlag', player: null, signal: signal.id, flag: true } },
        'sendingRule',
      ),
  });
  detail.append(intro, tributes.element, signals.element);

  function rename(id: ThingId, typed: string) {
    const edit = setSlotThingLabel(script(), id, typed);
    if (edit.refused === null) deps.commit(edit);
    return edit.refused;
  }
  function showAll(kind: Kind, thing: Thing): void {
    deps.showUsers({ referent: thing.id, kind, name: thing.label ?? kindWords[kind].unnamed });
  }
  /** Write the opening rule of `opening.tribute`; the rule made, or null, said in a toast, once the rule
   *  or text ids ran out. */
  function addOpening(opening: TributeOpening, folder: FolderId): RuleId | null {
    const current = script();
    const at = current.folders.findIndex((each) => each.id === folder);
    const holder = current.folders[at];
    const tribute = current.tributes.find((each) => each.id === opening.tribute);
    const label =
      tribute === undefined ? undefined : formatMessage(own.opening.ruleName, { name: nameOf(tribute) });
    // A name a rule cannot carry whole leaves the rule unnamed.
    const named = label !== undefined && Label.safeParse(label).success ? label : undefined;
    const place = { folder, at: holder?.rules.length ?? 0 };
    const edit = addTributeOpening(current, scope.strings, model.meta.language, opening, place, named);
    if (edit.rule === null) {
      deps.toast(words.shell.noFreeId);
      return null;
    }
    deps.commitText(edit);
    const folderText =
      holder === undefined ? '' : formatMessage(values.quoted, { text: deps.folderName(holder, at) });
    deps.toast(formatMessage(own.opening.added, { rule: reading.title(edit.rule), folder: folderText }));
    return edit.rule;
  }

  /** A new rule at the end of the folder a new rule goes into, named `label` where a rule can carry it,
   *  holding `line` alone; opened on the Reguły tab with the keyboard on that line. */
  function addLinedRule(label: string, line: ListedLine, step: LinedRuleStep): void {
    const current = script();
    const folder = current.folders.find((each) => each.id === deps.folder()) ?? current.folders.at(-1);
    if (folder === undefined) return;
    const named = Label.safeParse(label).success ? label : undefined;
    const edit = addRuleWith(current, { folder: folder.id, at: folder.rules.length }, named, line, step);
    if (edit.rule === null) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    deps.commit(edit);
    deps.openLine({ rule: edit.rule, list: line.list, index: 0, skipped: false });
  }

  /** A new tribute or signal under the first „Trybut n” no other has, opened with its name selected. */
  function addThing(kind: Kind, note: ReturnType<typeof createNote>): void {
    const proposed = freeLabel(script()[LISTS[kind]], (number) =>
      formatMessage(kindWords[kind].proposed, { number }),
    );
    const made = (kind === 'tribute' ? addTribute : addSignal)(script(), proposed);
    if (made.id === null) {
      if (made.refused === 'noFreeSlot') note.say(kindWords[kind].full);
      else deps.toast(made.refused === 'listFull' ? slots.listFull : words.shell.noFreeId);
      return;
    }
    chosen = made.id;
    deps.commit(made);
    formOf(kind).focusName();
  }

  /** The row beside `id` in its list, else the first of either list, which opens once it goes. */
  function besides(id: ThingId): ThingId | null {
    const kind = kindOf(id);
    const rows: readonly Thing[] = kind === undefined ? [] : script()[LISTS[kind]];
    const at = rows.findIndex((each) => each.id === id);
    return rows[at + 1]?.id ?? rows[at - 1]?.id ?? null;
  }

  function askToDelete(id: ThingId): void {
    const thing = thingOf(id);
    const kind = kindOf(id);
    if (thing === undefined || kind === undefined) return;
    const lines: NamingLine[] = index
      .usesOf(id)
      .flatMap((use) => (use.where === 'line' ? [{ rule: use.rule, list: use.list, index: use.index }] : []));
    const waiting = kind === 'signal' && signalWaits(script(), thing.slot).length > 0;
    const run = (): void => {
      const next = besides(id);
      const tribute = script().tributes.find((each) => each.id === id);
      if (tribute !== undefined) tributes.forget(tribute);
      chosen = next;
      deps.commit(deleteFromScript(script(), id));
      draw();
      const deleted = kind === 'tribute' ? own.deleting.deletedTribute : own.deleting.deletedSignal;
      deps.toast(formatMessage(deleted, { name: nameOf(thing) }));
      (next === null ? sections[kind].add : rowOf(next))?.focus();
    };
    if (lines.length === 0 && !waiting) {
      run();
      return;
    }
    dialog = openThingDeleteDialog({
      words: words.rules,
      localeTag: tag,
      closeLabel: messages().hud.shell.close,
      scale: deps.scale(),
      title: formatMessage(kind === 'tribute' ? own.deleting.tribute : own.deleting.signal, {
        name: nameOf(thing),
      }),
      confirm: kind === 'tribute' ? own.deleting.confirmTribute : own.deleting.confirmSignal,
      lines,
      line: reading.namingLine,
      waits: waiting ? thing.slot : null,
      deleted: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  const formOf = (kind: Kind) => (kind === 'tribute' ? tributes : signals);

  function choose(id: ThingId): void {
    chosen = id;
    draw();
  }

  /** What the lists and the form were drawn from. */
  let drawnFrom: readonly unknown[] = [];
  function draw(): void {
    const current = script();
    // A tribute or signal that went leaves the first one of either list open.
    if (chosen === null || kindOf(chosen) === undefined)
      chosen = current.tributes[0]?.id ?? current.signals[0]?.id ?? null;
    const from = [current, scope.strings, scope.briefing, chosen];
    if (from.every((each, at) => each === drawnFrom[at])) return;
    const moved = chosen !== drawnFrom[from.length - 1];
    drawnFrom = from;
    for (const kind of KINDS) drawRows(kind);
    // A row chosen anew, a new one among them, scrolls into its list's view.
    if (moved && chosen !== null) rowOf(chosen)?.scrollIntoView({ block: 'nearest' });
    const tribute = current.tributes.find((each) => each.id === chosen);
    const signal = current.signals.find((each) => each.id === chosen);
    setHidden(intro, tribute !== undefined || signal !== undefined);
    setHidden(tributes.element, tribute === undefined);
    setHidden(signals.element, signal === undefined);
    if (tribute !== undefined) tributes.show(tribute);
    if (signal !== undefined) signals.show(signal);
  }

  /** The first rule of `before` that `now` lacks. */
  function goneRule(before: ScriptDocument, now: ScriptDocument): RuleId | null {
    const kept = new Set(now.folders.flatMap((folder) => folder.rules.map((each) => each.id)));
    return before.folders.flatMap((folder) => folder.rules).find((each) => !kept.has(each.id))?.id ?? null;
  }
  /** Whether rule `rule` of `of` has a line that names `id`. */
  function ruleNames(of: ScriptDocument, rule: RuleId, id: ThingId): boolean {
    const found = of.folders.flatMap((folder) => folder.rules).find((each) => each.id === rule);
    return [...(found?.conditions ?? []), ...(found?.actions ?? [])].some(
      (line) => line.op !== 'raw' && THING_FIELDS.some((name) => storedIn(line, name) === id),
    );
  }

  return {
    list,
    detail,
    show(visible) {
      if (visible) draw();
    },
    open(id) {
      const kind = kindOf(id);
      if (kind === undefined) return;
      chosen = id;
      deps.reveal();
      draw();
      if (kind === 'tribute' && !tributes.opened()) tributes.focusOpening();
      else formOf(kind).focusName();
    },
    travelled(before, now, here, rule) {
      for (const kind of KINDS) {
        const was: readonly Thing[] = before[LISTS[kind]];
        const is: readonly Thing[] = now[LISTS[kind]];
        if (was === is) continue;
        if (!here && rule !== null) return false;
        const old = new Set(was);
        const made = is.find((each) => !old.has(each));
        if (made !== undefined) {
          chosen = made.id;
          deps.reveal();
          draw();
          formOf(kind).focusName();
          return true;
        }
        if (!here) return false;
        draw();
        (chosen === null ? sections[kind].add : rowOf(chosen))?.focus();
        return true;
      }
      if (!here || chosen === null) return false;
      const kind = kindOf(chosen);
      // An undo that took a rule away changed no rule of `now`.
      const touched = rule ?? goneRule(before, now);
      if (kind === undefined || touched === null) return false;
      if (!ruleNames(before, touched, chosen) && !ruleNames(now, touched, chosen)) return false;
      draw();
      if (!formOf(kind).focusRule(touched)) {
        if (kind === 'tribute') tributes.focusOpening();
        else signals.focusName();
      }
      return true;
    },
    dialog: () => dialog,
  };
}
