// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFilmJobs } from '../../../../src/uploads/film/jobs.js';
import type { FilmOutcome } from '../../../../src/uploads/film/protocol.js';
import { MAX_SUBTITLES_UPLOAD_BYTES } from '../../../../src/uploads/subtitles.js';
import { stubRulesLayout } from '../../../support/rules-stage.js';
import {
  choose,
  click,
  fakeFilms,
  fakeUploads,
  film,
  openTextsStage,
  picture,
  recording,
  tabNamed,
} from '../../../support/texts-stage.js';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:file', revokeObjectURL: () => {} }));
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
    await settled();
    const job = document.querySelector('[data-film]');
    expect(job?.textContent).toContain('Czeka na konwersję…');
    films.progress('intro.mp4', 'encode', 0.42);
    expect(job?.textContent).toContain('Konwertuję… 42 %');
    expect(job?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
    slow.settle(film(5000));
    await settled();
    expect(document.querySelector('[data-film]')).toBeNull();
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
    await settled();
    // The view goes, as opening a sub-map takes it, and the film finishes before the next one shows.
    first.stage.dispose();
    document.body.replaceChildren();
    slow.settle(film(5000));
    await settled();
    await openTextsStage(undefined, fakeUploads().converter, undefined, undefined, jobs, first);
    click(tabNamed('Pliki'));
    await settled();
    expect(first.model.meta.assets).toHaveLength(before + 2);
    expect(rowOf('intro')).toBeDefined();
    expect(document.querySelector('[data-poster]')?.textContent).toContain('bez-kadru.mp4');
  });

  it('stops at „Anuluj”: the conversion hears it and nothing enters', async () => {
    const slow = later();
    const { model, films } = await openFiles({ 'intro.mp4': slow.answer });
    const before = model.meta.assets.length;
    drop(mp4('intro.mp4'));
    await settled();
    click(within(document.querySelector('[data-film]'), 'Anuluj'));
    expect(films.cancelled).toEqual(['intro.mp4']);
    expect(document.querySelector('[data-film]')).toBeNull();
    slow.settle(film(5000));
    await settled();
    expect(model.meta.assets).toHaveLength(before);
  });

  it('says in one sentence why a film was refused and what to do', async () => {
    const { toasts } = await openFiles({
      'telefon.mov': Promise.resolve({
        kind: 'refused',
        refusal: { kind: 'undecodable', track: 'picture', codec: 'hevc' },
      }),
    });
    drop(mp4('telefon.mov'));
    await settled();
    expect(errors()).toEqual([
      'Ten komputer nie odczyta obrazu filmu „telefon.mov” (hevc). Zapisz film jako MP4 z obrazem H.264.',
    ]);
    expect(toasts.at(-1)).toBe('Nie dodano pliku „telefon.mov”.');
  });

  it('refuses subtitles dropped on the list, pointing to the film’s row', async () => {
    await openFiles();
    drop(new File(['1\n00:00:01,000 --> 00:00:02,000\nHej\n'], 'intro.pl.srt'));
    await settled();
    expect(errors()).toEqual([
      'Plik „intro.pl.srt” to napisy. Dodaj je w wierszu ich filmu, przy języku, w którym są napisane.',
    ]);
  });

  it('asks for a picture to show before the film when no still could be taken', async () => {
    const { model, pictures } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000, 'noPoster')) });
    const before = model.meta.assets.length;
    drop(mp4('intro.mp4'));
    await settled();
    expect(model.meta.assets).toHaveLength(before);
    expect(document.querySelector('[data-poster]')?.textContent).toContain('nie umie wyjąć kadru');
    pictures.answers.set('kadr.png', Promise.resolve(picture(64, 36, { width: 64, height: 36 })));
    click(within(document.querySelector('[data-poster]'), 'Wybierz obraz'));
    choose(picker('poster'), new File([new Uint8Array(4)], 'kadr.png', { type: 'image/png' }));
    await settled();
    expect(document.querySelector('[data-poster]')).toBeNull();
    const added = model.meta.assets.find((asset) => asset.type === 'video/webm');
    expect(added?.type === 'video/webm' && model.meta.assets.some((asset) => asset.id === added.poster)).toBe(
      true,
    );
  });

  it('gives a film subtitles on its row, replaces and removes them, each one step', async () => {
    const { model, history } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000)) });
    drop(mp4('intro.mp4'));
    await settled();
    const line = () => document.querySelector('.editor-files__subtitles li');
    expect(line()?.textContent).toContain('brak');
    click(within(line(), 'Dodaj napisy'));
    choose(
      picker('subtitles'),
      new File([new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,500\nWitaj, wodzu!\n')], 'intro.srt'),
    );
    await settled();
    await settled();
    const held = () => {
      const added = model.meta.assets.find((asset) => asset.type === 'video/webm');
      return added?.type === 'video/webm' ? added.subtitles : undefined;
    };
    expect(held()?.pol).toBeDefined();
    expect(line()?.textContent).toContain('intro');
    expect(history.nextUndo?.name.key).toBe('texts.steps.filmSubtitles');
    click(within(line(), 'Usuń'));
    expect(held()?.pol).toBeUndefined();
    expect(model.meta.assets.some((asset) => asset.type === 'text/vtt')).toBe(false);
  });

  it('refuses subtitles past the upload cap from their size, without reading the file', async () => {
    const { model } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000)) });
    drop(mp4('intro.mp4'));
    await settled();
    const line = () => document.querySelector('.editor-files__subtitles li');
    click(within(line(), 'Dodaj napisy'));
    const huge = new File(['1'], 'huge.srt');
    Object.defineProperty(huge, 'size', { value: MAX_SUBTITLES_UPLOAD_BYTES + 1 });
    const read = vi.spyOn(huge, 'arrayBuffer');
    choose(picker('subtitles'), huge);
    await settled();
    expect(read).not.toHaveBeenCalled();
    expect(errors().join(' ')).toContain('huge.srt');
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
    await settled();
    expect(model.meta.assets.some((asset) => asset.type === 'video/webm')).toBe(true);
    expect(toasts.at(-1)).toContain('Strony, dla której był, już nie ma');
    refused.settle({ kind: 'refused', refusal: { kind: 'undecodable', track: 'picture', codec: 'hevc' } });
    await settled();
    expect(errors().join(' ')).toContain('telefon.mov');
  });

  it('clears the refusals of the batch before, and keeps those of its own when a film holds only sound', async () => {
    const { pictures } = await openFiles({
      'intro.mp4': Promise.resolve(film(5000)),
      'lektor.webm': Promise.resolve({ kind: 'refused', refusal: { kind: 'noPicture' } }),
    });
    pictures.answers.set(
      'zly.png',
      Promise.resolve({ kind: 'refused', refusal: { kind: 'unreadable', as: 'picture' } }),
    );
    pictures.answers.set('lektor.webm', Promise.resolve(recording(50)));
    const bad = new File([new Uint8Array(4)], 'zly.png', { type: 'image/png' });
    drop(bad, new File([new Uint8Array(4)], 'lektor.webm', { type: 'audio/webm' }));
    await settled();
    await settled();
    expect(errors().join(' ')).toContain('zly.png');
    expect(rowOf('lektor')).toBeDefined();
    drop(mp4('intro.mp4'));
    await settled();
    expect(errors()).toEqual([]);
  });

  it('shows how far a replacement converts, and counts it among the files that convert', async () => {
    const slow = later();
    const { films } = await openFiles({
      'intro.mp4': Promise.resolve(film(5000)),
      'lepszy.mp4': slow.answer,
    });
    drop(mp4('intro.mp4'));
    await settled();
    click(within(rowOf('intro'), 'Zastąp'));
    choose(
      document.querySelector('.editor-files__lead input:not([multiple]):not([data-pick])'),
      mp4('lepszy.mp4'),
    );
    films.progress('lepszy.mp4', 'encode', 0.42);
    expect(rowOf('intro')?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
    expect(document.querySelector('.editor-files__converting')?.textContent).toBe('Konwertuję 1 plik…');
  });

  it('keeps the keyboard on a control when the one it was on goes', async () => {
    await openFiles({ 'intro.mp4': Promise.resolve(film(5000)), 'drugi.mp4': later().answer });
    drop(mp4('intro.mp4'), mp4('drugi.mp4'));
    await settled();
    const cancel = within(document.querySelector('[data-film]'), 'Anuluj');
    cancel.focus();
    click(cancel);
    expect(document.activeElement?.textContent).toBe('Dodaj plik');
    const line = () => document.querySelector('.editor-files__subtitles li');
    const add = within(line(), 'Dodaj napisy');
    add.focus();
    click(add);
    choose(
      picker('subtitles'),
      new File([new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,500\nWitaj!\n')], 'intro.srt'),
    );
    await settled();
    await settled();
    expect(document.activeElement).toBe(within(line(), 'Zastąp'));
    within(line(), 'Usuń').focus();
    click(within(line(), 'Usuń'));
    expect(document.activeElement).toBe(within(line(), 'Dodaj napisy'));
  });

  it('plays a film from its row', async () => {
    const { watched, model } = await openFiles({ 'intro.mp4': Promise.resolve(film(5000)) });
    drop(mp4('intro.mp4'));
    await settled();
    click(within(rowOf('intro'), 'Obejrzyj'));
    const added = model.meta.assets.find((asset) => asset.type === 'video/webm');
    expect(watched).toEqual([{ id: added?.id, title: 'intro' }]);
  });
});
