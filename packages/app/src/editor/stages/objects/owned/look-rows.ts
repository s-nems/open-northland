import { atHouseStage, type BuildingHouse, houseStage } from '@open-northland/editor/objects';
import { GAP } from '@open-northland/editor/rules';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { rovingGrid } from '../../../controls/grid.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { stageLabel } from '../../../units/names.js';
import type { HousePicture } from '../picker/kind-picker.js';

/** The side of a look's picture in the strip, in design px. An editor design value. */
const LOOK_ART_PX = 40;

/** The keys of the rows' controls, which the keyboard finds again once they are drawn anew. */
export const LOOK_KEYS = { set: 'unit.set', look: 'unit.look', stage: 'unit.stage' } as const;

export interface LookRowsDeps {
  readonly words: EditorMessages;
  readonly choices: PlayerChoices;
  readonly housePicture: HousePicture;
}

/** One row of a form: its caption and its controls. */
export type LookRow = (caption: string, controls: readonly HTMLElement[]) => HTMLElement;

const isWonder = (deps: LookRowsDeps, house: BuildingHouse): boolean =>
  deps.choices.wonders.some(({ slug }) => slug === house.houseType);

/**
 * „Wygląd”, the looks of the type of `house` in its set as a strip of pictures with their ids, a look
 * only a map places marked so, where the set has several; and „Etap”, the stages of its look, where it
 * has several. `pick` hears the house the author chose, at the stage it held where the new look has it.
 * `notes` stand after a row's control, as the line that says why a pick was refused.
 */
export function lookRows(
  deps: LookRowsDeps,
  house: BuildingHouse,
  pick: (next: BuildingHouse) => void,
  row: LookRow,
  notes: { readonly look?: HTMLElement; readonly stage?: HTMLElement } = {},
): HTMLElement[] {
  const looks = deps.choices.looksOf(house);
  const words = deps.words.objects.looks;
  const rows: HTMLElement[] = [];
  const held = looks.find((look) => look.variant === house.variant);
  if (looks.length > 1) {
    const strip = element('div', 'editor-objects__looks');
    strip.setAttribute('role', 'radiogroup');
    strip.setAttribute('aria-label', words.look);
    const buttons = looks.map((look) => {
      const control = button('on-button editor-objects__look');
      control.setAttribute('role', 'radio');
      control.setAttribute(KEY_ATTRIBUTE, `${LOOK_KEYS.look}.${look.variant ?? ''}`);
      setAttribute(control, 'aria-checked', String(look === held));
      const art = document.createElement('img');
      art.alt = '';
      art.className = 'editor-objects__look-art';
      art.width = LOOK_ART_PX;
      art.height = LOOK_ART_PX;
      if (!deps.housePicture(art, look.house, LOOK_ART_PX)) art.hidden = true;
      const id = element('span', 'editor-objects__look-id');
      write(id, look.variant ?? '');
      control.append(art, id);
      if (look.mapOnly) {
        const mark = element('span', 'editor-objects__look-map-only');
        write(mark, words.mapOnly);
        control.append(mark);
      }
      const variant = look.variant ?? '';
      setTip(control, formatMessage(look.mapOnly ? words.mapOnlyTip : words.lookTip, { variant }));
      control.setAttribute('aria-label', look.mapOnly ? `${variant} (${words.mapOnly})` : variant);
      control.addEventListener('click', () => {
        if (look === held) return;
        pick(atHouseStage(look.house, Math.min(houseStage(house), look.stages - 1)));
      });
      return control;
    });
    strip.append(...buttons);
    rovingGrid(strip, () => [buttons]).rest();
    rows.push(row(words.look, [strip, ...(notes.look === undefined ? [] : [notes.look])]));
  }
  const stages = held?.stages ?? 0;
  if (stages > 1) {
    const select = dropdownControl<string>({
      label: words.stage,
      className: 'on-res-select',
      entries: Array.from({ length: stages }, (_, stage) => ({
        id: String(stage),
        label: stageLabel(deps.words, isWonder(deps, house), stages, stage),
      })),
      active: String(houseStage(house)),
      onPick: (id) => pick(atHouseStage(house, Number(id))),
    });
    select.button.setAttribute(KEY_ATTRIBUTE, LOOK_KEYS.stage);
    // The rule that raises or lowers a wonder in the game, as „Skrypty” offers it.
    if (isWonder(deps, house)) {
      const rule = formatMessage(deps.words.rules.vocabulary.results.setBuildingLevel, {
        buildings: GAP,
        level: GAP,
      });
      setTip(select.button, formatMessage(deps.words.objects.properties.wonderStages.tip, { rule }));
    }
    rows.push(row(words.stage, [select.root, ...(notes.stage === undefined ? [] : [notes.stage])]));
  }
  return rows;
}
