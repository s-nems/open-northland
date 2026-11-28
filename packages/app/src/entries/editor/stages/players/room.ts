import { ORE_YIELD_FACTORS } from '@open-northland/data';
import {
  metaSwap,
  oreYieldOf,
  playerStep,
  scriptEdit,
  setFixedColours,
  setOreYield,
} from '@open-northland/editor/players';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { joinSentences } from '../../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { noteLine, type PlayersContext, switchRow } from './context.js';
import type { PlayersView } from './view.js';

/** The ore yield select's choice of no preset. */
const ROOM_CHOICE = 'room';
export const ORE_KEY = 'room.oreYield';
export const COLOURS_KEY = 'room.fixedColours';

/** The tab „Ustawienia pokoju”. */
export interface RoomTab {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
  focus(key: string): void;
}

/**
 * The tab „Ustawienia pokoju” (UI.md "Ustawienia pokoju"): „Złoża”, the one room setting a map presets,
 * with the lobby's own choices and „Wybiera pokój”, which stores nothing; on a skirmish „Kolory z mapy”
 * above it. A line says the room chooses everything else.
 */
export function createRoomTab(ctx: PlayersContext): RoomTab {
  const own = ctx.words.players.room;
  const lobby = messages().mainMenu.lobby;
  const root = element('div', 'editor-players__room');

  const colours = createSwitch(own.fixedColours, own.fixedColoursTip, (on) => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep('fixedColours'), script, setFixedColours(script, on)));
  });
  colours.element.setAttribute(KEY_ATTRIBUTE, COLOURS_KEY);
  const coloursRow = switchRow(own.fixedColours, '', colours.element);

  const oreLabel = element('label', 'editor-players__label');
  write(oreLabel, lobby.oreYield.label);
  const ore = dropdownControl<string>({
    label: lobby.oreYield.label,
    className: 'on-res-select',
    entries: [
      ...ORE_YIELD_FACTORS.map((factor) => ({
        id: String(factor),
        label: formatMessage(lobby.oreYield.factor, { factor }),
      })),
      { id: ROOM_CHOICE, label: own.roomChoice },
    ],
    active: ROOM_CHOICE,
    onPick(id) {
      const meta = ctx.model.meta;
      const factor = ORE_YIELD_FACTORS.find((each) => String(each) === id);
      const next = setOreYield(meta, factor ?? null);
      ctx.commit({ step: playerStep('oreYield'), swaps: [metaSwap(meta, next)] });
    },
  });
  ore.button.setAttribute(KEY_ATTRIBUTE, ORE_KEY);
  const oreField = element('span', 'on-res-field editor-players__select');
  oreField.append(ore.root);
  const oreRow = element('div', 'editor-players__setting');
  oreRow.append(oreLabel, oreField);
  root.append(
    coloursRow.row,
    oreRow,
    noteLine(joinSentences(ctx.words.shell, [lobby.oreYield.detail, own.oreNote])),
    noteLine(
      formatMessage(own.others, {
        map: lobby.mapLabel,
        fog: lobby.fogOfWarLabel,
        progression: lobby.progressionLabel,
      }),
    ),
  );

  return {
    element: root,
    show(view) {
      setHidden(coloursRow.row, view.kind !== 'skirmish');
      const fixed = view.script.lobby?.fixedColours === true;
      colours.update(fixed, true);
      write(coloursRow.note, fixed ? own.fixedColoursOn : own.fixedColoursOff);
      const preset = oreYieldOf(view.meta);
      ore.setActive(preset === null ? ROOM_CHOICE : String(preset));
    },
    focus(key) {
      root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`)?.focus();
    },
  };
}
