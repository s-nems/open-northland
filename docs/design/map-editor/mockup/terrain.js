// Terrain stage: tool tiles, the options each tool shows, the ground palette and tool shortcuts.

import { GROUNDS, TOOL_GROUPS, TOOLS, icon } from './data.js';

const DEFAULT_TOOL = 'ground';
const MANUAL_TOOL = 'manual';
const MANUAL_VARIANT_COUNT = 12;
const VARIANT_ANGLE_STEP = 30;
const BRUSH_SHRINK_KEY = '[';
const BRUSH_GROW_KEY = ']';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

export function setupTerrain({ view, toast }) {
  let current = DEFAULT_TOOL;
  let active = true;
  const advancedSwitch = $('#advanced-switch');
  const sizeInput = $('#brush-size');

  // Switches flip in wireOptions, so it runs before any listener that reads a switch.
  wireOptions();
  buildTools();
  buildPalette();
  buildVariants();
  wireRegion();
  selectTool(DEFAULT_TOOL);

  return {
    setActive(on) {
      active = on;
      view.tool.id = on ? current : 'none';
      view.clearTransient();
    },
    onSelection(size) {
      $('#region-state').textContent =
        size === null ? 'Przeciągnij na mapie, aby zaznaczyć prostokąt.' : `Zaznaczono ${size.cols} x ${size.rows} pól.`;
      for (const name of ['copy', 'move']) regionButton(name).disabled = size === null;
    },
    onPick(picked) {
      if (picked.level !== undefined) {
        $('#flatten-level').value = picked.level;
        view.tool.level = picked.level;
      } else {
        $('#manual-state').textContent = 'Pole wybrane. Wskaż przejście albo ustaw odcień.';
      }
    },
    handleKey(event) {
      if (!active) return false;
      const key = event.key.toUpperCase();
      if (event.ctrlKey || event.metaKey) {
        if (current !== 'region') return false;
        if (key === 'C') return clickRegion('copy');
        if (key === 'V') return clickRegion('paste');
        return false;
      }
      if (key === BRUSH_SHRINK_KEY || key === BRUSH_GROW_KEY) {
        sizeInput.value = Number(sizeInput.value) + (key === BRUSH_GROW_KEY ? 1 : -1);
        sizeInput.dispatchEvent(new Event('input'));
        return true;
      }
      if (current === 'region' && key === 'M') return clickRegion('move');
      if (current === 'region' && key === 'O') return clickRegion('rotate');
      const tool = Object.keys(TOOLS).find((id) => TOOLS[id].key === key);
      if (tool === undefined || (tool === MANUAL_TOOL && !advancedOn())) return false;
      selectTool(tool);
      return true;
    },
  };

  function advancedOn() {
    return advancedSwitch.getAttribute('aria-checked') === 'true';
  }

  function buildTools() {
    $('#tool-groups').innerHTML = TOOL_GROUPS.map((group) => {
      const tiles = group.tools
        .map((id) => `<button type="button" class="ed-tool" data-tool="${id}" data-tip="${TOOLS[id].tip}" data-key="${TOOLS[id].key}" aria-pressed="false">${icon(id)}${TOOLS[id].label}</button>`)
        .join('');
      return `<div class="ed-toolgroup" style="grid-column: span ${group.tools.length}"${group.advanced ? ' data-advanced hidden' : ''}><h3 class="ed-label">${group.label}</h3>${tiles}</div>`;
    }).join('');
    for (const tile of $$('[data-tool]')) tile.addEventListener('click', () => selectTool(tile.dataset.tool));
    advancedSwitch.addEventListener('click', () => {
      $('[data-advanced]').hidden = !advancedOn();
      selectTool(advancedOn() ? MANUAL_TOOL : DEFAULT_TOOL);
    });
  }

  function selectTool(id) {
    current = id;
    view.tool.id = id;
    view.clearTransient();
    for (const tile of $$('[data-tool]')) tile.setAttribute('aria-pressed', String(tile.dataset.tool === id));
    for (const block of $$('[data-tools]')) block.hidden = !block.dataset.tools.split(' ').includes(id);
    $('#tool-title').textContent = TOOLS[id].label;
  }

  function buildPalette() {
    const palette = $('#ground-palette');
    palette.innerHTML = GROUNDS.map(
      (ground) => `<button type="button" class="ed-swatch" data-ground="${ground.id}" aria-pressed="${ground.id === view.tool.kind}"><i style="background:${ground.colour}"></i>${ground.label}</button>`,
    ).join('');
    palette.addEventListener('click', (event) => {
      const swatch = event.target.closest('[data-ground]');
      if (swatch === null) return;
      view.tool.kind = swatch.dataset.ground;
      for (const other of palette.children) other.setAttribute('aria-pressed', String(other === swatch));
    });
    $('#ground-search').addEventListener('input', (event) => {
      const query = event.target.value.trim().toLowerCase();
      let shown = 0;
      for (const swatch of palette.children) {
        swatch.hidden = !swatch.textContent.toLowerCase().includes(query);
        if (!swatch.hidden) shown += 1;
      }
      $('#ground-empty').hidden = shown > 0;
    });
  }

  // Stand-ins for the transition pieces between two grounds.
  function buildVariants() {
    const [from, to] = [GROUNDS[0].colour, GROUNDS[7].colour];
    const variants = $('#manual-variants');
    variants.innerHTML = Array.from({ length: MANUAL_VARIANT_COUNT }, (_, index) => {
      const angle = index * VARIANT_ANGLE_STEP;
      return `<button type="button" aria-pressed="${index === 0}" aria-label="Przejście ${index + 1}" style="background:linear-gradient(${angle}deg, ${from} 45%, ${to} 55%)"></button>`;
    }).join('');
    variants.addEventListener('click', (event) => {
      if (event.target.tagName !== 'BUTTON') return;
      for (const other of variants.children) other.setAttribute('aria-pressed', String(other === event.target));
    });
  }

  function wireOptions() {
    for (const input of $$('.ed-slider input')) {
      input.addEventListener('input', () => {
        input.nextElementSibling.textContent = input.value;
        if (input.dataset.option !== undefined) view.tool[input.dataset.option] = Number(input.value);
      });
    }
    for (const toggle of $$('.on-switch')) {
      toggle.addEventListener('click', () => {
        const on = toggle.getAttribute('aria-checked') !== 'true';
        toggle.setAttribute('aria-checked', String(on));
        if (toggle.dataset.option !== undefined) view.tool[toggle.dataset.option] = on;
      });
    }
    for (const group of $$('[data-choice]')) {
      group.addEventListener('click', (event) => {
        if (event.target.dataset.value === undefined) return;
        view.tool[group.dataset.choice] = event.target.dataset.value;
        for (const other of group.children) other.setAttribute('aria-pressed', String(other === event.target));
      });
    }
    $('#flatten-level').addEventListener('input', (event) => {
      view.tool.level = Number(event.target.value);
    });
    $('#flatten-pick').addEventListener('click', () => toast('Przytrzymaj Alt i kliknij pole na mapie, a jego wysokość trafi do pola „Poziom”.'));
  }

  function regionButton(name) {
    return $(`[data-region="${name}"]`);
  }

  function clickRegion(name) {
    regionButton(name).click();
    return true;
  }

  function wireRegion() {
    const describeClipboard = () => {
      const size = view.clipboardSize();
      $('#clipboard-state').textContent = `W schowku: fragment ${size.cols} x ${size.rows} z tej mapy. Kliknij „Wklej”, a potem miejsce na mapie.`;
      for (const name of ['paste', 'rotate']) regionButton(name).disabled = false;
    };
    regionButton('copy').addEventListener('click', () => {
      if (view.copy()) describeClipboard();
    });
    regionButton('move').addEventListener('click', () => {
      if (!view.cut()) return;
      describeClipboard();
      toast('Kliknij na mapie miejsce, w które fragment ma trafić.');
    });
    regionButton('paste').addEventListener('click', () => view.startPaste());
    regionButton('rotate').addEventListener('click', () => {
      if (view.rotateClipboard()) describeClipboard();
    });
  }
}
