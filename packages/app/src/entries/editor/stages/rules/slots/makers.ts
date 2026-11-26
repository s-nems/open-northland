import type { Group, RuleId, ScriptDocument, TributeId } from '@open-northland/data/map-format';
import { freeLabel } from '@open-northland/editor/model';
import {
  addGroup,
  addPlace,
  addSignal,
  addTribute,
  goalSentence,
  joinGroup,
  labelTaken,
  leaveGroup,
  type NewPlace,
  type NewThing,
  resultSentence,
  type SlotPick,
  sentenceText,
  type ThingRefusal,
} from '@open-northland/editor/rules';
import { addPage } from '@open-northland/editor/texts';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import { GAP } from '../reading.js';
import type { SlotEditing } from './editing.js';
import { type MapPickDeps, pickMembers, pickPlace } from './map-picks.js';
import type { SlotMenuDeps } from './menu.js';
import { openNameDialog } from './name-dialog.js';

/** What a new thing's dialog says: its title, the name it proposes and its confirming button. */
interface NameTexts {
  readonly title: string;
  readonly subtitle?: string;
  readonly proposed: string;
  readonly confirm: string;
}

/** The lines whose other slots the author fills next, so a tribute made in one of them leaves the
 *  keyboard there; one made in any other line opens its form (RULES.md section 4). */
const BUILDS_TRIBUTE: ReadonlySet<string> = new Set(['CreateTribute', 'AddTributeGoods']);

/** The ways a slot's popover leads on from its list: what makes a new thing for the slot, picks one on
 *  the map, or opens the stage or rule that holds it. */
export interface SlotMakers {
  parts(editing: SlotEditing, pick: SlotPick): HTMLElement[];
  /** The dialog that names a new thing while it is open. */
  dialog(): { close(): void } | null;
}

const wide = (text: string, run: () => void, primary = false): HTMLButtonElement => {
  const control = button(`on-button${primary ? ' on-button--primary' : ''} editor-slot-menu__wide`);
  write(control, text);
  control.addEventListener('click', run);
  return control;
};
const note = (text: string): HTMLElement => {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
};

/**
 * Below a slot's list (UI.md "Opened rule"): „Wskaż na mapie” a new place or the members of the group
 * the slot holds, „Nowa grupa”, „Nowy trybut” or „Nowy sygnał” named in a dialog and set in the same
 * step, „Nowa strona odprawy”, the way to the rule a slot names, and what a seat or a sub-map needs
 * said.
 */
export function createSlotMakers(deps: SlotMenuDeps): SlotMakers {
  const { words, reading } = deps;
  const slots = words.rules.slots;
  const scope = deps.model.main;
  let dialog: { close(): void } | null = null;
  const pickDeps: MapPickDeps = {
    words: slots,
    map: deps.map,
    marks: deps.marks,
    nodes: deps.nodes,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    taken: (kind, name) =>
      labelTaken(
        scope.script.places.filter((place) => place.kind === kind),
        name,
      ),
    dialog: (open) => {
      dialog = open;
    },
  };
  /** Why no new thing was made, in words; `full` says that every slot of its kind is taken. */
  const refusal = (refused: ThingRefusal | null, full = ''): string =>
    refused === 'noFreeSlot' ? full : refused === 'listFull' ? slots.listFull : words.shell.noFreeId;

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
        label: slots.nameLabel,
        cancel: slots.cancel,
        taken: (name) => labelTaken(rows, name),
        words: { ...slots.typed, taken: slots.taken },
        closeLabel: messages().hud.shell.close,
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
  const groupName = (group: { readonly label?: string | undefined; readonly number: number }): string =>
    group.label ?? formatMessage(slots.groupNumber, { number: group.number });

  function parts(editing: SlotEditing, pick: SlotPick): HTMLElement[] {
    const { value, target } = editing;
    switch (pick.kind) {
      case 'seat':
        return scope.script.seats.length > 0
          ? []
          : [
              note(slots.noSeats),
              wide(slots.openPlayers, () => editing.leaveFor(() => deps.openStage('players'))),
            ];
      case 'place': {
        const { place } = pick;
        const proposed = freeLabel(
          scope.script.places.filter((each) => each.kind === place),
          (number) => formatMessage(slots.proposedPlaces[place], { number }),
        );
        const made = (spot: NewPlace, name: string): void => {
          const added = addPlace(scope.script, spot, name);
          if (added.id === null) {
            deps.toast(refusal(added.refused));
            return;
          }
          editing.put({ [target.field]: added.id }, added);
          // A place made off the part of the map in view is brought into it.
          deps.map.reveal(spot.hx, spot.hy);
        };
        const texts = { slot: target.noun, sentence: sentenceOf(editing), proposed };
        const run = () => pickPlace(pickDeps, place, texts, made, target.refocus);
        return [wide(slots.picks[place], () => editing.leaveFor(run), true)];
      }
      case 'group': {
        const { group } = pick;
        const held = typeof value === 'string' ? reading.names.group(value) : undefined;
        const kin = scope.script.groups.filter((each) => each.kind === group);
        const proposed = freeLabel(kin, (number) => formatMessage(slots.groupProposed, { number }));
        const newGroup = wide(slots.newGroup, () =>
          askName(
            editing,
            { title: slots.newGroup, subtitle: slots.groupSubtitle, proposed, confirm: slots.addGroup },
            kin,
            (script, name) => addGroup(script, group, name),
          ),
        );
        if (held === undefined) return [newGroup, note(slots.groupHint)];
        const label = formatMessage(words.rules.vocabulary.values.quoted, { text: groupName(held) });
        const quoted = (other: Group): string =>
          formatMessage(words.rules.vocabulary.values.quoted, { text: groupName(other) });
        // Each click is an edit the pick makes, which keeps the map armed.
        const members = () =>
          pickMembers(pickDeps, held, label, () => scope.script, {
            join(unit) {
              const placed = scope.script.units.find((each) => each.id === unit);
              const from = placed !== undefined && 'group' in placed ? placed.group : undefined;
              deps.map.own(() => deps.commit(joinGroup(scope.script, unit, held.id)));
              const left = from === undefined ? undefined : reading.names.group(from);
              if (left !== undefined) deps.toast(formatMessage(slots.movedFrom, { group: quoted(left) }));
            },
            leave(unit) {
              deps.map.own(() => deps.commit(leaveGroup(scope.script, unit)));
              deps.toast(formatMessage(slots.removedFrom, { group: label }));
            },
            missed: () => deps.toast(slots.noMember),
            ended: target.refocus,
          });
        return [wide(slots.pickMembers, () => editing.leaveFor(members)), newGroup, note(slots.groupHint)];
      }
      case 'tribute': {
        const proposed = freeLabel(scope.script.tributes, (number) =>
          formatMessage(slots.tributeProposed, { number }),
        );
        const texts = { title: slots.newTribute, proposed, confirm: slots.addTribute };
        const opens = !BUILDS_TRIBUTE.has(editing.slot.line.op);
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
      case 'page': {
        const newPage = () => {
          const made = addPage(deps.model, null, (number) =>
            formatMessage(words.texts.pages.newLabel, { number }),
          );
          if (made === null) {
            deps.toast(words.shell.noFreeId);
            target.refocus();
          } else if (editing.putPage(made)) deps.openPage(made.page, target.refocus);
        };
        return [wide(slots.newPage, () => editing.leaveFor(newPage))];
      }
      case 'rule':
        return typeof value === 'string'
          ? [wide(slots.goToRule, () => editing.leaveFor(() => deps.select(value as RuleId)))]
          : [];
      case 'map':
        return [note(slots.singlePlayer)];
      default:
        return [];
    }
  }

  return { parts, dialog: () => dialog };
}
