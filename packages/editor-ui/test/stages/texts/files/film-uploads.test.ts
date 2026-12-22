// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFilmJobs } from '../../../../src/uploads/film/jobs.js';
import type { FilmOutcome } from '../../../../src/uploads/film/protocol.js';
import { MAX_SUBTITLES_UPLOAD_BYTES } from '../../../../src/uploads/subtitles.js';
import { stubObjectUrls } from '../../../support/game-sounds.js';
import { stubRulesLayout } from '../../../support/rules-stage.js';
import {
  choose,
  click,
  fakeFilms,
  fakeUploads,
  film,
  openTextsStage,
  picture,
  tabNamed,
} from '../../../support/texts-stage.js';

/** A film's answer the test settles when it likes. */
function later() {
  let settle = (_: FilmOutcome) => {};
  const answer = new Promise<FilmOutcome>((resolve) => {
    settle = resolve;
  });
  return { answer, settle };
}

function drop(...files: File[]): void {
  const area = document.querySelector('.editor-files');
  if (area === null) throw new Error('no files tab');
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
  area.dispatchEvent(event);
}

const mp4 = (name: string) => new File([new Uint8Array(64)], name, { type: 'video/mp4' });
const rows = () => [...document.querySelectorAll<HTMLElement>('.editor-files__row')];
const rowOf = (name: string) => rows().find((each) => each.textContent?.includes(name));
const errors = () =>
  [...document.querySelectorAll('.editor-files__errorlist li')].map((item) => item.textContent);
const picker = (pick: 'poster' | 'subtitles') =>
  document.querySelector<HTMLInputElement>(`input[data-pick="${pick}"]`);
/** The button `label` inside `host`, by its text or, an icon, by its name. */
function within(host: Element | null | undefined, label: string): HTMLButtonElement {
  const found = [...(host?.querySelectorAll('button') ?? [])].find(
    (each) => each.textContent?.trim() === label || each.getAttribute('aria-label') === label,
  );
  if (found === undefined) throw new Error(`no „${label}”`);
  return found;
}

async function openFiles(answers: Record<string, Promise<FilmOutcome>> = {}) {
  const films = fakeFilms();
  for (const [name, answer] of Object.entries(answers)) films.answers.set(name, answer);
  const pictures = fakeUploads();
  const opened = await openTextsStage(undefined, pictures.converter, undefined, undefined, films.converter);
  click(tabNamed('Pliki'));
  return { ...opened, films, pictures };
}

beforeEach(() => {
  stubRulesLayout();
  stubObjectUrls();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a film in „Pliki”', () => {
  it('converts with its step and „Anuluj”, then enters with its poster in one step under one row', async () => {
    const slow = later();
    const { model, history, toasts, films } = await openFiles({ 'intro.mp4': slow.answer });
    const before = model.meta.assets.length;
    drop(mp4('intro.mp4'));
    const job = document.querySelector('[data-film]');
    expect(job?.textContent).toContain('Czeka na konwersję…');
    films.progress('intro.mp4', 'encode', 0.42);
    expect(job?.textContent).toContain('Konwertuję… 42 %');
    expect(job?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
    slow.settle(film(5000));
    await vi.waitFor(() => expect(document.querySelector('[data-film]')).toBeNull());
    expect(model.meta.assets).toHaveLength(before + 2);
    // The poster stands on its film's row, not on one of its own.
    expect(rows()).toHaveLength(before + 1);
    expect(rowOf('intro')?.textContent).toContain('0 min 12 s');
    expect(toasts.at(-1)).toContain('Film „intro.mp4” zapisano jako WebM: 854 × 480 px');
    history.undo();
    expect(model.meta.assets).toHaveLength(before);
  });

  it('enters a film that finished between two views once the next is built, and keeps one that waits for its poster', async () => {
    const films = fakeFilms();
    const slow = later();
    films.answers.set('intro.mp4', slow.answer);
    films.answers.set('bez-kadru.mp4', Promise.resolve(film(3000, 'noPoster')));
    const jobs = createFilmJobs(films.converter);
    const first = await openTextsStage(undefined, fakeUploads().converter, undefined, undefined, jobs);
    click(tabNamed('Pliki'));
    const before = first.model.meta.assets.length;
    drop(mp4('intro.mp4'), mp4('bez-kadru.mp4'));
    await vi.waitFor(() => expect(jobs.waiting).toHaveLength(1));
    // The view goes, as opening a sub-map takes it, and the film finishes before the next one shows.
    first.stage.dispose();
    document.body.replaceChildren();
    slow.settle(film(5000));
    await vi.waitFor(() => expect(jobs.converting).toHaveLength(0));
    await openTextsStage(undefined, fakeUploads().converter, undefined, undefined, jobs, first);
    click(tabNamed('Pliki'));
    await vi.waitFor(() => expect(first.model.meta.assets).toHaveLength(before + 2));
    expect(rowOf('intro')).toBeDefined();
    expect(document.querySelector('[data-poster]')?.textContent).toContain('bez-kadru.mp4');
  });

  it('stops at „Anuluj”: the conversion hears it and nothing enters', async () => {
    const slow = later();
    const { model, films } = await openFiles({
      'intro.mp4': slow.answer,
      'finał.mp4': slow.answer.then(() => film(6000)),
    });
    const before = model.meta.assets.length;
    drop(mp4('intro.mp4'));
    click(within(document.querySelector('[data-film]'), 'Anuluj'));
    expect(films.cancelled).toEqual(['intro.mp4']);
    expect(document.querySelector('[data-film]')).toBeNull();
    // A film that converts after it enters alone.
    drop(mp4('finał.mp4'));
    slow.settle(film(5000));
    await vi.waitFor(() => expect(model.meta.assets.length).toBeGreaterThan(before));
    expect(rowOf('finał')).toBeDefined();
    expect(model.meta.assets).toHaveLength(before + 2);
  });

  it('asks for a picture to show before the film when no still could be taken', async () => {
    const { model, pictures } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000, 'noPoster')) });
    const before = model.meta.assets.length;
    drop(mp4('intro.mp4'));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-poster]')?.textContent).toContain('nie umie wyjąć kadru'),
    );
    expect(model.meta.assets).toHaveLength(before);
    pictures.answers.set('kadr.png', Promise.resolve(picture(64, 36, { width: 64, height: 36 })));
    click(within(document.querySelector('[data-poster]'), 'Wybierz obraz'));
    choose(picker('poster'), new File([new Uint8Array(4)], 'kadr.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(document.querySelector('[data-poster]')).toBeNull());
    const added = model.meta.assets.find((asset) => asset.type === 'video/webm');
    expect(added?.type === 'video/webm' && model.meta.assets.some((asset) => asset.id === added.poster)).toBe(
      true,
    );
  });

  it('gives a film subtitles on its row and removes them, each one step, with an undo in the toast', async () => {
    const { model, history, pressToast } = await openFiles({
      'intro.mp4': Promise.resolve(film(5000)),
    });
    drop(mp4('intro.mp4'));
    const line = () => document.querySelector('.editor-files__subtitles li');
    await vi.waitFor(() => expect(line()?.textContent).toContain('brak'));
    click(within(line(), 'Dodaj napisy'));
    choose(
      picker('subtitles'),
      new File([new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,500\nWitaj, wodzu!\n')], 'intro.srt'),
    );
    const held = () => {
      const added = model.meta.assets.find((asset) => asset.type === 'video/webm');
      return added?.type === 'video/webm' ? added.subtitles : undefined;
    };
    await vi.waitFor(() => expect(held()?.pol).toBeDefined());
    expect(line()?.textContent).toContain('intro');
    expect(history.nextUndo?.name.key).toBe('texts.steps.filmSubtitles');
    click(within(line(), 'Usuń'));
    expect(held()?.pol).toBeUndefined();
    expect(model.meta.assets.some((asset) => asset.type === 'text/vtt')).toBe(false);
    pressToast();
    expect(held()?.pol).toBeDefined();
  });

  it('refuses subtitles past the upload cap from their size, without reading the file', async () => {
    const { model } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000)) });
    drop(mp4('intro.mp4'));
    const line = () => document.querySelector('.editor-files__subtitles li');
    await vi.waitFor(() => expect(line()).not.toBeNull());
    click(within(line(), 'Dodaj napisy'));
    const huge = new File(['1'], 'huge.srt');
    Object.defineProperty(huge, 'size', { value: MAX_SUBTITLES_UPLOAD_BYTES + 1 });
    const read = vi.spyOn(huge, 'arrayBuffer');
    choose(picker('subtitles'), huge);
    expect(errors().join(' ')).toContain('huge.srt');
    expect(read).not.toHaveBeenCalled();
    expect(model.meta.assets.some((asset) => asset.type === 'text/vtt')).toBe(false);
  });

  it('keeps a film whose sub-map went while it converted among the map’s files, and says so', async () => {
    const films = fakeFilms();
    const slow = later();
    const refused = later();
    films.answers.set('intro.mp4', slow.answer);
    films.answers.set('telefon.mov', refused.answer);
    const jobs = createFilmJobs(films.converter);
    const { model, toasts } = await openTextsStage(
      undefined,
      fakeUploads().converter,
      undefined,
      undefined,
      jobs,
    );
    click(tabNamed('Pliki'));
    const place = {
      kind: 'page',
      subMap: 's99',
      page: 'pg99',
      lead: 'pol',
      at: 0,
      adds: true,
      language: null,
      film: true,
    } as const;
    for (const file of [mp4('intro.mp4'), mp4('telefon.mov')])
      jobs.start(file, {
        kind: 'add',
        place,
        aim: { page: { id: 'pg99', label: 'x', layout: [] }, held: null },
      });
    slow.settle(film(5000));
    await vi.waitFor(() => expect(model.meta.assets.some((asset) => asset.type === 'video/webm')).toBe(true));
    expect(toasts.at(-1)).toContain('Strony, dla której był, już nie ma');
    refused.settle({ kind: 'refused', refusal: { kind: 'undecodable', track: 'picture', codec: 'hevc' } });
    await vi.waitFor(() => expect(errors().join(' ')).toContain('telefon.mov'));
  });
});
