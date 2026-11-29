import { MISSION_BEHAVIOUR, MISSION_CHEST_KINDS } from '@open-northland/data';
import {
  type PageId,
  type RuleId,
  storedIn,
  type TextId,
  type TributeId,
} from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel, StageId } from '@open-northland/editor/model';
import {
  EQUIPMENT_FIELD,
  filledSlot,
  isPeopleLine,
  ownText,
  RAW_LINE_TOKENS_MAX,
  type RawLineEdit,
  rawLineText,
  readRawLine,
  restingSlot,
  type ScriptEdit,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  setLine,
  setRawLine,
  slotPick,
  slotValue,
  type TextScriptEdit,
  TRAIT_PRESETS,
} from '@open-northland/editor/rules';
import { startLoops } from '@open-northland/editor/sub-maps';
import { type NewPage, type TextEdit, writtenText } from '@open-northland/editor/texts';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import {
  createPreviewButtons,
  type GameSoundPlayer,
  type PreviewButtons,
} from '../../../shell/game-sound.js';
import { createNote } from '../../../shell/note.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import type { EquipmentContent } from '../../objects/owned/equipment.js';
import type { ContentChoices } from '../addons/choices.js';
import type { GuardedMap, RuleMarks } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import { createSharedTextLine } from '../shared-text.js';
import { type ChoiceEntry, choiceList } from './choice-list.js';
import type { Pending, SlotEditing, SlotTarget } from './editing.js';
import { type SlotChoice, slotChoices } from './entries.js';
import { equipmentParts } from './equipment.js';
import { maskChecklist, typedScriptLine, typedText, wordRow } from './inputs.js';
import { createSlotMakers, wide } from './makers.js';
import { rawLineNames } from './raw-names.js';
import { typedPart } from './typed.js';
import './slots.css';

/** How long the keyboard rests on an entry of the map's before the map brings it into view, in ms. */
const PEEK_DWELL_MS = 400;
/** The keys that lead from the panel into its first control. */
const INTO_KEYS: ReadonlySet<string> = new Set(['ArrowDown', 'Home']);

export interface SlotMenuDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly choices: ContentChoices;
  readonly frame: () => HTMLElement;
  readonly scale: () => number;
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Commit an edit of the main map's script with the page `made` adds, as one undo step. */
  readonly commitPage: (edit: ScriptEdit, made: TextEdit) => void;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  readonly openStage: (stage: StageId) => void;
  /** Open briefing page `page` in Teksty i pliki, leaving the trail `trail` back here, where `back`
   *  gives the keyboard back. */
  readonly openPage: (page: PageId, trail: string, back: () => void) => void;
  /** Open text `text`'s row in Teksty i pliki, leaving the trail `trail` back here, where `back` gives
   *  the keyboard back. */
  readonly openText: (text: TextId, trail: string, back: () => void) => void;
  /** Open tribute `id`'s form. */
  readonly openTribute: (id: TributeId) => void;
  /** Open place or group `id` in its tab. */
  readonly openThing: (id: string) => void;
  readonly toast: (text: string) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The map's lattice, which bounds a typed position. */
  readonly nodes: NodeGrid;
  /** The visible box a slot's popover keeps inside: the scrolled column of the opened rule. */
  readonly area: () => HTMLElement;
  /** The player a sound's list plays its entries through. */
  readonly sounds: GameSoundPlayer;
  /** What the equipment of a line that gives people offers, as the Obiekty stage offers it. */
  readonly equipment: EquipmentContent;
}

/** The popovers of the opened rule's slots, one open at a time. */
export interface SlotMenus {
  open(target: SlotTarget): void;
  /** Open the briefing page the target's slot names in Teksty i pliki, as its popover's first entry. */
  follow(target: SlotTarget): void;
  /** Close a slot's popover, as when another rule opens. */
  close(): void;
  /** The popover or dialog of a slot while one is open, which takes the keys. */
  current(): { close(): void } | null;
  dispose(): void;
}

/**
 * The popover of each slot of the opened rule: a list, a
 * typed value, a text, a few words or a checklist, as the slot's kind takes, and what leads on from
 * there; every pick is one undo step, the keyboard then back on the slot. An optional part that shows
 * can be left out again.
 */
export function createSlotMenus(deps: SlotMenuDeps): SlotMenus {
  const { words, model, reading } = deps;
  const slots = words.rules.slots;
  const { names } = reading;
  const { scope } = deps;
  const makers = createSlotMakers(deps);
  let popover: Popover | null = null;
  /** The value typed into the open popover, which leaving it takes. */
  let pending: Pending | null = null;
  /** Set while the author leaves the popover: an edit made then keeps the keyboard where it went. */
  let leaving = false;
  /** The wait before the map brings an entry the keyboard rests on into view. */
  let dwell: ReturnType<typeof setTimeout> | undefined;
  /** Brings back the view the popover opened with, once a rest of the keyboard moved it; a choice
   *  keeps the view where it went. */
  let viewBack: (() => void) | null = null;
  const stopDwell = (): void => {
    clearTimeout(dwell);
    dwell = undefined;
  };
  /** The popover goes with a choice made: the view stays where the author looked. */
  const chosen = (): void => {
    viewBack = null;
  };

  /** The target's line as the script holds it now, or null once it is gone or another line stands at
   *  its index. */
  const found = (target: SlotTarget): SlotLine | null => {
    const line = deps.index.rule(target.rule)?.rule[target.list][target.index];
    if (line === undefined || line.op === 'raw' || line.op !== target.op) return null;
    // The line stands in the list it was read from.
    return { list: target.list, line } as SlotLine;
  };
  /** The tokens of the raw line at the target, or null once another line stands there. */
  const rawAt = (target: SlotTarget): readonly string[] | null => {
    const line = deps.index.rule(target.rule)?.rule[target.list][target.index];
    return line?.op === 'raw' ? line.tokens : null;
  };
  /** What the toast says after a raw line was written: whether it became a sentence and why not, and
   *  what the game makes of a count of values its words do not take. */
  const rawSaid = (edit: RawLineEdit, opcode: string): string => {
    const { opened } = words.rules;
    const parts =
      edit.outcome === null || edit.outcome === 'typed'
        ? [opened.rawTyped]
        : [formatMessage(opened.rawKept[edit.outcome], { opcode })];
    const { counted } = edit;
    if (counted !== null)
      parts.push(
        formatMessage(counted.got < counted.expected ? opened.rawFilled : opened.rawDropped, {
          expected: counted.expected,
          got: counted.got,
        }),
      );
    return joinSentences(words.shell, parts);
  };
  /** Write `tokens` into the raw line at the target as one step, once the names a line the editor reads
   *  is lifted with are there, and say what became of it. */
  function writeRaw(target: SlotTarget, tokens: readonly string[]): void {
    chosen();
    closeMenu();
    const was = rawAt(target);
    if (was === null || JSON.stringify(was) === JSON.stringify(tokens)) {
      if (!leaving) target.refocus();
      return;
    }
    const away = leaving;
    void rawLineNames().then((names) => {
      // The names may come after the author changed the rules: the line must still stand raw there.
      if (rawAt(target) === null) return;
      const held = {
        texts: new Set(Object.keys(scope.strings.texts)),
        pages: new Set(scope.briefing.pages.map((page) => page.id)),
      };
      const edit = setRawLine(scope.script, target.rule, target.list, target.index, tokens, names, held);
      if (edit.script === scope.script) return;
      deps.commit(edit);
      deps.toast(rawSaid(edit, tokens[0] ?? ''));
      if (!away) target.refocus();
    });
  }
  /** The popover of a raw line: its text, word for word, to correct, in a field as wide as the line. */
  function rawContent(target: SlotTarget, tokens: readonly string[]): HTMLElement[] {
    const { opened } = words.rules;
    const refused = createNote();
    const text = typedScriptLine({
      label: target.noun,
      text: rawLineText(tokens),
      done: slots.typed.done,
      take: (typed) => {
        const read = readRawLine(typed);
        if ('refused' in read) {
          refused.say(formatMessage(opened.rawRefused[read.refused], { max: RAW_LINE_TOKENS_MAX }));
          return false;
        }
        writeRaw(target, read.tokens);
        return true;
      },
      leave: () => {
        closeMenu();
        target.refocus();
      },
    });
    pending = text.pending;
    const note = element('p', 'editor-note');
    write(note, opened.rawNote);
    // The names load while the author types, so a kept text writes at once.
    void rawLineNames();
    return [text.element, refused.element, note];
  }

  /** The play buttons of the open sound list, whose sound stops when the popover goes. */
  let previews: PreviewButtons | null = null;
  const silence = (): void => {
    if (previews === null) return;
    previews.dispose();
    previews = null;
    deps.sounds.stop();
  };
  const closeMenu = (): void => {
    stopDwell();
    // A popover the author is leaving hands the keyboard back to nobody.
    if (!leaving) popover?.close();
    popover?.dispose();
    popover = null;
    pending = null;
    silence();
  };
  /** Commit the edit `change` makes of the target's line as it is now, none where it changes nothing,
   *  then give the slot the keyboard unless the author is leaving for another control. */
  const edit = (target: SlotTarget, change: (slot: SlotLine) => ScriptEdit | null): void => {
    chosen();
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const made = change(now);
    if (made !== null) deps.commit(made);
    if (!leaving) target.refocus();
  };
  const editingOf = (target: SlotTarget, slot: SlotLine): SlotEditing => ({
    target,
    slot,
    value: slotValue(slot, target.field),
    put: (values, made) =>
      edit(target, (now) => {
        const filled = filledSlot(now, values, names);
        // A value the line holds already, typed again or chosen again, is no undo step.
        if (made === undefined && JSON.stringify(filled.line) === JSON.stringify(now.line)) return null;
        const line = setLine(made?.script ?? scope.script, target.rule, target.index, filled);
        return made === undefined ? line : { ...line, base: made.base, step: made.step };
      }),
    putPage: (made) => writePage(target, made),
    leaveFor(go) {
      chosen();
      closeMenu();
      go();
    },
    leave() {
      closeMenu();
      target.refocus();
    },
    typing(value) {
      pending = value;
    },
  });
  /** The author left the popover: a value typed into it is taken, and one it refuses keeps the popover
   *  open with its reason said. Whether the popover may close. */
  const left = (): boolean => {
    const typed = pending;
    if (typed === null || !typed.changed()) return true;
    leaving = true;
    try {
      return typed.take();
    } finally {
      leaving = false;
    }
  };

  /** The text slot's line names a text reading `typed`, written into the map's texts in the same step. */
  function writeText(target: SlotTarget, named: TextId | null, typed: string): void {
    chosen();
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const written = writtenText(scope.strings, named ?? undefined, model.meta.language, typed);
    if (written.refused !== null) {
      deps.toast(words.shell.noFreeId);
      if (!leaving) target.refocus();
      return;
    }
    const line = filledSlot(now, { [target.field]: written.id ?? null }, names);
    const changed = setLine(scope.script, target.rule, target.index, line);
    deps.commitText({ ...changed, baseStrings: scope.strings, records: written.records });
    if (!leaving) target.refocus();
  }

  /** The page slot's line names page `made`, which the same step makes; whether the line was there. */
  function writePage(target: SlotTarget, made: NewPage): boolean {
    chosen();
    closeMenu();
    const now = found(target);
    if (now === null) return false;
    const line = filledSlot(now, { [target.field]: made.page }, names);
    deps.commitPage(setLine(scope.script, target.rule, target.index, line), made.edit);
    return true;
  }

  /** The list of a list kind, its chosen entry the one the slot holds; a sound's entries each with a
   *  play button and, under the list, the line that says a sound could not play. */
  const listOf = (editing: SlotEditing, entries: readonly SlotChoice[], pick: SlotPick): HTMLElement[] => {
    const { slot, value, target } = editing;
    const holds = (entry: SlotChoice): boolean =>
      entry.value === value &&
      Object.entries(entry.with ?? {}).every(([field, held]) => storedIn(slot.line, field) === held);
    const failed = element('p', 'editor-note');
    const played =
      pick.kind === 'sound' ? createPreviewButtons(deps.sounds, words.shell.preview, failed) : null;
    previews = played;
    const items: ChoiceEntry[] = entries.map((entry) => {
      const { value: id } = entry;
      return {
        label: entry.label,
        ...(entry.section === undefined ? {} : { section: entry.section }),
        ...(entry.detail === undefined ? {} : { detail: entry.detail }),
        ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
        ...(entry.refused === undefined ? {} : { refused: entry.refused }),
        chosen: holds(entry),
        pick: () => editing.put({ [target.field]: entry.value, ...entry.with }),
        ...(played === null || typeof id !== 'number'
          ? {}
          : {
              beside: () => {
                const control = played.button();
                control.show({ sound: { kind: 'sound', id }, name: entry.label, silent: slots.soundSilent });
                return control.element;
              },
            }),
      };
    });
    // An entry of the map's places or groups the author rests on lights on the map; the keyboard
    // resting on one brings it into view after a while, the pointer passing over never moves the view.
    const peek =
      pick.kind === 'place' || pick.kind === 'group'
        ? (at: number | null, by: 'pointer' | 'keyboard') => {
            stopDwell();
            const id = at === null ? null : String(entries[at]?.value);
            deps.marks.peek(id);
            if (id === null || by === 'pointer') return;
            dwell = setTimeout(() => {
              viewBack ??= deps.map.keepView();
              deps.marks.bring(id);
            }, PEEK_DWELL_MS);
          }
        : undefined;
    const list = choiceList(items, slots, target.noun, peek);
    return played === null ? [list] : [list, failed];
  };

  /** What the popover holds for a slot of kind `pick`: the way to the page it names, its list, its
   *  typed value, its words. */
  function content(editing: SlotEditing, pick: SlotPick): HTMLElement[] {
    const { slot, value, target } = editing;
    // The sub-maps' starts are read once a list, whatever the number of sub-maps it offers.
    const loopOf = pick.kind === 'map' ? startLoops(model, scope.subMap) : () => null;
    const source = {
      script: scope.script,
      index: deps.index,
      pages: scope.briefing.pages,
      subMaps: model.meta.subMaps.map(({ id }) => {
        const loop = loopOf(id);
        const title = reading.names.subMap(id) ?? id;
        return loop === null
          ? { id }
          : {
              id,
              refused:
                loop === 'itself'
                  ? words.subMaps.slot.itself
                  : formatMessage(words.subMaps.slot.loop, { title }),
            };
      }),
      choices: deps.choices,
      reading,
      words: words.rules,
    };
    const parts: HTMLElement[] = [];
    const follow = makers.follow(editing, pick);
    if (follow !== null) parts.push(wide(slots.openPage, follow, true));
    const entries = slotChoices(pick, source, slot);
    if (entries !== null) parts.push(...listOf(editing, entries, pick));
    const typed = typedPart(deps, editing, pick);
    if (typed !== null) parts.push(typed);
    const put = (field: unknown) => () => editing.put({ [target.field]: field });
    switch (pick.kind) {
      case 'text': {
        const { language } = model.meta;
        // A copy of its own the slot takes while the popover is open becomes the text it writes.
        let named = typeof value === 'string' ? (value as TextId) : null;
        const text = typedText({
          label: target.noun,
          text: named === null ? '' : (scope.strings.texts[named]?.[language] ?? ''),
          tag: bcp47Tag(language).toUpperCase(),
          done: slots.typed.done,
          take: (typedText) => writeText(target, named, typedText),
          leave: editing.leave,
        });
        editing.typing(text.pending);
        const refused = createNote();
        const shared = createSharedTextLine(words.rules.opened.shared, () => {
          const { rule, list, index, field } = target;
          const edit = ownText(scope.script, scope.strings, { rule, at: 'line', list, index, field });
          if (edit.refused !== null) {
            refused.say(words.shell.noFreeId);
            return;
          }
          deps.commitText(edit);
          const [copy] = edit.records.keys();
          named = copy ?? named;
          // What the author typed stays in the field, which keeps the keyboard as the line goes.
          text.input.focus();
          shared.show(1);
        });
        shared.show(named === null ? 0 : reading.places(named));
        const line = element('p', 'editor-note');
        write(line, slots.textNote);
        parts.push(text.element, shared.element, refused.element, line);
        if (named !== null) parts.push(wide(words.rules.opened.writeInTexts, () => toTexts(editing)));
        break;
      }
      case 'stance':
        parts.push(
          wordRow(
            pick.stances.map((stance) => ({
              label: names.stance(stance),
              chosen: value === stance,
              pick: put(stance),
            })),
            target.noun,
          ),
        );
        break;
      case 'infoLine':
        parts.push(
          wordRow(
            Array.from({ length: pick.lines }, (_, line) => ({
              label: String(line + 1),
              chosen: value === line,
              pick: put(line),
            })),
            target.noun,
          ),
        );
        break;
      case 'traits':
      case 'chests': {
        const traits = pick.kind === 'traits';
        const bits = traits ? MISSION_BEHAVIOUR : MISSION_CHEST_KINDS;
        const labels: Readonly<Record<string, string>> = traits
          ? words.rules.vocabulary.traits
          : words.rules.vocabulary.chests;
        parts.push(
          maskChecklist({
            label: target.noun,
            value: typeof value === 'number' ? value : 0,
            bits: Object.entries(bits).map(([name, flag]) => ({ flag, label: labels[name] ?? name })),
            presets: traits
              ? TRAIT_PRESETS.map(({ mask, name }) => ({ mask, label: labels[name] ?? name }))
              : [],
            presetsLabel: slots.presets,
            done: slots.typed.done,
            signed: pick.signed,
            take: (mask) => editing.put({ [target.field]: mask }),
          }),
        );
        break;
      }
      default:
        break;
    }
    parts.push(...makers.parts(editing, pick));
    if (target.optional?.shown === true) {
      parts.push(
        wide(slots.leaveOut, () =>
          edit(target, (now) =>
            setLine(scope.script, target.rule, target.index, restingSlot(now, target.field, names)),
          ),
        ),
      );
    }
    return parts;
  }

  /** The popover of the equipment of the line that gives people at the target; nothing for another
   *  line. A pick keeps the author in it: it opens again on the line as drawn after the edit. */
  function equipmentOf(target: SlotTarget, slot: SlotLine): HTMLElement[] {
    const rule = deps.index.rule(target.rule)?.rule;
    if (rule === undefined || !isPeopleLine(slot.line)) return [];
    return equipmentParts(deps, rule, target, slot.line, () => {
      chosen();
      closeMenu();
      if (!target.reopen()) target.refocus();
    });
  }

  /** Open the text slot's text in Teksty i pliki, where its translations are written; the text typed into
   *  the popover is written first, as leaving it writes it, and a text it refuses keeps it open. */
  function toTexts({ target, leaveFor }: SlotEditing): void {
    if (!left()) return;
    const now = found(target);
    const text = now === null ? null : storedIn(now.line, target.field);
    leaveFor(() => {
      if (typeof text === 'string') deps.openText(text as TextId, reading.title(target.rule), target.refocus);
      else target.refocus();
    });
  }

  return {
    follow(target) {
      // A value typed into another slot's popover is taken as leaving it takes it; one it refuses keeps
      // that popover open, the author still there.
      if (popover?.open === true && !left()) return;
      const slot = found(target);
      if (slot !== null) makers.follow(editingOf(target, slot), slotPick(slot, target.field))?.();
    },
    open(target) {
      closeMenu();
      const raw = target.op === 'raw' ? rawAt(target) : null;
      const slot = found(target);
      if (slot === null && raw === null) return;
      const title = target.noun.charAt(0).toLocaleUpperCase(bcp47Tag()) + target.noun.slice(1);
      const kind = raw === null ? 'editor-slot-menu' : 'editor-slot-menu editor-slot-menu--raw';
      const opened = createPopover(deps.frame(), target.anchor, kind, title, {
        host: target.host,
        within: deps.area,
        leaving: left,
        hidden: () => {
          stopDwell();
          deps.marks.preview(null);
          deps.marks.peek(null);
          viewBack?.();
          viewBack = null;
          silence();
        },
      });
      popover = opened;
      const heading = element('h3', 'on-section');
      write(heading, title);
      const { body } = opened;
      body.append(
        heading,
        ...(raw !== null
          ? rawContent(target, raw)
          : slot === null
            ? []
            : target.field === EQUIPMENT_FIELD
              ? equipmentOf(target, slot)
              : content(editingOf(target, slot), slotPick(slot, target.field))),
      );
      // From the panel itself the arrows lead into it.
      body.addEventListener('keydown', (event) => {
        if (event.target !== body || !INTO_KEYS.has(event.key)) return;
        const first = body.querySelector<HTMLElement>('input, button');
        if (first === null) return;
        event.preventDefault();
        first.focus();
      });
      opened.toggle();
      const held = body.querySelector<HTMLElement>('[aria-pressed="true"]');
      held?.scrollIntoView({ block: 'nearest' });
      // A list's search takes the keyboard at once, else the entry the slot holds, else a field to type
      // in: a typed value beside a list is the other way to fill the slot.
      const search = body.querySelector<HTMLInputElement>('input[type="search"]');
      const field =
        search ?? (held === null ? body.querySelector<HTMLInputElement>('input[type="text"]') : null);
      if (field === null) held?.focus();
      field?.focus();
      field?.select();
    },
    close: closeMenu,
    current: () => makers.dialog() ?? (popover?.open === true ? popover : null),
    dispose() {
      makers.dialog()?.close();
      closeMenu();
    },
  };
}
