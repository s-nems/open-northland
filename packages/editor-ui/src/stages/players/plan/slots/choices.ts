import { freeLabel } from '@open-northland/editor/model';
import {
  combinedIndex,
  heldValue,
  type PlanCondition,
  type PlanPick,
  type PlanTask,
  patrolPointIndex,
  removeCombined,
  removePatrolPoint,
  setSignal,
} from '@open-northland/editor/players';
import {
  addCounter,
  addPlace,
  addSignal,
  GAP,
  labelTaken,
  type NewPlace,
  planConditionSentence,
  sentenceText,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { conditionRef, idNumber, PATROL_POINTS_MIN, type ScriptDocument } from '@open-northland/map-format';
import { button, write } from '@open-northland/ui/parts/dom';
import { type ChoiceEntry, choiceList } from '../../../../rule-lines/choice-list.js';
import {
  figureChoices,
  type SlotChoice,
  sameSlotValue,
  slotChoices,
} from '../../../../rule-lines/entries.js';
import { type MapPickDeps, pickPlace } from '../../../../rule-lines/map-picks.js';
import { openNameDialog } from '../../../../rule-lines/name-dialog.js';
import { refusalText } from '../../../../rule-lines/thing-refusal.js';
import type { PlanSlotDeps, PlanSlotEditing, PlanSlotTarget } from './slots.js';

/** What the dialog that names a new signal or counter says, and the things whose names it refuses. */
interface NewThingDialog {
  readonly title: string;
  readonly proposed: string;
  readonly confirm: string;
  readonly rows: readonly { readonly id: string; readonly label?: string | undefined }[];
}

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
    recordings: [],
    films: [],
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
      ...(entry.section === undefined ? {} : { section: entry.section }),
      ...(entry.word === undefined ? {} : { word: entry.word }),
      chosen: sameSlotValue(entry.value, held),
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
          { label: vocabulary.plan.values.always, detail: own.choices.always, value: 'always', word: true },
          { label: vocabulary.plan.values.never, detail: own.choices.never, value: 'never', word: true },
        ]
      : [];
    const others = plan.conditions.flatMap((row, at) => {
      if (target.list === 'conditions' && at === target.index) return [];
      const ref = conditionRef(row);
      return [
        {
          label: names.condition(ref) ?? GAP,
          detail: sentenceText(planConditionSentence(row, plan.seat, reading.context, names), GAP),
          value: ref,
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

  /** A button that names a new thing in a dialog, then makes it and fills the slot with it in one
   *  step; `asked` gives the dialog's words and the things whose names are taken when it opens. */
  function newThing(
    label: string,
    asked: () => NewThingDialog,
    fill: (name: string) => void,
  ): HTMLButtonElement {
    const control = button('on-button');
    write(control, label);
    control.addEventListener('click', () => {
      editing.close();
      const { rows, ...texts } = asked();
      editing.dialog(
        openNameDialog({
          ...texts,
          label: slots.nameLabel,
          cancel: slots.cancel,
          taken: (name) => labelTaken(rows, name),
          words: { ...slots.typed, taken: slots.taken },
          scale: deps.scale(),
          named: fill,
          closed: () => {
            editing.dialog(null);
            target.refocus();
          },
        }),
      );
    });
    return control;
  }

  /** „Nowy sygnał”: a signal named in a dialog, made and waited for in one step. */
  const newSignal = (): HTMLButtonElement =>
    newThing(
      own.choices.addSignal,
      () => {
        const rows = scope.script.signals;
        const proposed = freeLabel(rows, (number) => formatMessage(slots.signalProposed, { number }));
        return { title: slots.newSignal, proposed, confirm: slots.addSignal, rows };
      },
      (name) => {
        const made = addSignal(scope.script, name);
        const { id } = made;
        if (id === null) {
          deps.toast(slots.noFreeSignal);
          return;
        }
        editing.edit(target, (plan) => setSignal(plan, target.index, id), made.script);
      },
    );

  /** „Nowy licznik”: a counter named in a dialog, made and compared in one step. */
  const newCounter = (): HTMLButtonElement =>
    newThing(
      slots.newCounter,
      () => {
        const rows = deps.reading.counters();
        const proposed = freeLabel(rows, (number) => formatMessage(slots.counterProposed, { number }));
        return { title: slots.newCounter, proposed, confirm: slots.addCounter, rows };
      },
      (name) => {
        const made = addCounter(scope.script, name);
        if (made.id === null) {
          deps.toast(refusalText(words, made.refused ?? 'noFreeId'));
          return;
        }
        editing.put(target, made.id, made.script);
      },
    );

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
      const others: SlotChoice[] = pick.others
        ? [{ label: vocabulary.plan.values.otherPlayer, value: 'others', word: true }]
        : [];
      return listing([...others, ...seats], held, { wide: true });
    }
    case 'place': {
      const places =
        slotChoices({ kind: 'place', places: [pick.place], named: null, refuses: 'moving' }, source()) ?? [];
      const shown = { ...listing(places, held, { peeks: true }), buttons: [pickNew(pick.place)] };
      // A patrol walking through more than the fewest points lets one go.
      const point = patrolPointIndex(target.field);
      if (row.kind !== 'patrol' || point === null || point >= row.points.length) return shown;
      if (row.points.length <= PATROL_POINTS_MIN) return shown;
      const remove = button('on-button');
      write(remove, own.choices.combinedRemove);
      remove.addEventListener('click', () =>
        editing.edit(target, (plan) => removePatrolPoint(plan, target.index, point)),
      );
      return { ...shown, buttons: [...shown.buttons, remove] };
    }
    case 'houseType': {
      // Any building is the absent house type, for a condition that counts any.
      const any: SlotChoice = { label: vocabulary.plan.values.anyHouse, value: undefined, word: true };
      const types = slotChoices({ kind: 'content', content: 'houseType' }, source()) ?? [];
      return listing(pick.any ? [any, ...types] : types, held);
    }
    case 'figure':
      return listing(figureChoices(source(), deps.shown.people().seatTribe), held);
    case 'vehicleType': {
      // Any ship is the absent vehicle type; a landing takes only a vehicle that carries people.
      const any: SlotChoice = { label: vocabulary.plan.values.anyShip, value: undefined, word: true };
      const ships = new Set(deps.choices.ships.map((ship) => ship.slug));
      const types = (slotChoices({ kind: 'content', content: 'vehicleType' }, source()) ?? []).filter(
        (choice) => typeof choice.value === 'string' && ships.has(choice.value),
      );
      return listing([any, ...types], held);
    }
    case 'good':
      return listing(slotChoices({ kind: 'content', content: 'good' }, source()) ?? [], held);
    case 'counter':
      return { ...listing(slotChoices({ kind: 'counter' }, source()) ?? [], held), buttons: [newCounter()] };
    case 'rule':
      return listing(slotChoices({ kind: 'rule' }, source()) ?? [], held, { wide: true });
    case 'group': {
      const people = {
        kind: 'group',
        groups: ['people'],
        keep: false,
        noGroup: null,
        untagged: false,
      } as const;
      return listing(slotChoices(people, source()) ?? [], held);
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
          detail: formatMessage(slots.slot, { slot: idNumber(signal.id) }),
          value: signal.id,
        }));
      const pickSignal = (id: unknown): void => {
        const signal = scope.script.signals.find((each) => each.id === id);
        if (signal !== undefined) editing.edit(target, (plan) => setSignal(plan, target.index, signal.id));
      };
      return { ...listing(signals, held, { pick: pickSignal }), buttons: [newSignal()] };
    }
    case 'stance':
    case 'orders':
    case 'require':
    case 'number':
    case 'time':
    case 'tally':
    case 'comparison':
    case 'parts':
    case 'on':
      return null;
  }
}
