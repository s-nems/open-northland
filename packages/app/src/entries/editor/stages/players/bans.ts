import type { RuleId, ScriptDocument } from '@open-northland/data/map-format';
import {
  addBan,
  type BanKind,
  permissionsOf,
  playerStep,
  removeBan,
  scriptEdit,
} from '@open-northland/editor/players';
import { type GoalOp, type ResultOp, type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownEntry, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { shownMapText } from '../../shell/map-text.js';
import type { NamedKind } from './choices.js';
import { noteLine, type PlayersContext } from './context.js';
import { contentName, type PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

const ADD_KEY = 'bans.add';
const BAN_KINDS: readonly BanKind[] = ['job', 'house', 'good'];
const NAME_KIND: Readonly<Record<BanKind, NamedKind>> = { job: 'job', house: 'houseType', good: 'good' };
/** The actions that lift a map ban („zdejmij zakaz mapy”, RULES.md R29, R30, R42). */
const LIFTING_OPS: ReadonlySet<GoalOp | ResultOp> = new Set<ResultOp>([
  'AllowJob',
  'AllowHouse',
  'AllowGood',
]);
/** The field of a lifting action that names the player. */
const PLAYER_FIELD = 'player';
/** The lifting rules the note links to by name; the rest it counts. Editor design value. */
const SHOWN_RULES = 8;
const SEPARATOR = ':';

/** The block „Zakazy mapy” of a player's start. */
export interface BansBlock {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * „Zakazy mapy” (UI.md "Start detail"): what the map forbids a player until a rule lifts it, as chips in
 * three rows, „Zawody”, „Budynki”, „Wyroby”, each with its x. „Dodaj zakaz…” lists by kind what the
 * player's tribe has and is not banned from yet, and writes the ban for that tribe. A converted row of
 * another tribe shows the tribe; rows that forbid nothing fold into one line. The note counts the
 * rules that lift the player's bans and links to them.
 */
export function createBansBlock(ctx: PlayersContext): BansBlock {
  const own = ctx.words.players.bans;
  const root = element('section', 'editor-players__block');
  const index: ScriptIndex = scriptIndex(ctx.model.main);
  let drawn: readonly unknown[] = [];

  const commit = (seat: number, step: 'ban' | 'unban', next: (script: ScriptDocument) => ScriptDocument) => {
    const script = ctx.model.main.script;
    ctx.commit(scriptEdit(playerStep(step, { seat }), script, next(script)));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat, tribe } = entry;
    const rows = permissionsOf(view.script, seat);
    const bans = rows.filter(({ row }) => !row.allowed);
    const name = (kind: BanKind, slug: string) =>
      contentName(ctx.words.players, ctx.choices, NAME_KIND[kind], slug);
    const tribeName = (slug: string) => contentName(ctx.words.players, ctx.choices, 'tribe', slug);

    const title = element('h4', 'editor-players__label');
    write(title, own.title);
    const count = element('span', 'editor-players__count');
    write(count, String(bans.length));
    title.append(' ', count);
    const nodes: HTMLElement[] = [title];
    if (bans.length === 0) nodes.push(noteLine(own.none));
    for (const kind of BAN_KINDS) {
      const ofKind = bans.filter(({ row }) => row.kind === kind);
      if (ofKind.length === 0) continue;
      const line = element('div', 'editor-players__bans');
      const caption = element('span', 'editor-players__bankind');
      write(caption, own.kinds[kind]);
      line.append(caption);
      for (const [at, { row, index: place }] of ofKind.entries()) {
        const label =
          row.tribe === tribe
            ? name(kind, row.name)
            : formatMessage(own.otherTribe, { name: name(kind, row.name), tribe: tribeName(row.tribe) });
        const chip = button('editor-players__ban', GLYPH.close);
        chip.prepend(label);
        chip.setAttribute(KEY_ATTRIBUTE, `bans.${kind}.${at}`);
        const lift = formatMessage(own.remove, { name: label });
        chip.setAttribute('aria-label', lift);
        setTip(chip, lift);
        chip.addEventListener('click', () => commit(seat, 'unban', (script) => removeBan(script, place)));
        line.append(chip);
      }
      nodes.push(line);
    }
    const allowed = rows.length - bans.length;
    if (allowed > 0) nodes.push(noteLine(formatMessage(own.allowedRows, { count: allowed })));

    const offered = ctx.choices.bansOf(tribe);
    const banned = new Set(
      bans.filter(({ row }) => row.tribe === tribe).map(({ row }) => `${row.kind}${SEPARATOR}${row.name}`),
    );
    const entries: DropdownEntry<string>[] = [
      { id: '', label: own.add, disabled: true },
      ...BAN_KINDS.map((kind) => ({
        group: own.kinds[kind],
        choices: offered[kind]
          .filter((choice) => !banned.has(`${kind}${SEPARATOR}${choice.slug}`))
          .map((choice) => ({ id: `${kind}${SEPARATOR}${choice.slug}`, label: choice.name })),
      })),
    ];
    const add = dropdownControl<string>({
      label: own.add,
      className: 'on-res-select',
      entries,
      active: '',
      onPick(id) {
        const at = id.indexOf(SEPARATOR);
        const kind = BAN_KINDS.find((each) => each === id.slice(0, at));
        if (kind !== undefined)
          commit(seat, 'ban', (script) => addBan(script, seat, tribe, kind, id.slice(at + 1)));
        add.setActive('');
      },
    });
    add.button.setAttribute(KEY_ATTRIBUTE, ADD_KEY);
    const addField = element('span', 'on-res-field editor-players__select editor-players__adder');
    addField.append(add.root);
    nodes.push(addField, noteLine(own.note), liftingNote(seat));
    root.replaceChildren(...nodes);
  }

  /** The rules the game plays that lift a ban of `seat`, by number and name, each a link to the rule. */
  function liftingNote(seat: number): HTMLElement {
    const line = element('p', 'editor-note editor-players__lifting');
    const rules = [
      ...new Set(
        index
          .usesOf(seat)
          .flatMap((use) =>
            use.where === 'line' && !use.skipped && LIFTING_OPS.has(use.op) && use.field === PLAYER_FIELD
              ? [use.rule]
              : [],
          ),
      ),
    ];
    if (rules.length === 0) {
      write(line, own.noLifting);
      return line;
    }
    const tag = bcp47Tag();
    line.append(formatMessage(pluralForm(rules.length, own.lifting, tag), { count: rules.length }), ' ');
    for (const [at, rule] of rules.slice(0, SHOWN_RULES).entries()) {
      if (at > 0) line.append(own.joiner);
      line.append(ruleLink(rule));
    }
    const rest = rules.length - SHOWN_RULES;
    if (rest > 0) line.append(formatMessage(pluralForm(rest, own.more, tag), { count: rest }));
    return line;
  }

  function ruleLink(rule: RuleId): HTMLElement {
    const found = index.rule(rule);
    const number = (found?.run ?? 0) + 1;
    const label = found?.rule.label;
    const link = button('editor-link editor-players__rule');
    link.setAttribute(KEY_ATTRIBUTE, `bans.rule.${rule}`);
    write(
      link,
      label === undefined
        ? formatMessage(own.ruleNumber, { number })
        : formatMessage(own.rule, { number, label: shownMapText(label) }),
    );
    link.addEventListener('click', () => ctx.openRule(rule));
    return link;
  }

  return {
    element: root,
    show(view, entry) {
      const now = [entry, view.script.start.permissions, view.script.folders];
      if (now.every((held, at) => held === drawn[at])) return;
      drawn = now;
      const key = focusedKey(root);
      draw(view, entry);
      if (key !== null)
        focusKey(root, key, root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${ADD_KEY}"]`) ?? root);
    },
  };
}
