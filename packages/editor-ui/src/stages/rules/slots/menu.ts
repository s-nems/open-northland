import { LOGIC_SOUND_NAMES, MAP_MUSIC_NAMES, NEUTRAL_TINT } from '@open-northland/data';
import type { MapModel, MapScopeModel, StageId } from '@open-northland/editor/model';
import {
  EQUIPMENT_FIELD,
  familyOf,
  filledSlot,
  GAP,
  goalSentence,
  isPeopleLine,
  ownText,
  restingSlot,
  resultSentence,
  type ScriptEdit,
  type ScriptIndex,
  type SlotLine,
  type SlotPick,
  seatTribesOf,
  sentenceText,
  setLine,
  slotPick,
  slotValue,
  switchedSlot,
  type TextScriptEdit,
  TRAIT_PRESETS,
} from '@open-northland/editor/rules';
import { startLoops } from '@open-northland/editor/sub-maps';
import { type NewPage, type TextEdit, writtenText } from '@open-northland/editor/texts';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  ANIMAL_TRAITS,
  CHEST_CONTENTS,
  filmIds,
  maskNames,
  NEUTRAL_TINT_COLOUR,
  namesMask,
  type PageId,
  PERSON_TRAITS,
  RESULT_FIELDS,
  type RuleId,
  recordingIds,
  storedIn,
  TextId,
  type TributeId,
  tintColour,
} from '@open-northland/map-format';
import { button, element, setAttribute, setDisabled, setTip, write } from '@open-northland/ui/parts/dom';
import type { FilmPreview } from '../../../controls/film-preview.js';
import { createNote, noteLine } from '../../../controls/note.js';
import { createPopover, type Popover } from '../../../controls/popover.js';
import { revealWithin } from '../../../controls/scroll.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import { tintedSample } from '../../../layers/tints.js';
import { type GuardedMap, membersByGroup, type RuleMarks } from '../../../marks/rule-marks.js';
import type { ContentChoices } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { type ChoiceEntry, choiceList } from '../../../rule-lines/choice-list.js';
import { KIND_FIELD, type Pending, type SlotEditing, type SlotTarget } from '../../../rule-lines/editing.js';
import { type SlotChoice, sameSlotValue, slotChoices } from '../../../rule-lines/entries.js';
import { choiceChecklist, maskChecklist, typedText, wordRow } from '../../../rule-lines/inputs.js';
import {
  createPreviewButtons,
  type GameSound,
  type GameSoundPlayer,
  type PreviewButtons,
} from '../../../shell/game-sound.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { tintName, tintSwatches } from '../../../tints/tint-effect.js';
import { FALLBACK_SAMPLE } from '../../../tints/tint-palette.js';
import { type Clothing, createClothingChoice } from '../../../units/clothing.js';
import type { EquipmentContent } from '../../objects/owned/equipment.js';
import type { HousePicture } from '../../objects/picker/kind-picker.js';
import { createSharedTextLine } from '../opened/shared-text.js';
import { equipmentParts } from './equipment.js';
import { createSlotMakers, wide } from './makers.js';
import { numberChoices } from './numbers.js';
import { typedPart } from './typed.js';
import './slots.css';

/** How long the keyboard rests on an entry of the map's before the map brings it into view, in ms. */
const PEEK_DWELL_MS = 400;
/** The side of a building's picture in a list, in design px. An editor design value. */
const CHOICE_ART_PX = 28;
/** The keys that lead from the panel into its first control. */
const INTO_KEYS: ReadonlySet<string> = new Set(['ArrowDown', 'Home']);
/** The form of a field that may show no text holding none. */
const NO_TEXT = 'none';
/** The field of a line that names the people group a clothing slot dresses, whose first placed person
 *  the looks are shown on. */
const DRESSED_GROUP_FIELD = 'people';
/** The key a clothing slot's tiles are named by. */
const CLOTHING_KEY = 'slot.clothing';
/** Whether `edit` also writes the map's texts, as a new button writes its caption. */
const writesTexts = (edit: ScriptEdit | TextScriptEdit): edit is TextScriptEdit => 'records' in edit;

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
  /** Plays a film of a film's list in a window. */
  readonly filmPreview: FilmPreview;
  /** Paints the picture of a building's look, which a building's list shows. */
  readonly housePicture: HousePicture;
  /** What the equipment of a line that gives people offers, as the Obiekty stage offers it. */
  readonly equipment: EquipmentContent;
  /** The looks a people group may wear, which a clothing slot offers. */
  readonly clothing: Clothing;
}

/** The popovers of the opened rule's slots, one open at a time. */
export interface SlotMenus {
  open(target: SlotTarget): void;
  /** Go where the target's slot leads, as its popover's way there does: to the rule, place, group,
   *  tribute, briefing page or text it names. Whether it led anywhere. */
  follow(target: SlotTarget): boolean;
  /** Close a slot's popover, as when another rule opens or the form leaves the view: a value it refused
   *  goes with it. */
  close(): void;
  /** The popover or dialog of a slot while one is open, which takes the keys. */
  current(): { close(): void } | null;
  dispose(): void;
}

/**
 * The popover of each slot of the opened rule: a list, a typed value, a text, a few words or a
 * checklist, as the slot's kind takes, and what leads on from there; every pick is one undo step, the
 * keyboard then back on the slot. An optional part that shows can be left out again.
 */
export function createSlotMenus(deps: SlotMenuDeps): SlotMenus {
  const { words, model, reading } = deps;
  const slots = words.rules.slots;
  const { names } = reading;
  const { scope } = deps;
  const makers = createSlotMakers(deps);
  const members = membersByGroup();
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
    if (line === undefined || line.kind !== target.kind) return null;
    // The line stands in the list it was read from.
    return { list: target.list, line } as SlotLine;
  };
  /** What field `field` of `slot` holds once its text is emptied: none where it takes none, else
   *  unfilled. */
  const emptiedText = (slot: SlotLine, field: string): string | null => {
    const fields = slot.list === 'actions' ? RESULT_FIELDS[slot.line.kind] : [];
    return fields.find((each) => each.name === field)?.value === 'textOrNone' ? NO_TEXT : null;
  };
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
  const edit = (target: SlotTarget, change: (slot: SlotLine) => ScriptEdit | TextScriptEdit | null): void => {
    chosen();
    closeMenu();
    const now = found(target);
    if (now === null) return;
    const made = change(now);
    if (made !== null) {
      if (writesTexts(made)) deps.commitText(made);
      else deps.commit(made);
    }
    if (!leaving) target.refocus();
  };
  const editingOf = (target: SlotTarget, slot: SlotLine): SlotEditing => ({
    target,
    slot,
    value: slotValue(slot, target.field, names),
    put: (values, made) =>
      edit(target, (now) => {
        // A seat the made edit adds is read from the script it made.
        const filled = filledSlot(now, values, made === undefined ? names : seatTribesOf(made.script));
        // A value the line holds already, typed again or chosen again, is no undo step.
        if (made === undefined && JSON.stringify(filled.line) === JSON.stringify(now.line)) return null;
        const line = setLine(made?.script ?? scope.script, target.rule, target.index, filled);
        if (made === undefined) return line;
        const parts = [...new Set([...made.parts, ...line.parts])];
        const whole = { ...line, base: made.base, step: made.step, parts };
        return writesTexts(made) ? { ...whole, baseStrings: made.baseStrings, records: made.records } : whole;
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
    const written = writtenText(scope.texts, named ?? undefined, model.meta.language, typed);
    if (written.refused !== null) {
      deps.toast(words.shell.noFreeId);
      if (!leaving) target.refocus();
      return;
    }
    const line = filledSlot(now, { [target.field]: written.id ?? emptiedText(now, target.field) }, names);
    const changed = setLine(scope.script, target.rule, target.index, line);
    deps.commitText({ ...changed, baseStrings: scope.texts, records: written.records });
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

  /** The button beside a film of a film's list, which plays it in a window. */
  const watchButton = (id: string, name: string) => (): HTMLElement => {
    const control = button('on-medallion editor-preview', SHELL_GLYPH.play);
    const label = formatMessage(slots.watchFilm, { name });
    const held = model.meta.assets.find(
      (asset) => asset.id === id && model.assetFiles.get(asset.id) !== undefined,
    );
    setAttribute(control, 'aria-label', label);
    setDisabled(control, held === undefined);
    setTip(control, held === undefined ? words.texts.files.noBytes : label);
    control.addEventListener('click', () => {
      if (held !== undefined) deps.filmPreview.play(held.id, name);
    });
    return control;
  };

  /** The list of a list kind, its chosen entry the one the slot holds; an entry that sounds, a sound,
   *  a recording or a music piece, with a play button and, under the list, the line that says a sound
   *  could not play. */
  const listOf = (editing: SlotEditing, entries: readonly SlotChoice[], pick: SlotPick): HTMLElement[] => {
    const { slot, value, target } = editing;
    const holds = (entry: SlotChoice): boolean =>
      sameSlotValue(entry.value, value) &&
      Object.entries(entry.with ?? {}).every(([field, held]) => storedIn(slot.line, field) === held);
    const failed = element('p', 'editor-note');
    const played = SOUNDING_PICKS.has(pick.kind)
      ? createPreviewButtons(deps.sounds, words.shell.preview, failed)
      : null;
    previews = played;
    const items: ChoiceEntry[] = entries.map((entry) => {
      const { house } = entry;
      const sound = soundOf(pick.kind, entry.value);
      return {
        label: entry.label,
        ...(entry.section === undefined ? {} : { section: entry.section }),
        ...(entry.detail === undefined ? {} : { detail: entry.detail }),
        ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
        ...(entry.refused === undefined ? {} : { refused: entry.refused }),
        ...(entry.word === undefined ? {} : { word: entry.word }),
        ...(house === undefined
          ? {}
          : { picture: (image: HTMLImageElement) => deps.housePicture(image, house, CHOICE_ART_PX) }),
        chosen: holds(entry),
        pick: () => editing.put({ [target.field]: entry.value, ...entry.with }),
        ...(pick.kind === 'mapFilm' && typeof entry.value === 'string'
          ? { beside: watchButton(entry.value, entry.label) }
          : {}),
        ...(played === null || sound === null
          ? {}
          : {
              beside: () => {
                const control = played.button();
                control.show({
                  sound,
                  name: entry.label,
                  silent: sound.kind === 'recording' ? words.texts.files.noBytes : slots.soundSilent,
                });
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
    // A rule's note is the start of its sentence, too long to stand beside its name.
    if (pick.kind === 'rule') list.classList.add('editor-choices--stacked');
    // A list of recordings the map has none of yet says where they are added.
    const recorded = entries.some((entry) => soundOf(pick.kind, entry.value)?.kind === 'recording');
    const hint =
      SOUNDING_PICKS.has(pick.kind) && !recorded
        ? [noteLine(slots.addRecordings)]
        : pick.kind === 'mapFilm' && entries.length === 0
          ? [noteLine(slots.addFilms)]
          : [];
    return played === null ? [list, ...hint] : [list, ...hint, failed];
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
      recordings: recordingIds(model.meta.assets),
      films: filmIds(model.meta.assets),
      choices: deps.choices,
      reading,
      words: words.rules,
      forEachSeat: scope.script.folders.some((folder) =>
        folder.rules.some((rule) => rule.id === target.rule && rule.seats !== undefined),
      ),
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
      case 'number': {
        const taken = numberChoices(deps, slot, target.field, pick);
        if (taken.length > 0) parts.push(...listOf(editing, taken, pick));
        break;
      }
      case 'text': {
        const { language } = model.meta;
        // A copy of its own the slot takes while the popover is open becomes the text it writes.
        // A slot that may show no text holds `none` for none, no text of the map.
        let named = TextId.safeParse(value).success ? (value as TextId) : null;
        const text = typedText({
          label: target.noun,
          text: named === null ? '' : (scope.texts.texts[named]?.[language] ?? ''),
          tag: bcp47Tag(language).toUpperCase(),
          done: slots.typed.done,
          take: (typedText) => {
            writeText(target, named, typedText);
            return true;
          },
          leave: editing.leave,
        });
        editing.typing(text.pending);
        const refused = createNote();
        const shared = createSharedTextLine(words.rules.opened.shared, () => {
          const { rule, list, index, field } = target;
          const edit = ownText(scope.script, scope.texts, { rule, at: 'line', list, index, field });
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
        const line = noteLine(slots.textNote);
        parts.push(text.element, shared.element, refused.element, line);
        if (named !== null) parts.push(wide(words.rules.opened.writeInTexts, () => toTexts(editing)));
        break;
      }
      case 'tint':
        parts.push(...listOf(editing, tintChoices(words.terrain.tint, deps.choices.tintPalette), pick));
        parts.push(noteLine(slots.tintNote));
        break;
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
          noteLine(slots.infoLineNote),
        );
        break;
      case 'rules': {
        const rules = scope.script.folders.flatMap((folder) => folder.rules);
        parts.push(
          choiceChecklist({
            label: target.noun,
            entries: rules.map((rule) => ({ value: rule.id, label: reading.title(rule.id) })),
            chosen: Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [],
            done: slots.typed.done,
            take: (chosen) => editing.put({ [target.field]: chosen.length === 0 ? null : chosen }),
          }),
          noteLine(slots.rulesNote),
        );
        break;
      }
      case 'clothing': {
        const worn = Array.isArray(value)
          ? value.filter((recipe): recipe is string => typeof recipe === 'string')
          : null;
        const group = storedIn(slot.line, DRESSED_GROUP_FIELD);
        const placed = typeof group === 'string' ? members(scope.script.units).get(group) : undefined;
        const choice = createClothingChoice(deps.clothing, words.objects.clothing, CLOTHING_KEY, (recipes) =>
          editing.put({ [target.field]: [...recipes] }),
        );
        choice.show(deps.clothing.figureOf(placed ?? [], scope.script), worn, scope.script);
        parts.push(choice.element);
        break;
      }
      case 'traits':
      case 'animalTraits':
      case 'chests': {
        const { vocabulary } = words.rules;
        const { table, labels } = {
          traits: { table: PERSON_TRAITS, labels: vocabulary.traits },
          animalTraits: { table: ANIMAL_TRAITS, labels: vocabulary.animalTraits },
          chests: { table: CHEST_CONTENTS, labels: vocabulary.chests },
        }[pick.kind];
        const named: Readonly<Record<string, string>> = labels;
        parts.push(
          maskChecklist({
            label: target.noun,
            value: Array.isArray(value) ? namesMask(table, value) : 0,
            bits: Object.entries(table).map(([name, flag]) => ({ flag, label: named[name] ?? name })),
            presets:
              pick.kind === 'traits'
                ? TRAIT_PRESETS.map(({ traits, name }) => ({
                    mask: namesMask(table, traits),
                    label: named[name] ?? name,
                  }))
                : [],
            presetsLabel: slots.presets,
            done: slots.typed.done,
            take: (mask) => editing.put({ [target.field]: maskNames(table, mask) }),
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

  /** The chooser of the line at the target among the kinds of its family, each entry the sentence the
   *  line reads once switched to it; a pick switches it as one step. */
  function kindsOf(target: SlotTarget, slot: SlotLine): HTMLElement[] {
    const family = familyOf(slot.list === 'conditions' ? 'goals' : 'results', slot.line.kind);
    if (family === null) return [];
    const entries: ChoiceEntry[] = family.kinds.map((kind) => {
      const switched = switchedSlot(slot, kind, scope.script);
      const sentence =
        switched.list === 'conditions'
          ? goalSentence(switched.line, reading.context)
          : resultSentence(switched.line, reading.context);
      return {
        label: sentenceText(sentence, GAP),
        chosen: kind === slot.line.kind,
        pick: () =>
          edit(target, (now) =>
            kind === now.line.kind
              ? null
              : setLine(scope.script, target.rule, target.index, switchedSlot(now, kind, scope.script)),
          ),
      };
    });
    return [choiceList(entries, slots, target.noun)];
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
      if (popover?.open === true && !left()) return true;
      const slot = found(target);
      if (slot === null || target.field === EQUIPMENT_FIELD || target.field === KIND_FIELD) return false;
      const lead = makers.lead(editingOf(target, slot), slotPick(slot, target.field));
      lead?.();
      return lead !== null;
    },
    open(target) {
      closeMenu();
      const slot = found(target);
      if (slot === null) return;
      const title = target.noun.charAt(0).toLocaleUpperCase(bcp47Tag()) + target.noun.slice(1);
      const opened = createPopover(deps.frame(), target.anchor, 'editor-slot-menu', title, {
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
        ...(target.field === EQUIPMENT_FIELD
          ? equipmentOf(target, slot)
          : target.field === KIND_FIELD
            ? kindsOf(target, slot)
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
      const held = body.querySelector<HTMLElement>(
        '[aria-pressed="true"], [role="radio"][aria-checked="true"]',
      );
      if (held !== null) revealWithin(held, body);
      // A list's search takes the keyboard at once, else the entry the slot holds, else a field to type
      // in: a typed value beside a list is the other way to fill the slot.
      const search = body.querySelector<HTMLInputElement>('input[type="search"]');
      const field =
        search ?? (held === null ? body.querySelector<HTMLInputElement>('input[type="text"]') : null);
      if (field === null) held?.focus({ preventScroll: true });
      field?.focus({ preventScroll: true });
      field?.select();
    },
    close() {
      popover?.drop();
      closeMenu();
    },
    current: () => makers.dialog() ?? (popover?.open === true ? popover : null),
    dispose() {
      makers.dialog()?.close();
      closeMenu();
    },
  };
}

/** A tint slot's entries: „Bez barwy”, then each colour of the game's table by what it does, its swatch
 *  multiplied over a meadow as the palette of „Barwa” shows it. */
function tintChoices(words: EditorMessages['terrain']['tint'], palette: readonly number[]): SlotChoice[] {
  // A sample colour as `#rrggbb`, which CSS reads.
  const swatchOf = (colour: number): string => tintColour(tintedSample(FALLBACK_SAMPLE, colour));
  return [
    { label: words.none, value: NEUTRAL_TINT_COLOUR, swatch: swatchOf(NEUTRAL_TINT) },
    ...tintSwatches(palette).map(({ colour, effect }) => ({
      label: tintName(words, colour),
      section: words.groups[effect.group],
      swatch: swatchOf(colour),
      value: tintColour(colour),
    })),
  ];
}

/** The slot kinds whose entries sound, each with a play button. */
const SOUNDING_PICKS: ReadonlySet<SlotPick['kind']> = new Set(['sound', 'music']);

/** What an entry of a sounding list plays: a sound, one of the map's recordings or a music piece; none
 *  for the map's own music, which depends on where the line plays. */
function soundOf(kind: SlotPick['kind'], value: unknown): GameSound | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    'recording' in value &&
    typeof value.recording === 'string'
  )
    return { kind: 'recording', asset: value.recording };
  if (kind === 'sound') {
    const sound = LOGIC_SOUND_NAMES.find((name) => name === value);
    return sound === undefined ? null : { kind: 'sound', sound };
  }
  const piece = MAP_MUSIC_NAMES.find((name) => name === value);
  return piece === undefined ? null : { kind: 'music', piece };
}
