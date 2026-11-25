// The view bar over the map: layers, their legend, the minimap sizes and the zoom buttons.

import { HEX_FROM_ZOOM, MARKS_FROM_ZOOM } from './map-layers.js';
import { NUMBER_FROM_ZOOM } from './map-owners.js';

const percent = (zoom) => `${Math.round(zoom * 100)}%`;

const MINIMAP_SIZES = [
  ['s', 'mała'],
  ['m', 'średnia'],
  ['l', 'duża'],
];

export function setupViewbar(view) {
  const $ = (selector) => document.querySelector(selector);

  function toggleLayer(layer, on = !view.layers[layer]) {
    view.layers[layer] = on;
    $(`[data-layer="${layer}"]`).setAttribute('aria-pressed', String(on));
    renderLegend();
    view.invalidate();
  }

  // The two tints exclude each other: stacked they were unreadable.
  function setTint(tint) {
    view.layers.tint = tint;
    for (const button of document.querySelectorAll('[data-tint]')) button.setAttribute('aria-pressed', String(button.dataset.tint === tint));
    renderLegend();
    view.invalidate();
  }

  function renderLegend() {
    const rows = [];
    if (view.layers.grid) rows.push(`<li><i data-sign="grid"></i>Siatka hexów: jedno oczko to jeden hex z odczytu „Pozycja”. Widać ją od powiększenia ${percent(HEX_FROM_ZOOM)}.</li>`);
    if (view.layers.tint === 'walk') rows.push('<li><i data-sign="build"></i>zielony: chodzenie i budowa</li>', '<li><i data-sign="slash"></i>żółty z kreską: tylko chodzenie</li>', '<li><i data-sign="cross"></i>czerwony z krzyżykiem: nie do przejścia</li>', `<li><i data-sign="water"></i>woda bez koloru: tylko statki. Znaki widać od powiększenia ${percent(MARKS_FROM_ZOOM)}.</li>`);
    if (view.layers.occupied) rows.push('<li><i data-sign="blocks"></i>ciągła linia: obiekt blokuje przejście</li>', `<li><i data-sign="holds"></i>przerywana linia: tylko zajmuje hex (jednostka albo miejsce przy budynku). Od powiększenia ${percent(HEX_FROM_ZOOM)}.</li>`);
    if (view.layers.owners) rows.push(`<li><i data-sign="owner">1</i>chorągiewka: właściciel, w środku numer gracza (od powiększenia ${percent(NUMBER_FROM_ZOOM)})</li>`, '<li><i data-sign="nobody"></i>bez chorągiewki: dzikie albo niczyje</li>');
    if (view.layers.tint === 'starts') rows.push('<li><i data-sign="ring"></i>przerywana linia: okolica startu, w środku numer gracza</li>');
    if (view.layers.flat) rows.push('<li><i data-sign="dot"></i>kropka: pole poprawione ręcznie</li>');
    if (view.layers.heights) rows.push('<li><i data-sign="light"></i>Im jaśniej, tym wyżej. Liczby widać od powiększenia 150%.</li>');
    if (view.layers.amounts) rows.push('<li><i data-sign="amount"></i>liczba przy złożu: ile surowca w nim jest</li>');
    $('#legend').innerHTML = rows.join('');
    $('#legend').hidden = rows.length === 0;
  }

  function cycleMinimap(button) {
    const box = $('#minimap-box');
    const next = MINIMAP_SIZES[(MINIMAP_SIZES.findIndex(([id]) => id === box.dataset.size) + 1) % MINIMAP_SIZES.length];
    box.dataset.size = next[0];
    button.dataset.tip = `Rozmiar minimapy: ${next[1]}. Zmień rozmiar`;
    view.invalidate();
  }

  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-layer], [data-tint], [data-zoom], [data-action^="minimap"]');
    if (target === null) return;
    const { action, layer, tint, zoom } = target.dataset;
    if (layer !== undefined) toggleLayer(layer);
    if (tint !== undefined) setTint(view.layers.tint === tint ? null : tint);
    if (zoom !== undefined) view.zoomStep(Number(zoom));
    if (action === 'minimap-size') cycleMinimap(target);
    if (action === 'minimap-hide') {
      $('#minimap-box').hidden = !$('#minimap-box').hidden;
      $('.ed-minimap-open').hidden = !$('#minimap-box').hidden;
    }
  });

  return { toggleLayer, setTint };
}
