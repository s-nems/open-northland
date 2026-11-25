import { MISSION_BEHAVIOUR, MISSION_CHEST_KINDS } from '@open-northland/data';
import { type RuleId, storedIn, type TextId } from '@open-northland/data/map-format';
import type { MapModel, StageId } from '@open-northland/editor/model';
import {
  filledSlot,
  restingSlot,
  type ScriptEdit,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  setLine,
  slotPick,
  slotText,
  type TextScriptEdit,
  TRAIT_PRESETS,
} from '@open-northland/editor/rules';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag } from '../../../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import type { ContentChoices } from '../addons/choices.js';
import type { RuleMarks, RulesMap } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import { type ChoiceEntry, choiceList } from './choice-list.js';
import type { SlotEditing, SlotTarget } from './editing.js';
import { type SlotChoice, slotChoices } from './entries.js';
import { maskChecklist, typedText, wordRow } from './inputs.js';
import { createSlotMakers } from './makers.js';
import { typedPart } from './typed.js';
import './slots.css';

/** Info lines read 1 to 5 from the top. */
const INFO_LINES = 5;
const STANCES = ['friend', 'neutral', 'enemy'] as const;
/** The keys that lead from the panel into its first control. */
const INTO_KEYS: ReadonlySet<string> = new Set(['ArrowDown', 'Home']);

export interface SlotMenuDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly choices: ContentChoices;
  readonly frame: () => HTMLElement;
  readonly scale: () => number;
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
  readonly openStage: (stage: StageId) => void;
  readonly toast: (text: string) => void;
  readonly map: RulesMap;
  readonly marks: RuleMarks;
  /** The map's lattice, which bounds a typed position. */
  readonly nodes: NodeGrid;
  /** The visible box a slot's popover keeps inside: the scrolled column of the opened rule. */
  readonly area: () => HTMLElement;
}

/** The popovers of the opened rule's slots, one open at a time. */
export interface SlotMenus {
  open(target: SlotTarget): void;
  /** The popover or dialog of a slot while one is open, which takes the keys. */
  current(): { close(): void } | null;
  dispose(): void;
}

/**
 * The popover of each slot of the opened rule (UI.md "Opened rule", RULES.md section 4): a list, a
 * typed value, a text, a few words or a checklist, as the slot's kind takes, and what leads on from
 * there; every pick is one undo step, the keyboard then back on the slot. An optional part that shows
 * can be left out again.
 */
export function createSlotMenus(deps: SlotMenuDeps): SlotMenus {
  const { words, model, reading } = deps;
  const slots = words.rules.slots;
  const { names } = reading;
  const scope = model.main;
  const makers = createSlotMakers(deps);
  let popover: Popover | null = null;

  /** The target's line as the script holds it now, or null once it is gone. */
  const found = (target: SlotTarget): SlotLine | null => {
    const line = deps.index.rule(target.rule)?.rule[target.list][target.index];
    if (line === undefined || line.op === 'raw') return null;
    // The line stands in the list it was read from.
    return { list: target.list, line } as SlotLine;
  };
  const closeMenu = (): void => {
    popover?.close();
    popover?.dispose();
    popover = null;
  };
  /** Commit the edit `change` makes of the target's line as it is now, then give the slot the keyboard. */
  const edit = (target: SlotTarget, change: (slot: SlotLine) => ScriptEdit): void => {
    closeMenu();
    const now = found(target);
    if (now === null) return;
    deps.commit(change(now));
    target.refocus();
  };
  const editingOf = (target: SlotTarget, slot: SlotLine): SlotEditing => ({
    target,
    slot,
    value: storedIn(slot.line, target.field),
    put: (values, made) =>
      edit(target, (now) => {
        const line = setLine(
          made?.script ?? scope.script,
          target.rule,
          target.index,
          filledSlot(now, values, names),
        );
        return made === undefined ? line : { ...line, base: made.base, step: made.step };
      }),
    leaveFor(go) {
      closeMenu();
      go();
    },
  });

  /** The text slot's line names a text reading `typed`, written into the map's texts in the same step. */
  function writeText(target: SlotTarget, named: TextId | null, typed: string): void {
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const written = slotText(scope.strings, named, model.meta.language, typed);
    const line = filledSlot(now, { [target.field]: written.text }, names);
    const changed = setLine(scope.script, target.rule, target.index, line);
    deps.commitText({ ...changed, baseStrings: scope.strings, records: written.records });
    target.refocus();
  }

  /** The list of a list kind, its chosen entry the one the slot holds. */
  const listOf = (editing: SlotEditing, entries: readonly SlotChoice[]): HTMLElement => {
    const { slot, value, target } = editing;
    const holds = (entry: SlotChoice): boolean =>
      entry.value === value &&
      Object.entries(entry.with ?? {}).every(([field, held]) => storedIn(slot.line, field) === held);
    const items: ChoiceEntry[] = entries.map((entry) => ({
      label: entry.label,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
      chosen: holds(entry),
      pick: () => editing.put({ [target.field]: entry.value, ...entry.with }),
    }));
    return choiceList(items, slots, target.noun);
  };

  /** What the popover holds for a slot of kind `pick`: its list, its typed value, its words. */
  function content(editing: SlotEditing, pick: SlotPick): HTMLElement[] {
    const { slot, value, target } = editing;
    const source = {
      script: scope.script,
      pages: scope.briefing.pages,
      subMaps: model.meta.subMaps,
      choices: deps.choices,
      reading,
      words: words.rules,
    };
    const parts: HTMLElement[] = [];
    const entries = slotChoices(pick, slot, source);
    if (entries !== null) parts.push(listOf(editing, entries));
    const typed = typedPart(deps, editing, pick);
    if (typed !== null) parts.push(typed);
    const put = (field: unknown) => () => editing.put({ [target.field]: field });
    switch (pick.kind) {
      case 'text': {
        const { language } = model.meta;
        const named = typeof value === 'string' ? (value as TextId) : null;
        const text = typedText({
          label: target.noun,
          text: named === null ? '' : (scope.strings.texts[named]?.[language] ?? ''),
          tag: bcp47Tag(language).toUpperCase(),
          done: slots.typed.done,
          take: (typedText) => writeText(target, named, typedText),
        });
        const line = element('p', 'editor-note');
        write(line, slots.textNote);
        parts.push(text.element, line);
        break;
      }
      case 'stance':
        parts.push(
          wordRow(
            STANCES.map((stance) => ({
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
            Array.from({ length: INFO_LINES }, (_, line) => ({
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
            take: (mask) => editing.put({ [target.field]: mask }),
          }).element,
        );
        break;
      }
      default:
        break;
    }
    parts.push(...makers.parts(editing, pick));
    if (target.optional?.shown === true) {
      const leave = button('on-button editor-slot-menu__wide');
      write(leave, slots.leaveOut);
      leave.addEventListener('click', () =>
        edit(target, (now) =>
          setLine(scope.script, target.rule, target.index, restingSlot(now, target.field, names)),
        ),
      );
      parts.push(leave);
    }
    return parts;
  }

  return {
    open(target) {
      closeMenu();
      const slot = found(target);
      if (slot === null) return;
      const pick = slotPick(slot, target.field);
      const title = target.noun.charAt(0).toLocaleUpperCase(bcp47Tag()) + target.noun.slice(1);
      const opened = createPopover(deps.frame(), target.anchor, 'editor-slot-menu', title, {
        host: target.host,
        within: deps.area,
        hidden: () => deps.marks.preview(null),
      });
      popover = opened;
      const heading = element('h3', 'on-section');
      write(heading, title);
      const { body } = opened;
      body.append(heading, ...content(editingOf(target, slot), pick));
      // From the panel itself the arrows lead into it.
      body.addEventListener('keydown', (event) => {
        if (event.target !== body || !INTO_KEYS.has(event.key)) return;
        const first = body.querySelector<HTMLElement>('input, button');
        if (first === null) return;
        event.preventDefault();
        first.focus();
      });
      opened.toggle();
      // A field to type in takes the keyboard at once; a list's search does too.
      const field = body.querySelector<HTMLInputElement>('input[type="text"], input[type="search"]');
      field?.focus();
      field?.select();
    },
    current: () => makers.dialog() ?? (popover?.open === true ? popover : null),
    dispose() {
      makers.dialog()?.close();
      closeMenu();
    },
  };
}
