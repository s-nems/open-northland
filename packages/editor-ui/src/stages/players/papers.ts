import {
  addPaper,
  papersOf,
  playerStep,
  removePaper,
  scriptEdit,
  setPaperHouseType,
} from '@open-northland/editor/players';
import { formatMessage, messages } from '@open-northland/i18n';
import type { Paper, PaperKind, ScriptDocument } from '@open-northland/map-format';
import { PAPER_SLOTS, PLACING_PAPER_KINDS } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../controls/control-key.js';
import { createNote, noteLine } from '../../controls/note.js';
import { listHead } from '../../units/list.js';
import { contentName } from '../../units/names.js';
import { type PlayersContext, withHeld } from './context.js';
import type { PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

export const ADD_PAPER_KEY = 'papers.add';
/** The kinds whose paper names a building the author picks in its row. */
const NAMED_KINDS: ReadonlySet<PaperKind> = new Set<PaperKind>(['placeHouse', 'placeStockedHouse']);
/** The kinds the game spends on a placement, in the order „Dodaj papier…” offers them. */
const OFFERED_KINDS = ['placeAny', 'placeHouse', 'placeStockedHouse'] as const satisfies readonly PaperKind[];

/** The block „Papiery” of a player's start. */
export interface PapersBlock {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
}

/** „Papiery”: the papers a player holds from the first tick, in the order the game hands them out.
 *  „Dodaj papier…” offers the three kinds the game spends on a placement; a converted map's other kinds
 *  stay as rows. */
export function createPapersBlock(ctx: PlayersContext): PapersBlock {
  const own = ctx.words.players.papers;
  const root = element('section', 'editor-players__block');
  let drawn: readonly unknown[] = [];

  const commit = (seat: number, next: (script: ScriptDocument) => ScriptDocument): void => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep('paper', { seat }), script, next(script)));
  };

  function draw(view: PlayersView, entry: SeatEntry): void {
    const { seat } = entry;
    const papers = papersOf(view.script, seat);
    const buildings = ctx.choices.buildingsOf(entry.tribe);
    const houseName = (slug: string) => contentName(ctx.words, ctx.choices, 'houseType', slug);
    const houses = buildings.map((building) => ({
      id: building.slug,
      label: building.name,
      ...(building.detail === undefined ? {} : { detail: building.detail }),
    }));
    const title = element('h4', 'editor-players__label');
    write(title, own.title);
    const count = element('span', 'editor-players__count');
    write(count, String(papers.length));
    title.append(' ', count);
    const nodes: HTMLElement[] = [];
    const list = element('ul', 'editor-players__items');
    for (const [at, { row, index }] of papers.entries()) {
      const { kind } = row;
      const item = element('li', 'editor-players__item');
      const label = paperName(kind, subjectOf(row));
      if ('houseType' in row && NAMED_KINDS.has(kind)) {
        const [before = '', after = ''] = (
          kind === 'placeHouse' ? own.placeHouse : own.placeStockedHouse
        ).split('{house}');
        const pick = dropdownControl<string>({
          label: formatMessage(own.houseLabel, { paper: label }),
          className: 'on-res-select',
          entries: withHeld(houses, row.houseType, houseName(row.houseType)),
          active: row.houseType,
          onPick: (house) => commit(seat, (script) => setPaperHouseType(script, index, house)),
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
        if (!PLACING_PAPER_KINDS.has(kind)) {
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

    const refusal = createNote();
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
        const houseType = buildings[0]?.slug;
        if (kind === 'placeAny') commit(seat, (script) => addPaper(script, { seat, kind }));
        else if (kind !== undefined && houseType !== undefined)
          commit(seat, (script) => addPaper(script, { seat, kind, houseType }));
        else if (kind !== undefined) {
          const tribe = contentName(ctx.words, ctx.choices, 'tribe', entry.tribe);
          refusal.say(formatMessage(ctx.words.objects.refusals.noRecord, { tribe }));
        }
        add.setActive('');
      },
    });
    add.button.setAttribute(KEY_ATTRIBUTE, ADD_PAPER_KEY);
    add.setDisabled(full);
    const addField = element('span', 'on-res-field editor-players__select editor-players__adder');
    addField.append(add.root);
    setTip(addField, full ? formatMessage(own.full, { max: PAPER_SLOTS }) : '');
    const papersSetting = messages().mainMenu.lobby.papers.label;
    nodes.push(noteLine(formatMessage(own.note, { max: PAPER_SLOTS, papers: papersSetting })));
    root.replaceChildren(listHead(title, addField), refusal.element, ...nodes);
  }

  /** What a paper names, in the game's words: its building, profession or product. */
  function subjectOf(paper: Paper): string {
    if ('houseType' in paper) return contentName(ctx.words, ctx.choices, 'houseType', paper.houseType);
    if ('profession' in paper) {
      const job = ctx.choices.played.jobOf(paper) ?? paper.profession;
      return contentName(ctx.words, ctx.choices, 'job', job);
    }
    if ('good' in paper) return contentName(ctx.words, ctx.choices, 'good', paper.good);
    return '';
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
        focusKey(root, key, root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${ADD_PAPER_KEY}"]`) ?? root);
    },
  };
}

/** A paper under the game's name, naming `name` where its kind names something. */
function paperName(kind: PaperKind, name: string): string {
  return formatMessage(messages().hud.papers[kind], { name: name === '' ? '…' : name });
}
