import { MAP_HEROES_BOUNDS } from '@open-northland/data';
import {
  addHero,
  addHeroGood,
  addHeroRefusal,
  blankHeroes,
  deleteHero,
  deleteHeroGood,
  type Hero,
  type Heroes,
  type HeroNumber,
  type HeroRefusal,
  heroBounds,
  heroScale,
  setHeroCell,
  setHeroName,
  switchHeroes,
} from '@open-northland/editor/rules';
import { systems } from '@open-northland/sim';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createNote } from '../../../shell/note.js';
import type { ContentChoice } from './choices.js';
import { type Control, field, numberControl, selectControl, switchControl, textControl } from './fields.js';
import { type AddonForm, type AddonFormDeps, createAddonForm, type FormContext, shapeOf } from './form.js';
import { goodsList } from './lists.js';
import { choicesOf, grid, pointField, rangedLabel, seatText, section, textOf, typedTexts } from './parts.js';
import { afterRowDeleted } from './point-keys.js';
import { tableButton } from './tables.js';

type HeroWords = EditorMessages['rules']['addons']['heroes'];
type HeroContext = FormContext<Heroes, HeroRefusal>;

const { equipment: mostGoods, placed: mostHeroes, minEntries } = MAP_HEROES_BOUNDS;
const pointKey = (row: number) => `heroes.${row}.point`;

/**
 * The „Bohaterowie” form (RULES.md section 7): one card per placed hero with his player, tribe, trade,
 * point, health, size, look, name and equipment. The game's map escalation places them once, at match
 * start (`sim` `map-escalation/heroes.ts`).
 */
export function createHeroesForm(deps: AddonFormDeps & { readonly openPlayers: () => void }): AddonForm {
  const words = deps.words.heroes;
  const scope = deps.model.main;
  const cells = { width: scope.terrain.width, height: scope.terrain.height };
  return createAddonForm<Heroes, HeroRefusal>(deps, {
    key: 'heroes',
    name: deps.words.kinds.heroes.name,
    note: deps.words.kinds.heroes.note,
    read: () => scope.script.modules.heroes,
    blank: () => blankHeroes(scope.script, cells),
    watched: () => [scope.strings, scope.script.seats],
    switchOn: (heroes) => switchHeroes(scope.script, heroes),
    switchOff: () => switchHeroes(scope.script, null),
    filled: (heroes) => heroes.placed.map((_, row) => pointKey(row)),
    refusal: (refused, params) =>
      formatMessage(words.refusals[refused], {
        max: refused === 'fullGear' ? mostGoods : mostHeroes,
        ...params,
      }),
    sections: (ctx) => [
      {
        shape: (heroes, on) => shapeOf(on, heroes.placed.length),
        build: (heroes) => heroesSection(ctx, words, heroes),
      },
    ],
    needs: { text: words.needsSeats, action: { label: deps.words.form.toPlayers, run: deps.openPlayers } },
    points: (heroes) =>
      heroes.placed.map((hero, row) => ({
        label: formatMessage(words.heading, { n: row + 1 }),
        point: { x: hero.x, y: hero.y },
      })),
    writesTexts: true,
  });
}

function heroesSection(ctx: HeroContext, words: HeroWords, heroes: Heroes): HTMLElement {
  const root = section(words.sections.placed, words.sectionNotes.placed);
  const cards = heroes.placed.map((_, row) => heroCard(ctx, words, row));
  const addNote = createNote();
  const add = ctx.control(
    tableButton(ctx, {
      key: 'heroes.add',
      words: words.tables.placed,
      row: null,
      note: addNote,
      rowKey: (row) => `heroes.${row}`,
      refused() {
        const placed = ctx.script().modules.heroes;
        const refused = placed === undefined ? null : addHeroRefusal(placed);
        return refused === null ? '' : ctx.refusal(refused);
      },
      count: () => ctx.script().modules.heroes?.placed.length ?? 0,
      edit: () => addHero(ctx.script()),
      // A new hero stands where the last one stands, for the author to move.
      added: (row) => ctx.markUnset([pointKey(row)]),
    }),
  );
  root.append(...cards, add.element, addNote.element);
  return root;
}

/** A select of content names for one of the hero's fields. */
function nameSelect(
  ctx: HeroContext,
  row: number,
  column: 'job' | 'tribe',
  label: string,
  list: readonly ContentChoice[],
): HTMLElement {
  const note = createNote();
  const control = ctx.control(
    selectControl<Heroes>({
      key: `heroes.${row}.${column}`,
      label,
      read: (heroes) => heroes.placed[row]?.[column],
      choices: () => choicesOf(list),
      unknown: (name) => formatMessage(ctx.form.missingName, { name }),
      write: (value) => ctx.commit(setHeroCell(ctx.script(), { row, column, value }), note),
    }),
  );
  return field(label, control.element, null, note).element;
}

function numberField(ctx: HeroContext, words: HeroWords, row: number, column: HeroNumber): HTMLElement {
  const note = createNote();
  const label = words.fields[column];
  const control = ctx.control(
    numberControl<Heroes>({
      key: `heroes.${row}.${column}`,
      label,
      read: (heroes) => {
        const hero = heroes.placed[row];
        if (hero === undefined) return undefined;
        return column === 'hitpoints' ? hero.hitpoints : heroScale(hero);
      },
      bounds: () => heroBounds(column),
      tip: ctx.form.bounds,
      note,
      texts: typedTexts(ctx.form, 'number'),
      write: (value) => ctx.commit(setHeroCell(ctx.script(), { row, column, value }), note),
    }),
  );
  const shown = field(
    rangedLabel(ctx.form, label, heroBounds(column), false),
    control.element,
    words.units[column],
    note,
  ).element;
  if (column === 'hitpoints') {
    // The game's own health of a person, which a hero's is measured against.
    const hint = element('p', 'editor-note editor-addon__hint');
    write(hint, formatMessage(words.personHitpoints, { hitpoints: systems.HUMAN_HITPOINTS }));
    shown.append(hint);
  }
  return shown;
}

/** The heading of a hero's card: his number, and his name once he has one. */
function heading(ctx: HeroContext, words: HeroWords, row: number): HTMLElement {
  const node = element('h5', 'editor-addon__caption');
  ctx.control<Control<Heroes>>({
    element: node,
    show(heroes) {
      const { text, fallback } = textOf(ctx, heroes.placed[row]?.name);
      const name = text === '' ? fallback : text;
      write(
        node,
        name === ''
          ? formatMessage(words.heading, { n: row + 1 })
          : formatMessage(words.named, { n: row + 1, name }),
      );
    },
  });
  return node;
}

function heroCard(ctx: HeroContext, words: HeroWords, row: number): HTMLElement {
  const { fields } = words;
  const card = element('div', 'editor-addon__target');
  card.setAttribute('data-row', `heroes.${row}`);
  const seatNote = createNote();
  const seat = ctx.control(
    selectControl<Heroes>({
      key: `heroes.${row}.seat`,
      label: fields.seat,
      read: (heroes) => {
        const hero = heroes.placed[row];
        return hero === undefined ? undefined : String(hero.seat);
      },
      choices: (heroes) => {
        const seats = ctx
          .script()
          .seats.map((entry) => ({ id: String(entry.seat), label: seatText(ctx, entry.seat) }));
        // An imported hero may name a seat the map lacks; it shows as such until the author picks one.
        const own = heroes.placed[row]?.seat;
        return own === undefined || seats.some((seat) => seat.id === String(own))
          ? seats
          : [...seats, { id: String(own), label: formatMessage(ctx.form.missingSeat, { seat: own }) }];
      },
      write: (id) =>
        ctx.commit(setHeroCell(ctx.script(), { row, column: 'seat', value: Number(id) }), seatNote),
    }),
  );
  const point = pointField(
    ctx,
    pointKey(row),
    fields.point,
    (heroes) => {
      const hero: Hero | undefined = heroes.placed[row];
      return hero === undefined ? undefined : { x: hero.x, y: hero.y };
    },
    (value, note) => ctx.commit(setHeroCell(ctx.script(), { row, column: 'point', value }), note),
  );
  const lookNote = createNote();
  const look = ctx.control(
    switchControl<Heroes>({
      key: `heroes.${row}.hero`,
      label: fields.hero,
      read: (heroes) => heroes.placed[row]?.hero === true,
      write: (on) => ctx.commit(setHeroCell(ctx.script(), { row, column: 'hero', value: on }), lookNote),
    }),
  );
  const lookLine = element('label', 'editor-addon__part-head');
  const lookName = element('span', '');
  write(lookName, fields.hero);
  lookLine.append(look.element, lookName);
  const lookAbout = element('p', 'editor-note editor-addon__hint');
  write(lookAbout, words.heroNote);
  const lookField = element('div', 'editor-addon__field');
  lookField.append(lookLine, lookAbout, lookNote.element);
  lookNote.clearsOnLeaving(lookField);
  const nameNote = createNote();
  const name = ctx.control(
    textControl<Heroes>({
      key: `heroes.${row}.name`,
      label: formatMessage(fields.name, { language: ctx.languageTag }),
      read: (heroes) => textOf(ctx, heroes.placed[row]?.name),
      open: () => true,
      waits: '',
      note: nameNote,
      emptied: words.emptied,
      write: (text) =>
        ctx.commit(setHeroName(ctx.script(), ctx.strings(), row, ctx.language, text), nameNote),
    }),
  );
  const goodsNote = createNote();
  const equipment = ctx.control(
    goodsList(ctx, {
      key: `heroes.${row}.equipment`,
      label: fields.equipment,
      choices: ctx.choices.equipment,
      read: (heroes) => heroes.placed[row]?.equipment ?? [],
      least: { count: 0, why: '' },
      add: (good, note) => ctx.commit(addHeroGood(ctx.script(), row, good), note),
      remove: (index, note) => ctx.commit(deleteHeroGood(ctx.script(), row, index), note),
      note: goodsNote,
    }),
  );
  // The delete button comes last in the order of the keyboard; the card's corner shows it.
  const removeNote = createNote();
  const remove = ctx.control(
    tableButton(ctx, {
      key: `heroes.${row}.delete`,
      words: words.tables.placed,
      row,
      note: removeNote,
      rowKey: (at) => `heroes.${at}`,
      refused: () =>
        (ctx.script().modules.heroes?.placed.length ?? 0) <= minEntries ? words.refusals.last : '',
      count: () => ctx.script().modules.heroes?.placed.length ?? 0,
      edit: () => deleteHero(ctx.script(), row),
      deleted: () => ctx.shiftUnset((keys) => afterRowDeleted(keys, 'heroes', row)),
    }),
  );
  card.append(
    heading(ctx, words, row),
    grid(
      field(fields.seat, seat.element, null, seatNote).element,
      nameSelect(ctx, row, 'tribe', fields.tribe, ctx.choices.tribes),
      nameSelect(ctx, row, 'job', fields.job, ctx.choices.fighters),
      point,
      numberField(ctx, words, row, 'hitpoints'),
      numberField(ctx, words, row, 'scalePct'),
      field(formatMessage(fields.name, { language: ctx.languageTag }), name.element, null, nameNote).element,
      lookField,
    ),
    field(fields.equipment, equipment.element, null, goodsNote).element,
    remove.element,
    removeNote.element,
  );
  return card;
}
