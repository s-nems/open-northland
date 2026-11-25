import { MISSION_BEHAVIOUR, MISSION_CHEST_KINDS } from '@open-northland/data';
import type { RuleId, ScriptDocument, TextId } from '@open-northland/data/map-format';
import { storedIn } from '@open-northland/data/map-format';
import type { MapModel, StageId } from '@open-northland/editor/model';
import {
  addGroup,
  addPlace,
  addSignal,
  addTribute,
  filledSlot,
  goalSentence,
  joinGroup,
  type NewPlace,
  type NewSlotThing,
  restingSlot,
  resultSentence,
  type ScriptEdit,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  sentenceText,
  setLine,
  slotPick,
  slotText,
  type TextScriptEdit,
  TRAIT_PRESETS,
} from '@open-northland/editor/rules';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import type { ContentChoices } from '../addons/choices.js';
import type { RuleMarks, RulesMap } from '../map-marks.js';
import type { LineList } from '../opened/lines.js';
import { GAP, type RuleReading } from '../reading.js';
import { type ChoiceEntry, choiceList } from './choice-list.js';
import { type SlotChoice, slotChoices } from './entries.js';
import { maskChecklist, typedText, typedValue, wordRow } from './inputs.js';
import { type MapPickDeps, pickMembers, pickPlace, RANGE_MAX } from './map-picks.js';
import { openNameDialog } from './name-dialog.js';
import './slots.css';

/** The largest number a script field holds, and the largest mask. */
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;
/** The vertex colour table's entries a tint names (RULES.md section 4). */
const TINT_MIN = 1;
const TINT_MAX = 255;
/** Info lines read 1 to 5 from the top. */
const INFO_LINES = 5;
const STANCES = ['friend', 'neutral', 'enemy'] as const;
/** The keys that lead from the panel into its first control. */
const INTO_KEYS: ReadonlySet<string> = new Set(['ArrowDown', 'Home']);
/** A separate map's pair of numbers, as the field stores them. */
const PAIR_FIELDS = ['campaign', 'mission'] as const;

/** A slot of the opened rule the author opened. */
export interface SlotTarget {
  readonly rule: RuleId;
  readonly list: LineList;
  /** The line's index; an action row's first line. */
  readonly index: number;
  readonly field: string;
  readonly anchor: HTMLButtonElement;
  /** Where the popover stands in the page, away from the line, whose list takes keys of its own. */
  readonly host: HTMLElement;
  /** The words of the optional part the slot fills, and whether it shows; null for a required slot. */
  readonly optional: { readonly label: string; readonly shown: boolean } | null;
  /** What the slot waits for, as its empty box names it. */
  readonly noun: string;
  /** Give the keyboard back to the slot, drawn anew or not. */
  readonly refocus: () => void;
}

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

/** How a typed value shows: as a match time, shifted to count from one, with a note of its own. */
interface TypedLook {
  readonly clock?: boolean;
  readonly shift?: number;
  readonly hint?: string;
  readonly typing?: (value: number | null) => void;
}

/** A line's slot read anew: what the script holds there now, or null once it is gone. */
type Found = { readonly slot: SlotLine; readonly value: unknown };

/**
 * The popover of each slot of the opened rule (UI.md "Opened rule", RULES.md section 4): a list, a
 * typed value, a text or a few words, as the slot's kind takes; every pick is one undo step, the
 * keyboard then back on the slot. An optional part that shows can be left out again; a new group,
 * tribute or signal is named in a dialog and set in the same step.
 */
export function createSlotMenus(deps: SlotMenuDeps): SlotMenus {
  const { words, model, reading } = deps;
  const slots = words.rules.slots;
  const { names } = reading;
  const scope = model.main;
  let popover: Popover | null = null;
  let dialog: { close(): void } | null = null;

  const found = (target: SlotTarget): Found | null => {
    const line = deps.index.rule(target.rule)?.rule[target.list][target.index];
    if (line === undefined || line.op === 'raw') return null;
    // The line stands in the list it was read from.
    const slot = { list: target.list, line } as SlotLine;
    return { slot, value: storedIn(line, target.field) };
  };
  const closeMenu = (): void => {
    popover?.close();
    popover?.dispose();
    popover = null;
  };

  /** Write `values` into the target's line as one undo step; `made` is the edit that made a new thing
   *  it names, which names the step. */
  function put(target: SlotTarget, values: Readonly<Record<string, unknown>>, made?: ScriptEdit): void {
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const script = made?.script ?? scope.script;
    const edit = setLine(script, target.rule, target.index, filledSlot(now.slot, values, names));
    deps.commit(made === undefined ? edit : { ...edit, base: made.base, step: made.step });
    target.refocus();
  }
  function leaveOut(target: SlotTarget): void {
    closeMenu();
    const now = found(target);
    if (now === null) return;
    deps.commit(setLine(scope.script, target.rule, target.index, restingSlot(now.slot, target.field, names)));
    target.refocus();
  }

  /** Name a new thing in a dialog, then make it and set it in the slot as one step. */
  function askName(
    target: SlotTarget,
    texts: {
      readonly title: string;
      readonly proposed: string;
      readonly confirm: string;
      readonly subtitle?: string;
    },
    make: (script: ScriptDocument, name: string) => ScriptEdit & { readonly id: string | null },
    refused?: string,
  ): void {
    closeMenu();
    dialog = openNameDialog({
      ...texts,
      label: slots.nameLabel,
      cancel: slots.cancel,
      closeLabel: messages().hud.shell.close,
      scale: deps.scale(),
      named: (name) => {
        const made = make(scope.script, name);
        if (made.id === null) {
          if (refused !== undefined) deps.toast(refused);
          return;
        }
        put(target, { [target.field]: made.id }, made);
      },
      closed: () => {
        dialog = null;
        target.refocus();
      },
    });
  }

  const counted = (list: readonly unknown[]) => list.length + 1;
  /** Close the popover, then lead elsewhere. */
  const leaveFor = (go: () => void): void => {
    closeMenu();
    go();
  };
  const pickDeps: MapPickDeps = {
    words: slots,
    map: deps.map,
    marks: deps.marks,
    nodes: deps.nodes,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
  };
  /** The sentence of the target's line, which a pick's banner names. */
  const sentenceOf = (target: SlotTarget): string => {
    const now = found(target);
    if (now === null) return '';
    const { slot } = now;
    const sentence =
      slot.list === 'conditions'
        ? goalSentence(slot.line, reading.context)
        : resultSentence(slot.line, reading.context);
    return sentenceText(sentence, GAP);
  };
  const groupName = (group: { readonly label?: string | undefined; readonly number: number }): string =>
    group.label ?? formatMessage(slots.groupNumber, { number: group.number });
  const extras = (target: SlotTarget, pick: SlotPick, value: unknown): HTMLElement[] => {
    const action = (text: string, run: () => void, primary = false): HTMLButtonElement => {
      const control = button(
        primary ? 'on-button on-button--primary editor-slot-menu__wide' : 'on-button editor-slot-menu__wide',
      );
      write(control, text);
      control.addEventListener('click', run);
      return control;
    };
    const note = (text: string): HTMLElement => {
      const line = element('p', 'editor-note');
      write(line, text);
      return line;
    };
    switch (pick.kind) {
      case 'seat':
        return scope.script.seats.length > 0
          ? []
          : [note(slots.noSeats), action(slots.openPlayers, () => leaveFor(() => deps.openStage('players')))];
      case 'place': {
        const { place } = pick;
        const count = scope.script.places.filter((each) => each.kind === place).length + 1;
        const proposed = formatMessage(slots.proposedPlaces[place], { number: count });
        const made = (spot: NewPlace, name: string): void => {
          const added = addPlace(scope.script, spot, name);
          put(target, { [target.field]: added.id }, added);
        };
        return [
          action(
            slots.picks[place],
            () =>
              leaveFor(() => pickPlace(pickDeps, place, sentenceOf(target), proposed, made, target.refocus)),
            true,
          ),
        ];
      }
      case 'group': {
        const { group } = pick;
        const proposed = formatMessage(slots.groupProposed, { number: counted(scope.script.groups) });
        const held = typeof value === 'string' ? names.group(value) : undefined;
        const members =
          held === undefined
            ? []
            : [
                action(slots.pickMembers, () =>
                  leaveFor(() =>
                    pickMembers(
                      pickDeps,
                      held,
                      formatMessage(words.rules.vocabulary.values.quoted, { text: groupName(held) }),
                      () => scope.script,
                      (unit) => deps.commit(joinGroup(scope.script, unit, held.id)),
                      () => deps.toast(slots.noMember),
                      target.refocus,
                    ),
                  ),
                ),
              ];
        return [
          ...members,
          action(slots.newGroup, () =>
            askName(
              target,
              { title: slots.newGroup, subtitle: slots.groupSubtitle, proposed, confirm: slots.addGroup },
              (script, name) => addGroup(script, group, name),
            ),
          ),
          note(slots.groupHint),
        ];
      }
      case 'tribute': {
        const proposed = formatMessage(slots.tributeProposed, { number: counted(scope.script.tributes) });
        const make = (script: ScriptDocument, name: string): NewSlotThing<string> => addTribute(script, name);
        return [
          action(slots.newTribute, () =>
            askName(
              target,
              { title: slots.newTribute, proposed, confirm: slots.addTribute },
              make,
              slots.noFreeTribute,
            ),
          ),
        ];
      }
      case 'signal': {
        const proposed = formatMessage(slots.signalProposed, { number: counted(scope.script.signals) });
        const make = (script: ScriptDocument, name: string): NewSlotThing<string> => addSignal(script, name);
        return [
          action(slots.newSignal, () =>
            askName(
              target,
              { title: slots.newSignal, proposed, confirm: slots.addSignal },
              make,
              slots.noFreeSignal,
            ),
          ),
        ];
      }
      case 'page':
        return [action(slots.newPage, () => leaveFor(() => deps.openStage('texts')))];
      case 'rule':
        return typeof value === 'string'
          ? [action(slots.goToRule, () => leaveFor(() => deps.select(value as RuleId)))]
          : [];
      case 'map':
        return [note(slots.singlePlayer)];
      default:
        return [];
    }
  };

  /** The list of a list kind, its chosen entry the one the slot holds. */
  const listOf = (
    target: SlotTarget,
    entries: readonly SlotChoice[],
    value: unknown,
    line: SlotLine,
  ): HTMLElement => {
    const holds = (entry: SlotChoice): boolean =>
      entry.value === value &&
      Object.entries(entry.with ?? {}).every(([field, held]) => storedIn(line.line, field) === held);
    const items: ChoiceEntry[] = entries.map((entry) => ({
      label: entry.label,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
      chosen: holds(entry),
      pick: () => put(target, { [target.field]: entry.value, ...entry.with }),
    }));
    return choiceList(items, slots, target.noun);
  };

  /** The typed value of a number kind; null for a kind that takes none. */
  const typedFor = (target: SlotTarget, pick: SlotPick, value: unknown, line: SlotLine) => {
    const held = typeof value === 'number' ? value : null;
    const spec = (min: number, max: number, { clock = false, shift = 0, hint, typing }: TypedLook = {}) =>
      typedValue({
        label: target.noun,
        value: held === null ? null : held + shift,
        min: min + shift,
        max: max + shift,
        clock,
        words: slots.typed,
        ...(hint === undefined ? {} : { hint }),
        ...(typing === undefined ? {} : { typing }),
        done: (typed) => put(target, { [target.field]: typed - shift }),
      });
    switch (pick.kind) {
      case 'number':
        return spec(pick.min, pick.max, { shift: pick.fromOne ? 1 : 0 });
      case 'size': {
        const graphic = storedIn(line.line, 'landscape');
        const largest = deps.choices.landscapes.find((each) => each.slug === graphic)?.largest ?? INT32_MAX;
        return spec(0, largest);
      }
      case 'range': {
        const ring = (range: number | null): void => deps.marks.preview(ringOf(line, range));
        ring(held);
        return spec(0, RANGE_MAX, { hint: formatMessage(slots.rangeNote, { max: RANGE_MAX }), typing: ring });
      }
      case 'time':
        return spec(0, INT32_MAX, { clock: true, hint: slots.timeNote });
      case 'tint':
        return spec(TINT_MIN, TINT_MAX);
      case 'animalTraits':
        return spec(0, UINT32_MAX);
      case 'sound':
        return spec(0, INT32_MAX);
      default:
        return null;
    }
  };

  /**
   * The range of `line` drawn as typed (RULES.md section 4: a ruler round the first group's placement):
   * round the first member placed of the first group the line names, else round its first place.
   */
  const ringOf = (line: SlotLine, range: number | null): PlaceMark | null => {
    if (range === null) return null;
    for (const value of Object.values(line.line)) {
      if (typeof value !== 'string') continue;
      const group = names.group(value);
      const member =
        group === undefined
          ? undefined
          : scope.script.units.find((unit) => 'group' in unit && unit.group === group.id);
      const place = names.place(value);
      const at = member ?? place;
      if (at === undefined) continue;
      const { values } = words.rules.vocabulary;
      const label = formatMessage(reading.context.plural(range, values.hexes), { count: range });
      return { kind: 'area', hx: at.hx, hy: at.hy, size: range, label, lit: true };
    }
    return null;
  };

  /** The two numbers of a separate map. */
  const pairOf = (target: SlotTarget, value: unknown): HTMLElement => {
    const held = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    const root = element('div', 'editor-slot-menu__pair');
    const fields = PAIR_FIELDS.map((name) => {
      const caption = element('span', 'editor-slot-menu__label');
      write(caption, slots.pair[name]);
      const typed = typedValue({
        label: slots.pair[name],
        value: typeof held[name] === 'number' ? held[name] : null,
        min: 0,
        max: INT32_MAX,
        clock: false,
        words: slots.typed,
        done: () => take(),
      });
      root.append(caption, typed.element);
      return typed.input;
    });
    const take = (): void => {
      const [campaign, mission] = fields.map((input) => Number(input.value));
      if (
        campaign === undefined ||
        mission === undefined ||
        fields.some((input) => input.value.trim() === '')
      )
        return;
      put(target, { [target.field]: { campaign, mission } });
    };
    return root;
  };

  function content(target: SlotTarget, pick: SlotPick, found: Found): HTMLElement[] {
    const { slot, value } = found;
    const source = {
      script: scope.script,
      pages: scope.briefing.pages,
      subMaps: model.meta.subMaps,
      choices: deps.choices,
      reading,
      words: words.rules,
    };
    const entries = slotChoices(pick, slot, source);
    const parts: HTMLElement[] = [];
    if (entries !== null) parts.push(listOf(target, entries, value, slot));
    const typed = typedFor(target, pick, value, slot);
    if (typed !== null) parts.push(typed.element);
    switch (pick.kind) {
      case 'map':
        parts.push(pairOf(target, value));
        break;
      case 'text': {
        const language = model.meta.language;
        const named = typeof value === 'string' ? (value as TextId) : null;
        parts.push(
          typedText({
            label: target.noun,
            text: named === null ? '' : (scope.strings.texts[named]?.[language] ?? ''),
            tag: bcp47Tag(language).toUpperCase(),
            done: slots.typed.done,
            take: (typed) => writeText(target, named, typed),
          }).element,
        );
        const line = element('p', 'editor-note');
        write(line, slots.textNote);
        parts.push(line);
        break;
      }
      case 'stance':
        parts.push(
          wordRow(
            STANCES.map((stance) => ({
              label: names.stance(stance),
              chosen: value === stance,
              pick: () => put(target, { [target.field]: stance }),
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
              pick: () => put(target, { [target.field]: line }),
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
            take: (mask) => put(target, { [target.field]: mask }),
          }).element,
        );
        break;
      }
      default:
        break;
    }
    parts.push(...extras(target, pick, value));
    return parts;
  }

  /** The text slot's line names a text reading `typed`, written into the map's texts in the same step. */
  function writeText(target: SlotTarget, named: TextId | null, typed: string): void {
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const written = slotText(scope.strings, named, model.meta.language, typed);
    const edit = setLine(
      scope.script,
      target.rule,
      target.index,
      filledSlot(now.slot, { [target.field]: written.text }, names),
    );
    deps.commitText({ ...edit, baseStrings: scope.strings, records: written.records });
    target.refocus();
  }

  return {
    open(target) {
      closeMenu();
      const now = found(target);
      if (now === null) return;
      const pick = slotPick(now.slot, target.field);
      const title = target.noun.charAt(0).toLocaleUpperCase(bcp47Tag()) + target.noun.slice(1);
      popover = createPopover(deps.frame(), target.anchor, 'editor-slot-menu', title, {
        host: target.host,
        within: deps.area,
        hidden: () => deps.marks.preview(null),
      });
      const heading = element('h3', 'on-section');
      write(heading, title);
      const parts = content(target, pick, now);
      if (target.optional?.shown === true) {
        const leave = button('on-button editor-slot-menu__wide');
        write(leave, slots.leaveOut);
        leave.addEventListener('click', () => leaveOut(target));
        parts.push(leave);
      }
      const { body } = popover;
      body.append(heading, ...parts);
      // From the panel itself the arrows lead into it.
      body.addEventListener('keydown', (event) => {
        if (event.target !== body || !INTO_KEYS.has(event.key)) return;
        const first = body.querySelector<HTMLElement>('input, button');
        if (first === null) return;
        event.preventDefault();
        first.focus();
      });
      popover.toggle();
      // A field to type in takes the keyboard at once; a list's search does too.
      const field = popover.body.querySelector<HTMLInputElement>('input[type="text"], input[type="search"]');
      field?.focus();
      field?.select();
    },
    current: () => dialog ?? (popover?.open === true ? popover : null),
    dispose() {
      dialog?.close();
      closeMenu();
    },
  };
}
