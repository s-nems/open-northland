import { MISSION_QUESTION_MIN_ANSWERS } from '@open-northland/data';
import { freeLabel, type ModelPart } from '@open-northland/editor/model';
import { addSeats, freeSeats, playerStep, scopeKind } from '@open-northland/editor/players';
import {
  addButton,
  addCounter,
  addGroup,
  addPlace,
  addQuestion,
  addSignal,
  addTribute,
  firstNode,
  GAP,
  goalSentence,
  labelTaken,
  type NewPlace,
  type NewThing,
  resultSentence,
  type SlotPick,
  sentenceText,
  type ThingRefusal,
} from '@open-northland/editor/rules';
import { addPage } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import {
  type Group,
  idNumber,
  type PageId,
  type Place,
  type RuleId,
  type ScriptDocument,
  storedIn,
  type TextId,
  type TributeId,
  untaggedKind,
} from '@open-northland/map-format';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../controls/note.js';
import { shownLabel } from '../../../reading/names.js';
import type { SlotEditing } from '../../../rule-lines/editing.js';
import { type MapPickDeps, pickMembers, pickPlace } from '../../../rule-lines/map-picks.js';
import { openNameDialog } from '../../../rule-lines/name-dialog.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { SlotMenuDeps } from './menu.js';

/** What a new thing's dialog says: its title, the name it proposes and its confirming button. */
/** The part of the map model a new player touches. */
const SEAT_PARTS: readonly ModelPart[] = ['seats'];

interface NameTexts {
  readonly title: string;
  readonly subtitle?: string;
  readonly proposed: string;
  readonly confirm: string;
  /** The field's label, where the name is more than the author's own. */
  readonly label?: string;
}

/** The lines whose other slots the author fills next, so a tribute made in one of them leaves the
 *  keyboard there; one made in any other line opens its form. */
const BUILDS_TRIBUTE: ReadonlySet<string> = new Set(['openTribute', 'addTributeGoods']);
/** The field of a line that names the question whose answer it holds. */
const QUESTION_FIELD = 'question';

/** The ways a slot's popover leads on from its list: what makes a new thing for the slot, picks one on
 *  the map, or opens the stage or rule that holds it. */
export interface SlotMakers {
  parts(editing: SlotEditing, pick: SlotPick): HTMLElement[];
  /** Open the briefing page the filled slot names in Teksty i pliki; null where it names none the map
   *  has. The popover's first entry and the line's button beside the slot take it. */
  follow(editing: SlotEditing, pick: SlotPick): (() => void) | null;
  /** Go to what the filled slot names: a rule, a place or group in its tab, a tribute's form, a
   *  briefing page or a text's row in Teksty i pliki; null where it names nothing the map has. */
  lead(editing: SlotEditing, pick: SlotPick): (() => void) | null;
  /** The dialog that names a new thing while it is open. */
  dialog(): { close(): void } | null;
}

/** A button across the popover; `primary` marks the way the slot leads on first. */
export const wide = (text: string, run: () => void, primary = false): HTMLButtonElement => {
  const control = button(`on-button${primary ? ' on-button--primary' : ''} editor-slot-menu__wide`);
  write(control, text);
  control.addEventListener('click', run);
  return control;
};

/** `caption` over short buttons, one per kind of group in `kinds`: its glyph and its `short` name,
 *  its `full` name as its tip and accessible name. */
function kindRow(
  caption: string,
  kinds: readonly Group['kind'][],
  short: Readonly<Record<Group['kind'], { readonly title: string }>>,
  full: Readonly<Record<Group['kind'], string>>,
  run: (kind: Group['kind']) => () => void,
): HTMLElement {
  const root = element('div', 'editor-slot-menu__kinds');
  const label = element('span', 'editor-slot-menu__label');
  write(label, caption);
  const row = element('div', 'editor-slot-menu__kind-row');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', caption);
  for (const kind of kinds) {
    const control = button('on-button editor-slot-menu__kind', THING_GLYPH[kind]);
    const name = element('span', '');
    write(name, short[kind].title);
    control.append(name);
    control.setAttribute('aria-label', full[kind]);
    setTip(control, full[kind]);
    control.addEventListener('click', run(kind));
    row.append(control);
  }
  root.append(label, row);
  return root;
}

/**
 * Below a slot's list: „Wskaż na mapie” a new place or the members of the group
 * the slot holds, „Nowa grupa”, „Nowy trybut”, „Nowy sygnał”, „Nowy przycisk” or „Nowy wybór” named in a dialog and
 * set in the same step, „Nowa strona odprawy”, the way to the rule a slot names, and what a seat or a sub-map needs
 * said.
 */
export function createSlotMakers(deps: SlotMenuDeps): SlotMakers {
  const { words, reading } = deps;
  const slots = words.rules.slots;
  const { scope } = deps;
  let dialog: { close(): void } | null = null;
  const pickDeps: MapPickDeps = {
    words: slots,
    map: deps.map,
    marks: deps.marks,
    nodes: deps.nodes,
    scale: deps.scale,
    taken: (kind, name) =>
      labelTaken(
        scope.script.places.filter((place) => place.kind === kind),
        name,
      ),
    dialog: (open) => {
      dialog = open;
    },
    toast: deps.toast,
  };
  /** Why no new thing was made, in words; `full` says that every slot of its kind is taken. */
  const refusal = (refused: ThingRefusal | null, full?: string): string =>
    refusalText(words, refused ?? 'noFreeId', full);

  /** Name a new thing in a dialog, then make it and set it in the slot as one step; `made` hears of
   *  the thing and answers whether it took the keyboard elsewhere. */
  function askName<Id extends string>(
    editing: SlotEditing,
    texts: NameTexts,
    rows: readonly { readonly id: string; readonly label?: string | undefined }[],
    make: (script: ScriptDocument, name: string) => NewThing<Id>,
    full?: string,
    made?: (id: Id) => boolean,
  ): void {
    // The dialog says it closed after its button ran, in a browser; the keyboard the button sent on
    // stays there.
    let handedOn = false;
    editing.leaveFor(() => {
      dialog = openNameDialog({
        ...texts,
        label: texts.label ?? slots.nameLabel,
        cancel: slots.cancel,
        taken: (name) => labelTaken(rows, name),
        words: { ...slots.typed, taken: slots.taken },
        scale: deps.scale(),
        named: (name) => {
          const edit = make(scope.script, name);
          if (edit.id === null) {
            deps.toast(refusal(edit.refused, full));
            return;
          }
          editing.put({ [editing.target.field]: edit.id }, edit);
          handedOn = made?.(edit.id) ?? false;
        },
        closed: () => {
          dialog = null;
          if (!handedOn) editing.target.refocus();
        },
      });
    });
  }

  /** The sentence of the slot's line, which a pick's banner names. */
  const sentenceOf = ({ slot }: SlotEditing): string =>
    sentenceText(
      slot.list === 'conditions'
        ? goalSentence(slot.line, reading.context)
        : resultSentence(slot.line, reading.context),
      GAP,
    );
  const groupName = (group: Pick<Group, 'id' | 'label'>): string =>
    shownLabel(group.label) ?? formatMessage(slots.groupNumber, { number: idNumber(group.id) });

  function follow({ value, target, leaveFor }: SlotEditing, pick: SlotPick): (() => void) | null {
    if (pick.kind !== 'page' || typeof value !== 'string' || reading.names.page(value) === undefined)
      return null;
    // The trail back names the rule the page was opened from, as a page's way to a rule names the page.
    const trail = reading.title(target.rule);
    return () => leaveFor(() => deps.openPage(value as PageId, trail, target.refocus));
  }

  function lead(editing: SlotEditing, pick: SlotPick): (() => void) | null {
    const { value, target, leaveFor } = editing;
    if (typeof value !== 'string') return null;
    switch (pick.kind) {
      case 'page':
        return follow(editing, pick);
      case 'rule':
        return deps.index.rule(value as RuleId) === undefined
          ? null
          : () => leaveFor(() => deps.select(value as RuleId));
      case 'place':
        return reading.names.place(value) === undefined ? null : () => leaveFor(() => deps.openThing(value));
      case 'group': {
        const held = reading.names.group(value);
        return held === undefined ? null : () => leaveFor(() => deps.openThing(held.id));
      }
      case 'tribute':
        return scope.script.tributes.some((tribute) => tribute.id === value)
          ? () => leaveFor(() => deps.openTribute(value as TributeId))
          : null;
      case 'button':
        return reading.names.button(value) === undefined ? null : () => leaveFor(() => deps.openThing(value));
      case 'question':
        return reading.names.question(value) === undefined
          ? null
          : () => leaveFor(() => deps.openThing(value));
      case 'text':
        return scope.texts.texts[value] === undefined
          ? null
          : () => leaveFor(() => deps.openText(value as TextId, reading.title(target.rule), target.refocus));
      default:
        return null;
    }
  }

  function parts(editing: SlotEditing, pick: SlotPick): HTMLElement[] {
    const { value, target } = editing;
    switch (pick.kind) {
      case 'seat': {
        if (scope.script.seats.length > 0) return [];
        // The first player of a map without players, put in the slot in the same step.
        const addPlayer = (): void => {
          const seat = freeSeats(scope.script)[0];
          if (seat === undefined) return;
          const script = addSeats(scope.script, scopeKind(deps.model.editor.kind, scope.subMap), 1);
          const step = playerStep('addPlayer', { seat });
          editing.put({ [target.field]: seat }, { base: scope.script, script, step, parts: SEAT_PARTS });
        };
        return [
          noteLine(slots.noSeats),
          wide(slots.addPlayer, addPlayer),
          wide(slots.openPlayers, () => editing.leaveFor(() => deps.openStage('players'))),
        ];
      }
      case 'place': {
        const newPlace = (place: Place['kind']) => {
          const proposed = freeLabel(
            scope.script.places.filter((each) => each.kind === place),
            (number) => formatMessage(slots.proposedPlaces[place], { number }),
          );
          const made = (spot: NewPlace, name: string, left: boolean): boolean => {
            const added = addPlace(scope.script, spot, name);
            if (added.id === null) {
              deps.toast(refusal(added.refused));
              return false;
            }
            // A drawing left because an edit moved its line fills no other line that came to its index.
            const standing =
              deps.index.rule(target.rule)?.rule[target.list][target.index] === editing.slot.line;
            if (!left || standing) editing.put({ [target.field]: added.id }, added);
            else deps.commit(added);
            // A place made off the part of the map in view is brought into it.
            const at = firstNode(spot);
            deps.map.reveal(at.hx, at.hy);
            return true;
          };
          const texts = {
            purpose: formatMessage(slots.banners.place, { slot: target.noun }),
            detail: formatMessage(slots.bannerTips[place], { sentence: sentenceOf(editing) }),
            proposed,
          };
          const run = () => pickPlace(pickDeps, place, texts, made, target.refocus);
          return wide(slots.picks[place], () => editing.leaveFor(run), true);
        };
        const shownPlace = lead(editing, pick);
        const shown = shownPlace === null ? [] : [wide(slots.openPlace, shownPlace)];
        return [...pick.places.map(newPlace), ...shown];
      }
      case 'group': {
        const held = typeof value === 'string' ? reading.names.group(value) : undefined;
        const several = pick.groups.length > 1;
        const makeGroup = (kind: Group['kind']) => () => {
          const kin = scope.script.groups.filter((each) => each.kind === kind);
          const proposed = freeLabel(kin, (number) => formatMessage(slots.groupProposed, { number }));
          const title = several ? slots.newGroups[kind] : slots.newGroup;
          const texts = { title, subtitle: slots.groupSubtitle, proposed, confirm: slots.addGroup };
          askName(editing, texts, kin, (script, name) => addGroup(script, kind, name));
        };
        // A slot of several kinds of group makes a new group of each: one short button per kind under
        // „Nowa grupa”, each named in full for its tip and a screen reader.
        const newGroup = several
          ? [kindRow(slots.newGroup, pick.groups, words.rules.groups.sections, slots.newGroups, makeGroup)]
          : pick.groups.map((kind) => wide(slots.newGroup, makeGroup(kind)));
        // The hint speaks of the kind held, or of the one kind the slot takes.
        const [only, ...others] = pick.groups;
        const untagged = typeof value === 'string' ? untaggedKind(value) : undefined;
        const hintKind = held?.kind ?? untagged ?? (others.length === 0 ? only : undefined);
        const hint = noteLine(hintKind === undefined ? slots.groupHints.several : slots.groupHints[hintKind]);
        if (held === undefined) return [...newGroup, hint];
        const quoted = (other: Group): string =>
          formatMessage(words.rules.vocabulary.values.quoted, { text: groupName(other) });
        const members = () =>
          pickMembers(pickDeps, held, {
            script: () => scope.script,
            commit: deps.commit,
            toast: deps.toast,
            quoted,
            ended: target.refocus,
          });
        const shown = wide(slots.openGroup, () => editing.leaveFor(() => deps.openThing(held.id)));
        return [
          wide(slots.pickMembers[held.kind], () => editing.leaveFor(members)),
          shown,
          ...newGroup,
          hint,
        ];
      }
      case 'tribute': {
        const proposed = freeLabel(scope.script.tributes, (number) =>
          formatMessage(slots.tributeProposed, { number }),
        );
        const texts = { title: slots.newTribute, proposed, confirm: slots.addTribute };
        const opens = !BUILDS_TRIBUTE.has(editing.slot.line.kind);
        const made = (id: TributeId): boolean => {
          if (opens) deps.openTribute(id);
          return opens;
        };
        return [
          wide(slots.newTribute, () =>
            askName(editing, texts, scope.script.tributes, addTribute, slots.noFreeTribute, made),
          ),
        ];
      }
      case 'signal': {
        const proposed = freeLabel(scope.script.signals, (number) =>
          formatMessage(slots.signalProposed, { number }),
        );
        const texts = { title: slots.newSignal, proposed, confirm: slots.addSignal };
        return [
          wide(slots.newSignal, () =>
            askName(editing, texts, scope.script.signals, addSignal, slots.noFreeSignal),
          ),
        ];
      }
      case 'counter': {
        const counters = reading.counters();
        const proposed = freeLabel(counters, (number) => formatMessage(slots.counterProposed, { number }));
        const texts = { title: slots.newCounter, proposed, confirm: slots.addCounter };
        return [wide(slots.newCounter, () => askName(editing, texts, counters, addCounter))];
      }
      case 'button': {
        const named = (scope.script.buttons ?? []).map(({ id }) => ({
          label: reading.names.button(id)?.label,
        }));
        const proposed = freeLabel(named, (number) =>
          formatMessage(words.rules.buttons.proposed, { number }),
        );
        const texts = {
          title: slots.newButton,
          subtitle: slots.buttonSubtitle,
          proposed,
          confirm: slots.addButton,
          label: slots.captionLabel,
        };
        // The name typed is the caption the player reads; two buttons may read alike.
        const make = (script: ScriptDocument, caption: string) =>
          addButton(script, scope.texts, deps.model.meta.language, caption);
        const shown = lead(editing, pick);
        return [
          wide(slots.newButton, () => askName(editing, texts, [], make)),
          ...(shown === null ? [] : [wide(slots.openButton, shown)]),
        ];
      }
      case 'question': {
        const named = (scope.script.questions ?? []).map(({ id }) => ({
          label: reading.names.question(id)?.label,
        }));
        const own = words.rules.questions;
        const proposed = freeLabel(named, (number) => formatMessage(own.proposed, { number }));
        const texts = {
          title: slots.newQuestion,
          subtitle: slots.questionSubtitle,
          proposed,
          confirm: slots.addQuestion,
          label: slots.titleLabel,
        };
        // The name typed is the title the player reads; the answers start under their numbers.
        const answers = Array.from({ length: MISSION_QUESTION_MIN_ANSWERS }, (_, at) =>
          formatMessage(own.answerProposed, { number: at + 1 }),
        );
        const make = (script: ScriptDocument, title: string) =>
          addQuestion(script, scope.texts, deps.model.meta.language, title, answers);
        const shown = lead(editing, pick);
        return [
          wide(slots.newQuestion, () => askName(editing, texts, [], make)),
          ...(shown === null ? [] : [wide(slots.openQuestion, shown)]),
        ];
      }
      case 'questionAnswer':
        // The answers are the question's own, so a line without its question lists none yet.
        return typeof storedIn(editing.slot.line, QUESTION_FIELD) === 'string'
          ? []
          : [noteLine(slots.noQuestionYet)];
      case 'page': {
        const newPage = () => {
          const made = addPage(deps.model, null, (number) =>
            formatMessage(words.texts.pages.newLabel, { number }),
          );
          if (made === null) {
            deps.toast(words.shell.noFreeId);
            target.refocus();
          } else if (editing.putPage(made)) deps.openPage(made.page, slots.newPage, target.refocus);
        };
        return [wide(slots.newPage, () => editing.leaveFor(newPage))];
      }
      case 'rule': {
        const go = lead(editing, pick);
        return go === null ? [] : [wide(slots.goToRule, go)];
      }
      case 'map':
        return [noteLine(slots.singlePlayer)];
      default:
        return [];
    }
  }

  return { parts, follow, lead, dialog: () => dialog };
}
