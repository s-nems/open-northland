import {
  type BalanceGoodQuantity,
  type BuildingType,
  type ContentSet,
  MAX_BALANCE_VALUE,
  type MapBalance,
  type WeaponType,
} from '@open-northland/data';
import {
  clearWeaponDamage,
  commitBalance,
  setBuildingConstruction,
  setBuildingHitpoints,
  setPersonHitpoints,
  setWeaponDamage,
} from '@open-northland/editor/balance';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { formatMessage, formatNumber } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { button, element, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../i18n/index.js';
import type { CatalogueNames } from '../reading/content-names.js';
import './balance.css';

/** What the balancing side panel works with. */
export interface BalancePanelDeps {
  readonly words: EditorMessages['balance'];
  readonly model: MapModel;
  readonly history: History;
  /** The content with the map's custom peoples compiled, before the map's balance replaces values, so
   *  every shown value is the standard. */
  readonly content: ContentSet;
  readonly names: CatalogueNames;
  /** After an edit that changed the map's balancing values. */
  readonly changed: () => void;
}

export interface BalancePanel {
  readonly element: HTMLElement;
  refresh(): void;
  dispose(): void;
}

/** The armor material classes in their damage-column order, with the words that name each. */
const ARMOR_COLUMNS = [
  { armor: 0, key: 'none' },
  { armor: 1, key: 'wool' },
  { armor: 2, key: 'leather' },
  { armor: 3, key: 'chain' },
  { armor: 4, key: 'plate' },
  { armor: 5, key: 'stone' },
  { armor: 6, key: 'wood' },
  { armor: 7, key: 'house' },
  { armor: 8, key: 'animals' },
  { armor: 9, key: 'monsters' },
] as const;

const WHOLE_NUMBER = /^\d+$/;

function parseWhole(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}

function sameBill(left: readonly BalanceGoodQuantity[], right: readonly BalanceGoodQuantity[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort((x, y) => x.good.localeCompare(y.good));
  const b = [...right].sort((x, y) => x.good.localeCompare(y.good));
  return a.every((item, at) => item.good === b[at]?.good && item.amount === b[at]?.amount);
}

function addOption(parent: HTMLElement, value: string, label: string): void {
  const option = element('option', '');
  option.value = value;
  write(option, label);
  parent.append(option);
}

/** Builds the editor's balancing side panel. Edits commit one undo step at a time. */
export function createBalancePanel(deps: BalancePanelDeps): BalancePanel {
  const { words, model, history, content, names } = deps;
  const root = element('div', 'editor-balance-panel');
  let selectedTribe: string | null = null;
  let selectedWeapon: string | null = null;
  let selectedBuilding: string | null = null;

  const goodsByTypeId = new Map(content.goods.map((good) => [good.typeId, good.id]));

  const commit = (next: MapBalance | undefined): void => {
    const before = model.meta;
    commitBalance(model, history, next);
    if (model.meta === before) render();
    else deps.changed();
  };

  function textButton(label: string, focusKey: string, onClick: () => void): HTMLButtonElement {
    const made = button('on-button editor-balance__button');
    write(made, label);
    made.dataset.focus = focusKey;
    made.addEventListener('click', onClick);
    return made;
  }

  function changedBadge(): HTMLElement {
    const badge = element('span', 'editor-balance__changed');
    write(badge, words.changed);
    return badge;
  }

  function sectionHeading(title: string, actions: readonly HTMLElement[] = []): HTMLElement {
    const row = element('div', 'editor-balance__heading-row');
    const heading = element('h3', 'editor-balance__heading');
    write(heading, title);
    row.append(heading, ...actions);
    return row;
  }

  function numberField(
    label: string,
    value: number,
    min: number,
    max: number,
    focusKey: string,
    onValue: (value: number) => void,
  ): HTMLElement {
    const field = element('label', 'editor-balance__field');
    const caption = element('span', 'editor-balance__caption');
    write(caption, label);
    const input = element('input', 'editor-textfield editor-balance__input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = String(value);
    input.dataset.focus = focusKey;
    const refusal = element('small', 'editor-balance__refusal');
    refusal.setAttribute('role', 'status');
    input.addEventListener('change', () => {
      const parsed = parseWhole(input.value, min, max);
      if (parsed === null) {
        write(refusal, formatMessage(words.refused, { min, max }));
        input.value = String(value);
        return;
      }
      write(refusal, '');
      if (parsed === value) {
        input.value = String(value);
        return;
      }
      onValue(parsed);
    });
    field.append(caption, input, refusal);
    return field;
  }

  function render(): void {
    const active = document.activeElement;
    const focusKey =
      active instanceof HTMLElement && root.contains(active) ? active.dataset.focus : undefined;
    root.replaceChildren();
    const balance = model.meta.balance;

    // People: the map-wide hit point pool every person starts with.
    const personBox = element('section', 'editor-balance__section');
    const standardPerson =
      content.tribes.find((tribe) => tribe.kind === 'civilization' && tribe.hitpoints !== undefined)
        ?.hitpoints ?? systems.HUMAN_HITPOINTS;
    const personChanged = balance?.personHitpoints !== undefined;
    const personActions: HTMLElement[] = [];
    if (personChanged) {
      personActions.push(
        changedBadge(),
        textButton(words.useStandard, 'reset-person', () => commit(setPersonHitpoints(balance, null))),
      );
    }
    personBox.append(sectionHeading(words.personHitpoints, personActions));
    const personStandard = element('p', 'editor-note');
    write(personStandard, formatMessage(words.standardValue, { value: formatNumber(standardPerson, 0, 0) }));
    personBox.append(
      personStandard,
      numberField(
        words.personHitpoints,
        balance?.personHitpoints ?? standardPerson,
        1,
        MAX_BALANCE_VALUE,
        'person-hitpoints',
        (value) => commit(setPersonHitpoints(balance, value === standardPerson ? null : value)),
      ),
    );
    root.append(personBox);

    // Weapons: one people's weapon damage columns.
    const weaponBox = element('section', 'editor-balance__section');
    weaponBox.append(sectionHeading(words.weapons));
    const weaponsHint = element('p', 'editor-note');
    write(weaponsHint, words.weaponsHint);
    weaponBox.append(weaponsHint);
    const tribes = content.tribes.filter((tribe) => tribe.kind === 'civilization');
    const tribe = tribes.find((row) => row.id === selectedTribe) ?? tribes[0];
    selectedTribe = tribe?.id ?? null;
    if (tribe === undefined) {
      write(weaponsHint, words.noWeapon);
      root.append(weaponBox);
    } else {
      const tribeField = element('label', 'editor-balance__field');
      const tribeCaption = element('span', 'editor-balance__caption');
      write(tribeCaption, words.tribe);
      const tribeSelect = element('select', 'editor-textfield editor-balance__select');
      tribeSelect.dataset.focus = 'weapon-tribe';
      for (const row of tribes) addOption(tribeSelect, row.id, names.content('tribe', row.id) || row.id);
      tribeSelect.value = tribe.id;
      tribeSelect.addEventListener('change', () => {
        selectedTribe = tribeSelect.value;
        selectedWeapon = null;
        render();
      });
      tribeField.append(tribeCaption, tribeSelect);
      weaponBox.append(tribeField);

      const weaponRows = new Map<string, WeaponType>();
      for (const weapon of content.weapons) {
        if (weapon.tribeType === tribe.typeId && !weaponRows.has(weapon.id))
          weaponRows.set(weapon.id, weapon);
      }
      const weaponList = [...weaponRows.values()];
      if (!weaponList.some((weapon) => weapon.id === selectedWeapon))
        selectedWeapon = weaponList[0]?.id ?? null;
      const weapon = selectedWeapon === null ? undefined : weaponRows.get(selectedWeapon);
      if (weapon === undefined) {
        const none = element('p', 'editor-note');
        write(none, words.noWeapon);
        weaponBox.append(none);
        root.append(weaponBox);
      } else {
        const weaponField = element('label', 'editor-balance__field');
        const weaponCaption = element('span', 'editor-balance__caption');
        write(weaponCaption, words.weapon);
        const weaponSelect = element('select', 'editor-textfield editor-balance__select');
        weaponSelect.dataset.focus = 'weapon-select';
        for (const row of weaponList) addOption(weaponSelect, row.id, row.name ?? row.id);
        weaponSelect.value = weapon.id;
        weaponSelect.addEventListener('change', () => {
          selectedWeapon = weaponSelect.value;
          render();
        });
        weaponField.append(weaponCaption, weaponSelect);
        weaponBox.append(weaponField);

        const override = balance?.weapons?.find(
          (entry) => entry.tribe === tribe.id && entry.weapon === weapon.id,
        );
        const overridden = (override?.damage?.length ?? 0) > 0;
        if (overridden) {
          const row = element('div', 'editor-balance__row');
          row.append(
            changedBadge(),
            textButton(words.useStandard, 'reset-weapon', () =>
              commit(clearWeaponDamage(balance, tribe.id, weapon.id)),
            ),
          );
          weaponBox.append(row);
        }
        const columns = new Map((override?.damage ?? []).map((column) => [column.armor, column.value]));
        const grid = element('div', 'editor-balance__armor-grid');
        for (const column of ARMOR_COLUMNS) {
          const standard = weapon.damage[String(column.armor)] ?? 0;
          grid.append(
            numberField(
              words.armor[column.key],
              columns.get(column.armor) ?? standard,
              0,
              MAX_BALANCE_VALUE,
              `armor-${column.armor}`,
              (value) =>
                commit(
                  setWeaponDamage(
                    balance,
                    tribe.id,
                    weapon.id,
                    column.armor,
                    value === standard ? null : value,
                  ),
                ),
            ),
          );
        }
        weaponBox.append(grid);
        root.append(weaponBox);
      }
    }

    // Buildings: one building type's hit points and construction bill.
    const buildingBox = element('section', 'editor-balance__section');
    buildingBox.append(sectionHeading(words.buildings));
    const buildingsHint = element('p', 'editor-note');
    write(buildingsHint, words.buildingsHint);
    buildingBox.append(buildingsHint);
    const buildings = content.buildings;
    const building: BuildingType | undefined =
      buildings.find((row) => row.id === selectedBuilding) ??
      buildings.find((row) => row.construction.length > 0) ??
      buildings[0];
    selectedBuilding = building?.id ?? null;
    if (building !== undefined) {
      const buildingField = element('label', 'editor-balance__field');
      const buildingCaption = element('span', 'editor-balance__caption');
      write(buildingCaption, words.building);
      const buildingSelect = element('select', 'editor-textfield editor-balance__select');
      buildingSelect.dataset.focus = 'building-select';
      for (const row of buildings)
        addOption(buildingSelect, row.id, names.content('houseType', row.id) || row.id);
      buildingSelect.value = building.id;
      buildingSelect.addEventListener('change', () => {
        selectedBuilding = buildingSelect.value;
        render();
      });
      buildingField.append(buildingCaption, buildingSelect);
      buildingBox.append(buildingField);

      const override = balance?.buildings?.find((entry) => entry.house === building.id);
      const pools = content.buildingLooks.flatMap((look) =>
        look.typeId === building.typeId && look.hitpoints !== undefined ? [look.hitpoints] : [],
      );
      const uniquePools = [...new Set(pools)];
      const uniform = uniquePools.length === 1 ? uniquePools[0] : undefined;
      const lowestPool = uniquePools.length === 0 ? undefined : Math.min(...uniquePools);
      const highestPool = uniquePools.length === 0 ? undefined : Math.max(...uniquePools);
      const hpChanged = override?.hitpoints !== undefined;
      const hpHeading = sectionHeading(
        words.buildingHitpoints,
        hpChanged
          ? [
              changedBadge(),
              textButton(words.useStandard, 'reset-building-hp', () =>
                commit(setBuildingHitpoints(balance, building.id, null)),
              ),
            ]
          : [],
      );
      buildingBox.append(hpHeading);
      if (uniform !== undefined) {
        const standardText = element('p', 'editor-note');
        write(standardText, formatMessage(words.standardValue, { value: formatNumber(uniform, 0, 0) }));
        buildingBox.append(standardText);
      } else if (lowestPool !== undefined && highestPool !== undefined) {
        const standardText = element('p', 'editor-note');
        write(
          standardText,
          formatMessage(words.buildingHitpointsVaries, {
            min: formatNumber(lowestPool, 0, 0),
            max: formatNumber(highestPool, 0, 0),
          }),
        );
        buildingBox.append(standardText);
      }
      const shownHp = override?.hitpoints ?? uniform ?? lowestPool ?? 1;
      buildingBox.append(
        numberField(words.buildingHitpoints, shownHp, 1, MAX_BALANCE_VALUE, 'building-hitpoints', (value) =>
          commit(
            setBuildingHitpoints(
              balance,
              building.id,
              uniform !== undefined && value === uniform ? null : value,
            ),
          ),
        ),
      );

      const standardBill: BalanceGoodQuantity[] = building.construction.flatMap((item) => {
        const good = goodsByTypeId.get(item.goodType);
        return good === undefined ? [] : [{ good, amount: item.amount }];
      });
      const currentBill: BalanceGoodQuantity[] =
        override?.construction?.map((item) => ({ good: item.good, amount: item.amount })) ??
        standardBill.map((item) => ({ ...item }));
      const costChanged = override?.construction !== undefined;
      const costHeading = sectionHeading(
        words.construction,
        costChanged
          ? [
              changedBadge(),
              textButton(words.useStandard, 'reset-building-cost', () =>
                commit(setBuildingConstruction(balance, building.id, null)),
              ),
            ]
          : [],
      );
      buildingBox.append(costHeading);
      const costHint = element('p', 'editor-note');
      write(costHint, words.constructionHint);
      buildingBox.append(costHint);
      if (currentBill.length === 0) {
        const free = element('p', 'editor-note');
        write(free, words.free);
        buildingBox.append(free);
      } else {
        const bill = element('div', 'editor-balance__bill');
        for (const item of currentBill) {
          const row = element('div', 'editor-balance__bill-row');
          const goodLabel = element('span', 'editor-balance__good');
          write(goodLabel, names.content('good', item.good) || item.good);
          const amountField = numberField(
            words.amount,
            item.amount,
            1,
            MAX_BALANCE_VALUE,
            `bill-${item.good}`,
            (value) => {
              const nextBill = currentBill.map((entry) =>
                entry.good === item.good ? { ...entry, amount: value } : entry,
              );
              commit(
                setBuildingConstruction(
                  balance,
                  building.id,
                  sameBill(nextBill, standardBill) ? null : nextBill,
                ),
              );
            },
          );
          row.append(
            goodLabel,
            amountField,
            textButton(words.remove, `remove-${item.good}`, () => {
              const nextBill = currentBill.filter((entry) => entry.good !== item.good);
              commit(
                setBuildingConstruction(
                  balance,
                  building.id,
                  sameBill(nextBill, standardBill) ? null : nextBill,
                ),
              );
            }),
          );
          bill.append(row);
        }
        buildingBox.append(bill);
      }
      const usedGoods = new Set(currentBill.map((item) => item.good));
      const availableGoods = content.goods
        .filter((good) => !usedGoods.has(good.id))
        .map((good) => ({ id: good.id, label: names.content('good', good.id) || good.id }))
        .sort((left, right) => left.label.localeCompare(right.label));
      if (availableGoods.length > 0) {
        const addRow = element('div', 'editor-balance__row');
        const addField = element('label', 'editor-balance__field editor-balance__add-field');
        const addCaption = element('span', 'editor-balance__caption');
        write(addCaption, words.addGood);
        const addSelect = element('select', 'editor-textfield editor-balance__select');
        addSelect.dataset.focus = 'add-good';
        for (const good of availableGoods) addOption(addSelect, good.id, good.label);
        addField.append(addCaption, addSelect);
        addRow.append(
          addField,
          textButton(words.add, 'add-good-button', () => {
            const good = addSelect.value;
            if (good === '' || usedGoods.has(good)) return;
            const nextBill = [...currentBill, { good, amount: 1 }];
            commit(setBuildingConstruction(balance, building.id, nextBill));
          }),
        );
        buildingBox.append(addRow);
      }
    }
    root.append(buildingBox);

    if (root.isConnected && focusKey !== undefined) {
      const target = [...root.querySelectorAll<HTMLElement>('[data-focus]')].find(
        (node) => node.dataset.focus === focusKey,
      );
      target?.focus();
    }
  }

  const stopModel = model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null && change.document === 'meta') render();
  });
  render();
  return {
    element: root,
    refresh: render,
    dispose: () => {
      stopModel();
    },
  };
}
