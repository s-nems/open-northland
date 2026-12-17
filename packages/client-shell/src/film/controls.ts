import { GLYPH } from '@open-northland/ui/icons';
import type { FilmSize } from './stage.js';

/** The seek bar's keyboard step. */
const SEEK_STEP_S = 1;
const SECONDS_PER_MINUTE = 60;

export interface ControlLabels {
  readonly play: string;
  readonly skip: string;
  readonly seek: string;
  readonly fullSize: string;
  readonly windowSize: string;
}

/** `m:ss` of a film position; an unknown length reads as zero. */
export function filmClock(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  return `${minutes}:${String(whole % SECONDS_PER_MINUTE).padStart(2, '0')}`;
}

/** The bar over the picture's foot (seek, clock, the caption controls, the size switch), and the row
 *  under the picture (play after a refusal, skip, the failure note). A window closes by its medallion,
 *  so its row shows only for a refusal or a failure. */
export interface FilmControls {
  readonly seekRow: HTMLElement;
  readonly seek: HTMLInputElement;
  readonly sizeSwitch: HTMLButtonElement;
  readonly row: HTMLElement;
  readonly play: HTMLButtonElement;
  readonly skip: HTMLButtonElement;
  readonly status: HTMLElement;
  showPosition(position: number, duration: number): void;
  /** Names the switch after the size it leads to. */
  showSize(size: FilmSize): void;
  /** Shows the row's parts for a film at `size` whose start was `refused` or that `failed`. */
  showRow(size: FilmSize, state: 'plays' | 'refused' | 'failed'): void;
}

function button(className: string, text: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = text;
  return element;
}

export function createFilmControls(
  labels: ControlLabels,
  captionControls: readonly HTMLElement[],
): FilmControls {
  const seek = document.createElement('input');
  seek.type = 'range';
  seek.className = 'on-film__seek-range';
  seek.min = '0';
  seek.max = '0';
  seek.step = String(SEEK_STEP_S);
  seek.value = '0';
  seek.disabled = true;
  seek.setAttribute('aria-label', labels.seek);
  const clock = document.createElement('span');
  clock.className = 'on-film__clock';
  const sizeSwitch = button('on-film__size', '');
  const seekRow = document.createElement('div');
  seekRow.className = 'on-film__seek';
  seekRow.append(seek, clock, ...captionControls, sizeSwitch);
  const play = button('on-button', labels.play);
  const skip = button('on-button', labels.skip);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const row = document.createElement('div');
  row.className = 'on-film__controls';
  row.append(play, skip, status);
  return {
    seekRow,
    seek,
    sizeSwitch,
    row,
    play,
    skip,
    status,
    showPosition(position, duration) {
      const at = Math.min(position, duration);
      seek.disabled = duration <= 0;
      seek.max = String(duration);
      seek.value = String(at);
      seek.setAttribute('aria-valuetext', filmClock(at));
      seek.style.setProperty('--progress', `${duration > 0 ? (at / duration) * 100 : 0}%`);
      clock.textContent = `${filmClock(at)} / ${filmClock(duration)}`;
    },
    showSize(size) {
      const label = size === 'full' ? labels.windowSize : labels.fullSize;
      sizeSwitch.innerHTML = size === 'full' ? GLYPH.shrink : GLYPH.enlarge;
      sizeSwitch.title = label;
      sizeSwitch.setAttribute('aria-label', label);
    },
    showRow(size, state) {
      play.hidden = state !== 'refused';
      skip.hidden = size === 'window' && state !== 'failed';
      row.hidden = play.hidden && skip.hidden;
    },
  };
}
