import { equipClassOf } from '@open-northland/content/real-content';
import {
  type BalanceDamage,
  type ContentSet,
  type CustomItem,
  type CustomItemIcon,
  type CustomItemValues,
  EQUIP_CATEGORIES,
  type EquipCategory,
  MAX_BALANCE_VALUE,
} from '@open-northland/data';
import { addAsset, defaultAssetLabel } from '@open-northland/editor/assets';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import {
  cloneCustomItem,
  commitItems,
  newCustomItem,
  nextCustomItemId,
  nextCustomItemTypeId,
  removeCustomItem,
} from '@open-northland/editor/items';
import type { MapModel } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import { type Asset, assetIdOf } from '@open-northland/map-format';
import { button, element, write } from '@open-northland/ui/parts/dom';
import { createGoodIconPainter } from '@open-northland/world-view/art/good-art';
import { openEditorDialog } from '../controls/dialog.js';
import type { EditorMessages } from '../i18n/index.js';
import type { CatalogueNames } from '../reading/content-names.js';
import { createUploadConverter } from '../uploads/convert.js';
import './items.css';

/** Design px of the delete confirmation, an editor design value. */
const DELETE_WIDTH = 460;

const WHOLE_NUMBER = /^\d+$/;
const ARMOR_COLUMNS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const ARMOR_WORD_KEYS = [
  'none',
  'wool',
  'leather',
  'chain',
  'plate',
  'stone',
  'wood',
  'house',
  'animals',
  'monsters',
] as const;

function parseWhole(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}

function textButton(classes: string, label: string): HTMLButtonElement {
  const made = button(classes);
  write(made, label);
  return made;
}

/** What the items side panel works with. */
export interface ItemsPanelDeps {
  readonly words: EditorMessages['items'];
  readonly model: MapModel;
  readonly history: History;
  /** The content with the map's custom items and peoples compiled, before the map's balance. */
  readonly content: ContentSet;
  readonly names: CatalogueNames;
  readonly scale: () => number;
  /** After an edit that changed the map's custom items. */
  readonly changed: () => void;
}

export interface ItemsPanel {
  readonly element: HTMLElement;
  refresh(): void;
  dispose(): void;
}

interface BaseItem {
  readonly slug: string;
  readonly typeId: number;
  readonly slot: EquipCategory;
  readonly equip: NonNullable<ReturnType<typeof equipClassOf>>;
  readonly name: string;
}

/** Builds the editor's custom-items side panel. Edits commit one undo step at a time. */
export function createItemsPanel(deps: ItemsPanelDeps): ItemsPanel {
  const { words, model, history, content, names } = deps;
  const root = element('div', 'editor-items-panel');
  let selected: string | null = null;
  let disposed = false;
  const uploads = createUploadConverter();
  const iconPainter = createGoodIconPainter(null, content);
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
  const dispose = (): void => {
    disposed = true;
    uploads.dispose();
    for (const url of previewUrls.values()) URL.revokeObjectURL(url);
    previewUrls.clear();
  };

  const customIds = (): Set<string> => new Set((model.meta.items ?? []).map((item) => item.id));

  const baseItems = (): BaseItem[] =>
    content.goods.flatMap((good) => {
      if (customIds().has(good.id)) return [];
      const equip = equipClassOf(good);
      if (equip === undefined) return [];
      return [
        {
          slug: good.id,
          typeId: good.typeId,
          slot: equip.category,
          equip,
          name: names.content('good', good.id) || good.name || good.id,
        },
      ];
    });

  const baseName = (slug: string): string => baseItems().find((row) => row.slug === slug)?.name ?? slug;
  const baseOf = (slug: string): BaseItem | undefined => baseItems().find((row) => row.slug === slug);

  const commit = (next: readonly CustomItem[], step: 'add' | 'change' | 'remove'): void => {
    commitItems(model, history, next, step);
    deps.changed();
  };

  const replace = (item: CustomItem, step: 'change' = 'change'): void => {
    const current = model.meta.items ?? [];
    commit(
      current.map((row) => (row.id === item.id ? item : row)),
      step,
    );
    render();
  };

  const addItem = (source: CustomItem | null): void => {
    const current = model.meta.items ?? [];
    const contentGoodIds = content.goods.filter((good) => !customIds().has(good.id)).map((good) => good.id);
    const contentTypeIds = content.goods
      .filter((good) => !customIds().has(good.id))
      .map((good) => good.typeId);
    const id = nextCustomItemId(contentGoodIds, current);
    const typeId = nextCustomItemTypeId(contentTypeIds, current);
    const proposed = source === null ? words.newName : formatMessage(words.copyName, { name: source.name });
    const item =
      source === null
        ? newCustomItem(
            id,
            typeId,
            proposed,
            baseItems()[0]?.slug ?? 'potion_heal_small',
            baseItems()[0]?.slot ?? 'misc',
          )
        : cloneCustomItem(source, id, typeId, proposed);
    commit([...current, item], 'add');
    selected = id;
    render();
  };

  const askRemove = (item: CustomItem): void => {
    const ask = openEditorDialog({
      title: formatMessage(words.removeAsk, { name: item.name }),
      width: DELETE_WIDTH,
      scale: deps.scale(),
      closeLabel: words.cancel,
      closed: () => undefined,
      actions: {
        cancel: words.cancel,
        primary: {
          label: words.remove,
          run: () => {
            removeCustomItem(model, history, item);
            deps.changed();
            if (selected === item.id) selected = null;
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
        name: item.name,
        base: baseName(item.base),
      }),
    );
    ask.body.append(text);
  };

  const uploadPicture = async (
    file: File,
    itemId: string,
    note: HTMLElement,
    field: 'icon' | 'ground',
  ): Promise<void> => {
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
    const latest = model.meta.items?.find((candidate) => candidate.id === itemId);
    if (latest === undefined) return;
    replace(
      field === 'icon'
        ? { ...latest, icon: { kind: 'picture', asset: id } }
        : { ...latest, ground: { kind: 'picture', asset: id } },
    );
  };

  const render = (): void => {
    const items = model.meta.items ?? [];
    if (selected !== null && !items.some((item) => item.id === selected)) selected = null;
    const container = element('div', 'editor-items');
    const aside = element('div', 'editor-items__list');
    const listTitle = element('h3', 'editor-items__heading');
    write(listTitle, words.own);
    aside.append(listTitle);
    const list = element('div', 'editor-items__items');
    if (items.length === 0) {
      const empty = element('p', 'editor-note');
      write(empty, words.empty);
      list.append(empty);
    }
    for (const item of items) {
      const row = textButton(
        `editor-items__item${item.id === selected ? ' editor-items__item--active' : ''}`,
        item.name,
      );
      row.addEventListener('click', () => {
        selected = item.id;
        render();
      });
      list.append(row);
    }
    aside.append(list);
    const add = textButton('on-button editor-items__add', words.add);
    add.addEventListener('click', () => addItem(null));
    aside.append(add);
    const active = items.find((item) => item.id === selected) ?? null;
    if (active !== null) {
      const copy = textButton('on-button editor-items__copy', words.copy);
      copy.addEventListener('click', () => addItem(active));
      const remove = textButton('on-button editor-items__remove', words.remove);
      remove.addEventListener('click', () => askRemove(active));
      const actions = element('div', 'editor-items__actions');
      actions.append(copy, remove);
      aside.append(actions);
    }
    const builtInTitle = element('h3', 'editor-items__heading');
    write(builtInTitle, words.builtIn);
    aside.append(builtInTitle);
    const builtIn = element('p', 'editor-note editor-items__builtin');
    write(
      builtIn,
      baseItems()
        .map((row) => row.name)
        .join(', '),
    );
    aside.append(builtIn);

    const main = element('div', 'editor-items__main');
    if (active === null) {
      const hint = element('p', 'editor-note');
      write(hint, words.empty);
      main.append(hint);
    } else {
      const form = element('div', 'editor-items__form');
      const base = baseOf(active.base);

      // Name.
      const nameRow = element('label', 'editor-items__field');
      const nameCaption = element('span', 'editor-items__caption');
      write(nameCaption, words.name);
      const nameInput = element('input', 'editor-textfield editor-items__input');
      nameInput.type = 'text';
      nameInput.value = active.name;
      const nameNote = element('small', 'editor-items__refusal');
      nameNote.setAttribute('role', 'status');
      nameInput.addEventListener('change', () => {
        const trimmed = nameInput.value.trim();
        if (trimmed === '') {
          write(nameNote, words.nameEmpty);
          nameInput.value = active.name;
          return;
        }
        write(nameNote, '');
        const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
        if (latest === undefined || latest.name === trimmed) return;
        replace({ ...latest, name: trimmed });
      });
      nameRow.append(nameCaption, nameInput, nameNote);
      form.append(nameRow);

      // Slot and base function.
      const kindRow = element('div', 'editor-items__kind-row');
      const slotField = element('label', 'editor-items__field');
      const slotCaption = element('span', 'editor-items__caption');
      write(slotCaption, words.slot);
      const slotSelect = element('select', 'editor-textfield editor-items__select');
      for (const slot of EQUIP_CATEGORIES) {
        const option = element('option', '');
        option.value = slot;
        write(option, words.slots[slot]);
        slotSelect.append(option);
      }
      slotSelect.value = active.slot;
      slotSelect.addEventListener('change', () => {
        const slot = slotSelect.value as EquipCategory;
        const first = baseItems().find((row) => row.slot === slot);
        if (first === undefined) return;
        const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
        if (latest === undefined) return;
        const { ground: _ground, values: _values, ...rest } = latest;
        replace({
          ...rest,
          base: first.slug,
          slot: first.slot,
          icon: { kind: 'good', good: first.slug },
        });
      });
      slotField.append(slotCaption, slotSelect);
      const baseField = element('label', 'editor-items__field');
      const baseCaption = element('span', 'editor-items__caption');
      write(baseCaption, words.base);
      const baseSelect = element('select', 'editor-textfield editor-items__select');
      for (const row of baseItems().filter((candidate) => candidate.slot === active.slot)) {
        const option = element('option', '');
        option.value = row.slug;
        write(option, row.name);
        baseSelect.append(option);
      }
      baseSelect.value = active.base;
      baseSelect.addEventListener('change', () => {
        const picked = baseOf(baseSelect.value);
        if (picked === undefined) return;
        const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
        if (latest === undefined) return;
        const { ground: _ground, values: _values, ...rest } = latest;
        replace({
          ...rest,
          base: picked.slug,
          slot: picked.slot,
          icon: { kind: 'good', good: picked.slug },
        });
      });
      baseField.append(baseCaption, baseSelect);
      kindRow.append(slotField, baseField);
      form.append(kindRow);

      // Icon.
      const iconBox = element('section', 'editor-items__section');
      const iconTitle = element('h3', 'editor-items__heading');
      write(iconTitle, words.icon);
      const iconRow = element('div', 'editor-items__icon-row');
      const iconPreview = element('div', 'editor-items__icon-preview');
      const previewIcon = (icon: CustomItemIcon, seen: Set<string>): CustomItemIcon => {
        if (icon.kind === 'picture') return icon;
        if (seen.has(icon.good)) {
          const target = model.meta.items?.find((row) => row.id === icon.good);
          return { kind: 'good', good: target?.base ?? icon.good };
        }
        const target = model.meta.items?.find((row) => row.id === icon.good);
        if (target === undefined) return icon;
        seen.add(icon.good);
        const next = previewIcon(target.icon, seen);
        return next.kind === 'picture' ? next : { kind: 'good', good: next.good };
      };
      const fillPreview = (container: HTMLElement, shown: CustomItemIcon): void => {
        container.replaceChildren();
        if (shown.kind === 'picture') {
          const url = previewUrl(shown.asset);
          if (url === null) write(container, '?');
          else {
            const image = document.createElement('img');
            image.src = url;
            image.alt = '';
            container.append(image);
          }
        } else {
          const frame = element('span', 'editor-items__icon-frame');
          iconPainter(frame, shown.good, 24);
          container.append(frame);
        }
      };
      fillPreview(iconPreview, previewIcon(active.icon, new Set()));
      const iconSelect = element('select', 'editor-textfield editor-items__select editor-items__icon-select');
      const baseIcon = element('option', '');
      baseIcon.value = '';
      write(baseIcon, formatMessage(words.iconBase, { name: baseName(active.base) }));
      iconSelect.append(baseIcon);
      for (const row of content.goods.filter((good) => !customIds().has(good.id))) {
        const option = element('option', '');
        option.value = `good:${row.id}`;
        write(option, names.content('good', row.id) || row.name || row.id);
        iconSelect.append(option);
      }
      for (const row of items) {
        if (row.id === active.id) continue;
        const option = element('option', '');
        option.value = `item:${row.id}`;
        write(option, formatMessage(words.iconOwn, { name: row.name }));
        iconSelect.append(option);
      }
      if (active.icon.kind === 'picture') {
        const option = element('option', '');
        option.value = '__picture__';
        write(option, words.iconPicture);
        iconSelect.append(option);
      }
      const currentIcon = active.icon;
      const iconValue =
        currentIcon.kind === 'picture'
          ? '__picture__'
          : currentIcon.good === active.base
            ? ''
            : items.some((row) => row.id === currentIcon.good)
              ? `item:${currentIcon.good}`
              : `good:${currentIcon.good}`;
      iconSelect.value = iconValue;
      iconSelect.addEventListener('change', () => {
        const value = iconSelect.value;
        if (value === '__picture__') return;
        const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
        if (latest === undefined) return;
        const icon: CustomItemIcon =
          value === ''
            ? { kind: 'good', good: latest.base }
            : value.startsWith('item:')
              ? { kind: 'good', good: value.slice('item:'.length) }
              : { kind: 'good', good: value.slice('good:'.length) };
        replace({ ...latest, icon });
      });
      const uploadButton = textButton('on-button editor-items__icon-upload', words.iconUpload);
      const fileInput = element('input', '');
      fileInput.type = 'file';
      fileInput.accept = 'image/png,image/webp';
      fileInput.hidden = true;
      const iconNote = element('small', 'editor-items__refusal');
      iconNote.setAttribute('role', 'status');
      uploadButton.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (file === undefined) return;
        void uploadPicture(file, active.id, iconNote, 'icon');
      });
      iconRow.append(iconPreview, iconSelect, uploadButton, fileInput);
      iconBox.append(iconTitle, iconRow, iconNote);
      form.append(iconBox);

      // Ground graphic.
      const groundBox = element('section', 'editor-items__section');
      const groundTitle = element('h3', 'editor-items__heading');
      write(groundTitle, words.ground);
      const groundHint = element('p', 'editor-note');
      write(groundHint, words.groundHint);
      const groundRow = element('div', 'editor-items__icon-row');
      const groundPreview = element('div', 'editor-items__icon-preview');
      const previewGround = (item: CustomItem, seen: Set<string>): CustomItemIcon => {
        const ground = item.ground;
        if (ground === undefined) return { kind: 'good', good: item.base };
        if (ground.kind === 'picture') return ground;
        if (seen.has(item.id)) return { kind: 'good', good: item.base };
        seen.add(item.id);
        const target = model.meta.items?.find((row) => row.id === ground.good);
        if (target === undefined) return ground;
        return previewGround(target, seen);
      };
      fillPreview(groundPreview, previewGround(active, new Set()));
      const groundSelect = element(
        'select',
        'editor-textfield editor-items__select editor-items__icon-select',
      );
      const baseGround = element('option', '');
      baseGround.value = '';
      write(baseGround, formatMessage(words.groundBase, { name: baseName(active.base) }));
      groundSelect.append(baseGround);
      for (const row of content.goods.filter((good) => !customIds().has(good.id))) {
        const option = element('option', '');
        option.value = `good:${row.id}`;
        write(option, names.content('good', row.id) || row.name || row.id);
        groundSelect.append(option);
      }
      for (const row of items) {
        if (row.id === active.id) continue;
        const option = element('option', '');
        option.value = `item:${row.id}`;
        write(option, formatMessage(words.groundOwn, { name: row.name }));
        groundSelect.append(option);
      }
      if (active.ground?.kind === 'picture') {
        const option = element('option', '');
        option.value = '__picture__';
        write(option, words.iconPicture);
        groundSelect.append(option);
      }
      const currentGround = active.ground;
      const groundValue =
        currentGround === undefined
          ? ''
          : currentGround.kind === 'picture'
            ? '__picture__'
            : currentGround.good === active.base
              ? ''
              : items.some((row) => row.id === currentGround.good)
                ? `item:${currentGround.good}`
                : `good:${currentGround.good}`;
      groundSelect.value = groundValue;
      groundSelect.addEventListener('change', () => {
        const value = groundSelect.value;
        if (value === '__picture__') return;
        const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
        if (latest === undefined) return;
        if (value === '') {
          const { ground: _ground, ...withoutGround } = latest;
          replace(withoutGround);
          return;
        }
        const groundValue: CustomItemIcon = value.startsWith('item:')
          ? { kind: 'good', good: value.slice('item:'.length) }
          : { kind: 'good', good: value.slice('good:'.length) };
        replace({ ...latest, ground: groundValue });
      });
      const groundUpload = textButton('on-button editor-items__icon-upload', words.iconUpload);
      const groundInput = element('input', '');
      groundInput.type = 'file';
      groundInput.accept = 'image/png,image/webp';
      groundInput.hidden = true;
      const groundNote = element('small', 'editor-items__refusal');
      groundNote.setAttribute('role', 'status');
      groundUpload.addEventListener('click', () => groundInput.click());
      groundInput.addEventListener('change', () => {
        const file = groundInput.files?.[0];
        if (file === undefined) return;
        void uploadPicture(file, active.id, groundNote, 'ground');
      });
      groundRow.append(groundPreview, groundSelect, groundUpload, groundInput);
      groundBox.append(groundTitle, groundHint, groundRow, groundNote);
      form.append(groundBox);

      // Own values.
      const valuesBox = element('section', 'editor-items__section');
      const valuesTitle = element('h3', 'editor-items__heading');
      write(valuesTitle, words.values);
      const valuesHint = element('p', 'editor-note');
      write(valuesHint, words.valuesHint);
      valuesBox.append(valuesTitle, valuesHint);
      if (base === undefined) {
        const missing = element('p', 'editor-note');
        write(missing, formatMessage(words.baseMissing, { name: active.base }));
        valuesBox.append(missing);
      } else {
        const values = active.values ?? {};
        const setValue = <K extends keyof CustomItemValues>(
          key: K,
          value: CustomItemValues[K] | undefined,
        ): void => {
          const latest = model.meta.items?.find((candidate) => candidate.id === active.id);
          if (latest === undefined) return;
          const next: CustomItemValues = { ...(latest.values ?? {}) };
          if (value === undefined) delete next[key];
          else next[key] = value;
          const updated: CustomItem = { ...latest };
          if (Object.keys(next).length === 0) delete updated.values;
          else updated.values = next;
          replace(updated);
        };
        const numberOverride = (
          label: string,
          baseValue: number | undefined,
          current: number | undefined,
          min: number,
          max: number,
          onSet: (value: number | undefined) => void,
        ): HTMLElement => {
          const row = element('div', 'editor-items__value-row');
          const field = element('label', 'editor-items__field');
          const caption = element('span', 'editor-items__caption');
          write(caption, label);
          const input = element('input', 'editor-textfield editor-items__input');
          input.type = 'text';
          input.inputMode = 'numeric';
          input.value = String(current ?? baseValue ?? '');
          input.placeholder = baseValue === undefined ? words.unset : String(baseValue);
          const standard = element('small', 'editor-items__standard');
          write(
            standard,
            baseValue === undefined
              ? words.unset
              : formatMessage(words.standardValue, { value: String(baseValue) }),
          );
          const refusal = element('small', 'editor-items__refusal');
          refusal.setAttribute('role', 'status');
          input.addEventListener('change', () => {
            const text = input.value.trim();
            if (text === '') {
              if (current === undefined) return;
              onSet(undefined);
              return;
            }
            const parsed = parseWhole(text, min, max);
            if (parsed === null) {
              write(refusal, formatMessage(words.refused, { min, max }));
              input.value = String(current ?? baseValue ?? '');
              return;
            }
            write(refusal, '');
            if (current === undefined ? parsed === baseValue : parsed === baseValue) {
              if (current !== undefined) onSet(undefined);
              else input.value = String(parsed);
              return;
            }
            if (parsed === current) {
              input.value = String(parsed);
              return;
            }
            onSet(parsed);
          });
          field.append(caption, input, standard, refusal);
          row.append(field);
          if (current !== undefined) {
            const reset = textButton('on-button editor-items__reset', words.useStandard);
            reset.addEventListener('click', () => onSet(undefined));
            row.append(reset);
          }
          return row;
        };

        if (base.equip.wears || values.uses !== undefined) {
          valuesBox.append(
            numberOverride(words.fields.uses, base.equip.uses, values.uses, 1, MAX_BALANCE_VALUE, (value) =>
              setValue('uses', value),
            ),
          );
        }
        if (base.equip.workFactorPct !== undefined || values.workFactorPct !== undefined) {
          valuesBox.append(
            numberOverride(
              words.fields.workFactorPct,
              base.equip.workFactorPct,
              values.workFactorPct,
              1,
              MAX_BALANCE_VALUE,
              (value) => setValue('workFactorPct', value),
            ),
          );
        }
        if (base.equip.restorePct !== undefined || base.slot === 'misc' || values.restorePct !== undefined) {
          const baseRestore = base.equip.restorePct;
          const overrideRestore = values.restorePct;
          const effective = overrideRestore ?? baseRestore ?? {};
          const same = (left: NonNullable<typeof baseRestore>, right: NonNullable<typeof baseRestore>) =>
            (['hunger', 'fatigue', 'healthMax'] as const).every((key) => left[key] === right[key]);
          const setRestore = (key: 'hunger' | 'fatigue' | 'healthMax', value: number | undefined): void => {
            const next = { ...effective };
            if (value === undefined) delete next[key];
            else next[key] = value;
            if (Object.keys(next).length === 0) {
              const baseEmpty = baseRestore === undefined || Object.keys(baseRestore).length === 0;
              if (baseEmpty) setValue('restorePct', undefined);
              else setValue('restorePct', {});
            } else if (baseRestore !== undefined && same(next, baseRestore)) {
              setValue('restorePct', undefined);
            } else {
              setValue('restorePct', next);
            }
          };
          valuesBox.append(
            numberOverride(
              words.fields.restoreHunger,
              baseRestore?.hunger,
              overrideRestore === undefined ? effective.hunger : overrideRestore.hunger,
              1,
              100,
              (value) => setRestore('hunger', value),
            ),
          );
          valuesBox.append(
            numberOverride(
              words.fields.restoreFatigue,
              baseRestore?.fatigue,
              overrideRestore === undefined ? effective.fatigue : overrideRestore.fatigue,
              1,
              100,
              (value) => setRestore('fatigue', value),
            ),
          );
          if (base.equip.wears) {
            valuesBox.append(
              numberOverride(
                words.fields.restoreHealth,
                baseRestore?.healthMax,
                overrideRestore === undefined ? effective.healthMax : overrideRestore.healthMax,
                1,
                100,
                (value) => setRestore('healthMax', value),
              ),
            );
          }
        }
        if (
          base.equip.stopsToDrink !== undefined ||
          base.equip.restorePct !== undefined ||
          values.stopsToDrink !== undefined
        ) {
          const row = element('label', 'editor-items__check-row');
          const input = element('input', '');
          input.type = 'checkbox';
          input.checked = values.stopsToDrink ?? base.equip.stopsToDrink ?? false;
          input.addEventListener('change', () => {
            const checked = input.checked;
            if (checked === (base.equip.stopsToDrink ?? false)) setValue('stopsToDrink', undefined);
            else setValue('stopsToDrink', checked);
          });
          const caption = element('span', 'editor-items__caption');
          write(caption, words.fields.stopsToDrink);
          row.append(input, caption);
          valuesBox.append(row);
        }
        if (
          base.slot === 'misc' ||
          base.equip.damageDealtPct !== undefined ||
          values.damageDealtPct !== undefined
        ) {
          valuesBox.append(
            numberOverride(
              words.fields.damageDealtPct,
              base.equip.damageDealtPct,
              values.damageDealtPct,
              1,
              MAX_BALANCE_VALUE,
              (value) => setValue('damageDealtPct', value),
            ),
          );
        }
        if (base.slot === 'misc' || values.damageTakenPct !== undefined) {
          valuesBox.append(
            numberOverride(
              words.fields.damageTakenPct,
              base.equip.damageTakenPct,
              values.damageTakenPct,
              0,
              100,
              (value) => setValue('damageTakenPct', value),
            ),
          );
        }
        if (
          base.slot === 'misc' ||
          base.equip.walkStepTicksSaved !== undefined ||
          values.walkStepTicksSaved !== undefined
        ) {
          valuesBox.append(
            numberOverride(
              words.fields.walkStepTicksSaved,
              base.equip.walkStepTicksSaved,
              values.walkStepTicksSaved,
              1,
              MAX_BALANCE_VALUE,
              (value) => setValue('walkStepTicksSaved', value),
            ),
          );
        }
        if (
          base.slot === 'misc' ||
          base.equip.frostOnHitPct !== undefined ||
          values.frostOnHitPct !== undefined
        ) {
          valuesBox.append(
            numberOverride(
              words.fields.frostOnHitPct,
              base.equip.frostOnHitPct,
              values.frostOnHitPct,
              1,
              MAX_BALANCE_VALUE,
              (value) => setValue('frostOnHitPct', value),
            ),
          );
        }
        if (
          base.slot === 'misc' ||
          base.equip.criticalHit !== undefined ||
          values.criticalHit !== undefined
        ) {
          const baseCrit = base.equip.criticalHit;
          const overrideCrit = values.criticalHit;
          const effective = overrideCrit ?? baseCrit;
          let critChance = effective?.chancePct;
          let critDamage = effective?.damagePct;
          const critNote = element('small', 'editor-items__refusal');
          critNote.setAttribute('role', 'status');
          const setCrit = (chancePct: number | undefined, damagePct: number | undefined): void => {
            critChance = chancePct;
            critDamage = damagePct;
            if (chancePct === undefined && damagePct === undefined) {
              setValue('criticalHit', undefined);
              return;
            }
            if (chancePct === undefined || damagePct === undefined) {
              write(critNote, words.critBoth);
              return;
            }
            if (
              baseCrit !== undefined &&
              baseCrit.chancePct === chancePct &&
              baseCrit.damagePct === damagePct
            ) {
              setValue('criticalHit', undefined);
            } else {
              setValue('criticalHit', { chancePct, damagePct });
            }
          };
          valuesBox.append(
            numberOverride(
              words.fields.critChance,
              baseCrit?.chancePct,
              effective?.chancePct,
              1,
              100,
              (value) => setCrit(value, critDamage),
            ),
            numberOverride(
              words.fields.critDamage,
              baseCrit?.damagePct,
              effective?.damagePct,
              1,
              MAX_BALANCE_VALUE,
              (value) => setCrit(critChance, value),
            ),
            critNote,
          );
        }
        if (base.slot === 'weapon') {
          const baseWeapon = content.weapons.find((row) => row.goodType === base.typeId);
          valuesBox.append(
            numberOverride(
              words.fields.weaponWeight,
              baseWeapon?.weight ?? 0,
              values.weaponWeight,
              0,
              MAX_BALANCE_VALUE,
              (value) => setValue('weaponWeight', value),
            ),
          );
          const baseColumns = baseWeapon?.damage ?? {};
          const overrideColumns = new Map(
            (values.weaponDamage ?? []).map((column) => [column.armor, column.value]),
          );
          for (const armor of ARMOR_COLUMNS) {
            const armorKey = ARMOR_WORD_KEYS[armor] ?? 'none';
            valuesBox.append(
              numberOverride(
                formatMessage(words.fields.weaponDamage, { armor: words.armor[armorKey] }),
                baseColumns[String(armor)],
                overrideColumns.get(armor),
                0,
                MAX_BALANCE_VALUE,
                (value) => {
                  const baseValue = baseColumns[String(armor)];
                  const nextColumns = new Map(overrideColumns);
                  if (value === undefined || value === baseValue) nextColumns.delete(armor);
                  else nextColumns.set(armor, value);
                  const nextValue: BalanceDamage[] = [...nextColumns.entries()]
                    .sort((left, right) => left[0] - right[0])
                    .map(([columnArmor, columnValue]) => ({ armor: columnArmor, value: columnValue }));
                  setValue('weaponDamage', nextValue.length === 0 ? undefined : nextValue);
                },
              ),
            );
          }
          if (values.weaponDamage !== undefined) {
            const resetRow = element('div', 'editor-items__value-row');
            resetRow.append(textButton('on-button editor-items__reset', words.resetWeaponDamage));
            const buttonEl = resetRow.lastElementChild;
            buttonEl?.addEventListener('click', () => setValue('weaponDamage', undefined));
            valuesBox.append(resetRow);
          }
        }
        if (base.slot === 'armor') {
          const baseArmor = content.armor.find((row) => row.goodType === base.typeId);
          valuesBox.append(
            numberOverride(
              words.fields.armorWeight,
              baseArmor?.weight ?? 0,
              values.armorWeight,
              0,
              MAX_BALANCE_VALUE,
              (value) => setValue('armorWeight', value),
            ),
            numberOverride(
              words.fields.armorBlocking,
              baseArmor?.blockingValue ?? 0,
              values.armorBlockingValue,
              0,
              MAX_BALANCE_VALUE,
              (value) => setValue('armorBlockingValue', value),
            ),
          );
        }
      }
      form.append(valuesBox);
      main.append(form);
    }
    container.append(aside, main);
    root.replaceChildren(container);
  };

  const stopModel = model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null && change.document === 'meta') render();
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
