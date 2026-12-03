import { peopleOnSeat, SOLDIER_PROFESSION } from '@open-northland/data';
import {
  addBan,
  bannedName,
  bansOf,
  playerStep,
  removeBan,
  scriptEdit,
} from '@open-northland/editor/players';
import type { ActionKind, ConditionKind, ScriptIndex } from '@open-northland/editor/rules';
import {
  BAN_KINDS,
  type Ban,
  type BanKind,
  Figure,
  type RuleId,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../hud/dom/parts/dom.js';
import { type DropdownEntry, dropdownControl } from '../../../hud/dom/parts/dropdown.js';
import { bcp47Tag, countText, formatMessage } from '../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../controls/control-key.js';
import type { NamedKind } from '../../units/choices.js';
import { listHead } from '../../units/list.js';
import { contentName } from '../../units/names.js';
import { type PlayersContext, ruleLink } from './context.js';
import type { PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

export const ADD_BAN_KEY = 'bans.add';
/** What each action that lifts a map ban lifts („zdejmij zakaz mapy”): the kind
 *  of ban and the field that names the thing, a profession by the figure of who takes it up. */
const LIFTS: ReadonlyMap<ConditionKind | ActionKind, { readonly kind: BanKind; readonly field: string }> =
  new Map<ActionKind, { readonly kind: BanKind; readonly field: string }>([
    ['allowProfession', { kind: 'profession', field: 'figure' }],
    ['allowHouseType', { kind: 'houseType', field: 'houseType' }],
    ['allowGood', { kind: 'good', field: 'good' }],
  ]);
/** The field of a lifting action that names the player. */
const SEAT_FIELD = 'seat';
const TRIBE_FIELD = 'tribe';
/** The words of each kind of ban's thing among the content's names. */
const NAMED: Readonly<Record<BanKind, NamedKind>> = {
  profession: 'job',
  houseType: 'houseType',
  good: 'good',
};

/** One lift of a map ban a rule the game plays makes for a seat: of one thing, for one tribe. */
export interface Lift {
  readonly rule: RuleId;
  readonly kind: BanKind;
  /** The people the line names; undefined where its figure leaves them to the seat. */
  readonly tribe: string | undefined;
  /** The house type or good, or the figure of a profession. */
  readonly name: unknown;
}

/** The lifts of `seat`'s map bans that the rules of `index` make, in rule order. */
export function liftsOf(index: ScriptIndex, seat: number): readonly Lift[] {
  return index.usesOf(seat).flatMap((use): Lift[] => {
    if (use.where !== 'line' || use.list !== 'actions' || use.skipped || use.field !== SEAT_FIELD) return [];
    const lift = LIFTS.get(use.kind);
    const line = index.rule(use.rule)?.rule.actions[use.index];
    if (lift === undefined || line === undefined) return [];
    const { kind, field } = lift;
    const name = storedIn(line, field);
    if (kind !== 'profession') {
      const tribe = storedIn(line, TRIBE_FIELD);
      return [{ rule: use.rule, kind, tribe: typeof tribe === 'string' ? tribe : undefined, name }];
    }
    const figure = Figure.safeParse(name);
    if (!figure.success || 'species' in figure.data) return [];
    return [{ rule: use.rule, kind, tribe: figure.data.tribe, name: figure.data }];
  });
}

/** Whether `lift` lifts the ban `ban` of a seat of people `own`: the same kind, people and thing, as
 *  the game matches them. A soldier's lift counts whatever weapon it names, since the ban holds every
 *  class. */
export function lifts(lift: Lift, ban: Ban, own: string | undefined): boolean {
  if (lift.kind !== ban.kind || peopleOnSeat(lift.tribe, own) !== peopleOnSeat(ban.tribe, own)) return false;
  switch (ban.kind) {
    case 'houseType':
      return lift.name === ban.houseType;
    case 'good':
      return lift.name === ban.good;
    case 'profession': {
      const figure = Figure.safeParse(lift.name);
      if (!figure.success || 'species' in figure.data) return false;
      const { profession, hero, stage, sex } = figure.data;
      return profession === ban.profession && hero === ban.hero && stage === ban.stage && sex === ban.sex;
    }
  }
}

/** The lifting rules the note links to by name; the rest it counts. Editor design value. */
const SHOWN_RULES = 8;
const SEPARATOR = ':';

/** The block „Zakazy mapy” of a player's start. */
export interface BansBlock {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/** „Zakazy mapy”: what the map forbids a player until a rule lifts it. „Dodaj zakaz…” offers only what
 *  the player's tribe has and is not banned from yet; a converted row of another tribe shows the tribe. */
export function createBansBlock(ctx: PlayersContext): BansBlock {
  const own = ctx.words.players.bans;
  const root = element('section', 'editor-players__block');
  const index = ctx.rules;
  let drawn: readonly unknown[] = [];

  const commit = (seat: number, step: 'ban' | 'unban', next: (script: ScriptDocument) => ScriptDocument) => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep(step, { seat }), script, next(script)));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat, tribe } = entry;
    const bans = bansOf(view.script, seat);
    const people = ctx.choices.played;
    /** A banned thing in the game's words: the soldier as every class of his, anything else by name. */
    const name = (kind: BanKind, slug: string) =>
      kind === 'profession' && people.identityOf(slug)?.profession === SOLDIER_PROFESSION
        ? own.soldier
        : contentName(ctx.words, ctx.choices, NAMED[kind], slug);
    const tribeName = (slug: string) => contentName(ctx.words, ctx.choices, 'tribe', slug);

    const title = element('h4', 'editor-players__label');
    write(title, own.title);
    const count = element('span', 'editor-players__count');
    write(count, String(bans.length));
    title.append(' ', count);
    const nodes: HTMLElement[] = [];
    for (const kind of BAN_KINDS) {
      const ofKind = bans.filter(({ row }) => row.kind === kind);
      if (ofKind.length === 0) continue;
      const line = element('div', 'editor-players__bans');
      const caption = element('span', 'editor-players__bankind');
      write(caption, own.kinds[kind]);
      line.append(caption);
      for (const [at, { row, index: place }] of ofKind.entries()) {
        const banned = name(kind, bannedName(row, people));
        const label =
          row.tribe === undefined
            ? banned
            : formatMessage(own.otherTribe, { name: banned, tribe: tribeName(row.tribe) });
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

    const offered = ctx.choices.bansOf(tribe);
    const banned = new Set(
      bans
        .filter(({ row }) => row.tribe === undefined)
        .map(({ row }) => `${row.kind}${SEPARATOR}${bannedName(row, people)}`),
    );
    const entries: DropdownEntry<string>[] = [
      { id: '', label: own.add, disabled: true },
      ...BAN_KINDS.map((kind) => ({
        group: own.kinds[kind],
        choices: offered[kind]
          .filter((choice) => !banned.has(`${kind}${SEPARATOR}${choice.slug}`))
          .map((choice) => ({
            id: `${kind}${SEPARATOR}${choice.slug}`,
            label: name(kind, choice.slug),
            ...(choice.detail === undefined ? {} : { detail: choice.detail }),
          })),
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
          commit(seat, 'ban', (script) => addBan(script, seat, tribe, kind, id.slice(at + 1), people));
        add.setActive('');
      },
    });
    add.button.setAttribute(KEY_ATTRIBUTE, ADD_BAN_KEY);
    setTip(add.button, own.note);
    const addField = element('span', 'on-res-field editor-players__select editor-players__adder');
    addField.append(add.root);
    if (bans.length > 0) nodes.push(liftingNote(entry, bans));
    root.replaceChildren(listHead(title, addField), ...nodes);
  }

  /** The rules the game plays that lift one of `bans`, by number and name, each a link to the rule. */
  function liftingNote({ seat, tribe }: SeatEntry, bans: readonly { readonly row: Ban }[]): HTMLElement {
    const line = element('p', 'editor-note editor-players__lifting');
    const rules = [
      ...new Set(
        liftsOf(index, seat)
          .filter((lift) => bans.some(({ row }) => lifts(lift, row, tribe)))
          .map((lift) => lift.rule),
      ),
    ];
    if (rules.length === 0) {
      write(line, own.noLifting);
      return line;
    }
    const tag = bcp47Tag();
    line.append(countText(own.lifting, rules.length, tag), ' ');
    for (const [at, rule] of rules.slice(0, SHOWN_RULES).entries()) {
      if (at > 0) line.append(ctx.words.shell.listJoiner);
      line.append(ruleLink(ctx, rule, `bans.rule.${rule}`));
    }
    const rest = rules.length - SHOWN_RULES;
    if (rest > 0) line.append(countText(own.more, rest, tag));
    return line;
  }

  return {
    element: root,
    show(view, entry) {
      const now = [entry, view.script.start.bans, view.script.folders];
      if (now.every((held, at) => held === drawn[at])) return;
      drawn = now;
      const key = focusedKey(root);
      draw(view, entry);
      if (key !== null)
        focusKey(root, key, root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${ADD_BAN_KEY}"]`) ?? root);
    },
  };
}
