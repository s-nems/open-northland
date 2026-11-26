import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  addPaper,
  papersOf,
  playerStep,
  removePaper,
  scriptEdit,
  setPaperHouse,
} from '@open-northland/editor/players';
import { PAPER_KINDS, PAPER_SLOTS, type PaperKind, PLACING_PAPER_KINDS } from '@open-northland/sim';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { noteLine, type PlayersContext } from './context.js';
import { contentName, type PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

const ADD_KEY = 'papers.add';
/** The kinds whose paper names a building the author picks in its row. */
const NAMED_KINDS: ReadonlySet<PaperKind> = new Set<PaperKind>(['placeHouse', 'placeStockedHouse']);
/** The kinds whose paper names a building. */
const HOUSE_KINDS: ReadonlySet<PaperKind | undefined> = new Set<PaperKind>([
  'placeHouse',
  'placeStockedHouse',
  'buildPermit',
]);
/** The kinds the game spends on a placement, in the order „Dodaj papier…” offers them. */
const OFFERED_KINDS: readonly PaperKind[] = PAPER_KINDS.filter((kind) => PLACING_PAPER_KINDS.has(kind));

/** The script's number of a paper kind: its place among the game's kinds, from 1. */
const kindNumber = (kind: PaperKind): number => PAPER_KINDS.indexOf(kind) + 1;

/** The block „Papiery” of a player's start. */
export interface PapersBlock {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/**
 * „Papiery” (UI.md "Start detail"): the papers a player holds from the first tick, in the order the game
 * hands them out, each under the game's own name with a remove button; a paper that names a building
 * picks it in its row. „Dodaj papier…” offers the three kinds the game spends on a placement; a
 * converted map's other kinds stay as rows that say the game does nothing with them.
 */
export function createPapersBlock(ctx: PlayersContext): PapersBlock {
  const own = ctx.words.players.papers;
  const root = element('section', 'editor-players__block');
  let drawn: readonly unknown[] = [];

  const commit = (seat: number, next: (script: ScriptDocument) => ScriptDocument): void => {
    const script = ctx.model.main.script;
    ctx.commit(scriptEdit(playerStep('paper', { seat }), script, next(script)));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const papers = papersOf(view.script, seat);
    const buildings = ctx.choices.buildingsOf(entry.tribe);
    const houseName = (slug: string) => contentName(ctx.words.players, ctx.choices, 'houseType', slug);
    const title = element('h4', 'editor-players__label');
    write(title, own.title);
    const count = element('span', 'editor-players__count');
    write(count, String(papers.length));
    title.append(' ', count);
    const nodes: HTMLElement[] = [title];
    if (papers.length === 0) nodes.push(noteLine(own.none));
    const list = element('ul', 'editor-players__items');
    for (const [at, { row, index }] of papers.entries()) {
      const kind = PAPER_KINDS[row.kind - 1];
      const item = element('li', 'editor-players__item');
      // A converted learn or produce permit cannot name its profession or good: the format stores a
      // building there.
      const subject = row.house === undefined || !HOUSE_KINDS.has(kind) ? '' : houseName(row.house);
      const label = kind === undefined ? String(row.kind) : paperName(kind, subject);
      if (kind !== undefined && NAMED_KINDS.has(kind)) {
        const [before = '', after = ''] = (
          kind === 'placeHouse' ? own.placeHouse : own.placeStockedHouse
        ).split('{house}');
        const pick = dropdownControl<string>({
          label: formatMessage(own.houseLabel, { paper: label }),
          className: 'on-res-select',
          entries: withHeld(buildings, row.house, houseName),
          active: row.house ?? '',
          onPick: (house) => commit(seat, (script) => setPaperHouse(script, index, house)),
        });
        pick.button.setAttribute(KEY_ATTRIBUTE, `papers.${at}.house`);
        const field = element('span', 'on-res-field editor-players__select');
        field.append(pick.root);
        const text = element('span', 'editor-players__paper');
        text.append(before, field, after);
        item.append(text);
      } else {
        const text = element('span', 'editor-players__paper');
        write(text, label);
        if (kind === undefined || !PLACING_PAPER_KINDS.has(kind)) {
          const converted = element('small', 'editor-players__converted');
          write(converted, own.converted);
          text.append(converted);
        }
        item.append(text);
      }
      const remove = button('editor-players__remove', GLYPH.close);
      remove.setAttribute(KEY_ATTRIBUTE, `papers.${at}.remove`);
      const removeLabel = formatMessage(own.remove, { paper: label });
      remove.setAttribute('aria-label', removeLabel);
      setTip(remove, removeLabel);
      remove.addEventListener('click', () => commit(seat, (script) => removePaper(script, index)));
      item.append(remove);
      list.append(item);
    }
    if (papers.length > 0) nodes.push(list);

    const full = papers.length >= PAPER_SLOTS;
    const addEntries: DropdownChoice<string>[] = [
      { id: '', label: own.add, disabled: true },
      ...OFFERED_KINDS.map((kind) => ({ id: kind, label: addLabel(kind) })),
    ];
    const add = dropdownControl<string>({
      label: own.add,
      className: 'on-res-select',
      entries: addEntries,
      active: '',
      onPick(id) {
        const kind = OFFERED_KINDS.find((offered) => offered === id);
        if (kind === undefined) return;
        const house = NAMED_KINDS.has(kind) ? buildings[0]?.slug : undefined;
        commit(seat, (script) => addPaper(script, seat, kindNumber(kind), house));
        add.setActive('');
      },
    });
    add.button.setAttribute(KEY_ATTRIBUTE, ADD_KEY);
    add.setDisabled(full);
    const addField = element('span', 'on-res-field editor-players__select editor-players__adder');
    addField.append(add.root);
    setTip(addField, full ? formatMessage(own.full, { max: PAPER_SLOTS }) : '');
    const papersSetting = messages().mainMenu.lobby.papers.label;
    nodes.push(addField, noteLine(formatMessage(own.note, { max: PAPER_SLOTS, papers: papersSetting })));
    root.replaceChildren(...nodes);
  }

  function addLabel(kind: PaperKind): string {
    if (kind === 'placeHouse') return own.addHouse;
    if (kind === 'placeStockedHouse') return own.addStockedHouse;
    return paperName(kind, '');
  }

  return {
    element: root,
    show(view, entry) {
      const now = [entry, view.script.start.papers];
      if (now.every((held, at) => held === drawn[at])) return;
      drawn = now;
      const key = focusedKey(root);
      draw(view, entry);
      if (key !== null)
        focusKey(root, key, root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${ADD_KEY}"]`) ?? root);
    },
  };
}

/** A paper under the game's name, naming `name` where its kind names something. */
function paperName(kind: PaperKind, name: string): string {
  return formatMessage(messages().hud.papers[kind], { name: name === '' ? '…' : name });
}

/** The buildings to pick, with a stored one the list lacks after them. */
function withHeld(
  buildings: readonly { readonly slug: string; readonly name: string }[],
  held: string | undefined,
  name: (slug: string) => string,
): DropdownChoice<string>[] {
  const entries = buildings.map((building) => ({ id: building.slug, label: building.name }));
  return held === undefined || entries.some((entry) => entry.id === held)
    ? entries
    : [...entries, { id: held, label: name(held) }];
}
