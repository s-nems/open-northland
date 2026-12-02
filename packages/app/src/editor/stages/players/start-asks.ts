import type { Seat } from '@open-northland/data';
import { type Start, untaggedCounters } from '@open-northland/editor/players';
import { element } from '../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import { type AskingDialog, openEditorDialog } from '../../shell/dialog.js';
import { noteLine } from '../../shell/note.js';
import { type PlayersContext, ruleLink } from './context.js';
import type { PlayersView } from './view.js';

/** The width of a dialog that asks before a start's edit replaces what it holds, in design px. */
const ASK_WIDTH = 460;

/** What a dialog asks before an edit: its title and player, the lines that say what goes, the button
 *  that makes the edit as one step, and where the keyboard goes once it closes. */
export interface Ask {
  readonly title: string;
  readonly subtitle?: string;
  readonly lines: readonly HTMLElement[];
  readonly confirm: string;
  readonly run: () => void;
  readonly back: () => void;
}

/** Ask before an edit that replaces what the author placed; „Anuluj” has the keyboard first. */
export function askFirst(ctx: PlayersContext, scale: number, ask: Ask): AskingDialog {
  const dialog = openEditorDialog({
    title: ask.title,
    ...(ask.subtitle === undefined ? {} : { subtitle: ask.subtitle }),
    width: ASK_WIDTH,
    scale,
    closeLabel: messages().hud.shell.close,
    closed: ask.back,
    actions: {
      cancel: ctx.words.players.start.askKeep,
      primary: { label: ask.confirm, run: ask.run },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(...ask.lines);
  return dialog;
}

/** „3 budynki” and „19 osób”: the start's buildings beside its headquarters and its people. */
export function startCounts(
  ctx: PlayersContext,
  start: Start,
): { readonly buildings: string; readonly people: string; readonly other: number } {
  const own = ctx.words.players.start;
  const tag = bcp47Tag();
  const other = start.units.filter((unit) => unit.kind === 'building' && unit !== start.headquarters).length;
  const people = start.units.filter((unit) => unit.kind === 'person').length;
  return {
    buildings: formatMessage(pluralForm(other, own.buildingsCount, tag), { count: other }),
    people: formatMessage(pluralForm(people, own.peopleCount, tag), { count: people }),
    other,
  };
}

/** The line that the rules counting `seat`'s units without a group change with its start, the first of
 *  them linked with the way back under key `key`, or unlinked inside a dialog without one; none when no
 *  rule counts them. */
export function countersLine(
  ctx: PlayersContext,
  view: PlayersView,
  seat: Seat,
  key: string | null,
): HTMLElement[] {
  const rules = untaggedCounters(view.script, seat);
  const first = rules[0];
  if (first === undefined) return [];
  const own = ctx.words.players.start;
  const line = noteLine(
    formatMessage(pluralForm(rules.length, own.counters, bcp47Tag()), { count: rules.length }),
  );
  if (key === null) return [line];
  const lead = element('span', '');
  lead.append(` ${own.countersFirst} `);
  line.append(lead, ruleLink(ctx, first, key));
  return [line];
}
