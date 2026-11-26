import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import type {
  Folder,
  FolderId,
  RuleId,
  ScriptDocument,
  Seat,
  TributeId,
} from '@open-northland/data/map-format';
import { type Bounds, blankResult, slotPick, type TributeOpening } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setDisabled,
  setHidden,
  setTip,
  setValue,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote, NOTE_CLASS } from '../../../shell/note.js';
import type { TributeGoodChoice } from '../addons/choices.js';
import { type Control, field, numberControl, selectControl } from '../addons/fields.js';
import { goodsToAdd } from '../addons/lists.js';
import { rangedLabel, typedTexts } from '../addons/parts.js';
import { tableHead } from '../addons/tables.js';
import { noteLine } from '../listing.js';
import type { MapNames } from '../names.js';
import type { ThingLine } from '../things/lines.js';

type Tribute = ScriptDocument['tributes'][number];

/** A good a tribute asks none of asks nothing, so an amount starts at one, as a new good's does (RULES.md
 *  section 3 "Amount 0"). */
const LEAST_AMOUNT = 1;
const NO_CHOICE = '';

/** The amounts a tribute asks of a good: from one up to the most an `AddTributeGoods` line holds. */
function amountBounds(): Bounds {
  const pick = slotPick({ list: 'actions', line: blankResult('AddTributeGoods') }, 'amount');
  if (pick.kind !== 'number') throw new Error('rules: a tribute good asks for a number');
  return { min: Math.max(LEAST_AMOUNT, pick.min), max: pick.max };
}

/** What the author fills in for one tribute's opening rule, kept for the editor session. */
interface Draft {
  payer: Seat | null;
  receiver: Seat | null;
  text: string;
  goods: { good: string; amount: number }[];
  folder: FolderId | null;
}

/** A part of the opening rule the author has not filled in yet. */
type Gap = 'payer' | 'receiver' | 'text' | 'goods';
const GAPS: readonly Gap[] = ['payer', 'receiver', 'text', 'goods'];

export interface OpeningDeps {
  readonly words: EditorMessages['rules'];
  readonly names: MapNames;
  readonly goods: readonly TributeGoodChoice[];
  readonly script: () => ScriptDocument;
  /** The map's language, as a text field's tag shows it: „PL”. */
  readonly languageTag: string;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** How the rule list names folder `folder`, the `at`-th. */
  readonly folderName: (folder: Folder, at: number) => string;
  /** Write tribute `opening.tribute`'s opening rule at the end of folder `folder`; the rule made, or
   *  null when the map refused it. */
  readonly add: (opening: TributeOpening, folder: FolderId) => RuleId | null;
  /** After rule `rule` was added. */
  readonly added: (rule: RuleId) => void;
  /** „#12 „Sklep otwarty””. */
  readonly title: (rule: RuleId) => string;
  /** Open the rule of `line`, the keyboard on that line. */
  readonly open: (line: ThingLine) => void;
}

export interface OpeningSection {
  readonly element: HTMLElement;
  /** Show what the author filled in for `tribute`, or, where `openers` open it already, the first of
   *  them. */
  show(tribute: Tribute, openers: readonly ThingLine[]): void;
  /** Keep what the author filled in for `tribute`, which goes, apart: it comes back with the very row
   *  an undo brings back, and a new tribute under its id starts empty. */
  forget(tribute: Tribute): void;
  /** Put the keyboard on the first field. */
  focus(): void;
}

/**
 * „Dodaj regułę otwierającą” of a tribute's form (RULES.md section 4): who pays, beside whom the
 * diplomacy window lists the tribute, its description in the map's language, up to the five goods it
 * asks for, and the folder. The button writes one rule, on at start, as one undo step; it waits, saying
 * what is missing, until every part is filled in. A tribute a rule opens already shows that rule in
 * place of the form, since a second opening would start the tribute anew without its goods. What the
 * author filled in stays for the editor session, per tribute, so an undone opening rule leaves it.
 */
export function createOpeningSection(deps: OpeningDeps): OpeningSection {
  const { words, names } = deps;
  const own = words.signals.opening;
  const form = words.addons.form;
  const amounts = amountBounds();
  const drafts = new Map<TributeId, Draft>();
  const dropped = new WeakMap<Tribute, Draft>();
  let tribute: TributeId | null = null;
  let draft: Draft = blank();

  const root = element('section', 'editor-thing__opening');
  const heading = element('h4', 'on-section');
  const lead = element('p', 'editor-note');
  write(lead, own.lead);
  // A tribute a rule opens shows that rule in place of the form.
  const opened = element('div', 'editor-thing__opened');
  const openedLink = button('editor-thing__link');
  let openedBy: ThingLine | null = null;
  openedLink.addEventListener('click', () => {
    if (openedBy !== null) deps.open(openedBy);
  });
  opened.append(noteLine(own.once), openedLink);

  const seats = (): DropdownChoice<string>[] => [
    { id: NO_CHOICE, label: own.choose, disabled: true },
    ...deps.script().seats.map(({ seat }) => ({
      id: String(seat),
      label: formatMessage(form.seatLabel, { seat, name: names.seatName(seat) ?? '' }),
    })),
  ];
  const controls: Control<Draft>[] = [];
  const control = <Shown extends Control<Draft>>(shown: Shown): Shown => {
    controls.push(shown);
    return shown;
  };
  /** A seat of the rule; the seat the other field holds is refused beside it, the field keeping its own. */
  const seatField = (gap: 'payer' | 'receiver', label: string) => {
    const other = gap === 'payer' ? 'receiver' : 'payer';
    const note = createNote(true);
    const select = selectControl<Draft>({
      key: `opening.${gap}`,
      label,
      read: (value) => (value[gap] === null ? NO_CHOICE : String(value[gap])),
      choices: seats,
      write: (id) => {
        const seat = Number(id);
        if (seat === draft[other]) {
          refresh();
          note.say(own.sameSeat);
          return;
        }
        setHidden(note.element, true);
        draft[gap] = seat;
        refresh();
      },
      unknown: (seat) => formatMessage(form.missingSeat, { seat }),
    });
    return field(label, control(select).element, null, note).element;
  };
  const payer = seatField('payer', own.payer);
  const receiver = seatField('receiver', own.receiver);
  // A seat's hint stands under its field, the line its refusal keeps under the hint.
  const hinted = (seat: HTMLElement, hint: string): void =>
    seat.querySelector(`.${NOTE_CLASS}`)?.before(noteLine(hint, 'editor-note editor-addon__hint'));
  hinted(payer, own.payerHint);
  hinted(receiver, own.receiverHint);

  const textLabel = formatMessage(own.text, { language: deps.languageTag });
  const text = quietTextField(element('input', 'editor-addon__input editor-addon__text'));
  text.type = 'text';
  text.setAttribute(KEY_ATTRIBUTE, 'opening.text');
  text.setAttribute('aria-label', textLabel);
  setTip(text, own.textTip);
  text.addEventListener('input', () => {
    draft.text = text.value;
    refresh();
  });
  const description = field(textLabel, text, null, createNote()).element;

  const goodsCaption = element('h5', 'editor-addon__caption');
  write(goodsCaption, formatMessage(own.goods, { count: MISSION_TRIBUTE_GOODS }));
  const goodsBody = element('tbody', '');
  const goodsTable = element('table', 'editor-addon__table');
  const amountHeading = rangedLabel(form, own.amount, amounts, false);
  goodsTable.append(tableHead([{ label: own.good }, { label: amountHeading }]), goodsBody);
  const pick = dropdownControl<string>({
    label: form.goods.add,
    className: 'on-res-select',
    entries: [],
    active: NO_CHOICE,
    onPick: (good) => {
      draft.goods.push({ good, amount: LEAST_AMOUNT });
      refresh();
      focusKey(`opening.goods.${draft.goods.length - 1}.amount`);
    },
  });
  pick.button.setAttribute(KEY_ATTRIBUTE, 'opening.goods.add');
  const pickField = element('span', 'on-res-field editor-addon__select editor-addon__pick');
  pickField.append(pick.root);
  const full = element('p', 'editor-note');
  write(full, formatMessage(own.goodsFull, { count: MISSION_TRIBUTE_GOODS }));
  // One note under the goods tells what an amount field refused.
  const amountNote = createNote(true);
  amountNote.clearsOnLeaving(goodsTable);
  const goods = element('div', 'editor-addon__rows');
  goods.append(goodsCaption, goodsTable, amountNote.element, pickField, full);

  const folderField = field(
    own.folder,
    control(
      selectControl<Draft>({
        key: 'opening.folder',
        label: own.folder,
        read: (value) => folderOf(value),
        choices: () =>
          deps.script().folders.map((each, at) => ({ id: each.id, label: deps.folderName(each, at) })),
        write: (id) => {
          draft.folder = deps.script().folders.find((each) => each.id === id)?.id ?? null;
          refresh();
        },
      }),
    ).element,
    null,
    createNote(),
  ).element;
  folderField.classList.add('editor-thing__folder');

  const missing = element('p', 'editor-note editor-thing__missing');
  missing.setAttribute('role', 'status');
  const add = button('on-button on-button--primary');
  write(add, own.add);
  add.setAttribute(KEY_ATTRIBUTE, 'opening.add');
  add.addEventListener('click', () => {
    const gaps = gapsOf(draft);
    const first = gaps[0];
    if (first !== undefined) {
      focusKey(first === 'goods' ? 'opening.goods.add' : `opening.${first}`);
      return;
    }
    write(missing, '');
    written();
  });
  const grid = element('div', 'editor-addon__grid');
  grid.append(payer, receiver);
  const fields = element('div', 'editor-thing__fields');
  fields.append(lead, grid, description, goods, folderField, missing, add);
  root.append(heading, opened, fields);

  function blank(): Draft {
    return { payer: null, receiver: null, text: '', goods: [], folder: null };
  }
  function folderOf(value: Draft): FolderId | '' {
    const folders = deps.script().folders;
    const chosen = folders.find((each) => each.id === value.folder);
    return chosen?.id ?? deps.folder() ?? folders.at(-1)?.id ?? '';
  }
  function onMap(seat: Seat | null): boolean {
    return seat !== null && deps.script().seats.some((each) => each.seat === seat);
  }
  /** Whether `value` holds each part of the rule: a seat the map has, a description, a good. */
  const filled: Readonly<Record<Gap, (value: Draft) => boolean>> = {
    payer: (value) => onMap(value.payer),
    receiver: (value) => onMap(value.receiver),
    text: (value) => value.text.trim() !== '',
    goods: (value) => value.goods.length > 0,
  };
  const gapsOf = (value: Draft): Gap[] => GAPS.filter((gap) => !filled[gap](value));
  function focusKey(key: string): void {
    root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`)?.focus();
  }

  function written(): void {
    const id = tribute;
    const folder = folderOf(draft);
    if (id === null || folder === '' || draft.payer === null || draft.receiver === null) return;
    const rule = deps.add(
      { tribute: id, payer: draft.payer, receiver: draft.receiver, text: draft.text, goods: draft.goods },
      folder,
    );
    if (rule !== null) deps.added(rule);
  }

  /** The goods the rows were drawn for, and the amount fields drawn. */
  let drawnGoods: string | null = null;
  let amountFields: Control<Draft>[] = [];

  /** The goods' rows as `draft` holds them: a row per good, its amount, its remove button; drawn anew
   *  only when the goods themselves changed. */
  function drawGoods(): void {
    const shape = JSON.stringify(draft.goods.map((each) => each.good));
    if (shape === drawnGoods) {
      for (const amount of amountFields) amount.show(draft, true);
      return;
    }
    drawnGoods = shape;
    const focused = document.activeElement;
    const key =
      focused instanceof HTMLElement && goods.contains(focused) ? focused.getAttribute(KEY_ATTRIBUTE) : null;
    amountFields = [];
    const rows = draft.goods.map(({ good }, at) => {
      const row = element('tr', '');
      const name = element('td', '');
      const choice = deps.goods.find((each) => each.slug === good);
      const shown = choice?.name ?? formatMessage(form.missingName, { name: good });
      write(name, shown);
      if (choice?.group === true) {
        const group = element('small', 'editor-thing__group-good');
        write(group, own.group);
        name.append(group);
      }
      const amount: Control<Draft> = numberControl<Draft>({
        key: `opening.goods.${at}.amount`,
        label: `${own.amount} ${at + 1}`,
        read: (value) => value.goods[at]?.amount,
        bounds: () => amounts,
        tip: form.bounds,
        note: amountNote,
        texts: typedTexts(form, 'number'),
        write: (value) => {
          setHidden(amountNote.element, true);
          const held = draft.goods[at];
          if (held !== undefined) held.amount = value;
          amount.show(draft, true);
        },
      });
      amount.show(draft, true);
      amountFields.push(amount);
      const amountCell = element('td', '');
      amountCell.append(amount.element);
      const removeCell = element('td', 'editor-addon__remove-cell');
      const label = formatMessage(form.goods.remove, { name: shown });
      const remove = button('editor-addon__remove', GLYPH.close);
      remove.setAttribute(KEY_ATTRIBUTE, `opening.goods.${at}.remove`);
      remove.setAttribute('aria-label', label);
      setTip(remove, label);
      remove.addEventListener('click', () => {
        draft.goods.splice(at, 1);
        refresh();
        const next = Math.min(at, draft.goods.length - 1);
        focusKey(next < 0 ? 'opening.goods.add' : `opening.goods.${next}.remove`);
      });
      removeCell.append(remove);
      row.append(name, amountCell, removeCell);
      return row;
    });
    goodsBody.replaceChildren(...rows);
    setHidden(goodsTable, rows.length === 0);
    const room = draft.goods.length < MISSION_TRIBUTE_GOODS;
    pick.setEntries(
      goodsToAdd(
        deps.goods,
        draft.goods.map((each) => each.good),
        form.goods.add,
        (choice) => (choice.group ? own.group : undefined),
      ),
    );
    pick.setActive(NO_CHOICE);
    setHidden(pickField, !room);
    setHidden(full, room);
    if (key !== null) focusKey(key);
  }

  /** Show the draft: its fields, its goods and what the button still waits for. */
  function refresh(): void {
    for (const each of controls) each.show(draft, true);
    if (text.value !== draft.text) setValue(text, draft.text);
    drawGoods();
    const gaps = gapsOf(draft);
    const parts = gaps.map((gap) => own.parts[gap]).join(own.joiner);
    write(missing, gaps.length > 0 ? formatMessage(own.missing, { parts }) : '');
    setHidden(missing, gaps.length === 0);
    setDisabled(add, gaps.length > 0);
  }

  return {
    element: root,
    show(shown, openers) {
      if (shown.id !== tribute) {
        tribute = shown.id;
        // The very row an undo brought back takes back what was filled in for it.
        draft = dropped.get(shown) ?? drafts.get(shown.id) ?? blank();
        dropped.delete(shown);
        drafts.set(shown.id, draft);
        drawnGoods = null;
      }
      openedBy = openers[0] ?? null;
      write(heading, openedBy === null ? own.title : own.openedTitle);
      setHidden(opened, openedBy === null);
      setHidden(fields, openedBy !== null);
      if (openedBy !== null) write(openedLink, deps.title(openedBy.rule));
      else refresh();
    },
    forget(gone) {
      const held = drafts.get(gone.id);
      if (held !== undefined) dropped.set(gone, held);
      drafts.delete(gone.id);
      if (tribute === gone.id) tribute = null;
    },
    focus: () => focusKey('opening.payer'),
  };
}
