import {
  metaSwap,
  oreYieldOf,
  playerStep,
  scriptEdit,
  setFixedColors,
  setOreYield,
} from '@open-northland/editor/players';
import { RESOURCE_YIELD_FACTORS } from '@open-northland/lockstep';
import { element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../hud/dom/parts/dropdown.js';
import { createSwitch } from '../../../hud/dom/parts/switch.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../controls/control-key.js';
import { noteLine } from '../../controls/note.js';
import { type PlayersContext, switchRow } from './context.js';
import type { PlayersView } from './view.js';

/** The ore yield select's choice of no preset. */
const ROOM_CHOICE = 'room';
export const ORE_KEY = 'room.oreYield';
export const COLOURS_KEY = 'room.fixedColours';

/** What the map presets for the room. */
export interface Room {
  readonly element: HTMLElement;
  show(view: PlayersView): void;
}

/**
 * „Pokój”: „Złoża”, the one room setting a map presets, with the lobby's own choices, a stored factor
 * the lobby does not offer, and „Wybiera pokój”, which stores nothing; on a skirmish „Kolory z mapy”
 * above it. A line says the room chooses everything else.
 */
export function createRoom(ctx: PlayersContext): Room {
  const own = ctx.words.players.room;
  const lobby = messages().mainMenu.lobby;
  const root = element('div', 'editor-players__room');

  const colours = createSwitch(own.fixedColours, own.fixedColoursTip, (on) => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep('fixedColors'), script, setFixedColors(script, on)));
  });
  colours.element.setAttribute(KEY_ATTRIBUTE, COLOURS_KEY);
  const coloursRow = switchRow(own.fixedColours, own.fixedColoursNote, colours.element);

  const oreLabel = element('label', 'editor-players__label');
  write(oreLabel, lobby.oreYield.label);
  /** The choices of the factors the lobby offers and of `held`, the map's preset, where it offers none. */
  const factors = (held: number | null) => [
    ...[...new Set([...RESOURCE_YIELD_FACTORS, ...(held === null ? [] : [held])])]
      .sort((a, b) => a - b)
      .map((factor) => ({ id: String(factor), label: formatMessage(lobby.oreYield.factor, { factor }) })),
    { id: ROOM_CHOICE, label: own.roomChoice },
  ];
  const ore = dropdownControl<string>({
    label: lobby.oreYield.label,
    className: 'on-res-select',
    entries: factors(null),
    active: ROOM_CHOICE,
    onPick(id) {
      const meta = ctx.model.meta;
      const factor = id === ROOM_CHOICE ? null : Number(id);
      const next = setOreYield(meta, factor);
      ctx.commit({ step: playerStep('oreYield'), swaps: [metaSwap(meta, next)] });
    },
  });
  ore.button.setAttribute(KEY_ATTRIBUTE, ORE_KEY);
  const oreField = element('span', 'on-res-field editor-players__select');
  oreField.append(ore.root);
  const oreRow = element('div', 'editor-players__setting');
  oreRow.append(oreLabel, oreField);
  root.append(coloursRow.row, oreRow, noteLine(lobby.oreYield.detail), noteLine(own.others));

  return {
    element: root,
    show(view) {
      setHidden(coloursRow.row, view.kind !== 'skirmish');
      const fixed = view.script.lobby?.fixedColors === true;
      colours.update(fixed, true);
      const preset = oreYieldOf(view.meta);
      ore.setEntries(factors(preset));
      ore.setActive(preset === null ? ROOM_CHOICE : String(preset));
    },
  };
}
