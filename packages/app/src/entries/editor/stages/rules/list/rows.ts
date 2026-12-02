import type { FolderId, RuleId } from '@open-northland/data/map-format';
import type { RuleCategory, RuleKinds } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  onPress,
  setDisabled,
  setStyleVar,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { paintMark } from '../../../shell/marks.js';
import { KIND_GLYPH } from '../kind-glyphs.js';
import type { ListItem } from '../layout.js';
import type { ShortForm, ShortPiece } from '../short.js';
import { DUPLICATE_KEYS } from './keys.js';
import type { RuleListEvents, RuleListSource } from './list.js';

/** The kinds of result a row draws before it counts the rest, an editor design value. */
const RESULT_KINDS_SHOWN = 3;

/** Where the search's phrase stands in a rule: the field, the words before it, the match and the rest. */
export interface RuleHit {
  readonly field: 'label' | 'sentence' | 'goal' | 'script';
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

/** What a rule's row shows. */
export interface RuleRowView {
  readonly number: number;
  readonly label: string | undefined;
  /** What a rule without a name shows in its name's place; null for a named rule. */
  readonly short: ShortForm | null;
  readonly kinds: RuleKinds;
  /** Where the search found the rule: marked in its name, or shown beside it as the words around the
   *  phrase; null while the search has no phrase or found the rule by its number. */
  readonly hit: RuleHit | null;
  /** The repeat glyph's tooltip; null for a rule that fires once. */
  readonly repeat: string | null;
  readonly goal: boolean;
  /** Shown in the mission objectives with no text, which the player then does not see. */
  readonly goalEmpty: boolean;
  readonly offAtStart: boolean;
  readonly skipped: boolean;
  readonly warnings: number;
  /** The rule the author opened. */
  readonly selected: boolean;
  /** In the bulk selection. */
  readonly picked: boolean;
}

/** What a folder's heading shows. */
export interface FolderHeadingView {
  readonly name: string;
  readonly count: string;
  /** Its rules with warnings. */
  readonly warned: number;
  /** The script's only folder, which stays. */
  readonly only: boolean;
}

export type FolderItem = Extract<ListItem, { readonly kind: 'folder' }>;

/** The controls of the list's lines: a rule's row and its duplicate tool, a folder's heading and its
 *  tools. */
export interface RowParts {
  ruleRow(id: RuleId, view: RuleRowView): HTMLButtonElement;
  /** A rule line's duplicate tool, which only the mouse reaches: Ctrl + D does what it does. */
  rowTool(id: RuleId): HTMLButtonElement;
  /** Draw folder `item`'s heading into `into`, the line's own heading or the stuck copy over the lines. */
  folderHeading<Into extends HTMLElement>(item: FolderItem, view: FolderHeadingView, into: Into): Into;
  /** A folder's heading line: the heading, which folds it, then its pen and its bin. */
  folderLine(item: FolderItem, view: FolderHeadingView): HTMLElement[];
}

/** The parts of the list's lines; a heading's pen puts its folder's name in a field through `rename`. */
export function createRowParts(
  words: EditorMessages['rules']['list'],
  source: Pick<RuleListSource, 'seatChip' | 'kindName'>,
  events: Pick<RuleListEvents, 'rule' | 'duplicate' | 'folder' | 'removeFolder'>,
  rename: (id: FolderId) => void,
): RowParts {
  const tag = bcp47Tag();

  const seatChip = (seat: number): HTMLElement => {
    const chip = element('i', 'editor-rules__seat');
    write(chip, String(seat));
    const colours = source.seatChip(seat);
    if (colours !== undefined) {
      setStyleVar(chip, '--editor-seat', colours.fill);
      setStyleVar(chip, '--editor-seat-ink', colours.ink);
    }
    return chip;
  };
  /** A cause or an effect of the short form, cut on its own. */
  const segment = (className: string, pieces: readonly ShortPiece[]): HTMLElement => {
    const node = element('span', className);
    for (const piece of pieces) node.append(piece.kind === 'text' ? piece.text : seatChip(piece.seat));
    return node;
  };
  const shortView = ({ lead, action }: ShortForm): HTMLElement => {
    const node = element('span', 'editor-rules__short');
    node.append(segment('editor-rules__cause', lead));
    if (action === null) return node;
    const arrow = element('span', 'editor-rules__arrow');
    write(arrow, words.arrow);
    node.append(arrow, segment('editor-rules__effect', action));
    return node;
  };
  const kindGlyph = (kind: RuleCategory): HTMLElement => {
    const node = element('span', 'editor-rules__kind', KIND_GLYPH[kind]);
    const name = source.kindName(kind);
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', name);
    setTip(node, name);
    return node;
  };
  /** What kind of rule it is: the glyph of what it waits for, an arrow, the glyphs of what it does. */
  const kindsView = ({ trigger, results }: RuleKinds): HTMLElement => {
    const node = element('span', 'editor-rules__kinds');
    const waits = trigger === null ? element('span', 'editor-rules__kind') : kindGlyph(trigger);
    const shown = results.slice(0, RESULT_KINDS_SHOWN);
    if (shown.length === 0) {
      node.append(waits);
      return node;
    }
    const arrow = element('span', 'editor-rules__arrow');
    arrow.setAttribute('aria-hidden', 'true');
    write(arrow, words.arrow);
    node.append(waits, arrow, ...shown.map(kindGlyph));
    const rest = results.length - shown.length;
    if (rest > 0) {
      const more = element('small', 'editor-rules__more');
      write(more, formatMessage(words.more, { count: rest }));
      node.append(more);
    }
    return node;
  };
  const marked = (text: string): HTMLElement => {
    const node = element('mark', 'editor-rules__mark');
    write(node, text);
    return node;
  };
  /** The words around the search's phrase inside the rule, the field named where it is not the sentence. */
  const hitView = (hit: RuleHit): HTMLElement => {
    const node = element('span', 'editor-rules__found');
    const where = hit.field === 'goal' ? words.hits.goal : hit.field === 'script' ? words.hits.script : null;
    if (where !== null) {
      const label = element('small', 'editor-rules__foundfield');
      write(label, where);
      node.append(label);
    }
    node.append(hit.before, marked(hit.match), hit.after);
    return node;
  };
  /** A tag; `dashed` for a rule the game leaves out, `warn` for one the player will miss. */
  const tagView = (text: string, tip: string, look: 'dashed' | 'warn' | null = null): HTMLElement => {
    const node = element(
      'span',
      look === null ? 'editor-rules__tag' : `editor-rules__tag editor-rules__tag--${look}`,
    );
    write(node, text);
    setTip(node, tip);
    return node;
  };
  const warningMark = (count: number, tip: string): HTMLElement => {
    const node = element('span', 'editor-mark');
    paintMark(node, 'warnings', String(count));
    setTip(node, tip);
    return node;
  };

  function ruleRow(id: RuleId, view: RuleRowView): HTMLButtonElement {
    const row = button('editor-rules__row');
    row.dataset.rule = id;
    if (view.selected) row.setAttribute('aria-current', 'true');
    if (view.picked) row.dataset.picked = '';
    if (view.skipped) row.dataset.skipped = '';
    const number = element('span', 'editor-rules__number');
    write(number, String(view.number));
    const { hit } = view;
    const inside = hit !== null && hit.field !== 'label' ? hit : null;
    const title = element('span', 'editor-rules__title');
    if (view.short === null) {
      const name = element('b', 'editor-rules__name');
      if (hit?.field === 'label') name.append(hit.before, marked(hit.match), hit.after);
      else write(name, view.label ?? '');
      title.append(name);
    } else if (inside === null) title.append(shortView(view.short));
    // A rule without a name is found by the words around the phrase, which stand for its short form.
    if (inside !== null) title.append(hitView(inside));
    const tags = element('span', 'editor-rules__tags');
    if (view.repeat !== null) {
      const glyph = element('span', 'editor-rules__tag editor-rules__tag--glyph', GLYPH.replay);
      glyph.setAttribute('role', 'img');
      glyph.setAttribute('aria-label', view.repeat);
      setTip(glyph, view.repeat);
      tags.append(glyph);
    }
    if (view.goalEmpty) tags.append(tagView(words.tags.goal, words.tags.goalEmptyTip, 'warn'));
    else if (view.goal) tags.append(tagView(words.tags.goal, words.tags.goalTip));
    if (view.offAtStart) tags.append(tagView(words.tags.offAtStart, words.tags.offAtStartTip));
    if (view.skipped) tags.append(tagView(words.tags.skipped, words.tags.skippedTip, 'dashed'));
    if (view.warnings > 0) {
      const tip = formatMessage(pluralForm(view.warnings, words.tags.warnings, tag), {
        count: view.warnings,
      });
      tags.append(warningMark(view.warnings, tip));
    }
    const content = element('span', 'editor-rules__content');
    content.append(number, title, tags, kindsView(view.kinds));
    row.append(content);
    onPress(row, (event) =>
      events.rule(id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'select'),
    );
    return row;
  }

  function folderHeading<Into extends HTMLElement>(
    item: FolderItem,
    view: FolderHeadingView,
    into: Into,
  ): Into {
    into.replaceChildren();
    into.insertAdjacentHTML('afterbegin', GLYPH.down);
    into.setAttribute('aria-expanded', String(item.open));
    const name = element('b', 'editor-rules__folder-name');
    write(name, view.name);
    const count = element('span', 'editor-rules__count');
    write(count, view.count);
    into.append(name, count);
    if (view.warned > 0)
      into.append(warningMark(view.warned, formatMessage(words.folderWarned, { count: view.warned })));
    return into;
  }

  /** A small button of a folder's heading, which only the mouse reaches: the keys do what it does. */
  const headingTool = (glyph: string, tip: string, run: () => void): HTMLButtonElement => {
    const tool = button('editor-rules__folder-tool', glyph);
    tool.tabIndex = -1;
    tool.setAttribute('aria-label', tip);
    setTip(tool, tip);
    tool.addEventListener('click', run);
    return tool;
  };
  const rowTool = (id: RuleId): HTMLButtonElement => {
    const tip = formatMessage(words.rowDuplicate, { keys: DUPLICATE_KEYS });
    const tool = button('editor-rules__row-tool', SHELL_GLYPH.duplicate);
    tool.tabIndex = -1;
    tool.setAttribute('aria-label', tip);
    setTip(tool, tip);
    tool.addEventListener('click', () => events.duplicate(id));
    return tool;
  };
  function folderLine(item: FolderItem, view: FolderHeadingView): HTMLElement[] {
    const heading = folderHeading(item, view, button('editor-rules__folder'));
    heading.addEventListener('click', () => events.folder(item.folder));
    const pen = headingTool(GLYPH.pen, words.folder.rename, () => rename(item.folder));
    const remove = headingTool(GLYPH.bin, view.only ? words.folder.removeOnly : words.folder.remove, () => {
      if (!view.only) events.removeFolder(item.folder);
    });
    setDisabled(remove, view.only);
    return [heading, pen, remove];
  }

  return { ruleRow, rowTool, folderHeading, folderLine };
}
