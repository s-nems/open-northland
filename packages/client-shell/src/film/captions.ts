import { LANGUAGE_INFO, type MapTextLanguage } from '@open-northland/data';
import { activeCue, type FilmSubtitles, parseSubtitles, type SubtitleCue } from './subtitles.js';

export interface CaptionLabels {
  readonly subtitles: string;
  readonly subtitlesOff: string;
}

/** The film's subtitles: the line over the picture, the CC toggle, and the language button with its menu. */
export interface FilmCaptions {
  /** The line over the picture. */
  readonly box: HTMLElement;
  /** The toggle, the language button and its menu, for the seek row. */
  readonly controls: readonly HTMLElement[];
  readonly toggle: HTMLButtonElement;
  readonly language: HTMLButtonElement;
  /** Shows the line of the selected track at `time`. */
  show(time: number): void;
  /** Flips the subtitles on or off; false while no track has loaded. */
  flip(): boolean;
  menuOpen(): boolean;
  closeMenu(restoreFocus?: boolean): void;
  /** Whether `target` is the language button or a part of its menu. */
  ownsMenu(target: Node): boolean;
}

function languageName(tag: string): string {
  return new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag;
}

/**
 * Loads `subtitles`' tracks as they come, never waiting for a slow one or undoing the viewer's language
 * choice when it arrives; a track that fails to load is not offered. `position` reads the film's time,
 * and `pointerDone` hands focus back to the film after a pointer press on a caption control.
 */
export function createFilmCaptions(
  subtitles: FilmSubtitles | undefined,
  labels: CaptionLabels,
  position: () => number,
  pointerDone: () => void,
  signal: AbortSignal,
): FilmCaptions {
  const tracks: { readonly language: MapTextLanguage; readonly cues: readonly SubtitleCue[] }[] = [];
  let selected = 0;
  let languageChosen = false;
  let hidden = !(subtitles?.visible ?? false);
  const box = document.createElement('div');
  box.className = 'on-film__subtitles';
  box.hidden = true;
  const line = document.createElement('div');
  line.className = 'on-film__subtitle';
  box.append(line);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'on-film__captions';
  toggle.textContent = 'CC';
  toggle.setAttribute('aria-label', labels.subtitles);
  toggle.setAttribute('aria-keyshortcuts', 'C');
  toggle.hidden = true;
  const language = document.createElement('button');
  language.type = 'button';
  language.className = 'on-film__captions on-film__language';
  language.hidden = true;
  language.setAttribute('aria-haspopup', 'menu');
  language.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div');
  menu.className = 'on-film__languages';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', labels.subtitles);
  menu.hidden = true;
  // Only one film plays at a time, so the id is unique on the page.
  menu.id = 'on-film-languages';
  language.setAttribute('aria-controls', menu.id);

  const closeMenu = (restoreFocus = false): void => {
    menu.hidden = true;
    language.setAttribute('aria-expanded', 'false');
    if (restoreFocus) language.focus();
  };
  const show = (time: number): void => {
    const track = tracks[selected];
    if (hidden || track === undefined) return;
    line.lang = LANGUAGE_INFO[track.language].tag;
    line.textContent = activeCue(track.cues, time)?.text ?? '';
  };
  const showLanguage = (): void => {
    const track = tracks[selected];
    if (track === undefined) return;
    const tag = LANGUAGE_INFO[track.language].tag;
    language.textContent = tag.split('-')[0]?.toUpperCase() ?? tag;
    language.title = `${labels.subtitles}: ${languageName(tag)}`;
    language.setAttribute('aria-label', language.title);
    for (const option of menu.querySelectorAll('button')) {
      option.setAttribute('aria-checked', String(option.dataset.language === track.language));
    }
  };
  const setVisible = (visible: boolean): void => {
    hidden = !visible;
    box.hidden = !visible || tracks.length === 0;
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.title = `${visible ? labels.subtitlesOff : labels.subtitles} (C)`;
    if (visible) show(position());
  };
  const requested = subtitles?.tracks ?? [];
  const rank = (code: MapTextLanguage): number => requested.findIndex((entry) => entry.language === code);
  const offer = (code: MapTextLanguage, cues: readonly SubtitleCue[]): void => {
    const chosen = tracks[selected]?.language;
    tracks.push({ language: code, cues });
    tracks.sort((a, b) => rank(a.language) - rank(b.language));
    selected = languageChosen
      ? Math.max(
          0,
          tracks.findIndex((entry) => entry.language === chosen),
        )
      : 0;
    toggle.hidden = false;
    language.hidden = tracks.length < 2;
    const option = document.createElement('button');
    option.type = 'button';
    option.setAttribute('role', 'menuitemradio');
    option.dataset.language = code;
    const tag = LANGUAGE_INFO[code].tag;
    option.lang = tag;
    option.textContent = languageName(tag);
    option.addEventListener('click', (event) => {
      languageChosen = true;
      selected = tracks.findIndex((entry) => entry.language === code);
      showLanguage();
      setVisible(true);
      closeMenu(event.detail === 0);
      if (event.detail > 0) pointerDone();
    });
    const next = tracks[tracks.findIndex((entry) => entry.language === code) + 1];
    menu.insertBefore(
      option,
      next === undefined ? null : menu.querySelector(`[data-language="${next.language}"]`),
    );
    showLanguage();
    setVisible(!hidden);
  };
  for (const track of requested) {
    void track
      .text(signal)
      .then((text) => {
        const cues = parseSubtitles(text);
        if (cues.length > 0 && !signal.aborted) offer(track.language, cues);
      })
      // A failed track is not offered; the film and the other subtitles remain.
      .catch(() => undefined);
  }

  toggle.addEventListener('click', (event) => {
    setVisible(hidden);
    // Pointer activation must not pin the bar if the viewer later uses the C shortcut.
    if (event.detail > 0) pointerDone();
  });
  language.addEventListener('click', () => {
    if (!menu.hidden) {
      closeMenu(true);
      return;
    }
    menu.hidden = false;
    language.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  });
  menu.addEventListener('keydown', (event) => {
    const options = [...menu.querySelectorAll('button')];
    const at = options.findIndex((option) => option === document.activeElement);
    const moves: Readonly<Record<string, number>> = {
      ArrowDown: (at + 1) % options.length,
      ArrowUp: (at + options.length - 1) % options.length,
      Home: 0,
      End: options.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    options[next]?.focus();
  });

  return {
    box,
    controls: [toggle, language, menu],
    toggle,
    language,
    show,
    flip() {
      if (toggle.hidden) return false;
      setVisible(hidden);
      return true;
    },
    menuOpen: () => !menu.hidden,
    closeMenu,
    ownsMenu: (target) => menu.contains(target) || language.contains(target),
  };
}
