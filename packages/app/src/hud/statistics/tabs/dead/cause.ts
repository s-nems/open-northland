import { formatMessage, messages } from '@open-northland/i18n';
import type { components } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setColourVar, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { StatisticsTabDeps } from '../../tab.js';
import type { DeathKiller } from './log.js';

/** Each cause's glyph: crossed swords, an empty bowl, an anchor for a ship gone down, a skull. */
export const CAUSE_GLYPHS: Readonly<Record<components.DeathCause, string>> = {
  combat: GLYPH.swords,
  starvation: GLYPH.bowl,
  drowned: GLYPH.anchor,
  other: GLYPH.skull,
};

/** The cause's word, a blow no seat dealt as the wild's. */
export function causeWord(cause: components.DeathCause, killer: DeathKiller): string {
  const copy = messages().hud.statisticsDead;
  return killer?.kind === 'wild' ? copy.wild : copy.causes[cause];
}

/** A cause cell: its glyph and word, and the swatch of the seat that dealt it with its name as the
 *  tooltip. Patches the cell. */
export function writeCause(
  cell: HTMLElement,
  cause: components.DeathCause,
  killer: DeathKiller,
  seats: StatisticsTabDeps['seats'],
): void {
  const copy = messages().hud.statisticsDead;
  let glyph = cell.querySelector<HTMLElement>('.on-stats-cause__glyph');
  let swatch = cell.querySelector<HTMLElement>('.on-stats-cause__seat');
  let word = cell.querySelector<HTMLElement>('.on-stats-cause__word');
  if (glyph === null || swatch === null || word === null) {
    glyph = element('span', 'on-stats-cause__glyph');
    swatch = element('span', 'on-stats-cause__seat');
    word = element('span', 'on-stats-cause__word');
    cell.replaceChildren(glyph, word, swatch);
  }
  if (glyph.dataset.cause !== cause) {
    glyph.dataset.cause = cause;
    glyph.innerHTML = CAUSE_GLYPHS[cause];
  }
  const text = causeWord(cause, killer);
  write(word, text);
  const seat = killer?.kind === 'seat' ? killer.seat : null;
  setHidden(swatch, seat === null);
  if (seat !== null) setColourVar(swatch, '--seat', seats.colour(seat));
  const tip =
    seat !== null
      ? formatMessage(cause === 'drowned' ? copy.sunkBy : copy.killedBy, { name: seats.name(seat) })
      : killer?.kind === 'wild'
        ? copy.killedByWild
        : text;
  setTip(cell, tip);
}
