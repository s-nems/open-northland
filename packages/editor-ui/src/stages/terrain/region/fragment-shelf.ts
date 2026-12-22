import { pickedBytes } from '@open-northland/content/local-import/picked-bytes';
import type { Language } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import type { Region } from '@open-northland/editor/model';
import type { GroundRules } from '@open-northland/editor/terrain';
import { formatMessage } from '@open-northland/i18n';
import type { MapContentNames, ScriptDocument } from '@open-northland/map-format';
import { FRAGMENT_FILE_EXTENSION, MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setDisabled, setTip, write } from '@open-northland/ui/parts/dom';
import { type CardList, keepingCardFocus } from '../../../controls/card-focus.js';
import { iconButton, REMOVING } from '../../../controls/icon-button.js';
import { noteLine } from '../../../controls/note.js';
import type { ToastActions } from '../../../controls/toast.js';
import {
  type FragmentSave,
  fragmentName,
  fragmentOfZip,
  renamedFragmentZip,
  savedFragment,
} from '../../../fragments/saved.js';
import type {
  FragmentEntry,
  FragmentList,
  FragmentPut,
  FragmentStore,
  StoredFragment,
} from '../../../fragments/store.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { type Delivered, deliverMapFile, fittedFileName } from '../../../map-file/deliver.js';
import { openNameDialog } from '../../../rule-lines/name-dialog.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import { fragmentPixels, pngOf } from './fragment-picture.js';
import { regionColours } from './region-colours.js';

export interface FragmentShelfDeps {
  readonly words: EditorMessages['terrain'];
  readonly shell: EditorMessages['shell'];
  readonly slots: EditorMessages['rules']['slots'];
  readonly store: FragmentStore;
  readonly rules: GroundRules;
  /** The names of the running content, which a stored fragment is read against. */
  readonly names: MapContentNames;
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  readonly hasSelection: () => boolean;
  /** The selection copied as a region, null without one: a pass over its cells. */
  readonly selected: () => Region | null;
  /** The open map's name as the author reads it, which a new fragment's name starts with. */
  readonly mapName: () => string;
  /** The language and the roster of the open map, which a saved fragment's units keep their seats by. */
  readonly language: () => Language;
  readonly seats: () => ScriptDocument['seats'];
  /** A new identity for a fragment; null where the build cannot make one. */
  readonly stamp: () => CopyStamp | null;
  /** The interface scale of the editor's plane, which a dialog takes. */
  readonly scale: () => number;
  readonly say: (text: string, actions?: ToastActions) => void;
  /** A dialog of the shelf opened or closed: the tool leaves the map alone meanwhile. */
  readonly asking: (open: boolean) => void;
  /** The author picked a fragment: its region goes to the clipboard and the paste starts. */
  readonly take: (region: Region, entry: FragmentEntry) => void;
  readonly deliver?: (zip: Uint8Array<ArrayBuffer>, name: string) => Promise<Delivered>;
}

/** „Zapisane fragmenty” of „Zaznacz”: saves the selection as a fragment, lists the author's fragments
 *  with their pictures, and pastes, renames, writes to a file or removes the one picked. */
export interface FragmentShelf {
  readonly element: HTMLElement;
  /** The selection came or went: „Zapisz fragment” follows. */
  update(): void;
  dispose(): void;
}

const PNG_TYPE = 'image/png';
const NOTHING_STORED: FragmentList = { entries: [], unread: [] };
/** How the shelf's cards are told apart while they are drawn anew. */
const CARDS: CardList = {
  cards: '.editor-fragment',
  keyOf: (card) => card.dataset.fragment,
  buttons: 'button',
};

export function createFragmentShelf(deps: FragmentShelfDeps): FragmentShelf {
  const words = deps.words.region.fragments;
  const { store } = deps;
  const deliver = deps.deliver ?? deliverMapFile;
  const root = element('div', 'editor-terrain__section editor-fragments');
  const label = element('h4', 'editor-terrain__label');
  write(label, words.title);
  const save = button('on-button');
  write(save, words.save);
  const load = button('on-button');
  write(load, words.load);
  setTip(load, words.loadTip);
  const picker = element('input', '');
  picker.type = 'file';
  picker.accept = `${FRAGMENT_FILE_EXTENSION},.zip,application/zip`;
  picker.hidden = true;
  const actions = element('div', 'editor-region__actions');
  actions.append(save, load, picker);
  const empty = noteLine(words.empty);
  const list = element('div', 'editor-fragments__list');
  root.append(label, actions, empty, list);

  let disposed = false;
  /** The addresses of the pictures drawn, which leave with the list they were drawn for. */
  let shownPictures: string[] = [];
  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  void deps.swatches.then((read) => {
    swatches = read;
  });

  const refusalOf = (put: FragmentPut): string | null =>
    put === 'stored' ? null : put === 'full' ? words.full : words.failed;
  /** The picture of `region` as a PNG; null where the page draws none. */
  const pictureOf = async (region: Region): Promise<Uint8Array | null> => {
    try {
      const pixels = fragmentPixels(region, regionColours(region, deps.rules, swatches));
      return pixels === null ? null : await pngOf(pixels);
    } catch {
      return null;
    }
  };
  /** Asks a name, `proposed` selected; `named` hears what the author confirmed. */
  const askName = (title: string, confirm: string, proposed: string, named: (name: string) => void): void => {
    deps.asking(true);
    openNameDialog({
      title,
      label: words.nameLabel,
      proposed,
      confirm,
      cancel: deps.slots.cancel,
      scale: deps.scale(),
      taken: () => false,
      words: { ...deps.slots.typed, taken: '' },
      named: (name) => named(fragmentName(name, proposed)),
      closed: () => deps.asking(false),
    });
  };

  // ---------- the list ----------
  const cardOf = (entry: FragmentEntry): HTMLElement => {
    const card = element('div', 'editor-fragment');
    card.dataset.fragment = entry.id;
    const take = button('editor-fragment__take');
    const frame = element('span', 'editor-fragment__picture');
    const name = element('span', 'editor-fragment__name');
    write(name, entry.name);
    const size = element('span', 'editor-fragment__size');
    write(size, formatMessage(words.size, { columns: entry.columns, rows: entry.rows }));
    take.append(frame, name, size);
    setTip(take, words.takeTip);
    take.addEventListener('click', () => void paste(entry));
    const tools = element('div', 'editor-fragment__tools');
    const tool = (control: HTMLButtonElement, run: () => void): HTMLButtonElement => {
      control.addEventListener('click', run);
      return control;
    };
    tools.append(
      tool(iconButton(GLYPH.pen, words.rename), () => rename(entry)),
      tool(iconButton(GLYPH.download, words.toFile), () => void writeFile(entry.id, entry.name)),
      tool(iconButton(GLYPH.bin, words.remove, REMOVING), () => void remove(entry)),
    );
    card.append(take, tools);
    void store.picture(entry.id).then(
      (bytes) => {
        if (bytes === null || disposed || !card.isConnected) return;
        const address = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: PNG_TYPE }));
        shownPictures.push(address);
        const image = element('img', '');
        image.alt = '';
        image.src = address;
        frame.replaceChildren(image);
      },
      () => undefined,
    );
    return card;
  };
  const forgetPictures = (): void => {
    for (const address of shownPictures) URL.revokeObjectURL(address);
    shownPictures = [];
  };
  /** The card of a fragment whose record this build does not read: it stays stored, and its file can
   *  still be taken out. */
  const unreadCard = (id: string): HTMLElement => {
    const card = element('div', 'editor-fragment');
    card.dataset.fragment = id;
    const name = noteLine(words.unreadName);
    const toFileButton = iconButton(GLYPH.download, words.toFile);
    toFileButton.addEventListener('click', () => void writeFile(id, words.unnamed));
    card.append(name, toFileButton);
    return card;
  };
  /** Reads the store and draws its fragments anew; a store that cannot be read shows none. */
  const refresh = async (): Promise<void> => {
    const { entries, unread } = await store.list().catch(() => NOTHING_STORED);
    if (disposed) return;
    forgetPictures();
    keepingCardFocus(list, CARDS, load, () =>
      list.replaceChildren(...entries.map(cardOf), ...unread.map(unreadCard)),
    );
    empty.hidden = entries.length + unread.length > 0;
  };

  // ---------- the actions ----------
  const stored = async (fragment: StoredFragment, said: string): Promise<void> => {
    const refusal = refusalOf(await store.put(fragment));
    deps.say(refusal ?? formatMessage(said, { name: fragment.entry.name }));
    if (refusal === null) await refresh();
  };
  function saveSelection(): void {
    const region = deps.selected();
    if (region === null) {
      deps.say(deps.words.region.needsSelection);
      return;
    }
    const stamp = deps.stamp();
    if (stamp === null) {
      deps.say(words.failed);
      return;
    }
    const proposed = formatMessage(words.proposed, {
      map: deps.mapName(),
      columns: region.columns,
      rows: region.rows,
    });
    askName(words.nameTitle, words.confirmSave, proposed, (name) => {
      const made: FragmentSave = {
        name,
        stamp,
        rules: deps.rules,
        language: deps.language(),
        seats: deps.seats(),
      };
      const fragment = savedFragment(region, made);
      if ('refused' in fragment) {
        deps.say(formatMessage(deps.words.region.refusals[fragment.refused], { most: '' }));
        return;
      }
      void pictureOf(region).then((picture) => stored({ ...fragment, picture }, words.saved));
    });
  }
  async function paste(entry: FragmentEntry): Promise<void> {
    const held = await store.read(entry.id).catch(() => null);
    const read = held === null ? null : await fragmentOfZip(held.zip, deps.rules, deps.names);
    if (disposed) return;
    if (read === null) deps.say(words.unreadable);
    else deps.take(read.region, entry);
  }
  function rename(entry: FragmentEntry): void {
    askName(words.renameTitle, words.confirmRename, entry.name, (name) => {
      if (name === entry.name) return;
      void (async () => {
        const held = await store.read(entry.id).catch(() => null);
        if (held === null) {
          deps.say(words.unreadable);
          return;
        }
        // A zip whose meta document this build does not read keeps its title; the list takes the name.
        const zip = (await renamedFragmentZip(held.zip, name)) ?? held.zip;
        const refusal = refusalOf(
          await store.put({ ...held, zip, entry: { ...held.entry, name, size: zip.byteLength } }),
        );
        if (refusal !== null) deps.say(refusal);
        else await refresh();
      })();
    });
  }
  /** Hands the author the zip stored under `id` as a file named after `name`. */
  async function writeFile(id: string, name: string): Promise<void> {
    const zip = await store.zip(id).catch(() => null);
    if (zip === null) {
      deps.say(words.unreadable);
      return;
    }
    const file = fittedFileName(name, words.unnamed, (stem) => `${stem}${FRAGMENT_FILE_EXTENSION}`);
    const delivered = await deliver(Uint8Array.from(zip), file);
    if (delivered.kind === 'failed') deps.say(words.fileFailed);
    else if (delivered.kind === 'saved') deps.say(formatMessage(words.written, { file: delivered.name }));
  }
  async function remove(entry: FragmentEntry): Promise<void> {
    // The whole fragment stays in hand, so „Cofnij” puts back the very files; a store that does not give
    // it now keeps it. Only one whose files are gone goes without a way back.
    const held = await store.read(entry.id).catch(() => undefined);
    if (held === undefined || !(await store.remove(entry.id))) {
      deps.say(words.removeFailed);
      return;
    }
    await refresh();
    deps.say(
      formatMessage(words.removed, { name: entry.name }),
      held === null ? undefined : { label: deps.shell.undo, run: () => void stored(held, words.saved) },
    );
  }
  async function loadFile(file: File): Promise<void> {
    if (file.size > MAX_MAP_ZIP_BYTES) {
      deps.say(words.notFragment);
      return;
    }
    const zip = await pickedBytes(file).catch(() => null);
    const read = zip === null ? null : await fragmentOfZip(zip, deps.rules, deps.names);
    const stamp = deps.stamp();
    if (read === null || stamp === null) {
      deps.say(read === null ? words.notFragment : words.failed);
      return;
    }
    // Stored anew as a carrier of the main map alone, so a whole map's file leaves its films, sub-maps
    // and script behind.
    const fragment = savedFragment(read.region, {
      name: fragmentName(read.name, words.unnamed),
      stamp,
      rules: deps.rules,
      language: deps.language(),
      seats: read.seats,
    });
    if ('refused' in fragment) {
      deps.say(words.notFragment);
      return;
    }
    await stored({ ...fragment, picture: await pictureOf(read.region) }, words.loaded);
  }

  save.addEventListener('click', saveSelection);
  load.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    const [file] = picker.files ?? [];
    picker.value = '';
    if (file !== undefined) void loadFile(file);
  });

  void refresh();
  return {
    element: root,
    update() {
      const waits = !deps.hasSelection();
      setDisabled(save, waits);
      setTip(save, waits ? deps.words.region.needsSelection : words.saveTip);
    },
    dispose() {
      disposed = true;
      forgetPictures();
    },
  };
}
