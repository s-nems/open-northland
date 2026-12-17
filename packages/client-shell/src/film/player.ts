import '@open-northland/ui/foundation.css';
import './film.css';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { createFilmCaptions } from './captions.js';
import { createFilmControls } from './controls.js';
import { type FilmSource, filmMedia } from './media.js';
import { type FilmSoundSource, filmMusicHold, followFilmSound, type MusicSilencer } from './sound.js';
import { createFilmStage, type FilmHost, type FilmRoom, type FilmSize } from './stage.js';
import type { FilmSubtitles } from './subtitles.js';

/** How the seek bar lingers after the pointer last moved over the film. */
const SEEK_LINGER_MS = 2500;
const POINTING_CLASS = 'on-film__frame--pointing';
/** The frame's shape while neither the caller nor the file has named one. */
const DEFAULT_ASPECT = 16 / 9;

/** Why a film closed: it played to its end, the viewer skipped or closed it, it failed and the viewer
 *  left it, or the caller aborted it. */
export type FilmEnd = 'ended' | 'skipped' | 'failed' | 'aborted';

/** The largest film a caller accepts; a film past any bound fails once its metadata loads. */
export interface FilmBounds {
  readonly width?: number;
  readonly height?: number;
  readonly seconds?: number;
}

export interface FilmSpec {
  readonly source: FilmSource;
  readonly host: FilmHost;
  /** The size it opens at; the viewer switches between the two. */
  readonly size: FilmSize;
  /** Where its window first stands; centred in the host without one. */
  readonly room?: FilmRoom;
  /** The window's title; the generic name of a film without one. */
  readonly title?: string;
  /** The picture's size where the caller knows it, which shapes the frame until the file loads. */
  readonly picture?: { readonly width: number; readonly height: number };
  readonly subtitles?: FilmSubtitles;
  readonly bounds?: FilmBounds;
  readonly sound: FilmSoundSource;
  /** Holds the page's music silent while the film plays. */
  readonly silenceMusic?: MusicSilencer;
  /** Where focus goes back when the film ends with focus in it: the control that asked for a film
   *  which waited for its turn; the element focused as the film opens without one. */
  readonly returnFocus?: Element | null;
  readonly signal?: AbortSignal;
}

/** The bound `picture` passes: an unknown length cannot be shown to fit. */
function passedBound(picture: HTMLVideoElement, bounds: FilmBounds): string | null {
  if (bounds.width !== undefined && picture.videoWidth > bounds.width) return `width ${picture.videoWidth}`;
  if (bounds.height !== undefined && picture.videoHeight > bounds.height)
    return `height ${picture.videoHeight}`;
  if (bounds.seconds !== undefined && !(picture.duration <= bounds.seconds))
    return `length ${picture.duration}`;
  return null;
}

function part(className: string, ...children: HTMLElement[]): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  element.append(...children);
  return element;
}

/**
 * Plays one film over `spec.host` until it ends, the viewer skips or closes it, or the caller aborts.
 * At full size the film owns the keyboard: Escape skips, C flips the subtitles, Tab cycles its controls.
 * In a window the keys are the game's until the viewer focuses the window. A film that fails to load
 * shows why with only Skip left. Pausing the game is the caller's.
 */
export function playFilm(spec: FilmSpec): Promise<FilmEnd> {
  if (spec.signal?.aborted === true) return Promise.resolve('aborted');
  return new Promise((resolve) => {
    // Read before the stage opens: a film at full size makes the page under it inert.
    const previousFocus = spec.returnFocus ?? document.activeElement;
    const copy = messages().film;
    const lifetime = new AbortController();
    const media = filmMedia(spec.source, () => finish('ended'));
    const captions = createFilmCaptions(
      spec.subtitles,
      copy,
      () => media.playback.position(),
      () => stage.root.focus({ preventScroll: true }),
      lifetime.signal,
    );
    const controls = createFilmControls(copy, captions.controls);
    const frame = part('on-film__frame', ...media.elements, captions.box, controls.seekRow);
    const shape = spec.picture === undefined ? DEFAULT_ASPECT : spec.picture.width / spec.picture.height;
    const stage = createFilmStage({
      host: spec.host,
      title: spec.title ?? copy.title,
      size: spec.size,
      ...(spec.room === undefined ? {} : { room: spec.room }),
      aspect: shape > 0 ? shape : DEFAULT_ASPECT,
      stage: part('on-film__stage', frame),
      below: [controls.row],
      closed: () => finish(failed ? 'failed' : 'skipped'),
      escape: () => {
        if (!captions.menuOpen()) return false;
        captions.closeMenu(true);
        return true;
      },
    });
    const { root } = stage;
    const music = filmMusicHold(spec.silenceMusic);
    followFilmSound(media.sound, spec.sound, lifetime.signal);
    let done = false;
    /** The picture could not load or passed a bound; only Skip remains. */
    let failed = false;
    /** The browser refused to start without a press; Play shows until one. */
    let refused = false;
    const showRow = (): void => {
      controls.showRow(stage.size(), failed ? 'failed' : refused ? 'refused' : 'plays');
      stage.refit();
    };
    /** A control takes focus by itself only at full size or while the viewer works in the window. */
    const mayFocus = (): boolean => stage.size() === 'full' || root.contains(document.activeElement);

    // A pointer that merely rests where the film opened must not show the bar; a move does.
    let pointing: ReturnType<typeof setTimeout> | undefined;
    const stopPointing = (): void => {
      clearTimeout(pointing);
      pointing = undefined;
      frame.classList.remove(POINTING_CLASS);
    };
    frame.addEventListener('pointermove', () => {
      clearTimeout(pointing);
      frame.classList.add(POINTING_CLASS);
      pointing = setTimeout(stopPointing, SEEK_LINGER_MS);
    });
    frame.addEventListener('pointerleave', stopPointing);

    const finish = (end: FilmEnd): void => {
      if (done) return;
      done = true;
      const hadFocus = root.contains(document.activeElement);
      lifetime.abort();
      stopPointing();
      music.release();
      spec.signal?.removeEventListener('abort', abort);
      media.release();
      stage.dispose();
      if (hadFocus && previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
      resolve(end);
    };
    const abort = (): void => finish('aborted');
    const fail = (cause: string): void => {
      if (done || failed) return;
      failed = true;
      diag.warn('film', `film failed: ${cause}`);
      media.release();
      music.release();
      controls.status.textContent = copy.failed;
      controls.seekRow.hidden = true;
      showRow();
      if (mayFocus()) controls.skip.focus();
    };
    const showPosition = (): void => {
      const position = media.playback.position();
      controls.showPosition(position, media.playback.duration());
      captions.show(position);
    };
    const attempt = (): void => {
      if (failed) return;
      if (controls.play.matches(':focus')) root.focus({ preventScroll: true });
      refused = false;
      showRow();
      void media.playback.play().catch(() => {
        // A picture that failed to load rejects its pending start too; Play cannot help it.
        if (done || failed || media.picture.error !== null) return;
        refused = true;
        showRow();
        if (mayFocus()) controls.play.focus();
      });
    };
    controls.play.addEventListener('click', attempt);
    controls.skip.addEventListener('click', () => finish(failed ? 'failed' : 'skipped'));
    controls.seek.addEventListener('input', () => {
      media.playback.seek(Number(controls.seek.value));
      showPosition();
    });
    controls.sizeSwitch.addEventListener('click', (event) => {
      stage.setSize(stage.size() === 'full' ? 'window' : 'full');
      controls.showSize(stage.size());
      showRow();
      if (event.detail > 0) root.focus({ preventScroll: true });
    });
    for (const element of media.elements)
      for (const type of ['loadedmetadata', 'durationchange', 'timeupdate'])
        element.addEventListener(type, showPosition);
    media.picture.addEventListener('loadedmetadata', () => {
      const { videoWidth, videoHeight } = media.picture;
      if (videoWidth > 0 && videoHeight > 0) stage.setAspect(videoWidth / videoHeight);
      const passed = spec.bounds === undefined ? null : passedBound(media.picture, spec.bounds);
      if (passed !== null) fail(`past its bounds (${passed})`);
    });
    media.picture.addEventListener('error', () =>
      fail(`picture did not load (${media.picture.error?.code ?? '?'})`),
    );
    root.addEventListener('pointerdown', (event) => {
      if (event.target instanceof Node && !captions.ownsMenu(event.target)) captions.closeMenu();
    });
    root.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'c' || event.key === 'C') {
        if (!failed && captions.flip()) event.preventDefault();
        return;
      }
      if (event.key !== 'Tab') return;
      event.preventDefault();
      if (captions.menuOpen()) captions.closeMenu(true);
      const order = [
        ...(failed ? [] : [controls.seek, captions.toggle, captions.language, controls.sizeSwitch]),
        controls.play,
        controls.skip,
      ].filter((control) => !control.disabled && !control.hidden);
      const at = order.findIndex((control) => control === document.activeElement);
      const step = event.shiftKey ? order.length - 1 : 1;
      order[(at + step) % order.length]?.focus();
    });
    spec.signal?.addEventListener('abort', abort, { once: true });
    controls.showSize(stage.size());
    showPosition();
    showRow();
    if (stage.size() === 'full') controls.skip.focus();
    attempt();
  });
}
