import { loadBobAtlasSet } from '@open-northland/content/bob-atlases';
import { buildableBuildingTypes } from '@open-northland/content/custom-peoples/compile';
import {
  buildingGraphicSource,
  matchesGraphicSource,
  type SettlerArtSlot,
  settlerArtSlots,
} from '@open-northland/content/custom-peoples/sources';
import type { ContentIr } from '@open-northland/content/ir/rows';
import type {
  BobAtlasSet,
  ContentSet,
  CustomBuildingLook,
  CustomGraphic,
  CustomGraphicPalette,
  CustomPeople,
} from '@open-northland/data';
import { addAsset, defaultAssetLabel } from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  cloneCustomPeople,
  commitPeoples,
  newCustomPeople,
  nextCustomPeopleId,
  nextCustomTribeTypeId,
  removeCustomPeople,
} from '@open-northland/editor/peoples';
import { decodeBmd } from '@open-northland/formats/bmd/container';
import { formatMessage } from '@open-northland/i18n';
import { ASSET_MAX_BYTES, type Asset, assetIdOf } from '@open-northland/map-format';
import { button, element, write } from '@open-northland/ui/parts/dom';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { openEditorDialog } from '../controls/dialog.js';
import type { EditorMessages } from '../i18n/index.js';
import type { ContentNames } from '../reading/content-names.js';
import { createUploadConverter } from '../uploads/convert.js';
import './peoples.css';

/** Design px of the delete confirmation, an editor design value. */
const DELETE_WIDTH = 460;

/** What the peoples side panel works with. */
export interface PeoplesPanelDeps {
  readonly words: EditorMessages['peoples'];
  readonly model: MapModel;
  readonly history: History;
  readonly content: ContentSet;
  readonly ir: ContentIr;
  readonly names: ContentNames;
  readonly scale: () => number;
  /** After an edit that changed the map's custom peoples. */
  readonly changed: () => void;
}

export interface PeoplesPanel {
  readonly element: HTMLElement;
  refresh(): void;
  dispose(): void;
}

interface BasePeople {
  readonly slug: string;
  readonly typeId: number;
  readonly name: string;
}

function textButton(classes: string, label: string): HTMLButtonElement {
  const made = button(classes);
  write(made, label);
  return made;
}

type ParsedNames =
  | { readonly kind: 'ok'; readonly names: string[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid' };

function parseNames(text: string): ParsedNames {
  const pieces = text
    .split(/[\s,;]+/u)
    .map((piece) => piece.normalize('NFC'))
    .filter((piece) => piece.length > 0);
  if (pieces.length === 0) return { kind: 'empty' };
  const seen = new Set<string>();
  for (const piece of pieces) {
    if (piece.length > 32 || /[\p{Cc}\p{Cf}\s]/u.test(piece)) return { kind: 'invalid' };
    const lower = piece.toLowerCase();
    if (seen.has(lower)) return { kind: 'invalid' };
    seen.add(lower);
  }
  return { kind: 'ok', names: pieces };
}

/** Builds the editor's custom-peoples side panel. Edits commit one undo step at a time. */
export function createPeoplesPanel(deps: PeoplesPanelDeps): PeoplesPanel {
  const { words, model, history, content, ir, names } = deps;
  let selected: string | null = null;
  let disposed = false;
  const uploads = createUploadConverter();
  /** Buildings whose art select stands on Custom before a file was uploaded, by people id. */
  const pendingBuildings = new Map<string, Set<number>>();
  const pendingBuildingsOf = (peopleId: string): Set<number> => {
    let held = pendingBuildings.get(peopleId);
    if (held === undefined) {
      held = new Set();
      pendingBuildings.set(peopleId, held);
    }
    return held;
  };
  let atlasSetPromise: Promise<BobAtlasSet | null> | null = null;
  const palettesFor = async (sourceFile: string, shadow: boolean): Promise<CustomGraphicPalette[] | null> => {
    if (shadow) return [];
    atlasSetPromise ??= loadBobAtlasSet();
    const set = await atlasSetPromise;
    if (set === null) return null;
    const stem = sourceFile.replace(/\.bmd$/i, '');
    const prefix = `${stem}.`;
    const found = new Map<string, string>();
    for (const [key, entry] of Object.entries(set.stems)) {
      if (!key.startsWith(prefix) || entry.palette === undefined) continue;
      const name = key.slice(prefix.length);
      if (!found.has(name)) found.set(name, entry.palette);
    }
    if (found.size === 0) return null;
    return [...found].map(([name, palette]) => ({ name, palette }));
  };
  const readBmd = async (file: File): Promise<Uint8Array | null> => {
    if (!file.name.toLowerCase().endsWith('.bmd')) return null;
    if (file.size === 0 || file.size > ASSET_MAX_BYTES['application/x-bmd']) return null;
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
    if (bytes.length === 0 || bytes.length > ASSET_MAX_BYTES['application/x-bmd']) return null;
    try {
      if (decodeBmd(bytes).bobCount === 0) return null;
    } catch {
      return null;
    }
    return bytes;
  };
  const addGraphicAsset = (bytes: Uint8Array, fileName: string): string | null => {
    const id = assetIdOf(bytes);
    const label = defaultAssetLabel(fileName);
    const asset: Asset = {
      id,
      type: 'application/x-bmd',
      bytes: bytes.length,
      ...(label === undefined ? {} : { label }),
    };
    const known = model.meta.assets.some((each) => each.id === id);
    if (!known) {
      const result = addAsset(model, asset, { kind: 'list' }, fileName);
      if ('refused' in result) return null;
      model.assetFiles.put({ type: 'application/x-bmd', bytes });
      commitDocumentEdit(model, history, result.edit);
    } else {
      model.assetFiles.put({ type: 'application/x-bmd', bytes });
    }
    return id;
  };
  const graphicLine = (graphic: CustomGraphic, removeLabel: string, onRemove: () => void): HTMLElement => {
    const line = element('div', 'editor-peoples__graphic');
    const name = element('span', 'editor-peoples__graphic-name');
    write(name, formatMessage(words.graphicReplaces, { name: graphic.source }));
    const remove = textButton('on-button editor-peoples__graphic-remove', removeLabel);
    remove.addEventListener('click', onRemove);
    line.append(name, remove);
    return line;
  };
  const previewUrls = new Map<string, string>();
  const previewUrl = (id: string): string | null => {
    const known = previewUrls.get(id);
    if (known !== undefined) return known;
    const file = model.assetFiles.get(id);
    if (file === undefined) return null;
    const made = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
    previewUrls.set(id, made);
    return made;
  };
  const root = element('div', 'editor-peoples-panel');
  const dispose = (): void => {
    disposed = true;
    uploads.dispose();
    for (const url of previewUrls.values()) URL.revokeObjectURL(url);
    previewUrls.clear();
  };

  const basePeoples = (): BasePeople[] => {
    const customIds = new Set((model.meta.peoples ?? []).map((people) => people.id));
    return content.tribes
      .filter((row) => row.kind === 'civilization' && !customIds.has(row.id))
      .map((row) => ({
        slug: row.id,
        typeId: row.typeId,
        name: names.content('tribe', row.id) || row.name || row.id,
      }));
  };

  const baseName = (slug: string): string => basePeoples().find((row) => row.slug === slug)?.name ?? slug;

  const namePool = (tribe: number, sex: 'male' | 'female'): string[] => {
    const rows = content.personalNames.filter((pool) => pool.tribe === tribe);
    const pool = rows.find((row) => row.sex === sex) ?? rows.find((row) => row.sex === 'neutral');
    return pool === undefined ? [] : [...pool.names];
  };

  const commit = (next: readonly CustomPeople[], step: 'add' | 'change' | 'remove'): void => {
    commitPeoples(model, history, next, step);
    deps.changed();
  };

  const replace = (people: CustomPeople, step: 'change' = 'change'): void => {
    const current = model.meta.peoples ?? [];
    commit(
      current.map((row) => (row.id === people.id ? people : row)),
      step,
    );
    render();
  };

  const addPeople = (source: CustomPeople | null): void => {
    const current = model.meta.peoples ?? [];
    const contentTribeIds = content.tribes.map((row) => row.typeId);
    const contentIds = content.tribes.map((row) => row.id);
    const id = nextCustomPeopleId(contentIds, current);
    const typeId = nextCustomTribeTypeId(contentTribeIds, current);
    const proposed = source === null ? words.newName : formatMessage(words.copyName, { name: source.name });
    const people =
      source === null
        ? newCustomPeople(id, typeId, proposed, buildableBuildingTypes(content, 'viking'))
        : cloneCustomPeople(source, id, typeId, proposed);
    commit([...current, people], 'add');
    selected = id;
    render();
  };

  const askRemove = (people: CustomPeople): void => {
    const ask = openEditorDialog({
      title: formatMessage(words.removeAsk, { name: people.name }),
      width: DELETE_WIDTH,
      scale: deps.scale(),
      closeLabel: words.cancel,
      closed: () => undefined,
      actions: {
        cancel: words.cancel,
        primary: {
          label: words.remove,
          run: () => {
            removeCustomPeople(model, history, people);
            deps.changed();
            if (selected === people.id) selected = null;
            render();
          },
        },
        startOn: 'cancel',
        danger: true,
      },
    });
    const text = element('p', 'editor-note');
    write(
      text,
      formatMessage(words.removeAskText, {
        name: people.name,
        base: baseName(people.base),
      }),
    );
    ask.body.append(text);
  };

  const render = (): void => {
    const peoples = model.meta.peoples ?? [];
    if (selected !== null && !peoples.some((people) => people.id === selected)) selected = null;
    const container = element('div', 'editor-peoples');
    const aside = element('div', 'editor-peoples__list');
    const listTitle = element('h3', 'editor-peoples__heading');
    write(listTitle, words.own);
    aside.append(listTitle);
    const list = element('div', 'editor-peoples__items');
    if (peoples.length === 0) {
      const empty = element('p', 'editor-note');
      write(empty, words.empty);
      list.append(empty);
    }
    for (const people of peoples) {
      const item = textButton(
        `editor-peoples__item${people.id === selected ? ' editor-peoples__item--active' : ''}`,
        people.name,
      );
      item.addEventListener('click', () => {
        selected = people.id;
        render();
      });
      list.append(item);
    }
    aside.append(list);
    const add = textButton('on-button editor-peoples__add', words.add);
    add.addEventListener('click', () => addPeople(null));
    aside.append(add);
    const active = peoples.find((people) => people.id === selected) ?? null;
    if (active !== null) {
      const copy = textButton('on-button editor-peoples__copy', words.copy);
      copy.addEventListener('click', () => addPeople(active));
      const remove = textButton('on-button editor-peoples__remove', words.remove);
      remove.addEventListener('click', () => askRemove(active));
      const actions = element('div', 'editor-peoples__actions');
      actions.append(copy, remove);
      aside.append(actions);
    }
    const builtInTitle = element('h3', 'editor-peoples__heading');
    write(builtInTitle, words.builtIn);
    aside.append(builtInTitle);
    const builtIn = element('p', 'editor-note editor-peoples__builtin');
    write(
      builtIn,
      basePeoples()
        .map((row) => row.name)
        .join(', '),
    );
    aside.append(builtIn);

    const main = element('div', 'editor-peoples__main');
    if (active === null) {
      const hint = element('p', 'editor-note');
      write(hint, words.empty);
      main.append(hint);
    } else {
      main.append(peopleForm(active));
    }
    container.append(aside, main);
    root.replaceChildren(container);
  };

  const uploadIcon = async (file: File, peopleId: string, note: HTMLElement): Promise<void> => {
    write(note, '');
    const outcome = await uploads.convert(file);
    if (disposed) return;
    if (outcome.kind === 'refused' || outcome.upload.kind !== 'picture') {
      write(note, words.iconRefused);
      return;
    }
    const upload = outcome.upload;
    const id = assetIdOf(upload.bytes);
    const label = defaultAssetLabel(file.name);
    const asset: Asset = {
      id,
      type: upload.type,
      bytes: upload.bytes.length,
      width: upload.width,
      height: upload.height,
      ...(label === undefined ? {} : { label }),
    };
    const known = model.meta.assets.some((each) => each.id === id);
    if (!known) {
      const result = addAsset(model, asset, { kind: 'list' }, file.name);
      if ('refused' in result) {
        write(note, words.iconRefused);
        return;
      }
      model.assetFiles.put({ type: upload.type, bytes: upload.bytes });
      commitDocumentEdit(model, history, result.edit);
    } else {
      model.assetFiles.put({ type: upload.type, bytes: upload.bytes });
    }
    const latest = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
    if (latest === undefined) return;
    replace({ ...latest, icon: { kind: 'picture', asset: id } });
  };

  /** A settler-art slot's chosen source: another content people or custom files. */
  type SlotPart = 'body' | 'head';
  interface SlotChoice {
    readonly value: string;
    readonly graphics: readonly CustomGraphic[];
  }
  const CUSTOM = '__custom__';

  const legacyMatches = (people: CustomPeople, slot: SettlerArtSlot, part: SlotPart): CustomGraphic[] => {
    const legacy = people.settlerArt.graphics ?? [];
    const matches =
      part === 'body'
        ? legacy.filter((graphic) => matchesGraphicSource(graphic.source, slot.body.file))
        : slot.heads.flatMap((head) =>
            legacy.filter((graphic) => matchesGraphicSource(graphic.source, head.file)),
          );
    const seen = new Set<string>();
    return matches.filter((graphic) => {
      const key = `${graphic.asset}\u0000${graphic.source.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const slotChoiceOf = (people: CustomPeople, slot: SettlerArtSlot, part: SlotPart): SlotChoice => {
    const entry = people.settlerArt.slots?.find(
      (candidate) => candidate.job === slot.job && candidate.part === part,
    );
    if (entry !== undefined) {
      const graphics = entry.graphics ?? [];
      if (graphics.length > 0) return { value: CUSTOM, graphics };
      return { value: entry.tribe ?? people.base, graphics: [] };
    }
    const legacy = legacyMatches(people, slot, part);
    if (legacy.length > 0) return { value: CUSTOM, graphics: legacy };
    return { value: people.settlerArt.tribe ?? people.base, graphics: [] };
  };

  const setSlotChoice = (peopleId: string, slot: SettlerArtSlot, part: SlotPart, value: string): void => {
    const latest = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
    if (latest === undefined) return;
    const fallback = latest.settlerArt.tribe ?? latest.base;
    const slots = (latest.settlerArt.slots ?? []).filter(
      (candidate) => !(candidate.job === slot.job && candidate.part === part),
    );
    if (value !== fallback || legacyMatches(latest, slot, part).length > 0) {
      slots.push({
        job: slot.job,
        part,
        ...(value === fallback ? {} : { tribe: value }),
      });
    }
    const { slots: _oldSlots, ...art } = latest.settlerArt;
    const nextArt = slots.length > 0 ? { ...art, slots } : art;
    replace({ ...latest, settlerArt: nextArt });
  };

  const slotSourceNames = (slot: SettlerArtSlot, part: SlotPart, count: number): string[] => {
    if (part === 'body') return [slot.body.file];
    const template = slot.heads[0]?.file ?? slot.body.file.replace(/body/i, 'head');
    const match = /^(.*?)(\d+)(\.bmd)$/i.exec(template);
    if (match === null) {
      const stem = template.replace(/\.bmd$/i, '');
      return Array.from({ length: count }, (_, index) => `${stem}_${index}.bmd`);
    }
    const prefix = match[1] ?? '';
    const digits = match[2] ?? '00';
    const suffix = match[3] ?? '.bmd';
    const start = Number.parseInt(digits, 10);
    return Array.from(
      { length: count },
      (_, index) => `${prefix}${String(start + index).padStart(digits.length, '0')}${suffix}`,
    );
  };

  const uploadSlotGraphics = async (
    files: readonly File[],
    peopleId: string,
    slot: SettlerArtSlot,
    part: SlotPart,
    note: HTMLElement,
  ): Promise<void> => {
    write(note, '');
    if (files.length === 0) return;
    if (files.length > 64) {
      write(note, words.graphicRefused);
      return;
    }
    const baseSource = part === 'body' ? slot.body : (slot.heads[0] ?? slot.body);
    const palettes = await palettesFor(baseSource.file, false);
    if (palettes === null) {
      write(note, words.graphicRefusedPalette);
      return;
    }
    const prepared: { readonly bytes: Uint8Array; readonly file: File }[] = [];
    for (const file of files) {
      const bytes = await readBmd(file);
      if (bytes === null) {
        write(note, words.graphicRefused);
        return;
      }
      prepared.push({ bytes, file });
    }
    if (disposed) return;
    const names = slotSourceNames(slot, part, prepared.length);
    const graphics: CustomGraphic[] = [];
    for (const [index, item] of prepared.entries()) {
      const id = addGraphicAsset(item.bytes, item.file.name);
      if (id === null) {
        write(note, words.graphicRefused);
        return;
      }
      const source = names[index];
      if (source === undefined) continue;
      graphics.push({ asset: id, source, palettes, shadow: false });
    }
    const latest = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
    if (latest === undefined) return;
    const slots = (latest.settlerArt.slots ?? []).filter(
      (candidate) => !(candidate.job === slot.job && candidate.part === part),
    );
    slots.push({ job: slot.job, part, graphics });
    replace({ ...latest, settlerArt: { ...latest.settlerArt, slots } });
  };

  const uploadBuildingGraphic = async (
    file: File,
    peopleId: string,
    typeId: number,
    note: HTMLElement,
  ): Promise<void> => {
    write(note, '');
    const bytes = await readBmd(file);
    if (bytes === null) {
      write(note, words.graphicRefused);
      return;
    }
    const latest = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
    if (latest === undefined) return;
    const source = buildingGraphicSource(ir, latest.base, typeId);
    if (source === null) {
      write(note, words.graphicRefusedSource);
      return;
    }
    const palettes = await palettesFor(source.file, false);
    if (palettes === null) {
      write(note, words.graphicRefusedPalette);
      return;
    }
    if (disposed) return;
    const id = addGraphicAsset(bytes, file.name);
    if (id === null) {
      write(note, words.graphicRefused);
      return;
    }
    const current = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
    if (current === undefined) return;
    pendingBuildingsOf(peopleId).delete(typeId);
    const others = current.buildings.looks.filter((look) => look.typeId !== typeId);
    const graphic: CustomGraphic = { asset: id, source: source.file, palettes, shadow: false };
    replace({
      ...current,
      buildings: {
        allowed: [...current.buildings.allowed],
        looks: [...others, { typeId, custom: graphic }],
      },
    });
  };

  const peopleForm = (people: CustomPeople): HTMLElement => {
    const form = element('div', 'editor-peoples__form');

    const base = element('p', 'editor-note');
    write(base, formatMessage(words.base, { name: baseName(people.base) }));
    form.append(base);

    // Display name.
    const nameRow = element('label', 'editor-peoples__field');
    const nameCaption = element('span', 'editor-peoples__caption');
    write(nameCaption, words.name);
    const nameInput = element('input', 'editor-textfield');
    nameInput.type = 'text';
    nameInput.maxLength = 64;
    nameInput.value = people.name;
    const nameNote = element('small', 'editor-peoples__refusal');
    nameNote.setAttribute('role', 'status');
    nameInput.addEventListener('change', () => {
      const typed = nameInput.value.trim();
      if (typed.length === 0) {
        write(nameNote, words.nameEmpty);
        nameInput.setAttribute('aria-invalid', 'true');
        return;
      }
      nameInput.removeAttribute('aria-invalid');
      write(nameNote, '');
      if (typed !== people.name) replace({ ...people, name: typed });
    });
    nameRow.append(nameCaption, nameInput, nameNote);
    form.append(nameRow);

    // Icon: another people's emblem or one of the map's pictures.
    const iconBox = element('section', 'editor-peoples__section');
    const iconTitle = element('h3', 'editor-peoples__heading');
    write(iconTitle, words.icon);
    const iconRow = element('div', 'editor-peoples__icon-row');
    const iconPreview = element('div', 'editor-peoples__icon-preview');
    const iconChoice = people.icon;
    if (iconChoice?.kind === 'picture') {
      const url = previewUrl(iconChoice.asset);
      if (url === null) {
        write(iconPreview, '?');
      } else {
        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        iconPreview.append(image);
      }
    } else {
      const iconBases = basePeoples();
      const slug = iconChoice?.kind === 'people' ? iconChoice.tribe : people.base;
      const typeId =
        iconBases.find((row) => row.slug === slug)?.typeId ??
        iconBases.find((row) => row.slug === people.base)?.typeId;
      if (typeId !== undefined) iconPreview.append(tribeEmblem(typeId, 'editor-peoples__icon-emblem'));
    }
    const iconSelect = element(
      'select',
      'editor-textfield editor-peoples__select editor-peoples__icon-select',
    );
    const baseIcon = element('option', '');
    baseIcon.value = '';
    write(baseIcon, formatMessage(words.iconBase, { name: baseName(people.base) }));
    iconSelect.append(baseIcon);
    for (const row of basePeoples()) {
      const option = element('option', '');
      option.value = `people:${row.slug}`;
      write(option, row.name);
      iconSelect.append(option);
    }
    if (iconChoice?.kind === 'picture') {
      const pictureOption = element('option', '');
      pictureOption.value = '__picture__';
      write(pictureOption, words.iconPicture);
      iconSelect.append(pictureOption);
    }
    iconSelect.value =
      iconChoice === undefined
        ? ''
        : iconChoice.kind === 'picture'
          ? '__picture__'
          : `people:${iconChoice.tribe}`;
    iconSelect.addEventListener('change', () => {
      const value = iconSelect.value;
      if (value === '__picture__') return;
      const latest = model.meta.peoples?.find((candidate) => candidate.id === people.id);
      if (latest === undefined) return;
      if (value === '') {
        const { icon: _removed, ...withoutIcon } = latest;
        replace(withoutIcon);
      } else {
        replace({ ...latest, icon: { kind: 'people', tribe: value.slice('people:'.length) } });
      }
    });
    const uploadButton = textButton('on-button editor-peoples__icon-upload', words.iconUpload);
    const fileInput = element('input', '');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/webp';
    fileInput.hidden = true;
    const iconNote = element('small', 'editor-peoples__refusal');
    iconNote.setAttribute('role', 'status');
    uploadButton.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file === undefined) return;
      void uploadIcon(file, people.id, iconNote);
    });
    iconRow.append(iconPreview, iconSelect, uploadButton, fileInput);
    iconBox.append(iconTitle, iconRow, iconNote);
    form.append(iconBox);

    // Names: another people's list or own lists.
    const namesBox = element('section', 'editor-peoples__section');
    const namesTitle = element('h3', 'editor-peoples__heading');
    write(namesTitle, words.names);
    namesBox.append(namesTitle);
    const namesRow = element('label', 'editor-peoples__field');
    const namesCaption = element('span', 'editor-peoples__caption');
    write(namesCaption, words.namesFrom);
    const sourceSelect = element('select', 'editor-textfield editor-peoples__select');
    const bases = basePeoples();
    for (const row of bases) {
      const option = element('option', '');
      option.value = row.slug;
      write(option, row.name);
      sourceSelect.append(option);
    }
    const ownOption = element('option', '');
    ownOption.value = '__own__';
    write(ownOption, words.namesOwnOption);
    sourceSelect.append(ownOption);
    const namesChoice = people.names;
    sourceSelect.value = namesChoice.kind === 'source' ? namesChoice.tribe : '__own__';
    sourceSelect.addEventListener('change', () => {
      const value = sourceSelect.value;
      if (value === '__own__') {
        const sourceSlug = people.names.kind === 'source' ? people.names.tribe : people.base;
        const sourceRow = bases.find((row) => row.slug === sourceSlug);
        const sourceId = sourceRow?.typeId;
        const sourceMale = sourceId === undefined ? [] : namePool(sourceId, 'male');
        const sourceFemale = sourceId === undefined ? [] : namePool(sourceId, 'female');
        replace({
          ...people,
          names: {
            kind: 'own',
            male: sourceMale.length > 0 ? sourceMale : ['Neuer'],
            female: sourceFemale.length > 0 ? sourceFemale : ['Neue'],
          },
        });
      } else {
        replace({ ...people, names: { kind: 'source', tribe: value } });
      }
    });
    namesRow.append(namesCaption, sourceSelect);
    namesBox.append(namesRow);

    const nameChoice = people.names;
    if (nameChoice.kind === 'source') {
      const row = bases.find((candidate) => candidate.slug === nameChoice.tribe);
      if (row !== undefined) {
        const male = namePool(row.typeId, 'male');
        const female = namePool(row.typeId, 'female');
        const preview = element('p', 'editor-note editor-peoples__preview');
        write(
          preview,
          `${formatMessage(words.namesPreview, { name: row.name })}: ${[...male.slice(0, 4), ...female.slice(0, 4)].join(', ')}`,
        );
        namesBox.append(preview);
      }
    } else {
      const ownGrid = element('div', 'editor-peoples__own-names');
      const nameNoteOwn = element('small', 'editor-peoples__refusal');
      nameNoteOwn.setAttribute('role', 'status');
      const makeArea = (
        label: string,
        value: readonly string[],
        change: (pieces: readonly string[]) => void,
      ): void => {
        const wrap = element('label', 'editor-peoples__field');
        const caption = element('span', 'editor-peoples__caption');
        write(caption, label);
        const area = element('textarea', 'editor-textfield editor-peoples__names');
        area.rows = 6;
        area.spellcheck = false;
        area.value = value.join('\n');
        area.addEventListener('change', () => {
          const parsed = parseNames(area.value);
          if (parsed.kind === 'empty') {
            write(nameNoteOwn, words.namesNoNames);
            area.setAttribute('aria-invalid', 'true');
            return;
          }
          if (parsed.kind === 'invalid') {
            write(nameNoteOwn, words.namesInvalid);
            area.setAttribute('aria-invalid', 'true');
            return;
          }
          area.removeAttribute('aria-invalid');
          write(nameNoteOwn, '');
          change(parsed.names);
        });
        wrap.append(caption, area);
        ownGrid.append(wrap);
      };
      makeArea(words.namesMale, nameChoice.male, (male) => {
        const latest = model.meta.peoples?.find((candidate) => candidate.id === people.id);
        if (latest === undefined || latest.names.kind !== 'own') return;
        replace({
          ...latest,
          names: { kind: 'own', male: [...male], female: [...latest.names.female] },
        });
      });
      makeArea(words.namesFemale, nameChoice.female, (female) => {
        const latest = model.meta.peoples?.find((candidate) => candidate.id === people.id);
        if (latest === undefined || latest.names.kind !== 'own') return;
        replace({
          ...latest,
          names: { kind: 'own', male: [...latest.names.male], female: [...female] },
        });
      });
      ownGrid.append(nameNoteOwn);
      namesBox.append(ownGrid);
    }
    form.append(namesBox);

    // Settler art, per figure slot (body and head).
    const artBox = element('section', 'editor-peoples__section');
    const artTitle = element('h3', 'editor-peoples__heading');
    write(artTitle, words.settlerArt);
    const artHint = element('p', 'editor-note');
    write(artHint, words.settlerSlotHint);
    artBox.append(artTitle, artHint);
    const jobName = (job: number): string => {
      const row = content.jobs.find((candidate) => candidate.typeId === job);
      if (row === undefined) return String(job);
      return names.content('job', row.id) || row.id;
    };
    const jobTribes = (job: number): Set<number> =>
      new Set((ir.jobGraphics ?? []).flatMap((row) => (row.job === job ? [row.tribe] : [])));
    const removeSlotGraphic = (
      peopleId: string,
      slot: SettlerArtSlot,
      part: SlotPart,
      graphic: CustomGraphic,
    ): void => {
      const latest = model.meta.peoples?.find((candidate) => candidate.id === peopleId);
      if (latest === undefined) return;
      const choice = slotChoiceOf(latest, slot, part);
      const graphics = choice.graphics.filter(
        (each) => !(each.asset === graphic.asset && each.source === graphic.source),
      );
      const slots = (latest.settlerArt.slots ?? []).filter(
        (candidate) => !(candidate.job === slot.job && candidate.part === part),
      );
      slots.push(graphics.length > 0 ? { job: slot.job, part, graphics } : { job: slot.job, part });
      const { slots: _oldSlots, ...art } = latest.settlerArt;
      replace({ ...latest, settlerArt: { ...art, slots } });
    };
    const slots = settlerArtSlots(ir, people.base);
    if (slots.length === 0) {
      const empty = element('p', 'editor-note');
      write(empty, words.settlerGraphicHint);
      artBox.append(empty);
    }
    const slotGrid = element('div', 'editor-peoples__slots');
    for (const slot of slots) {
      const slotBox = element('div', 'editor-peoples__slot');
      const slotTitle = element('h4', 'editor-peoples__slot-title');
      write(slotTitle, jobName(slot.job));
      slotTitle.title = slot.body.file;
      slotBox.append(slotTitle);
      const available = bases.filter(
        (row) => row.slug === people.base || jobTribes(slot.job).has(row.typeId),
      );
      for (const part of ['body', 'head'] as const) {
        if (part === 'head' && slot.heads.length === 0) continue;
        const choice = slotChoiceOf(people, slot, part);
        const row = element('label', 'editor-peoples__field editor-peoples__slot-field');
        const caption = element('span', 'editor-peoples__caption');
        write(caption, part === 'body' ? words.partBody : words.partHead);
        const select = element('select', 'editor-textfield editor-peoples__select');
        const baseOption = element('option', '');
        baseOption.value = people.base;
        write(baseOption, formatMessage(words.buildingSourceBase, { name: baseName(people.base) }));
        select.append(baseOption);
        for (const sourceRow of available) {
          if (sourceRow.slug === people.base) continue;
          const option = element('option', '');
          option.value = sourceRow.slug;
          write(option, formatMessage(words.fromPeople, { name: sourceRow.name }));
          select.append(option);
        }
        if (choice.value !== CUSTOM && !available.some((each) => each.slug === choice.value)) {
          const option = element('option', '');
          option.value = choice.value;
          write(option, baseName(choice.value));
          select.append(option);
        }
        const customOption = element('option', '');
        customOption.value = CUSTOM;
        write(customOption, words.custom);
        select.append(customOption);
        select.value = choice.value;
        const input = element('input', '');
        input.type = 'file';
        input.accept = '.bmd,application/x-bmd';
        input.multiple = part === 'head';
        input.hidden = true;
        const note = element('small', 'editor-peoples__refusal');
        note.setAttribute('role', 'status');
        select.addEventListener('change', () => {
          write(note, '');
          if (select.value === CUSTOM) {
            select.value = choice.value;
            input.value = '';
            input.click();
            return;
          }
          setSlotChoice(people.id, slot, part, select.value);
        });
        input.addEventListener('change', () => {
          const files = [...(input.files ?? [])];
          if (files.length > 0) void uploadSlotGraphics(files, people.id, slot, part, note);
        });
        input.addEventListener('cancel', () => {
          select.value = choice.value;
        });
        row.append(caption, select);
        slotBox.append(row, input);
        if (choice.value === CUSTOM) {
          const customBox = element('div', 'editor-peoples__custom');
          const upload = textButton(
            'on-button editor-peoples__graphic-upload',
            part === 'head' ? words.graphicUploadMany : words.graphicUpload,
          );
          upload.addEventListener('click', () => {
            input.value = '';
            input.click();
          });
          customBox.append(upload);
          const list = element('div', 'editor-peoples__graphics');
          for (const graphic of choice.graphics) {
            list.append(
              graphicLine(graphic, words.graphicRemove, () => {
                removeSlotGraphic(people.id, slot, part, graphic);
              }),
            );
          }
          if (list.childElementCount > 0) customBox.append(list);
          slotBox.append(customBox);
        }
        slotBox.append(note);
      }
      slotGrid.append(slotBox);
    }
    if (slotGrid.childElementCount > 0) artBox.append(slotGrid);
    form.append(artBox);

    // Buildings: allowed list and art source per building.
    const buildingsBox = element('section', 'editor-peoples__section');
    const buildingsTitle = element('h3', 'editor-peoples__heading');
    const allowedCount = element('span', 'editor-note editor-peoples__count');
    write(allowedCount, formatMessage(words.allowedCount, { count: people.buildings.allowed.length }));
    buildingsTitle.append(` `, allowedCount);
    buildingsBox.append(buildingsTitle);
    const searchRow = element('label', 'editor-peoples__field');
    const searchCaption = element('span', 'editor-peoples__caption');
    write(searchCaption, words.buildingsSearch);
    const search = element('input', 'editor-textfield');
    search.type = 'search';
    search.placeholder = words.buildingsSearch;
    searchRow.append(searchCaption, search);
    buildingsBox.append(searchRow);
    const buildingHint = element('p', 'editor-note editor-peoples__building-hint');
    write(buildingHint, words.buildingGraphicHint);
    buildingsBox.append(buildingHint);
    const headers = element('div', 'editor-peoples__building-header');
    const nameHead = element('span', '');
    write(nameHead, words.buildings);
    const sourceHead = element('span', '');
    write(sourceHead, words.buildingsArt);
    headers.append(nameHead, sourceHead);
    buildingsBox.append(headers);
    const buildingList = element('div', 'editor-peoples__buildings');
    buildingsBox.append(buildingList);
    const buildingRows = content.buildings
      .filter((row) => row.kind !== 'vehicle')
      .map((row) => ({
        id: row.id,
        typeId: row.typeId,
        name: names.content('houseType', row.id) || row.id,
      }))
      .filter((row) =>
        content.buildingLooks.some((look) => look.typeId === row.typeId && look.mapOnly !== true),
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.typeId - b.typeId);
    const paintBuildings = (): void => {
      const query = search.value.trim().toLowerCase();
      buildingList.replaceChildren();
      for (const row of buildingRows) {
        if (
          query.length > 0 &&
          !row.name.toLowerCase().includes(query) &&
          !row.id.toLowerCase().includes(query)
        ) {
          continue;
        }
        const line = element('div', 'editor-peoples__building');
        const rowLine = element('div', 'editor-peoples__building-row');
        const allowed = element('input', '');
        allowed.type = 'checkbox';
        allowed.checked = people.buildings.allowed.includes(row.typeId);
        allowed.title = words.buildingsAllowed;
        allowed.setAttribute('aria-label', `${words.buildingsAllowed}: ${row.name}`);
        if (!allowed.checked) line.classList.add('editor-peoples__building--off');
        const caption = element('span', 'editor-peoples__building-name');
        write(caption, row.name);
        const nameLabel = element('label', 'editor-peoples__building-name-row');
        nameLabel.append(allowed, caption);
        allowed.addEventListener('change', () => {
          const current = model.meta.peoples?.find((candidate) => candidate.id === people.id);
          if (current === undefined) return;
          const allowedSet = new Set(current.buildings.allowed);
          let looks = current.buildings.looks;
          if (allowed.checked) allowedSet.add(row.typeId);
          else {
            allowedSet.delete(row.typeId);
            looks = looks.filter((look) => look.typeId !== row.typeId);
            pendingBuildingsOf(current.id).delete(row.typeId);
          }
          replace({
            ...current,
            buildings: { allowed: [...allowedSet], looks: looks.map((look) => ({ ...look })) },
          });
        });
        const source = element(
          'select',
          'editor-textfield editor-peoples__select editor-peoples__art-source',
        );
        const baseOption = element('option', '');
        baseOption.value = '';
        write(baseOption, formatMessage(words.buildingSourceBase, { name: baseName(people.base) }));
        source.append(baseOption);
        for (const baseRow of bases) {
          if (baseRow.slug === people.base) continue;
          const option = element('option', '');
          option.value = baseRow.slug;
          write(option, baseRow.name);
          source.append(option);
        }
        const customOption = element('option', '');
        customOption.value = '__custom__';
        write(customOption, words.custom);
        source.append(customOption);
        const selectedLook = people.buildings.looks.find((look) => look.typeId === row.typeId);
        const customGraphic = selectedLook?.custom;
        const useCustom = customGraphic !== undefined || pendingBuildingsOf(people.id).has(row.typeId);
        source.value = useCustom ? '__custom__' : (selectedLook?.tribe ?? '');
        source.disabled = !allowed.checked;
        source.addEventListener('change', () => {
          const current = model.meta.peoples?.find((candidate) => candidate.id === people.id);
          if (current === undefined) return;
          const pending = pendingBuildingsOf(current.id);
          const others = current.buildings.looks.filter((look) => look.typeId !== row.typeId);
          if (source.value === '__custom__') {
            if (customGraphic !== undefined) return;
            pending.add(row.typeId);
            render();
            return;
          }
          pending.delete(row.typeId);
          const looks: CustomBuildingLook[] =
            source.value === '' || source.value === current.base
              ? others
              : [...others, { typeId: row.typeId, tribe: source.value }];
          replace({ ...current, buildings: { allowed: [...current.buildings.allowed], looks } });
        });
        rowLine.append(nameLabel, source);
        line.append(rowLine);
        if (useCustom) {
          const customBox = element('div', 'editor-peoples__building-custom');
          const input = element('input', '');
          input.type = 'file';
          input.accept = '.bmd,application/x-bmd';
          input.hidden = true;
          const upload = textButton('on-button editor-peoples__graphic-upload', words.graphicUpload);
          upload.addEventListener('click', () => input.click());
          const note = element('small', 'editor-peoples__refusal');
          note.setAttribute('role', 'status');
          input.addEventListener('change', () => {
            const file = input.files?.[0];
            if (file !== undefined) void uploadBuildingGraphic(file, people.id, row.typeId, note);
          });
          customBox.append(upload, input);
          if (customGraphic !== undefined) {
            customBox.append(
              graphicLine(customGraphic, words.graphicRemove, () => {
                const latest = model.meta.peoples?.find((candidate) => candidate.id === people.id);
                if (latest === undefined) return;
                pendingBuildingsOf(latest.id).add(row.typeId);
                const looks = latest.buildings.looks.filter((look) => look.typeId !== row.typeId);
                replace({
                  ...latest,
                  buildings: { allowed: [...latest.buildings.allowed], looks },
                });
              }),
            );
          }
          customBox.append(note);
          line.append(customBox);
        }
        buildingList.append(line);
      }
      if (buildingList.childElementCount === 0) {
        const none = element('p', 'editor-note');
        write(none, words.buildingsNone);
        buildingList.append(none);
      }
    };
    search.addEventListener('input', paintBuildings);
    paintBuildings();
    form.append(buildingsBox);
    return form;
  };

  const stopModel = model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null && change.document === 'meta') {
      render();
    }
  });
  render();
  return {
    element: root,
    refresh: render,
    dispose: () => {
      stopModel();
      dispose();
    },
  };
}
