import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  groupText,
  placeText,
  type Referent,
  type Replaced,
  type SentenceContext,
} from '@open-northland/editor/rules';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import type { MapNames } from './names.js';

/** Design px of the dialog, an editor design value. */
const DIALOG_WIDTH = 460;

/** What a bulk replacement swaps: a seat for a seat, or a place or group for one of its kind. */
export type ReplaceKind = 'seat' | 'place';

/** A thing the dialog offers, its kind among the places and groups, and its words. */
interface Offered {
  readonly id: string;
  readonly value: Replaced;
  readonly kind: string;
  readonly label: string;
}

export interface ReplaceDialogDeps {
  readonly words: EditorMessages['rules'];
  readonly kind: ReplaceKind;
  readonly script: ScriptDocument;
  /** What the selected rules name, each once. */
  readonly named: readonly Referent[];
  readonly names: MapNames;
  readonly context: SentenceContext;
  readonly scale: number;
  readonly closeLabel: string;
  readonly replace: (from: Replaced, to: Replaced) => void;
  /** How many fields replacing `from` with `to` would change, said before the author applies it. */
  readonly count: (from: Replaced, to: Replaced) => string;
  readonly closed: () => void;
}

/** Every thing of `kind` the script holds, worded as a sentence names it. */
function offered(deps: ReplaceDialogDeps): readonly Offered[] {
  const { script, names, context, words } = deps;
  if (deps.kind === 'seat') {
    const { values } = words.vocabulary;
    return script.seats.map(({ seat }) => ({
      id: String(seat),
      value: seat,
      kind: 'seat',
      label: formatMessage(values.seat, { number: seat, name: names.seatName(seat) ?? '' }),
    }));
  }
  const things = words.opened.usedThings;
  return [
    ...script.places.map((place) => ({
      id: place.id,
      value: place.id,
      kind: place.kind,
      label: formatMessage(things[place.kind], { name: placeText(place.id, context) }),
    })),
    ...script.groups.map((group) => ({
      id: group.id,
      value: group.id,
      kind: group.kind,
      label: formatMessage(things[group.kind], { name: groupText(group.id, context) }),
    })),
  ];
}

/**
 * „Zmień gracza w polach” and „Zamień punkt, obszar albo grupę” over a bulk selection (UI.md "Rule
 * list"): what the selected rules name of the kind, then what takes its place, of its own kind; the
 * swap is one undo step and leaves other rules, the computer plan and the units as they are. Opens
 * nothing, null, when the rules name nothing of the kind.
 */
export function openReplaceDialog(deps: ReplaceDialogDeps): { close(): void } | null {
  const bulk = deps.words.list.bulk;
  const all = offered(deps);
  const named = new Set<Referent>(deps.named);
  const from = all.filter((thing) => named.has(thing.value));
  const [first] = from;
  if (first === undefined) return null;
  let chosen: Offered = first;
  const choices = (things: readonly Offered[]): DropdownChoice<string>[] =>
    things.map((thing) => ({ id: thing.id, label: thing.label }));
  const targets = (): readonly Offered[] =>
    all.filter((thing) => thing.kind === chosen.kind && thing.id !== chosen.id);
  let target: Offered | undefined = targets()[0];

  const dialog = openEditorDialog({
    title: deps.kind === 'seat' ? bulk.changeSeat : bulk.replacePlace,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
    actions: {
      cancel: bulk.replaceCancel,
      primary: {
        label: bulk.replaceConfirm,
        run: () => {
          if (target !== undefined) deps.replace(chosen.value, target.value);
        },
      },
    },
  });
  const field = (caption: string, control: HTMLElement): HTMLElement => {
    const row = element('div', 'editor-replace__field');
    const text = element('span', '');
    write(text, caption);
    const frame = element('span', 'on-res-field');
    frame.append(control);
    row.append(text, frame);
    return row;
  };
  const to = dropdownControl<string>({
    label: bulk.replaceTo,
    className: 'on-res-select',
    entries: choices(targets()),
    active: target?.id ?? '',
    onPick: (id) => {
      target = all.find((thing) => thing.id === id);
      to.setActive(id);
      sayCount();
    },
  });
  const fromControl = dropdownControl<string>({
    label: bulk.replaceFrom,
    className: 'on-res-select',
    entries: choices(from),
    active: first.id,
    onPick: (id) => {
      chosen = from.find((thing) => thing.id === id) ?? first;
      fromControl.setActive(id);
      target = targets()[0];
      to.setEntries(choices(targets()));
      to.setActive(target?.id ?? '');
      dialog.primary.disabled = target === undefined;
      sayCount();
    },
  });
  dialog.primary.disabled = target === undefined;
  const counted = element('p', 'editor-note');
  counted.setAttribute('aria-live', 'polite');
  function sayCount(): void {
    write(counted, target === undefined ? '' : deps.count(chosen.value, target.value));
  }
  sayCount();
  const note = element('p', 'editor-note');
  write(note, bulk.replaceNote);
  dialog.body.append(
    field(bulk.replaceFrom, fromControl.root),
    field(bulk.replaceTo, to.root),
    counted,
    note,
  );
  return { close: dialog.close };
}
