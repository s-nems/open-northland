import type { Seat } from '@open-northland/data/map-format';
import { deleteSeat, type ModuleLoss, type SeatLosses } from '@open-northland/editor/players';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { shownMapText } from '../../shell/map-text.js';
import { noteLine, type PlayersContext, ruleName } from './context.js';
import { askFirst } from './start-asks.js';
import { seatText } from './view.js';

/** How many rules the question names before it counts the rest (UI.md "Deleting"). An editor design
 *  value. */
const SHOWN_RULES = 8;

/** The unit kinds in the order the question names them. */
const UNIT_KINDS = ['building', 'person', 'animal', 'vehicle', 'signpost'] as const;

/** Whether deleting a seat takes more than its roster row and attitudes, which the author is asked
 *  about first. */
function losesMore(lost: SeatLosses, named: boolean): boolean {
  return (
    named ||
    UNIT_KINDS.some((kind) => lost.units[kind] > 0) ||
    lost.objects > 0 ||
    lost.rules.length > 0 ||
    lost.planLines > 0 ||
    lost.papers > 0 ||
    lost.bans > 0 ||
    lost.startPositions > 0 ||
    lost.lastPerson ||
    lost.plan ||
    lost.modules.length > 0
  );
}

/**
 * Delete player `seat` (UI.md "Deleting") as one step. A player that holds anything besides its row,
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
  const player = seatText(ctx.words.players, view, seat);
  const asked = deleteSeat(ctx.model, seat);
  // The deletion is made from the documents as they stand when the author confirms it.
  const run = (): void => {
    const edit = deleteSeat(ctx.model, seat);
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
  const counted = (forms: Parameters<typeof pluralForm>[1], count: number) =>
    formatMessage(pluralForm(count, forms, tag), { count });
  const lines: HTMLElement[] = [];
  const units = [
    ...UNIT_KINDS.filter((kind) => lost.units[kind] > 0).map((kind) =>
      counted(own.kinds[kind], lost.units[kind]),
    ),
    ...(lost.objects > 0 ? [counted(own.kinds.wall, lost.objects)] : []),
  ];
  if (units.length > 0) lines.push(noteLine(formatMessage(own.units, { list: units.join(own.joiner) })));
  if (lost.links > 0) lines.push(noteLine(counted(own.links, lost.links)));
  const start = ctx.words.players.start;
  for (const group of lost.emptied) {
    const name =
      group.label === undefined
        ? formatMessage(start.groupNumber, { number: group.number })
        : shownMapText(group.label);
    lines.push(noteLine(formatMessage(start.askGroup, { group: name })));
  }
  if (lost.offers > 0) lines.push(noteLine(counted(own.offers, lost.offers)));
  const also = [
    ...(lost.papers > 0 ? [counted(own.papers, lost.papers)] : []),
    ...(lost.bans > 0 ? [counted(own.bans, lost.bans)] : []),
    ...(lost.startPositions > 0 ? [counted(own.startPositions, lost.startPositions)] : []),
    ...(lost.plan ? [own.plan] : []),
  ];
  if (also.length > 0) lines.push(noteLine(formatMessage(own.also, { list: also.join(own.joiner) })));
  const moduleText = ({ module, off, count }: ModuleLoss): string => {
    if (module === 'siege') return off ? own.modules.siegeOff : counted(own.modules.siege, count);
    if (off) return own.modules.off;
    return module === 'heroes' ? counted(own.modules.heroes, count) : own.modules[module];
  };
  for (const loss of lost.modules) {
    const name = ctx.words.rules.addons.kinds[loss.module].name;
    lines.push(noteLine(formatMessage(moduleText(loss), { name })));
  }
  if (lost.rules.length > 0) {
    lines.push(noteLine(counted(own.rules, lost.rules.length)));
    const list = element('ul', 'editor-players__lost');
    const rest = lost.rules.length - SHOWN_RULES;
    const names = [
      ...lost.rules.slice(0, SHOWN_RULES).map((rule) => ruleName(ctx, rule)),
      ...(rest > 0 ? [counted(own.rulesMore, rest)] : []),
    ];
    for (const name of names) {
      const item = element('li', '');
      write(item, name);
      list.append(item);
    }
    lines.push(list, noteLine(own.rulesEmpty));
  }
  if (lost.planLines > 0) lines.push(noteLine(counted(own.planLines, lost.planLines)));
  if (lost.lastPerson) lines.push(noteLine(own.lastPerson));
  return lines;
}
