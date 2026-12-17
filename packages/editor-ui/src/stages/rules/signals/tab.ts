import { freeLabel, type MapModel, type MapScopeModel } from '@open-northland/editor/model';
import { signalWaitUsers } from '@open-northland/editor/players';
import {
  type AnyCounter,
  addCounter,
  addRuleWith,
  addSignal,
  addTribute,
  addTributeOpening,
  type CounterMove,
  conditionNames,
  countersOfEveryMap,
  deleteCounter,
  GAP,
  goalUses,
  hasFreeSlot,
  isSharedCounter,
  type LinedRuleStep,
  type ListedLine,
  labelTaken,
  type OptionDraft,
  optionCount,
  type PlanUse,
  type ScriptEdit,
  type ScriptEdits,
  type ScriptIndex,
  setCounterStart,
  setCounterValues,
  setPerSeat,
  setThingLabel,
  shareCounter,
  signalWaits,
  type TextScriptEdit,
  type ThingLine,
  type TributeOpening,
  unshareCounter,
  writeCounterOption,
} from '@open-northland/editor/rules';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  CounterRef,
  type Folder,
  type FolderId,
  idNumber,
  Label,
  type RuleId,
  type ScriptDocument,
  type SignalId,
  TributeId,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { TributeGoodChoice } from '../../../reading/choices.js';
import { counterNumber } from '../../../reading/counters.js';
import type { RuleReading } from '../../../reading/reading.js';
import { askWords, tributeAsks } from '../../../reading/tribute-asks.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { UseCandidate } from '../list/use-candidates.js';
import { ruleRefusalText } from '../refusal.js';
import { createThingTab, listChange, type ThingEdits, type ThingTab } from '../things/tab.js';
import { createCounterForm } from './counter-form.js';
import { createElsewhereUses } from './elsewhere.js';
import { createSignalForm } from './signal-form.js';
import { createTributeForm } from './tribute-form.js';
import './signals.css';
import { shownLabel } from '../../../reading/names.js';
import { shownMapText } from '../../../shell/map-text.js';

/** What a tab lists, and the script list of each kind. */
export type SignalsTabKind = 'tribute' | 'signal' | 'counter';
type Kind = SignalsTabKind;
const LISTS = { tribute: 'tributes', signal: 'signals', counter: 'counters' } as const satisfies Record<
  Kind,
  keyof ScriptDocument
>;

/** The words of deleting a thing of each kind, by their keys among the deleting words. */
const DELETING_WORDS = {
  tribute: { title: 'tribute', confirm: 'confirmTribute', deleted: 'deletedTribute' },
  signal: { title: 'signal', confirm: 'confirmSignal', deleted: 'deletedSignal' },
  counter: { title: 'counter', confirm: 'confirmCounter', deleted: 'deletedCounter' },
} as const satisfies Record<Kind, unknown>;

type Tribute = ScriptDocument['tributes'][number];
/** A thing one of the tabs lists: a tribute, a signal or a counter. */
export type SignalsTabThing = Tribute | ScriptDocument['signals'][number] | AnyCounter;
type Thing = SignalsTabThing;
const isTribute = (thing: Thing): thing is Tribute => TributeId.safeParse(thing.id).success;
const isCounter = (thing: Thing): thing is AnyCounter => CounterRef.safeParse(thing.id).success;
/** The list of a script without counters, one array so two such scripts list the same. */
const NO_THINGS: readonly Thing[] = [];
/** The counters main script `main` shares with every map. */
const sharedOf = (main: ScriptDocument): readonly Thing[] => main.sharedCounters ?? NO_THINGS;
/** The things of `kind` in `script`; a script without counters lists none. */
const listOf = (script: ScriptDocument, kind: Kind): readonly Thing[] => script[LISTS[kind]] ?? NO_THINGS;

export interface SignalsTabDeps {
  /** The kind this tab lists. */
  readonly kind: SignalsTabKind;
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The goods a tribute may ask for. */
  readonly goods: readonly TributeGoodChoice[];
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit a change of several maps' scripts as one undo step. */
  readonly commitScripts: (edits: ScriptEdits) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Open rule `rule` on the Reguły tab, the keyboard on its goal text. */
  readonly openGoal: (rule: RuleId) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Show the map of scope `subMap` with rule `rule` open in Reguły. */
  readonly openRuleIn: (subMap: MapScopeModel['subMap'], rule: RuleId) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** How the rule list names folder `folder`, the `at`-th. */
  readonly folderName: (folder: Folder, at: number) => string;
}

/** The form of the tab's kind, as the tab asks it. */
interface KindForm {
  readonly element: HTMLElement;
  show(thing: Thing): void;
  focusName(): void;
  /** Put the keyboard where the form of a thing opened from elsewhere takes it. */
  focusOpened(): void;
  focusRule(rule: RuleId): boolean;
  forget?(thing: Thing): void;
}

/**
 * The „Trybuty”, „Sygnały” or „Liczniki” tab, by `deps.kind`: the things of that kind in the map shown,
 * with „Dodaj” and, per row, the name, its number and „14 reguł” or „bez reguł”; the chosen one's form
 * beside them. A tribute no rule opens yet opens on its opening rule's first field.
 */
export function createSignalsTab(deps: SignalsTabDeps): ThingTab<SignalsTabThing> {
  const { words, model, reading, index } = deps;
  const own = words.rules.signals;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const { scope, kind } = deps;
  const script = (): ScriptDocument => scope.script;
  const main = (): ScriptDocument => model.main.script;
  /** A tribute without a name is titled by what it asks; null for a signal or a tribute that asks none. */
  const titleOf = (thing: Thing): string | null =>
    isTribute(thing) ? tributeAsks(index, thing.id, reading.names, askWords(words.rules)) : null;

  /** What deleting signal `id` does to the computer plans: the conditions that wait for it go and what
   *  named them is left to fill in. */
  function signalDeletion(id: SignalId): { readonly notes: readonly string[] } {
    const current = script();
    const slot = idNumber(id);
    const emptied: string[] = [];
    for (const plan of current.computer) {
      const users = signalWaitUsers(plan, id);
      const seat = reading.names.seatText(plan.seat);
      const named = conditionNames(plan, reading.context);
      // A combined condition and a delay have an id of their own.
      const condition = (at: number) => {
        const row = plan.conditions[at];
        const held = row === undefined || row.kind === 'signalRaised' ? undefined : named(row.id);
        return formatMessage(own.deleting.seatRow, { seat, row: held ?? GAP });
      };
      emptied.push(
        ...users.conditions.map(condition),
        ...users.tasks.map((at) =>
          formatMessage(own.deleting.seatRow, {
            seat,
            row: formatMessage(words.players.plan.taskName, { number: at + 1 }),
          }),
        ),
      );
    }
    const waits = signalWaits(current, id).map((wait) =>
      formatMessage(own.wait, { seat: reading.names.seatText(wait.seat), slot }),
    );
    if (waits.length === 0) return { notes: [] };
    return {
      notes: [
        formatMessage(own.deleting.waits, { conditions: waits.join(values.list) }),
        ...(emptied.length === 0
          ? []
          : [formatMessage(own.deleting.emptied, { rows: emptied.join(values.list) })]),
      ],
    };
  }

  /** A tribute or a signal as running text names it: „„Okup””, or „nr 3” without a name. */
  const nameOf = (thing: Thing): string =>
    thing.label === undefined
      ? formatMessage(slots.slot, { slot: idNumber(thing.id) })
      : formatMessage(values.quoted, { text: shownMapText(thing.label) });
  const kindWords = {
    tribute: {
      full: slots.noFreeTribute,
      proposed: slots.tributeProposed,
      unnamed: slots.tributeUnnamed,
      lead: own.tributeLead,
      section: {
        title: own.tributes,
        add: { ...own.addMenu.tribute, icon: THING_GLYPH.tribute },
        none: own.noTributes,
      },
    },
    signal: {
      full: slots.noFreeSignal,
      proposed: slots.signalProposed,
      unnamed: slots.signalUnnamed,
      lead: own.signalLead,
      section: {
        title: own.signals,
        add: { ...own.addMenu.signal, icon: THING_GLYPH.signal },
        none: own.noSignals,
      },
    },
    counter: {
      full: slots.listFull,
      proposed: slots.counterProposed,
      unnamed: slots.counterUnnamed,
      lead: own.counterLead,
      section: {
        title: own.counters,
        add: { ...own.addMenu.counter, icon: THING_GLYPH.counter },
        none: own.noCounters,
      },
    },
  } as const satisfies Record<Kind, unknown>;

  const said = kindWords[kind];

  /** A counter's name is its own among every counter the map's rules may name, a shared one's among those
   *  of every map, and a shared one goes from every map at once. */
  const counterEdits: ThingEdits = {
    rename(id, typed) {
      const counter = CounterRef.parse(id);
      const shared = isSharedCounter(counter);
      const home = shared ? main() : script();
      return labelTaken(shared ? countersOfEveryMap(model) : reading.counters(), typed.trim(), counter)
        ? 'taken'
        : setThingLabel(home, counter, typed);
    },
    delete: (id) => deps.commitScripts(deleteCounter(model, scope.subMap, CounterRef.parse(id))),
  };

  return createThingTab<Kind, Thing>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    // The tab lists nothing yet: what its kind of thing is.
    const intro = noteCard(said.section.title, said.lead);
    const tributeForm = (): KindForm => {
      const form = createTributeForm({
        words: words.rules,
        reading,
        index,
        goods: deps.goods,
        script,
        languageTag: bcp47Tag(model.meta.language).toUpperCase(),
        rename: actions.rename,
        delete: actions.delete,
        perSeat: (id, on) => deps.commit(setPerSeat(script(), id, on)),
        open: deps.openLine,
        showAll,
        folder: deps.folder,
        folderName: deps.folderName,
        addOpening,
        addWaiting: (tribute) =>
          addLinedRule(
            formatMessage(own.paidRuleName, { name: nameOf(tribute) }),
            { list: 'conditions', line: { kind: 'tributePaid', tribute: tribute.id } },
            'paidRule',
          ),
      });
      return {
        element: form.element,
        show: (thing) => isTribute(thing) && form.show(thing),
        focusName: form.focusName,
        focusOpened: () => (form.opened() ? form.focusName() : form.focusOpening()),
        focusRule: form.focusRule,
        forget: (thing) => isTribute(thing) && form.forget(thing),
      };
    };
    const signalForm = (): KindForm => {
      const form = createSignalForm({
        words: words.rules,
        reading,
        index,
        script,
        rename: actions.rename,
        delete: actions.delete,
        open: deps.openLine,
        openPlan: deps.openPlan,
        showAll,
        addSending: (signal) =>
          addLinedRule(
            formatMessage(own.sendingRuleName, { name: nameOf(signal) }),
            { list: 'actions', line: { kind: 'setSignal', seat: null, signal: signal.id, raised: true } },
            'sendingRule',
          ),
      });
      return {
        element: form.element,
        show: (thing) => !isTribute(thing) && !isCounter(thing) && form.show(thing),
        focusName: form.focusName,
        focusOpened: form.focusName,
        focusRule: form.focusRule,
      };
    };
    const counterForm = (): KindForm => {
      const form = createCounterForm({
        words: words.rules,
        reading,
        index,
        rename: actions.rename,
        delete: actions.delete,
        start: (id, start) => deps.commit(setCounterStart(homeOf(id), id, start)),
        perSeat: (id, on) => deps.commit(setPerSeat(homeOf(id), id, on)),
        values: (id, values) => deps.commit(setCounterValues(homeOf(id), id, values)),
        option: {
          text: (id) => scope.texts.texts[id]?.[model.meta.language] ?? '',
          offered: scope.subMap === null,
          count: () => optionCount(main()),
          write: writeOption,
        },
        sharable: () => model.subMaps.size > 0,
        share: (id) => moveCounter(shareCounter(model, scope.subMap, id), null),
        unshare: (id) => moveCounter(unshareCounter(model, scope.subMap, id), own.unshared),
        elsewhere: createElsewhereUses({ words, model, scope, openRuleIn: deps.openRuleIn }),
        open: deps.openLine,
        openGoal: deps.openGoal,
        openPlan: deps.openPlan,
        showAll,
      });
      return {
        element: form.element,
        show: (thing) => isCounter(thing) && form.show(thing),
        focusName: form.focusName,
        focusOpened: form.focusName,
        focusRule: form.focusRule,
      };
    };
    const form = { tribute: tributeForm, signal: signalForm, counter: counterForm }[kind]();
    detail.append(intro, form.element);

    /** The script that lists counter `id`: the main one for a shared counter. */
    function homeOf(id: CounterRef): ScriptDocument {
      return isSharedCounter(id) ? main() : script();
    }
    /** Give counter `id` the option typed, or none; said in a toast once the text ids ran out. */
    function writeOption(id: CounterRef, option: OptionDraft | null): void {
      const edit = writeCounterOption(model.main, id, model.meta.language, option);
      if (edit.refused === null) deps.commitText(edit);
      else deps.toast(ruleRefusalText(words, edit.refused));
    }
    /** Write the counter shared or made each map's own, which stays the one shown; `said` goes to a toast. */
    function moveCounter(move: CounterMove<CounterRef>, said: string | null): void {
      if (move.id === null) {
        if (move.refused === 'taken') deps.toast(own.shareTaken);
        else if (move.refused !== null) deps.toast(refusalText(words, move.refused));
        return;
      }
      deps.commitScripts(move);
      actions.choose(move.id);
      if (said !== null) deps.toast(said);
    }
    function showAll(thing: Thing): void {
      deps.showUsers({ referent: thing.id, kind, name: shownLabel(thing.label) ?? said.unnamed });
    }
    /** Write the opening rule of `opening.tribute`; the rule made, or null, said in a toast, once the
     *  rule or text ids ran out. */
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
      const edit = addTributeOpening(current, scope.texts, model.meta.language, opening, place, named);
      if (edit.rule === null) {
        deps.toast(ruleRefusalText(words, edit.refused ?? 'noFreeId'));
        return null;
      }
      deps.commitText(edit);
      const folderText =
        holder === undefined ? '' : formatMessage(values.quoted, { text: deps.folderName(holder, at) });
      deps.toast(formatMessage(own.opening.added, { rule: reading.title(edit.rule), folder: folderText }));
      return edit.rule;
    }

    /** A new rule at the end of the folder a new rule goes into, named `label` where a rule can carry
     *  it, holding `line` alone; opened on the Reguły tab with the keyboard on that line. */
    function addLinedRule(label: string, line: ListedLine, step: LinedRuleStep): void {
      const current = script();
      const folder = current.folders.find((each) => each.id === deps.folder()) ?? current.folders.at(-1);
      if (folder === undefined) return;
      const named = Label.safeParse(label).success ? label : undefined;
      const edit = addRuleWith(current, { folder: folder.id, at: folder.rules.length }, named, line, step);
      if (edit.rule === null) {
        deps.toast(ruleRefusalText(words, edit.refused ?? 'noFreeId'));
        return;
      }
      deps.commit(edit);
      deps.openLine({ rule: edit.rule, list: line.list, index: 0, skipped: false });
    }

    /** A new thing of the tab's kind under the first „Trybut n” no other has. */
    function addThing(_kind: Kind, note: Note, made: (id: Thing['id']) => void): void {
      const proposed = freeLabel(kind === 'counter' ? reading.counters() : listOf(script(), kind), (number) =>
        formatMessage(said.proposed, { number }),
      );
      const edit =
        kind === 'counter'
          ? addCounter(script(), proposed)
          : (kind === 'tribute' ? addTribute : addSignal)(script(), proposed);
      if (edit.id === null) {
        if (edit.refused === 'noFreeSlot') note.say(said.full);
        else if (edit.refused !== null) deps.toast(refusalText(words, edit.refused));
        return;
      }
      deps.commit(edit);
      made(edit.id);
    }

    return {
      label: said.section.title,
      kinds: [kind],
      sections: {
        tribute: kindWords.tribute.section,
        signal: kindWords.signal.section,
        counter: kindWords.counter.section,
      },
      sources: (of, mainThen = main()) =>
        kind === 'counter' ? [listOf(of, kind), sharedOf(mainThen)] : [listOf(of, kind)],
      kindOf: () => kind,
      row: (thing) => ({
        name: shownLabel(thing.label) ?? titleOf(thing) ?? said.unnamed,
        detail: isCounter(thing)
          ? counterNumber(thing.id, slots)
          : formatMessage(slots.slot, { slot: idNumber(thing.id) }),
      }),
      ...(kind === 'counter' ? { edits: counterEdits } : {}),
      // Every slot taken refuses „Dodaj”, its reason in the tooltip and in the note a press says.
      refusal: (of: ScriptDocument) =>
        kind === 'counter' || hasFreeSlot(of, LISTS[kind]) ? null : said.full,
      add: addThing,
      detail: {
        element: detail,
        show(thing) {
          setHidden(intro, thing !== null);
          setHidden(form.element, thing === null);
          if (thing !== null) form.show(thing);
        },
        focusOpened: () => form.focusOpened(),
        focusName: () => form.focusName(),
        focusChanged: () => form.focusName(),
        focusRule: (rule) => form.focusRule(rule),
      },
      changed(before, now, mains) {
        const was = listOf(before, kind);
        const is = listOf(now, kind);
        if (kind !== 'counter') return was === is ? null : listChange(was, is);
        const shared = { was: sharedOf(mains.before), is: sharedOf(mains.now) };
        if (was === is && shared.was === shared.is) return null;
        return listChange([...was, ...shared.was], [...is, ...shared.is]);
      },
      deleting(thing) {
        const leaning = isTribute(thing) || isCounter(thing) ? null : signalDeletion(thing.id);
        const deleting = DELETING_WORDS[kind];
        // A goal text that prints the counter loses it with no line to empty.
        const goals = isCounter(thing) ? goalUses(index, thing.id).map((use) => reading.title(use.rule)) : [];
        const everywhere = isSharedCounter(thing.id) ? [own.deleting.everywhere] : [];
        return {
          title: formatMessage(own.deleting[deleting.title], { name: nameOf(thing) }),
          confirm: own.deleting[deleting.confirm],
          deleted: formatMessage(own.deleting[deleting.deleted], { name: nameOf(thing) }),
          lines: own.deleting.lines,
          notes: [
            ...everywhere,
            ...(leaning?.notes ?? []),
            ...(goals.length === 0
              ? []
              : [formatMessage(own.deleting.counterGoals, { rules: goals.join(values.list) })]),
          ],
          ...(kind === 'counter' ? { computer: own.deleting.counterComputer } : {}),
        };
      },
      documents: () => [scope.texts, scope.briefing, model.main.script, model.meta],
      forget: (thing) => form.forget?.(thing),
    };
  });
}
