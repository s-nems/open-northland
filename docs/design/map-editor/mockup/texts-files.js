// "Pliki": the pictures and voice recordings the map carries, the size budget a room has to send,
// and the slot control other tabs use to pick or add a file. The file picker itself is faked.

import { icon, placeholder, plural } from './data.js';
import { openDialog, toast } from './feedback.js';
import { escapeHtml } from './rules-model.js';
import { change, nextId, project } from './state.js';
import { CAP_BYTES, FAKE_UPLOADS, FILE_KINDS, MAP_BUDGET_BYTES, MAX_FILES, fileUses, formatMib, usedBytes } from './texts-data.js';

const PERCENT = 100;
// From this share of the budget the bar turns to its warning look.
const BUDGET_WARN_SHARE = 0.85;
const KIND_GENITIVE = { picture: 'obrazu', voice: 'nagrania' };

// ---------- the slot: a select of the map's files of one kind, plus "Dodaj plik" ----------
export function fileSlot(kind, currentId, slot, emptyLabel) {
  const files = project.texts.files.filter((file) => file.kind === kind);
  const current = files.find((file) => file.id === currentId);
  return `<div class="tx-slot" data-kind="${kind}"><span class="tx-slot__thumb">${kind === 'picture' ? placeholder(current ? 'podgląd obrazu' : 'obraz') : icon('sound')}</span>
    <select class="ed-input" data-file-slot="${slot}" aria-label="${FILE_KINDS[kind]}"><option value="">${emptyLabel}</option>${files.map((file) => `<option value="${file.id}" ${file.id === currentId ? 'selected' : ''}>${escapeHtml(file.name)} · ${formatMib(file.bytes)} MiB</option>`).join('')}</select>
    ${kind === 'voice' && current ? `<button type="button" class="on-button" data-file-play="${current.id}" aria-label="Odtwórz nagranie" data-tip="Odtwórz">${icon('play')}</button>` : ''}
    <button type="button" class="on-button" data-file-add="${slot}" data-kind="${kind}">${icon('plus')}Dodaj plik</button></div>`;
}

// Handles "Dodaj plik" and "Odtwórz" of a slot; `assign(id, slot)` stores the new file's id.
export function handleFileSlot(event, env, assign) {
  const add = event.target.closest('[data-file-add]');
  if (event.target.closest('[data-file-play]')) return toast('Makieta: tu odtwarza się nagranie.'), true;
  if (add === null) return false;
  const file = upload(env, add.dataset.kind, (created) => assign(created.id, add.dataset.fileAdd));
  if (file === null) env.open({ tab: 'files' });
  return true;
}

// The faked picker: takes the next believable file. Returns the stored file or null when refused.
function upload(env, kind = null, alsoApply = () => {}) {
  const { ui } = env;
  const { texts } = project;
  const pool = FAKE_UPLOADS.filter((item) => (kind === null ? true : item.kind === kind && item.bytes <= CAP_BYTES[kind]));
  // Each entry point walks the list on its own, so a slot never changes what "Dodaj plik" finds next.
  const turn = kind ?? 'any';
  ui.uploads[turn] = (ui.uploads[turn] ?? 0) + 1;
  const picked = pool[(ui.uploads[turn] - 1) % pool.length];
  ui.uploadError = null;
  const refuse = (text) => {
    ui.uploadError = text;
    env.render();
    return null;
  };
  if (picked.bytes > CAP_BYTES[picked.kind]) return refuse(`„${picked.source}” ma ${formatMib(picked.bytes)} MiB, a limit ${KIND_GENITIVE[picked.kind]} to ${formatMib(CAP_BYTES[picked.kind])} MiB. Zmniejsz plik i dodaj go ponownie.`);
  if (usedBytes() + picked.bytes > MAP_BUDGET_BYTES) return refuse(`„${picked.source}” nie mieści się w ${formatMib(MAP_BUDGET_BYTES)} MiB plików jednej mapy. Usuń coś nieużywanego.`);
  const copies = texts.files.filter((file) => file.name.replace(/ \(\d+\)(?=\.)/, '') === picked.name).length;
  const name = copies === 0 ? picked.name : picked.name.replace('.', ` (${copies + 1}).`);
  const file = { id: nextId('file'), kind: picked.kind, name, bytes: picked.bytes, originalBytes: picked.originalBytes };
  change('nowy plik', () => {
    texts.files.push(file);
    alsoApply(file);
  }, 'texts');
  toast(picked.kind === 'voice' ? `Nagranie zmniejszono z ${formatMib(picked.originalBytes)} do ${formatMib(picked.bytes)} MiB (Ogg Opus).` : picked.source.endsWith('.png') ? `Dodano obraz „${name}”, ${formatMib(picked.bytes)} MiB.` : `Obraz „${picked.source}” zapisano jako PNG: ${formatMib(picked.bytes)} MiB.`);
  return file;
}

function removeFile(file) {
  const uses = fileUses(file);
  const remove = () => change('usunięcie pliku', () => {
    const { texts } = project;
    texts.files = texts.files.filter((other) => other.id !== file.id);
    if (texts.map.picture === file.id) texts.map.picture = null;
    for (const page of texts.pages) {
      if (page.picture === file.id) page.picture = null;
      for (const language of Object.keys(page.voice)) if (page.voice[language] === file.id) delete page.voice[language];
    }
  }, 'texts');
  if (uses.length === 0) return remove();
  openDialog({
    title: `Usunąć plik „${file.name}”?`,
    className: 'ed-dialog--narrow',
    body: `<p>Używa go: ${uses.map((use) => escapeHtml(use.label)).join(', ')}. Te miejsca zostaną puste.</p><p class="ed-note">Cofnij (Ctrl + Z) przywraca plik.</p>`,
    actions: [{ label: 'Anuluj' }, { label: 'Usuń plik', danger: true, primary: true, run: remove }],
  });
}

export function renderFiles(box, env) {
  const { ui } = env;
  const { texts } = project;
  const used = usedBytes();
  const share = Math.min(1, used / MAP_BUDGET_BYTES);
  const idle = texts.files.filter((file) => fileUses(file).length === 0);
  const row = (file) => {
    const uses = fileUses(file);
    const usesHtml = uses.map((use, index) => `<button type="button" class="ru-link" data-file-use="${file.id}:${index}">${escapeHtml(use.label)}</button>`).join(', ');
    const converted = file.kind === 'voice' && file.originalBytes ? `<small>przed zmniejszeniem ${formatMib(file.originalBytes)} MiB</small>` : '';
    return `<tr data-file="${file.id}" ${uses.length === 0 ? 'data-idle' : ''}><td><span class="tx-filename">${file.kind === 'picture' ? icon('file') : icon('sound')}<b>${escapeHtml(file.name)}</b></span></td><td>${FILE_KINDS[file.kind]}</td>
      <td class="tx-size">${formatMib(file.bytes)} MiB${converted}</td><td>${uses.length === 0 ? '<span class="ru-tag tx-idle">nieużywany</span> <small>a liczy się do limitu</small>' : usesHtml}</td>
      <td class="tx-act"><button type="button" class="on-button" data-files="${file.kind === 'voice' ? 'play' : 'preview'}">${file.kind === 'voice' ? 'Odtwórz' : 'Podgląd'}</button><button type="button" class="on-button" data-files="replace">Zastąp</button><button type="button" class="on-button ed-danger" data-files="remove">Usuń</button></td></tr>`;
  };
  box.innerHTML = `<div class="tx-scroll"><div class="tx-files">
      <div class="tx-budget" data-state="${share >= 1 ? 'full' : share >= BUDGET_WARN_SHARE ? 'near' : 'ok'}"><p><b>Zajęte ${formatMib(used)} z ${formatMib(MAP_BUDGET_BYTES)} MiB</b> na pliki jednej mapy. Tyle pokój wysyła graczowi, który nie ma mapy. Plików: ${texts.files.length} z ${MAX_FILES}.</p>
        <div class="tx-budget__bar" role="progressbar" aria-valuemin="0" aria-valuemax="${PERCENT}" aria-valuenow="${Math.round(share * PERCENT)}" aria-label="Zajęte miejsce na pliki"><i style="width:${share * PERCENT}%"></i></div></div>
      <div class="tx-drop"><div><b>Przeciągnij tu pliki albo</b> <button type="button" class="on-button on-button--primary" data-files="add">${icon('plus')}Dodaj plik</button></div>
        <ul><li>Obraz: najwyżej ${formatMib(CAP_BYTES.picture)} MiB. Edytor zapisuje go jako PNG.</li><li>Nagranie lektora: najwyżej ${formatMib(CAP_BYTES.voice)} MiB po zmniejszeniu. Edytor sam zamienia je na mały format Ogg Opus.</li><li>Minimapy nie dodajesz: edytor robi ją z terenu.</li></ul></div>
      ${ui.uploadError === null ? '' : `<p class="tx-error" role="alert">${icon('warning')}<span>${escapeHtml(ui.uploadError)}</span><button type="button" class="on-button" data-files="dismiss">Rozumiem</button></p>`}
      ${texts.files.length === 0 ? `<div class="ru-empty"><h3>Ta mapa nie ma jeszcze plików</h3><p>${project.kind === 'skirmish' ? 'Potyczce wystarczy obraz mapy, a i on nie jest konieczny.' : 'Obraz mapy, obrazy odpraw i nagrania lektora trafią tutaj. Możesz je też dodać prosto z zakładek Mapa i Odprawy.'}</p></div>` : `<table class="ed-table tx-filetable"><thead><tr><th>Plik</th><th>Rodzaj</th><th>Rozmiar</th><th>Gdzie używany</th><th></th></tr></thead><tbody>${texts.files.map(row).join('')}</tbody></table>
      ${idle.length === 0 ? '' : `<p class="ed-note tx-idleline">${idle.length} ${plural(idle.length, 'plik nie jest', 'pliki nie są', 'plików nie jest')} nigdzie ${plural(idle.length, 'używany', 'używane', 'używanych')}. <button type="button" class="ru-link" data-files="remove-idle">Usuń nieużywane</button></p>`}`}
    </div></div>`;
  box.onchange = null;
  box.oninput = null;
  box.onkeydown = null;
  box.onclick = (event) => {
    const action = event.target.closest('[data-files]')?.dataset.files;
    const use = event.target.closest('[data-file-use]')?.dataset.fileUse;
    const file = texts.files.find((candidate) => candidate.id === event.target.closest('[data-file]')?.dataset.file);
    if (use !== undefined) {
      const [id, index] = use.split(':');
      const target = fileUses(texts.files.find((candidate) => candidate.id === id))[Number(index)];
      return env.open({ tab: target.tab, page: target.page });
    }
    if (action === 'add') upload(env);
    if (action === 'dismiss') {
      ui.uploadError = null;
      env.render();
    }
    if (action === 'remove') removeFile(file);
    if (action === 'remove-idle') change('usunięcie nieużywanych plików', () => (texts.files = texts.files.filter((candidate) => !idle.includes(candidate))), 'texts');
    if (action === 'replace') toast(`Makieta: tu wybierasz plik, który zastąpi „${file.name}” we wszystkich miejscach.`);
    if (action === 'preview') toast('Makieta: tu otwiera się podgląd obrazu.');
    if (action === 'play') toast('Makieta: tu odtwarza się nagranie.');
  };
}
