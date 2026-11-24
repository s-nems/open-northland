// Tooltips, toasts, popovers and dialogs shared by every stage.

import { icon } from './data.js';

const TIP_DELAY_MS = 450;
const TIP_GAP_PX = 8;
const TOAST_MS = 4200;
const TOAST_WITH_ACTION_MS = 7000;
const EDGE_PX = 8;
const FOCUSABLE = 'button:not([disabled]), input, select, textarea, [tabindex="0"]';

const app = document.querySelector('#app');
const overlays = document.querySelector('#overlays');
const toasts = document.querySelector('#toasts');
const openLayers = [];

// ---------- tooltips: delayed, so sweeping the mouse over a toolbar does not flash them ----------
const tip = document.createElement('div');
tip.className = 'ed-tip';
tip.hidden = true;
app.append(tip);
let tipTimer = 0;

function showTip(target) {
  const key = target.dataset.key;
  tip.innerHTML = `<span></span>${key ? `<kbd class="on-key">${key}</kbd>` : ''}`;
  tip.firstChild.textContent = target.dataset.tip;
  tip.hidden = false;
  place(tip, target, TIP_GAP_PX);
}

document.addEventListener('pointerover', (event) => {
  const target = event.target.closest?.('[data-tip]');
  clearTimeout(tipTimer);
  tip.hidden = true;
  if (target) tipTimer = setTimeout(() => showTip(target), TIP_DELAY_MS);
});
document.addEventListener('pointerdown', () => {
  clearTimeout(tipTimer);
  tip.hidden = true;
});
document.addEventListener('focusin', (event) => {
  const target = event.target.closest?.('[data-tip]');
  if (target?.matches(':focus-visible')) showTip(target);
});
document.addEventListener('focusout', () => (tip.hidden = true));

// Puts `box` under `anchor` (or above when there is no room), inside the application frame.
export function place(box, anchor, gap = 4) {
  const frame = app.getBoundingClientRect();
  const scale = frame.width / app.offsetWidth;
  const at = anchor.getBoundingClientRect();
  const width = box.offsetWidth;
  const height = box.offsetHeight;
  let left = (at.left - frame.left) / scale;
  let top = (at.bottom - frame.top) / scale + gap;
  if (top + height > app.offsetHeight - EDGE_PX) top = (at.top - frame.top) / scale - height - gap;
  left = Math.max(EDGE_PX, Math.min(left, app.offsetWidth - width - EDGE_PX));
  box.style.left = `${left}px`;
  box.style.top = `${Math.max(EDGE_PX, top)}px`;
}

// ---------- toasts: one at a time, so a note never covers the control it talks about ----------
// A toast is a passing note. A way back to another stage is never a toast: it goes to the trail.
let toastTimer = 0;
export function toast(text, action = null) {
  clearTimeout(toastTimer);
  const item = document.createElement('div');
  item.className = 'ed-toast';
  item.innerHTML = '<span></span>';
  item.firstChild.textContent = text;
  if (action !== null) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'on-button';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      action.run();
      item.remove();
    });
    item.append(button);
  }
  toasts.replaceChildren(item);
  toastTimer = setTimeout(() => item.remove(), action === null ? TOAST_MS : TOAST_WITH_ACTION_MS);
}

// ---------- trail: one fixed place in the status bar for "where I came from" ----------
// `actions`: [{ label, run, key }]. A new trail replaces the old one; "x" or a `back` action clears it.
const trailBox = document.querySelector('#trail');
export const trail = {
  show({ text, actions = [], onClose = null }) {
    trailBox.innerHTML = `<span class="ed-trail__text"></span>${actions.map((action, index) => `<button type="button" class="ed-trail__action" data-trail="${index}" ${action.key ? `data-tip="${action.tip ?? action.label}" data-key="${action.key}"` : ''}>${action.label}</button>`).join('')}<button type="button" class="ed-trail__close" data-trail="close" aria-label="Zamknij ślad" data-tip="Zamknij">${icon('close')}</button>`;
    trailBox.firstChild.textContent = text;
    trailBox.hidden = false;
    trailBox.onclick = (event) => {
      const id = event.target.closest('[data-trail]')?.dataset.trail;
      if (id === undefined) return;
      if (id === 'close') {
        trail.clear();
        onClose?.();
      } else actions[Number(id)].run();
    };
    fitMouseLine();
  },
  clear() {
    trailBox.hidden = true;
    trailBox.innerHTML = '';
    fitMouseLine();
  },
  isOpen: () => !trailBox.hidden,
};

// ---------- banner: the map says what the next click will do, with a way out ----------
const banner = document.querySelector('#arm-banner');
export function showBanner(text, onCancel) {
  banner.innerHTML = `${icon('target')}<span></span><button type="button" class="on-button">Anuluj</button>`;
  banner.children[1].textContent = text;
  banner.lastChild.onclick = onCancel;
  banner.hidden = false;
  app.dataset.armed = 'true';
}
export function hideBanner() {
  banner.hidden = true;
  delete app.dataset.armed;
}

// ---------- popovers: small panels anchored to a control; Esc or a click outside closes ----------
export function openPopover(anchor, html, { className = '', onClose = () => {} } = {}) {
  closePopovers();
  const box = document.createElement('div');
  box.className = `ed-popover on-panel ${className}`;
  box.innerHTML = html;
  overlays.append(box);
  place(box, anchor);
  const layer = { box, anchor, close };
  openLayers.push(layer);
  anchor.setAttribute('aria-expanded', 'true');
  box.querySelector('input, button')?.focus();
  return layer;

  function close() {
    if (!box.isConnected) return;
    box.remove();
    openLayers.splice(openLayers.indexOf(layer), 1);
    anchor.setAttribute('aria-expanded', 'false');
    if (anchor.isConnected) anchor.focus();
    onClose();
  }
}

export function closePopovers() {
  for (const layer of openLayers.filter((candidate) => candidate.box.classList.contains('ed-popover'))) layer.close();
}

document.addEventListener('pointerdown', (event) => {
  for (const layer of [...openLayers]) {
    const keep = layer.box.contains(event.target) || layer.anchor?.contains(event.target);
    if (layer.box.classList.contains('ed-popover') && !keep) layer.close();
  }
});

// ---------- dialogs: take the focus, keep it inside, Enter confirms, Esc cancels ----------
// `actions`: [{ label, primary, danger, run }]. `run` may return false to keep the dialog open.
export function openDialog({ title, subtitle = '', body, actions, wide = false, className = '' }) {
  const opener = document.activeElement;
  const scrim = document.createElement('div');
  scrim.className = 'ed-scrim';
  scrim.innerHTML = `<div class="ed-dialog on-panel ${wide ? 'ed-dialog--wide' : ''} ${className}" role="dialog" aria-modal="true" aria-label="${title}">
    <header class="ed-panel__head"><h2 class="on-window__title on-window__title--compact">${title}</h2>${subtitle ? `<p class="on-window__subtitle">${subtitle}</p>` : ''}
    <button type="button" class="on-medallion ed-dialog__close" aria-label="Zamknij">${icon('close')}</button></header>
    <div class="ed-dialog__body">${body}</div><footer class="ed-dialog__foot"></footer></div>`;
  const box = scrim.firstElementChild;
  const foot = box.querySelector('.ed-dialog__foot');
  const layer = { box, close };
  for (const action of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `on-button ${action.primary ? 'on-button--primary' : ''} ${action.danger ? 'ed-danger' : ''}`;
    button.textContent = action.label;
    if (action.primary) button.dataset.primary = 'true';
    button.addEventListener('click', () => {
      if (action.run?.(box) !== false) close();
    });
    foot.append(button);
  }
  box.querySelector('.ed-dialog__close').addEventListener('click', close);
  scrim.addEventListener('pointerdown', (event) => {
    if (event.target === scrim) close();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.target.matches('textarea, button')) foot.querySelector('[data-primary]')?.click();
    if (event.key !== 'Tab') return;
    const stops = [...box.querySelectorAll(FOCUSABLE)].filter((element) => element.offsetParent !== null);
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement === edge) {
      event.preventDefault();
      (event.shiftKey ? stops.at(-1) : stops[0]).focus();
    }
  });
  overlays.append(scrim);
  openLayers.push(layer);
  (box.querySelector('[data-autofocus]') ?? box.querySelector('.ed-dialog__body input, .ed-dialog__body button') ?? foot.querySelector('button'))?.focus();
  return layer;

  function close() {
    if (!scrim.isConnected) return;
    scrim.remove();
    openLayers.splice(openLayers.indexOf(layer), 1);
    opener?.focus?.();
  }
}

// Closes the topmost popover or dialog. Returns false when nothing was open.
export function closeTopLayer() {
  const layer = openLayers.at(-1);
  layer?.close();
  return layer !== undefined;
}

export const isLayerOpen = () => openLayers.length > 0;

// ---------- status bar line: what the mouse and held keys do right now ----------
const BASE_MOUSE = [
  ['Prawy / Esc', 'anuluje'],
  ['Spacja + przeciągnij', 'przesuwa widok'],
  ['Kółko', 'powiększa'],
];
const mouseLine = document.querySelector('#mouse-line');

export function setMouseLine(left, extra = []) {
  const parts = [['Lewy', left], ...extra, ...BASE_MOUSE];
  mouseLine.innerHTML = parts.map(([key, does]) => `<span><kbd class="on-key">${key}</kbd>${does}</span>`).join('');
  fitMouseLine();
}

// Whole hints leave from the right as the bar gets narrower; a word is never cut.
function fitMouseLine() {
  const hints = [...mouseLine.children];
  for (const hint of hints) hint.hidden = false;
  for (let index = hints.length - 1; index > 0 && mouseLine.scrollWidth > mouseLine.clientWidth; index--) hints[index].hidden = true;
}
new ResizeObserver(fitMouseLine).observe(mouseLine);
