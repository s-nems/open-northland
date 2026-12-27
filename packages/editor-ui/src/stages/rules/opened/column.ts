import type { ProblemRow } from '@open-northland/editor/check';
import type { MapModel, MapScopeModel, StageId } from '@open-northland/editor/model';
import {
  addEntry,
  type CatalogueSearch,
  catalogueSearch,
  duration,
  equipmentOffer,
  GAP,
  goalSentence,
  type PacedEdit,
  repeatTimes,
  type ScriptEdit,
  type ScriptIndex,
  sentenceText,
  type TextScriptEdit,
  takesNoSecondTime,
} from '@open-northland/editor/rules';
import type { TextEdit } from '@open-northland/editor/texts';
import { bcp47Tag, currentLocale, formatMessage, type PluralForms, pluralForm } from '@open-northland/i18n';
import type { PageId, Rule, RuleId, TextId, TributeId } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { nodeBounds } from '@open-northland/world-view/picking';
import { editorSeats, rowScope, rowSentence } from '../../../check/sentence.js';
import type { FilmPreview } from '../../../controls/film-preview.js';
import { type EditorMessages, loadEditorMessages } from '../../../i18n/index.js';
import type { GuardedMap, RuleMarks } from '../../../marks/rule-marks.js';
import type { ContentChoices } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import type { LineList } from '../../../rule-lines/lines.js';
import type { GameSoundPlayer } from '../../../shell/game-sound.js';
import type { Clothing } from '../../../units/clothing.js';
import type { EquipmentContent } from '../../objects/owned/equipment.js';
import type { HousePicture } from '../../objects/picker/kind-picker.js';
import { openPicker, type Picker } from '../picker/picker.js';
import { holdsEquipment } from '../slots/equipment.js';
import { createSlotMenus } from '../slots/menu.js';
import { type CarriedLine, createRuleEditor } from './editor.js';
import { openMarchChainDialog } from './march-chain.js';

/** The language the picker's search also matches, beside the author's. */
const SEARCH_LOCALE = 'eng';
const LINE_TABLES = { conditions: 'goals', actions: 'results' } as const;
const OTHER_LIST = { conditions: 'actions', actions: 'conditions' } as const;

/** The Check stage's rows the opened rule says itself, each with a link to its control. */
const SAID_BY_REMARKS: ReadonlySet<string> = new Set([
  'rules.neverSwitchedOn',
  'rules.repeatWithoutPause',
  'rules.pauseUnpaced',
]);

export interface RuleColumnDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** Commit an edit of the main map's script as one undo step. */
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit of the main map's script and texts as one undo step. */
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Commit an edit of the main map's script with the briefing page it names, as one undo step. */
  readonly commitPage: (edit: ScriptEdit, made: TextEdit) => void;
  /** What the slots offer from the content. */
  readonly choices: ContentChoices;
  /** The editor's frame, which a slot's popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which the picker's own plane takes. */
  readonly scale: () => number;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  /** Copy rule `id` right below it and open the copy. */
  readonly duplicate: (id: RuleId) => void;
  /** Ask about deleting rule `id`. */
  readonly delete: (id: RuleId) => void;
  /** Hears of the line of the opened rule a drag carries, and of null once the drag ended. */
  readonly carry: (line: CarriedLine | null) => void;
  /** Whether `rule` is off at the start and nothing brings it into play (`outOfPlay`). */
  readonly outOfPlay: (rule: Rule) => boolean;
  /** Open another stage of the editor. */
  readonly openStage: (stage: StageId) => void;
  /** Open briefing page `page` in Teksty i pliki, with the trail `trail` back to the slot `back`
   *  refocuses. */
  readonly openPage: (page: PageId, trail: string, back: () => void) => void;
  /** Open text `text`'s row in Teksty i pliki, with the trail `trail` back to the control `back`
   *  refocuses. */
  readonly openText: (text: TextId, trail: string, back: () => void) => void;
  /** Open tribute `id`'s form, made from a slot whose line waits for it or withdraws it. */
  readonly openTribute: (id: TributeId) => void;
  /** Open place or group `id` in its tab. */
  readonly openThing: (id: string) => void;
  readonly map: GuardedMap;
  /** What the map shows of the open rule. */
  readonly marks: RuleMarks;
  /** The visible box of the column, which a slot's popover keeps inside. */
  readonly area: () => HTMLElement;
  /** The player a sound slot's list plays its entries through. */
  readonly sounds: GameSoundPlayer;
  readonly filmPreview: FilmPreview;
  /** Paints the picture of a building's look, which a building slot's list shows. */
  readonly housePicture: HousePicture;
  /** What the column shows while no rule is open: „Gotowe reguły”. */
  readonly nothingOpen: HTMLElement;
  /** What the equipment of a line that gives people offers, as the Obiekty stage offers it. */
  readonly equipment: EquipmentContent;
  /** The looks a people group may wear, which a clothing slot offers. */
  readonly clothing: Clothing;
}

/** The right column of the Reguły stage: the opened rule, or what opens there while none is. */
export interface RuleColumn {
  readonly element: HTMLElement;
  /** Show rule `id`, or with null what opens here. */
  show(id: RuleId | null): void;
  /** Read the map's problems: the Check stage's remarks about the open rule. */
  showProblems(rows: readonly ProblemRow[]): void;
  /** Put the keyboard in the open rule's name. */
  focusName(): void;
  /** Put the keyboard on line `at` of the open rule's `list`. */
  focusLine(list: LineList, at: number, field?: string | null): void;
  /** Put the keyboard on the open rule's control with focus key `key`, else on its name. */
  focusControl(key: string): void;
  /** The picker, or a slot's popover or dialog, while it is open. */
  picker(): { close(): void } | null;
  /** The form goes out of view: a slot's popover still open on a value it refused goes with it. */
  closeMenu(): void;
  dispose(): void;
}

/**
 * The opened rule with its picker: a picked entry is one undo step, the keyboard then on the new line;
 * an edit that changes how a repeating rule is paced says so in a toast.
 */
export function createRuleColumn(deps: RuleColumnDeps): RuleColumn {
  const { words, model, reading, index } = deps;
  const opened = words.rules.opened;
  const { scope } = deps;
  const script = () => scope.script;
  let shown: RuleId | null = null;
  let picker: Picker | null = null;
  /** The sentences of the Check stage's warning rows, by the rule of the main map each is about. */
  let checks: ReadonlyMap<string, readonly string[]> = new Map();

  const { nothingOpen } = deps;
  const slots = createSlotMenus({
    words,
    model,
    scope,
    reading,
    index,
    choices: deps.choices,
    frame: deps.frame,
    scale: deps.scale,
    commit: deps.commit,
    commitText: deps.commitText,
    commitPage: deps.commitPage,
    select: deps.select,
    openStage: deps.openStage,
    openPage: deps.openPage,
    openText: deps.openText,
    openTribute: deps.openTribute,
    openThing: deps.openThing,
    toast: deps.toast,
    map: deps.map,
    marks: deps.marks,
    nodes: nodeBounds(scope.terrain),
    area: deps.area,
    sounds: deps.sounds,
    filmPreview: deps.filmPreview,
    housePicture: deps.housePicture,
    equipment: deps.equipment,
    clothing: deps.clothing,
  });
  const holds = (job: string) => holdsEquipment(deps.equipment, job);
  const editor = createRuleEditor({
    words,
    reading,
    index,
    script,
    strings: () => scope.texts,
    language: () => model.meta.language,
    model,
    documents: () => [scope.script, scope.texts, scope.briefing, model.meta, model.main.script],
    commit: deps.commit,
    commitText: deps.commitText,
    commitPaced,
    select: deps.select,
    duplicate: deps.duplicate,
    carry: deps.carry,
    delete: deps.delete,
    pick: (id, list) => openRulePicker(id, list, ''),
    openSlot: (target) => slots.open(target),
    frame: deps.frame,
    area: deps.area,
    followSlot: (target) => slots.follow(target),
    shower: (stored) => deps.marks.shower(stored),
    outOfPlay: deps.outOfPlay,
    openText: deps.openText,
    openThing: deps.openThing,
    toast: deps.toast,
    mergeMarches: (rule, line) =>
      openMarchChainDialog(
        {
          words,
          reading,
          script,
          commit: deps.commit,
          toast: deps.toast,
          scale: deps.scale,
          marks: deps.marks,
        },
        rule,
        line,
      ),
    equipment: {
      offer: (line) => equipmentOffer(model.meta, line, holds, reading.names),
      refused: {
        text: words.rules.slots.equipment.convertedMark,
        tip: words.rules.slots.equipment.converted,
      },
    },
  });
  const column = element('div', 'editor-rules__opened');
  column.append(nothingOpen, editor.element);

  function show(id: RuleId | null): void {
    // A slot's popover belongs to the rule it opened on.
    if (id !== shown) slots.close();
    shown = id;
    deps.marks.showRule(id);
    setHidden(nothingOpen, id !== null);
    setHidden(editor.element, id === null);
    if (id !== null) editor.show(id, checks.get(id) ?? []);
  }

  /**
   * Commit an edit that may change the pace of rule `id`, and say in a toast how it did, naming the
   * line that came or went: `removed` where the author took a line out, else the pause the editor wrote
   * or took out.
   */
  function commitPaced(edit: PacedEdit, id: RuleId, removed?: string): void {
    const before = index.rule(id)?.rule;
    const pause = before === undefined ? null : reading.pause(before);
    deps.commit(edit);
    const time = duration(reading.context.checkSeconds, reading.context);
    switch (edit.pause) {
      case 'added': {
        // The pause the editor wrote is the last condition, read as a pause even where it stands alone.
        const last = index.rule(id)?.rule.conditions.at(-1);
        const text =
          last === undefined ? GAP : sentenceText(goalSentence(last, reading.context, 'pause'), GAP);
        deps.toast(formatMessage(opened.paused, { pause: text }));
        return;
      }
      case 'removed':
        deps.toast(formatMessage(opened.pauseRemoved, { pause: removed ?? pause ?? GAP }));
        return;
      case 'unpaced': {
        const line = removed ?? pause;
        deps.toast(
          line === null
            ? formatMessage(opened.pauseUnpaced, { time })
            : formatMessage(opened.pauseUnpacedRemoved, { line, time }),
        );
        return;
      }
      case null:
        return;
    }
  }

  // The picker's search matches English too, once its words have loaded.
  let english: EditorMessages | null = null;
  let search: CatalogueSearch | null = null;
  if (currentLocale() !== SEARCH_LOCALE) {
    void loadEditorMessages(SEARCH_LOCALE).then(
      (loaded) => {
        english = loaded;
        search = null;
      },
      // Without its words the search keeps to the author's language.
      () => undefined,
    );
  }
  const pickerSearch = (): CatalogueSearch => {
    if (search !== null) return search;
    const tag = bcp47Tag(SEARCH_LOCALE);
    const plural = (count: number, forms: PluralForms) => pluralForm(count, forms, tag);
    const others =
      english === null ? [] : [{ ...reading.context, vocabulary: english.rules.vocabulary, plural }];
    search = catalogueSearch([reading.context, ...others]);
    return search;
  };

  /** The picker of a new line of `list` in rule `id`, its search holding `query`. A rule that repeats on
   *  an interval takes no second one: its `timePassed` entry leads to that interval. */
  function openRulePicker(id: RuleId, list: LineList, query: string): void {
    const rule = index.rule(id)?.rule;
    if (rule === undefined) return;
    const { interval } = repeatTimes(rule);
    const line = interval === undefined ? undefined : rule.conditions[interval];
    const seconds = line?.kind === 'timePassed' ? line.seconds : null;
    const refused = list === 'conditions' && takesNoSecondTime(rule);
    picker = openPicker({
      words,
      table: LINE_TABLES[list],
      search: pickerSearch(),
      context: reading.context,
      scale: deps.scale(),
      query,
      interval: refused ? (seconds === null ? GAP : duration(seconds, reading.context)) : null,
      add(entry) {
        const before: readonly unknown[] = index.rule(id)?.rule[list] ?? [];
        commitPaced(addEntry(script(), id, entry), id);
        // Every line the edit kept is the object it was, so the first new one is where the line went.
        const after: readonly unknown[] = index.rule(id)?.rule[list] ?? [];
        const added = after.findIndex((each, at) => each !== before[at]);
        editor.focusLine(list, added < 0 ? after.length - 1 : added);
      },
      changeInterval() {
        if (interval !== undefined) editor.focusLine('conditions', interval);
      },
      other: (typed) => openRulePicker(id, OTHER_LIST[list], typed),
      closed() {
        picker = null;
      },
    });
  }

  return {
    element: column,
    show,
    showProblems(rows) {
      const byRule = new Map<string, string[]>();
      for (const row of rows) {
        if (row.section !== 'warning' || SAID_BY_REMARKS.has(row.check)) continue;
        const sentence = rowSentence(words, row, editorSeats(deps.model, rowScope(row)));
        for (const { subject } of row.findings) {
          if (subject.subMap !== scope.subMap || subject.thing.kind !== 'id') continue;
          const said = byRule.get(subject.thing.id) ?? [];
          if (!said.includes(sentence)) said.push(sentence);
          byRule.set(subject.thing.id, said);
        }
      }
      checks = byRule;
      show(shown);
    },
    focusName: () => editor.focusName(),
    focusLine: (list, at, field) => editor.focusLine(list, at, field),
    focusControl: (key) => editor.focusControl(key),
    picker: () => picker ?? slots.current() ?? editor.options(),
    closeMenu: () => slots.close(),
    dispose() {
      picker?.close();
      slots.dispose();
      editor.dispose();
    },
  };
}
