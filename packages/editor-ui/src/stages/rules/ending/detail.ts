import { MAP_GOAL_GOODS_MAX } from '@open-northland/data';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import {
  blankGoal,
  duration,
  type EndingReading,
  endingSeats,
  endsByLastStanding,
  type MainBuilding,
  mainBuildingSeats,
  slotPick,
  writesRules,
} from '@open-northland/editor/rules';
import { countText, formatMessage } from '@open-northland/i18n';
import type { FolderId } from '@open-northland/map-format';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import { createNote, noteLine } from '../../../controls/note.js';
import { joinSentences } from '../../../i18n/index.js';
import { type Control, field, numberControl, selectControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { amountRows } from '../recipes/fields/amounts.js';
import { createMainBuildingRows } from './buildings.js';
import {
  DEFAULT_AMOUNT,
  type EndingDraft,
  type EndingEntry,
  endingName,
  entryOf,
  LEAST_GOODS,
  unwritten,
} from './choices.js';
import type { EndingLineDeps } from './line.js';

/** A time limit falls after at least one second of play: at 0 it would end the match at once. */
const LEAST_LIMIT_SECONDS = 1;

export interface EndingDetailDeps
  extends Pick<
    EndingLineDeps,
    'words' | 'model' | 'names' | 'context' | 'goods' | 'openPlayers' | 'map' | 'toast'
  > {
  readonly draft: EndingDraft;
  /** Write the choice in place with the draft's numbers, as a field the author changed asks. */
  readonly rewrite: () => void;
  /** Write the choice in place now, as „Zapisz teraz” asks. */
  readonly writeNow: () => void;
  readonly folderLabel: (id: FolderId | undefined) => string | null;
}

export interface EndingDetail {
  readonly element: HTMLElement;
  /** Show the choice of `reading`; `noWin` where the map's own rules give nobody a win. */
  show(reading: EndingReading, noWin: boolean): void;
}

export function createEndingDetail(deps: EndingDetailDeps): EndingDetail {
  const { words, model, draft } = deps;
  const own = words.rules.ending;
  const names = words.players.ending.choices;
  const form = words.rules.form;
  const amounts = boundsOf(slotPick({ list: 'conditions', line: blankGoal('goodsAmount') }, 'amount'));
  const timeBounds = boundsOf(slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds'));
  const seconds = { min: Math.max(LEAST_LIMIT_SECONDS, timeBounds.min), max: timeBounds.max };

  const detail = element('div', 'editor-rules__ending-detail');
  detail.id = 'editor-rules-ending-detail';
  const sentence = element('p', 'editor-note');
  const fields = element('div', 'editor-rules__ending-fields');
  const notes = element('div', 'editor-rules__ending-notes');
  const openPlayers = button('on-button');
  write(openPlayers, own.detail.openPlayers);
  openPlayers.addEventListener('click', deps.openPlayers);
  const writeNow = button('on-button');
  write(writeNow, own.detail.write);
  writeNow.addEventListener('click', () => {
    deps.writeNow();
    writeNow.focus();
  });
  detail.append(sentence, fields, notes, openPlayers, writeNow);

  // ---------- the detail's fields ----------
  const fieldNote = createNote(true);
  /** A field's value put into the draft, then the choice in place written with the draft's numbers. */
  const rewrite =
    <Value>(put: (value: Value) => void) =>
    (value: Value) => {
      put(value);
      deps.rewrite();
    };
  const amount = numberControl<EndingReading>({
    key: 'ending.amount',
    label: own.fields.amount,
    read: () => draft.amount,
    bounds: () => amounts,
    tip: form.bounds,
    note: fieldNote,
    texts: typedTexts(form, 'number'),
    write: rewrite<number>((value) => {
      draft.amount = value;
    }),
  });
  // The goods all count at once, as the game reads a goal table row or the rule's conditions.
  const goods = amountRows(
    { words, changed: deps.rewrite },
    {
      key: 'ending.goods',
      caption: own.fields.goods,
      add: own.fields.addGood,
      remove: own.fields.removeGood,
      amount: own.fields.amount,
      choices: () => deps.goods,
      rows: () => draft.goods,
      bounds: amounts,
      fresh: DEFAULT_AMOUNT,
      most: MAP_GOAL_GOODS_MAX,
      least: LEAST_GOODS,
    },
  );
  const people = selectControl<EndingReading>({
    key: 'ending.people',
    label: own.fields.people,
    read: () => draft.people,
    choices: () => [
      { id: 'inhabitants', label: own.fields.inhabitants },
      { id: 'soldiers', label: own.fields.soldiers },
    ],
    write: rewrite<string>((id) => {
      draft.people = id === 'soldiers' ? 'soldiers' : 'inhabitants';
    }),
  });
  const time = numberControl<EndingReading>({
    key: 'ending.time',
    label: own.fields.time,
    read: () => draft.seconds,
    bounds: () => seconds,
    tip: form.timeTip,
    note: fieldNote,
    texts: typedTexts(form, 'time'),
    clock: true,
    write: rewrite<number>((value) => {
      draft.seconds = value;
    }),
  });
  const outcome = selectControl<EndingReading>({
    key: 'ending.outcome',
    label: own.fields.outcome,
    read: () => draft.outcome,
    choices: () => [
      { id: 'won', label: own.fields.won },
      { id: 'lost', label: own.fields.lost },
    ],
    write: rewrite<string>((id) => {
      draft.outcome = id === 'lost' ? 'lost' : 'won';
    }),
  });
  const buildings = createMainBuildingRows({
    words,
    model,
    names: deps.names,
    map: deps.map,
    toast: (text) => deps.toast(text),
    buildings: () => draft.buildings,
    choose: rewrite<MainBuilding[]>((chosen) => {
      draft.buildings = chosen;
    }),
  });
  const fieldOf = (label: string, control: Control<EndingReading>) => ({
    element: field(label, control.element, null, createNote()).element,
    control,
  });
  const shown = {
    amount: fieldOf(own.fields.amount, amount),
    goods: { element: goods.element, control: { element: goods.element, show: () => goods.show() } },
    people: fieldOf(own.fields.people, people),
    time: fieldOf(own.fields.time, time),
    outcome: fieldOf(own.fields.outcome, outcome),
    buildings: {
      element: buildings.element,
      control: { element: buildings.element, show: () => buildings.show() },
    },
  };
  fields.append(...Object.values(shown).map((each) => each.element), fieldNote.element);
  fieldNote.clearsOnLeaving(fields);

  const seat = (number: number): string => deps.names.seatText(number);
  const peopleText = (choice: 'inhabitants' | 'soldiers', count: number): string =>
    countText(choice === 'soldiers' ? own.soldiers : own.inhabitants, count);

  function show(reading: EndingReading, noWin: boolean): void {
    const { editor } = model;
    const { script } = model.main;
    const skirmish = editor.kind === 'skirmish';
    const seats = endingSeats(script);
    const human = seats === null ? '' : seat(seats.human);
    const entry = entryOf(reading.choice);
    const goodsText = draft.goods
      .map(({ slug, amount: count }) =>
        formatMessage(own.detail.goodsItem, {
          amount: count,
          good: deps.goods.find((choice) => choice.slug === slug)?.name ?? deps.names.content('good', slug),
        }),
      )
      .join(words.shell.listJoiner);
    // On a multiplayer map the game decides by its goal table, as it reads the rules.
    const lobby = playsAsMultiplayer(model.meta, null);
    const lastStanding = endsByLastStanding(script);
    const named = mainBuildingSeats(editor.kind, script);
    const built = new Set(draft.buildings.map((each) => each.seat));
    const rivalsBuilt = (seats?.rivals ?? []).filter((rival) => built.has(rival));
    // A scenario's human seat loses with its main building, where it has one, and wins once the rivals' fall.
    const wins =
      rivalsBuilt.length === 0
        ? own.detail.mainBuildingNoWin
        : formatMessage(own.detail.mainBuildingWins, {
            human,
            rivals: rivalsBuilt.map(seat).join(words.shell.listJoiner),
          });
    const scenarioBuildings =
      seats !== null && built.has(seats.human)
        ? joinSentences(words.shell, [formatMessage(own.detail.mainBuildingLoses, { human }), wins])
        : wins;
    const lines: Record<EndingEntry, string> = {
      eliminate: skirmish
        ? lobby && !lastStanding
          ? own.detail.verdictRules
          : own.detail.lastStanding
        : formatMessage(own.detail.rivals, {
            human,
            rivals: (seats?.rivals ?? []).map(seat).join(words.shell.listJoiner),
          }),
      goods: formatMessage(skirmish ? own.detail.goodsRow : own.detail.goodsRule, {
        human,
        goods: goodsText,
      }),
      people: formatMessage(skirmish ? own.detail.peopleRow : own.detail.peopleRule, {
        human,
        people: peopleText(draft.people, draft.amount),
      }),
      timeLimit: formatMessage(draft.outcome === 'won' ? own.detail.timeWon : own.detail.timeLost, {
        human,
        time: duration(draft.seconds, deps.context),
      }),
      ownRules: lobby && lastStanding ? own.detail.noVerdictRules : own.detail.ownRules,
      mainBuilding: skirmish
        ? lobby && !lastStanding
          ? own.detail.verdictRules
          : own.detail.mainBuildingSkirmish
        : scenarioBuildings,
    };
    write(
      sentence,
      reading.waiting
        ? formatMessage(own.detail.waits, { choice: endingName(names, reading.choice, editor.kind) })
        : lines[entry],
    );
    setHidden(openPlayers, !reading.waiting);
    setHidden(writeNow, !unwritten(editor.kind, reading));
    const visible: Record<keyof typeof shown, boolean> = {
      amount: entry === 'people',
      goods: entry === 'goods',
      people: entry === 'people',
      time: entry === 'timeLimit',
      outcome: entry === 'timeLimit',
      buildings: entry === 'mainBuilding' && !reading.waiting,
    };
    for (const [name, each] of Object.entries(shown) as [
      keyof typeof shown,
      (typeof shown)[keyof typeof shown],
    ][]) {
      setHidden(each.element, !visible[name]);
      if (visible[name]) each.control.show(reading, true);
    }
    const said: string[] = [];
    const folder = deps.folderLabel(editor.ending.folder);
    if (reading.written === 'edited')
      said.push(folder === null ? own.detail.editedRows : formatMessage(own.detail.edited, { folder }));
    else if (folder !== null && writesRules(editor.kind, reading.choice)) {
      const written = entry === 'mainBuilding' ? own.detail.writtenRules : own.detail.written;
      said.push(formatMessage(written, { folder }));
    }
    if (unwritten(editor.kind, reading)) said.push(own.detail.unwritten);
    const without = (named?.seats ?? []).filter((each) => !built.has(each));
    if (entry === 'mainBuilding' && !reading.waiting && without.length > 0)
      said.push(
        formatMessage(own.detail.withoutBuilding, { seats: without.map(seat).join(words.shell.listJoiner) }),
      );
    // „Pokonanie rywali” names the lowest human seat alone; every other seat in use that is not its ally
    // at the start is a rival to see out, other human seats among them.
    const others = (seats?.rivals ?? []).filter((rival) =>
      script.seats.some((row) => row.seat === rival && row.control === 'human'),
    );
    if (!skirmish && seats !== null && entry === 'eliminate') {
      if (others.length > 0)
        said.push(
          formatMessage(own.detail.otherHumans, {
            human,
            others: others.map(seat).join(words.shell.listJoiner),
          }),
        );
      if (seats.allies.length > 0)
        said.push(
          formatMessage(own.detail.allies, {
            human,
            allies: seats.allies.map(seat).join(words.shell.listJoiner),
          }),
        );
    }
    if (noWin) said.push(own.noWin);
    notes.replaceChildren(...said.map((text) => noteLine(text)));
  }

  return { element: detail, show };
}

/** The bounds of a pick of a number or a time. */
function boundsOf(pick: ReturnType<typeof slotPick>): { readonly min: number; readonly max: number } {
  if (pick.kind === 'number' || pick.kind === 'time') return { min: pick.min, max: pick.max };
  throw new Error('rules: an ending counts with a number or a time');
}
