import { conditionSlot, type ScriptDocument, signalSlots } from '@open-northland/data/map-format';
import { freeLabel } from '@open-northland/editor/model';
import {
  combinedIndex,
  type PlanCondition,
  type PlanPick,
  type PlanTask,
  removeCombined,
  setSignal,
} from '@open-northland/editor/players';
import {
  addPlace,
  addSignal,
  labelTaken,
  type NewPlace,
  planConditionSentence,
  sentenceText,
} from '@open-northland/editor/rules';
import { button, write } from '../../../../../../hud/dom/parts/dom.js';
import { formatMessage, messages } from '../../../../../../i18n/index.js';
import { GAP } from '../../../rules/reading.js';
import { type ChoiceEntry, choiceList } from '../../../rules/slots/choice-list.js';
import { type SlotChoice, slotChoices } from '../../../rules/slots/entries.js';
import { type MapPickDeps, pickPlace } from '../../../rules/slots/map-picks.js';
import { openNameDialog } from '../../../rules/slots/name-dialog.js';
import { refusalText } from '../../../rules/things/tab.js';
import { heldValue } from '../values.js';
import type { PlanSlotDeps, PlanSlotEditing, PlanSlotTarget } from './slots.js';

/** Everything never given a group, which a created person's group leaves out instead. */
const UNTAGGED = 'untagged';

/** A slot's list as its window shows it, wide where its rows run long, with the buttons that stand
 *  under it. */
export interface Listing {
  readonly list: HTMLElement;
  readonly wide: boolean;
  readonly buttons: readonly HTMLButtonElement[];
}

/** A new place of `place` picked on the map for what `noun` names in `sentence`, named and made;
 *  `made` hears of its id and the script that holds it, `back` gives the keyboard back either way. */
export function pickNewPlace(
  deps: PlanSlotDeps,
  editing: PlanSlotEditing,
  place: 'area' | 'point',
  noun: string,
  sentence: string,
  made: (id: string, script: ScriptDocument) => void,
  back: () => void,
): void {
  const { words, scope } = deps;
  const slots = words.rules.slots;
  editing.close();
  const pickDeps: MapPickDeps = {
    words: slots,
    map: deps.map,
    marks: deps.marks,
    nodes: deps.nodes,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    taken: (kind, name) =>
      labelTaken(
        scope.script.places.filter((each) => each.kind === kind),
        name,
      ),
    dialog: (open) => editing.dialog(open),
  };
  const proposed = freeLabel(
    scope.script.places.filter((each) => each.kind === place),
    (number) => formatMessage(slots.proposedPlaces[place], { number }),
  );
  const texts = {
    purpose: formatMessage(slots.banners.place, { slot: noun }),
    detail: formatMessage(slots.bannerTips[place], { sentence }),
    proposed,
  };
  const named = (spot: NewPlace, name: string): void => {
    const added = addPlace(scope.script, spot, name);
    if (added.id === null) {
      deps.toast(refusalText(words, added.refused ?? 'noFreeId'));
      return;
    }
    made(added.id, added.script);
    deps.map.reveal(spot.hx, spot.hy);
  };
  pickPlace(pickDeps, place, texts, named, back);
}

/** The window's list for a slot whose `pick` offers its choices as one, with the buttons under it;
 *  null for a slot that takes a typed value or a row of words. */
export function slotListing(
  deps: PlanSlotDeps,
  editing: PlanSlotEditing,
  target: PlanSlotTarget,
  row: PlanCondition | PlanTask,
  pick: PlanPick,
): Listing | null {
  const { words, scope, reading } = deps;
  const slots = words.rules.slots;
  const own = words.players.plan;
  const vocabulary = words.rules.vocabulary;
  const source = () => ({
    script: scope.script,
    index: deps.index,
    pages: [],
    subMaps: [],
    choices: deps.choices,
    reading,
    words: words.rules,
  });
  /** The window's list of `entries`, picked as `pick` takes them; `wide` where a row reads a sentence
   *  or a seat's long name. */
  const listing = (
    entries: readonly SlotChoice[],
    held: unknown,
    options: {
      readonly wide?: boolean;
      readonly peeks?: boolean;
      readonly pick?: (value: unknown) => void;
    } = {},
  ): Listing => {
    const items: ChoiceEntry[] = entries.map((entry) => ({
      label: entry.label,
      ...(entry.detail === undefined ? {} : { detail: entry.detail }),
      ...(entry.swatch === undefined ? {} : { swatch: entry.swatch }),
      chosen: entry.value === held,
      pick: () => (options.pick ?? ((value: unknown) => editing.put(target, value)))(entry.value),
    }));
    const peek =
      options.peeks === true
        ? (at: number | null) => deps.marks.peek(at === null ? null : String(entries[at]?.value))
        : undefined;
    return {
      list: choiceList(items, slots, target.noun, peek),
      wide: options.wide === true,
      buttons: [],
    };
  };
  const conditionEntries = (withFixed: boolean): SlotChoice[] => {
    const plan = deps.shown.plan();
    const names = deps.shown.names();
    const fixed: SlotChoice[] = withFixed
      ? [
          { label: vocabulary.plan.values.always, detail: own.choices.always, value: 'always' },
          { label: vocabulary.plan.values.never, detail: own.choices.never, value: 'never' },
        ]
      : [];
    const signals = signalSlots(scope.script.signals);
    const others = plan.conditions.flatMap((row, at) => {
      const slot = conditionSlot(row, signals);
      if (slot === undefined || (target.list === 'conditions' && at === target.index)) return [];
      return [
        {
          label: names.condition(slot) ?? GAP,
          detail: sentenceText(planConditionSentence(row, plan.seat, reading.context, names), GAP),
          value: slot,
        },
      ];
    });
    return [...fixed, ...others];
  };

  /** „Wskaż na mapie nowy obszar”: the slot takes the place picked, named and made, in one step. */
  function pickNew(place: 'area' | 'point'): HTMLButtonElement {
    const control = button('on-button on-button--primary');
    write(control, slots.picks[place]);
    control.addEventListener('click', () =>
      pickNewPlace(
        deps,
        editing,
        place,
        target.noun,
        target.sentence,
        (id, script) => editing.edit(target, editing.setField(target, target.field, id), script),
        target.refocus,
      ),
    );
    return control;
  }

  /** „Nowy sygnał”: a signal named in a dialog, made and waited for in one step. */
  function newSignal(): HTMLButtonElement {
    const control = button('on-button');
    write(control, own.choices.addSignal);
    control.addEventListener('click', () => {
      editing.close();
      const { script } = scope;
      editing.dialog(
        openNameDialog({
          title: slots.newSignal,
          proposed: freeLabel(script.signals, (number) => formatMessage(slots.signalProposed, { number })),
          confirm: slots.addSignal,
          label: slots.nameLabel,
          cancel: slots.cancel,
          taken: (name) => labelTaken(scope.script.signals, name),
          words: { ...slots.typed, taken: slots.taken },
          closeLabel: messages().hud.shell.close,
          scale: deps.scale(),
          named: (name) => {
            const made = addSignal(scope.script, name);
            const { id } = made;
            if (id === null) {
              deps.toast(slots.noFreeSignal);
              return;
            }
            const signals = signalSlots(made.script.signals);
            editing.edit(target, (plan) => setSignal(plan, target.index, id, signals), made.script);
          },
          closed: () => {
            editing.dialog(null);
            target.refocus();
          },
        }),
      );
    });
    return control;
  }

  const held = heldValue(row, target.field);
  switch (pick.kind) {
    case 'condition': {
      const shown = listing(conditionEntries(true), held, { wide: true });
      const joined = combinedIndex(target.field);
      const removes =
        row.kind === 'combined' &&
        (row.require === 'all' || row.require === 'any') &&
        joined !== null &&
        joined < row.conditions.length &&
        row.conditions.length > 1;
      if (!removes) return shown;
      const remove = button('on-button');
      write(remove, own.choices.combinedRemove);
      remove.addEventListener('click', () =>
        editing.edit(target, (plan) => removeCombined(plan, target.index, joined)),
      );
      return { ...shown, buttons: [remove] };
    }
    case 'of':
      return listing(conditionEntries(false), held, { wide: true });
    case 'seat': {
      const seats = slotChoices({ kind: 'seat', form: null }, source()) ?? [];
      const any = pick.any ? [{ label: vocabulary.plan.values.anyPlayer, value: 'any' }] : [];
      return listing([...any, ...seats], held, { wide: true });
    }
    case 'place': {
      const places = slotChoices({ kind: 'place', place: pick.place, named: null }, source()) ?? [];
      return { ...listing(places, held, { peeks: true }), buttons: [pickNew(pick.place)] };
    }
    case 'houseType': {
      const any = { label: vocabulary.plan.values.anyHouse, value: 'any' };
      const types = slotChoices({ kind: 'content', content: 'houseType' }, source()) ?? [];
      return listing([any, ...types], held);
    }
    case 'job':
      return listing(slotChoices({ kind: 'content', content: 'job' }, source()) ?? [], held);
    case 'tribe':
      return listing(slotChoices({ kind: 'tribe' }, source()) ?? [], held);
    case 'group': {
      const people = { kind: 'group', group: 'people', keep: false, noGroup: UNTAGGED } as const;
      const groups = (slotChoices(people, source()) ?? []).filter((entry) => entry.value !== UNTAGGED);
      return listing(groups, held);
    }
    case 'signal': {
      // A signal another condition of the plan waits for holds its slot already.
      const waited = new Set(
        deps.shown
          .plan()
          .conditions.flatMap((other, at) =>
            other.kind === 'signalRaised' && at !== target.index ? [other.signal] : [],
          ),
      );
      const signals = scope.script.signals
        .filter((signal) => !waited.has(signal.id))
        .map((signal) => ({
          label: signal.label ?? slots.signalUnnamed,
          detail: formatMessage(slots.slot, { slot: signal.slot }),
          value: signal.id,
        }));
      const known = signalSlots(scope.script.signals);
      const pickSignal = (id: unknown): void => {
        const signal = scope.script.signals.find((each) => each.id === id);
        if (signal !== undefined)
          editing.edit(target, (plan) => setSignal(plan, target.index, signal.id, known));
      };
      return { ...listing(signals, held, { pick: pickSignal }), buttons: [newSignal()] };
    }
    case 'stance':
    case 'orders':
    case 'require':
    case 'number':
    case 'time':
      return null;
  }
}
