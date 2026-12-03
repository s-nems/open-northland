import type { Seat } from '@open-northland/data';
import { deleteSeat, type ModuleLoss, type SeatLosses } from '@open-northland/editor/players';
import { element, write } from '../../../hud/dom/parts/dom.js';
import { bcp47Tag, countText, formatMessage } from '../../../i18n/index.js';
import { noteLine } from '../../controls/note.js';
import { seatNaming, seatText } from '../../shell/seat-ink.js';
import { groupTitle } from '../../units/names.js';
import { type PlayersContext, ruleNameOf } from './context.js';
import { askFirst } from './start-asks.js';

/** How many rules the question names before it counts the rest. An editor design
 *  value. */
const SHOWN_RULES = 8;

/** The unit kinds in the order the question names them. */
const UNIT_KINDS = ['building', 'person', 'animal', 'vehicle', 'signpost'] as const;
/** How many units of `kind` a deletion takes, the monsters counted among the people. */
const lostOf = (lost: SeatLosses, kind: (typeof UNIT_KINDS)[number]): number =>
  kind === 'person' ? lost.units.person + lost.units.monster : lost.units[kind];

/** Whether deleting a seat takes more than its roster row and attitudes, which the author is asked
 *  about first. */
function losesMore(lost: SeatLosses, named: boolean): boolean {
  return (
    named ||
    UNIT_KINDS.some((kind) => lostOf(lost, kind) > 0) ||
    lost.objects > 0 ||
    lost.rules.length > 0 ||
    lost.planLines > 0 ||
    lost.papers > 0 ||
    lost.bans > 0 ||
    lost.lastPerson ||
    lost.plan ||
    lost.modules.length > 0
  );
}

/**
 * Delete player `seat` as one step. A player that holds anything besides its row,
 * its attitudes and its colour's name is deleted only once the author says so: the question names, with
 * counts, its units, walls and gates, the links and groups they take, its offers, papers, bans and
 * plan, the add-ons that lose it, and up to {@link SHOWN_RULES} rules whose fields go empty. `done`
 * runs after the deletion, `back` once the question closed without it.
 */
export function removeSeat(
  ctx: PlayersContext,
  scale: number,
  seat: Seat,
  events: { done(): void; back(): void },
): void {
  const own = ctx.words.players.remove;
  const view = ctx.read();
  const entry = view.script.seats.find((row) => row.seat === seat);
  if (entry === undefined) return;
  const player = seatText(ctx.words.shell, seat, seatNaming(view, seat));
  const asked = deleteSeat(ctx.scope, seat);
  // The deletion is made from the documents as they stand when the author confirms it.
  const run = (): void => {
    const edit = deleteSeat(ctx.scope, seat);
    if (edit.swaps.length === 0) return;
    ctx.deleteSeat(edit);
    // The rules the deletion left to fill in are one click away, beside „Cofnij”.
    const count = ctx.read().unfilled;
    const toFill = {
      label: formatMessage(ctx.words.players.unfilled.link, { count }),
      run: ctx.openUnfilled,
    };
    ctx.toast(formatMessage(own.done, { player }), [
      { label: ctx.words.shell.undo, run: () => ctx.undo() },
      ...(count > 0 ? [toFill] : []),
    ]);
    events.done();
  };
  if (!losesMore(asked.lost, entry.name !== undefined)) {
    run();
    return;
  }
  const dialog = askFirst(ctx, scale, {
    title: formatMessage(own.title, { player }),
    lines: [...lossLines(ctx, asked.lost), noteLine(formatMessage(own.numbers, { seat }))],
    confirm: own.confirm,
    run,
    back() {
      unlisten();
      events.back();
    },
  });
  // An undo or redo under the question changes what it counts: it closes, and nothing is deleted.
  const unlisten = ctx.model.listen(() => dialog.close());
}

/** The question's lines: what goes from the map, then from the start, the add-ons and the rules. */
function lossLines(ctx: PlayersContext, lost: SeatLosses): HTMLElement[] {
  const own = ctx.words.players.remove;
  const tag = bcp47Tag();
  const lines: HTMLElement[] = [];
  const units = [
    ...UNIT_KINDS.filter((kind) => lostOf(lost, kind) > 0).map((kind) =>
      countText(own.kinds[kind], lostOf(lost, kind), tag),
    ),
    ...(lost.objects > 0 ? [countText(own.kinds.wall, lost.objects, tag)] : []),
  ];
  if (units.length > 0)
    lines.push(noteLine(formatMessage(own.units, { list: units.join(ctx.words.shell.listJoiner) })));
  if (lost.links > 0) lines.push(noteLine(countText(own.links, lost.links, tag)));
  const start = ctx.words.players.start;
  for (const group of lost.emptied) {
    lines.push(noteLine(formatMessage(start.askGroup, { group: groupTitle(ctx.words, group) })));
  }
  if (lost.offers > 0) lines.push(noteLine(countText(own.offers, lost.offers, tag)));
  const also = [
    ...(lost.papers > 0 ? [countText(own.papers, lost.papers, tag)] : []),
    ...(lost.bans > 0 ? [countText(own.bans, lost.bans, tag)] : []),
    ...(lost.plan ? [own.plan] : []),
  ];
  if (also.length > 0)
    lines.push(noteLine(formatMessage(own.also, { list: also.join(ctx.words.shell.listJoiner) })));
  const moduleText = ({ module, off, count }: ModuleLoss): string => {
    if (module === 'siege') return off ? own.modules.siegeOff : countText(own.modules.siege, count, tag);
    return off ? own.modules.off : own.modules[module];
  };
  for (const loss of lost.modules) {
    const name = ctx.words.rules.addons.kinds[loss.module].name;
    lines.push(noteLine(formatMessage(moduleText(loss), { name })));
  }
  if (lost.rules.length > 0) {
    lines.push(noteLine(countText(own.rules, lost.rules.length, tag)));
    const list = element('ul', 'editor-players__lost');
    const rest = lost.rules.length - SHOWN_RULES;
    const names = [
      ...lost.rules.slice(0, SHOWN_RULES).map((rule) => ruleNameOf(ctx, rule)),
      ...(rest > 0 ? [countText(own.rulesMore, rest, tag)] : []),
    ];
    for (const name of names) {
      const item = element('li', '');
      write(item, name);
      list.append(item);
    }
    lines.push(list, noteLine(own.rulesEmpty));
  }
  if (lost.planLines > 0) lines.push(noteLine(countText(own.planLines, lost.planLines, tag)));
  if (lost.lastPerson) lines.push(noteLine(own.lastPerson));
  return lines;
}
