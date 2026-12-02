import type { Language, Seat } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { erasedGroups } from '@open-northland/editor/objects';
import {
  type HeadquartersTest,
  removalEffects,
  startsLost,
  tradedGroupsLeft,
} from '@open-northland/editor/players';
import { scriptIndex } from '@open-northland/editor/rules';
import type { UnitId } from '@open-northland/map-format';
import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { shownMapText } from '../../shell/map-text.js';
import { seatNaming, seatText } from '../../shell/seat-ink.js';

/** The question's width in design px. An editor design value. */
const DIALOG_WIDTH = 460;
const NO_SEATS: ReadonlySet<Seat> = new Set();

/** Objects a question asks about: whatever else they hold, the units by id. */
interface HoldsUnits {
  readonly units: ReadonlySet<UnitId>;
}

export interface GroupQuestionDeps<Objects extends HoldsUnits> {
  readonly words: EditorMessages;
  readonly scope: MapScopeModel;
  /** The language the map's player names are written in. */
  readonly language: Language;
  readonly objects: Objects;
  /** How many objects `objects` holds. */
  readonly count: number;
  /** Whether they are taken off the map or moved. */
  readonly action: 'remove' | 'move';
  /** Whether they go all or none, as what a placement replaces: no choice of those outside the groups. */
  readonly whole?: boolean;
  /** The seats whose start a placement replaces in the same step with a headquarters of their own: they
   *  lose no start, only the goods of the store that goes. */
  readonly keeps?: ReadonlySet<Seat>;
  /** Whether a building of `house` at `level` is a headquarters, a seat's start. */
  readonly isHeadquarters: HeadquartersTest;
  /** The interface scale of the editor's plane. */
  readonly scale: number;
  /** Take off or move `chosen`, `count` objects, as one step. */
  readonly confirmed: (chosen: Objects, count: number) => void;
  /** The question closed, or none was asked: the marks go. */
  readonly closed: () => void;
}

/**
 * Take off or move what an eraser's stroke, „Usuń” or a drag of „Zaznacz” holds, asking first when that
 * does more than the objects themselves: „Usunąć obiekty z grup?” or
 * „Przenieść obiekty z grup?” with one line per group a unit of them is in, how many of its members they
 * are, how many rules use it and, for a removal, whether it is left empty, the subtitle only where a rule
 * names a group, and „Anuluj”, „Tylko te spoza grup” and „Usuń wszystkie” or „Przenieś wszystkie”; for a
 * removal also the links other units hold to the removed ones (a home, a workplace, a family, a crew) and
 * the trade offers of a group of buildings left without a building, each with its count. A moved member
 * takes its group entry along. A removal that leaves a player without a headquarters, so without a
 * start, also says so per player with the goods of its store. Without such a loss it goes ahead at once.
 */
export function askAboutGroups<Objects extends HoldsUnits>(deps: GroupQuestionDeps<Objects>): void {
  const { scope, objects } = deps;
  const names = { script: scope.script, texts: scope.texts, language: deps.language };
  const removing = deps.action === 'remove';
  const groups = erasedGroups(scope, objects);
  const links = removing ? removalEffects(scope.script, objects.units).links : 0;
  const traded = removing ? tradedGroupsLeft(scope.script, objects.units) : new Set<string>();
  const offers = scope.script.groups.reduce(
    (sum, group) =>
      sum + (group.kind === 'buildings' && traded.has(group.id) ? (group.trades?.length ?? 0) : 0),
    0,
  );
  const ended = removing ? startsLost(scope.script, objects.units, deps.isHeadquarters) : [];
  const keeps = deps.keeps ?? NO_SEATS;
  const starts = ended.filter(({ seat }) => !keeps.has(seat));
  const stores = ended.filter(({ seat, goods }) => keeps.has(seat) && goods > 0);
  const linked = groups.size > 0 || links > 0 || offers > 0;
  const others = linked || stores.length > 0;
  if (!others && starts.length === 0) {
    deps.confirmed(objects, deps.count);
    deps.closed();
    return;
  }
  const words = deps.words.objects.groupQuestion;
  const tag = bcp47Tag();
  const index = scriptIndex(scope);
  const members = new Map<string, number>();
  for (const unit of scope.script.units) {
    const group = unit.kind === 'signpost' ? undefined : unit.group;
    if (group !== undefined) members.set(group, (members.get(group) ?? 0) + 1);
  }
  const lines = element('ul', 'editor-objects__groups');
  let named = false;
  for (const [id, held] of groups) {
    const group = scope.script.groups.find((candidate) => candidate.id === id);
    const name =
      group?.label === undefined
        ? formatMessage(words.numbered, { number: group?.number ?? id })
        : formatMessage(words.labelled, { label: shownMapText(group.label) });
    const rules = new Set(index.usesOf(id).flatMap((use) => (use.where === 'computer' ? [] : [use.rule])))
      .size;
    named ||= rules > 0;
    const used = rules === 0 ? words.noRules : countText(words.rules, rules, tag);
    const total = members.get(id) ?? held;
    const told = formatMessage(words.line, { group: name, held, total, rules: used });
    // A group a removal leaves without members still stands in the rules that name it.
    const line = element('li', '');
    write(
      line,
      removing && held === total && rules > 0 ? formatMessage(words.emptied, { line: told }) : told,
    );
    lines.append(line);
  }
  const lost = (count: number, forms: EditorMessages['objects']['groupQuestion']['links']): void => {
    if (count === 0) return;
    const line = element('li', '');
    write(line, countText(forms, count, tag));
    lines.append(line);
  };
  lost(links, words.links);
  lost(offers, words.offers);
  for (const { seat, goods } of stores) {
    const line = element('li', '');
    const player = seatText(deps.words.shell, seat, seatNaming(names, seat));
    write(line, countText(words.storeGoes, goods, tag, { player }));
    lines.append(line);
  }
  for (const { seat, goods } of starts) {
    const told = formatMessage(words.startLost, {
      player: seatText(deps.words.shell, seat, seatNaming(names, seat)),
    });
    const line = element('li', '');
    write(line, goods === 0 ? told : countText(words.stockGoes, goods, tag, { line: told }));
    lines.append(line);
  }
  const note = element('p', 'editor-note');
  write(
    note,
    !removing ? words.moveNote : linked ? words.note : starts.length > 0 ? words.startNote : words.storeNote,
  );
  const startTitle = pluralForm(starts.length, words.startTitle, tag);
  const grouped = new Set(
    scope.script.units.flatMap((unit) =>
      unit.kind !== 'signpost' && unit.group !== undefined && groups.has(unit.group) ? [unit.id] : [],
    ),
  );
  const outside: Objects = {
    ...objects,
    units: new Set([...objects.units].filter((id) => !grouped.has(id))),
  };
  const dialog = openEditorDialog({
    title: !removing
      ? words.moveTitle
      : starts.length > 0
        ? others
          ? words.mixedTitle
          : startTitle
        : groups.size > 0
          ? words.title
          : links > 0 || offers > 0
            ? words.linksTitle
            : words.storeTitle,
    ...(named ? { subtitle: words.subtitle } : {}),
    width: DIALOG_WIDTH,
    closeLabel: messages().hud.shell.close,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      choices:
        groups.size === 0 || deps.whole === true
          ? []
          : [
              {
                label: removing ? words.outside : words.moveOutside,
                run: () => deps.confirmed(outside, deps.count - (objects.units.size - outside.units.size)),
              },
            ],
      primary: {
        label: removing ? words.all : words.moveAll,
        run: () => deps.confirmed(objects, deps.count),
      },
      startOn: 'cancel',
      ...(removing ? { danger: true } : {}),
    },
  });
  dialog.body.append(lines, note);
}
