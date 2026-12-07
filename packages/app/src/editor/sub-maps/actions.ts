import type { SubMapId } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { freeLabel, type MapModel } from '@open-northland/editor/model';
import {
  addSubMap,
  deleteSubMap,
  describeSubMap,
  nextSubMap,
  renameSubMap,
  type SubMapRefusal,
  subMapRemoval,
  subMapTitleRefusal,
  type TitleRefusal,
} from '@open-northland/editor/sub-maps';
import type { GroundRules } from '@open-northland/editor/terrain';
import { MAX_MAP_DOCUMENT_BYTES } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage } from '../../i18n/index.js';
import { openEditorDialog } from '../controls/dialog.js';
import { noteLine } from '../controls/note.js';
import type { ToastActions } from '../controls/toast.js';
import { shownMapText } from '../shell/map-text.js';
import type { ShellNotice } from '../shell/navigation/landing.js';
import { mibText } from '../shell/top/save-view.js';
import type { GroundSwatch } from '../view/ground-swatches.js';
import { openSubMapDialog } from './add-dialog.js';

/** Design px: an editor design value. */
const REMOVE_DIALOG_WIDTH = 520;

export interface SubMapActionsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  /** The rules a new sub-map's one ground is baked by. */
  readonly rules: GroundRules;
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The sub-map the view shows, null for the main map. */
  readonly shown: SubMapId | null;
  /** Shows the main map or sub-map `subMap` in place of the one shown, saying `notice` as it opens. */
  readonly show: (subMap: SubMapId | null, notice: ShellNotice | null) => void;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Undo the last step, as Ctrl + Z does. */
  readonly undo: () => void;
  /** Open Reguły on the rules with a field left empty. */
  readonly showUnfilled: () => void;
  /** Give the keyboard back to where the author left it once a dialog closes. */
  readonly keyboardBack: () => void;
}

/** What the sub-maps' list and switch do to the map. */
export interface SubMapActions {
  /** Why the map takes no further sub-map, in the author's words; null while it takes one. */
  addRefusal(): string | null;
  /** „Dodaj mapę podrzędną”: its dialog, then the new sub-map shown. */
  add(): void;
  /** Names sub-map `id` `typed`; why not, in the author's words, for a refused title. */
  rename(id: SubMapId, typed: string): string | null;
  /** Describes sub-map `id` as `typed`; an empty description takes it off. */
  describe(id: SubMapId, typed: string): void;
  /** „Usuń” on sub-map `id`: the question naming what goes, then one step. */
  remove(id: SubMapId): void;
  /** Whether a dialog of these is open, which keeps the keys. */
  dialogOpen(): boolean;
}

export function createSubMapActions(deps: SubMapActionsDeps): SubMapActions {
  const { words, model, history } = deps;
  const own = words.subMaps;
  const tag = bcp47Tag();
  let dialog: { close(): void } | null = null;
  const refusalText = (refused: SubMapRefusal): string => {
    switch (refused) {
      case 'full':
        return formatMessage(own.list.full, { count: model.meta.subMaps.length });
      case 'noFreeId':
        return words.shell.noFreeId;
      case 'tooLarge':
        return formatMessage(own.add.tooLarge, { max: mibText(MAX_MAP_DOCUMENT_BYTES) });
    }
  };
  const titleText = (refused: TitleRefusal): string =>
    refused.refused === 'empty' ? own.list.empty : formatMessage(own.list.taken, { number: refused.place });
  const titleOf = (id: SubMapId): string => {
    const { meta } = model;
    const title = meta.subMaps.find((subMap) => subMap.id === id)?.title;
    return shownMapText(title?.[meta.language] ?? Object.values(title ?? {})[0] ?? id);
  };
  const closed = (): void => {
    dialog = null;
    deps.keyboardBack();
  };
  const addRefusal = (): string | null => {
    const next = nextSubMap(model.meta);
    return 'refused' in next ? refusalText(next.refused) : null;
  };

  return {
    addRefusal,
    add() {
      if (dialog !== null || addRefusal() !== null) return;
      const { language } = model.meta;
      const rows = model.meta.subMaps.map((subMap) => ({ label: subMap.title[language] }));
      dialog = openSubMapDialog({
        words,
        scale: deps.scale(),
        swatches: deps.swatches,
        name: freeLabel(rows, (number) => formatMessage(own.add.defaultName, { number })),
        refusal: (name) => {
          const refused = subMapTitleRefusal(model.meta, name, null);
          return refused === null ? null : titleText(refused);
        },
        create({ size, ground, name }) {
          const added = addSubMap(model, history, { size, ground, title: name }, deps.rules);
          if ('refused' in added) {
            deps.toast(refusalText(added.refused));
            return;
          }
          const text = formatMessage(own.add.done, { title: titleOf(added.subMap) });
          deps.show(added.subMap, { text, undo: true });
        },
        closed,
      });
    },
    rename(id, typed) {
      const refused = renameSubMap(model, history, id, typed);
      return refused === null ? null : titleText(refused);
    },
    describe: (id, typed) => describeSubMap(model, history, id, typed),
    remove(id) {
      if (dialog !== null) return;
      const title = titleOf(id);
      const lost = subMapRemoval(model, id);
      const said = own.remove;
      const items = [
        lost.rules > 0 ? countText(said.rules, lost.rules, tag) : null,
        lost.pages > 0 ? countText(said.pages, lost.pages, tag) : null,
        lost.texts > 0 ? countText(said.texts, lost.texts, tag) : null,
      ].filter((item): item is string => item !== null);
      const paragraph = (text: string): HTMLElement => {
        const line = noteLine(text);
        return line;
      };
      const asking = openEditorDialog({
        title: formatMessage(said.title, { title }),
        width: REMOVE_DIALOG_WIDTH,
        scale: deps.scale(),
        closed,
        actions: {
          cancel: said.cancel,
          startOn: 'cancel',
          danger: true,
          primary: { label: said.confirm, run: () => removeNow(id, title, lost.emptied) },
        },
      });
      asking.body.append(
        paragraph(formatMessage(said.terrain, { width: lost.size.width, height: lost.size.height })),
        ...(items.length === 0
          ? []
          : [paragraph(formatMessage(said.lost, { list: items.join(words.shell.listJoiner) }))]),
        ...(lost.emptied.length === 0 ? [] : [paragraph(countText(said.emptied, lost.emptied.length, tag))]),
        paragraph(said.undo),
      );
      dialog = asking;
    },
    dialogOpen: () => dialog !== null,
  };

  /** Deletes sub-map `id`; a toast says so with „Cofnij” and the rules of the scope shown it left to fill
   *  in. Deleting the sub-map shown shows the main map, which says so with „Cofnij” and its own rules
   *  left to fill in. */
  function removeNow(
    id: SubMapId,
    title: string,
    emptied: readonly { readonly subMap: SubMapId | null }[],
  ): void {
    deleteSubMap(model, history, id);
    const done = formatMessage(own.remove.done, { title });
    if (id === deps.shown) {
      deps.show(null, { text: done, undo: true });
      return;
    }
    const here = emptied.filter((rule) => rule.subMap === deps.shown).length;
    deps.toast(done, [
      { label: words.shell.undo, run: deps.undo },
      ...(here === 0
        ? []
        : [{ label: formatMessage(words.players.unfilled.link, { count: here }), run: deps.showUnfilled }]),
    ]);
  }
}
