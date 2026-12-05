import type { NodeBox } from '@open-northland/data';
import { NO_OBJECT_TINT } from '@open-northland/editor/model';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { withRecent } from '../../../controls/recent.js';
import { createSlider } from '../../../controls/slider.js';
import { tintName } from '../../../tints/tint-effect.js';
import { createTintPalette, type TintSample } from '../../../tints/tint-palette.js';
import { type ObjectSampleArt, type ObjectTintSamples, SAMPLE_PX, tintedPixels } from './samples.js';
import type { ObjectTintOptions } from './tint-tool.js';

export interface ObjectTintPanel {
  readonly element: HTMLElement;
  show(options: ObjectTintOptions): void;
  /** A stroke tinted with `entry`: it joins „Ostatnie”. */
  used(entry: number): void;
  /** The map's objects changed in `box`: the kinds offered are listed again when the block next shows. */
  kindsChanged(box: NodeBox): void;
  /** Show the swatches on the kind `name`, as Alt + click on one of its objects asks. */
  showOn(name: string): void;
}

/**
 * The block of „Barwa”: the sample kind's picture in the chosen tint, or in the tint under the pointer,
 * the palette of the game's vertex colour table with „Ostatnie”, „Bez barwy”, a few of the map's kinds to
 * show its swatches on and „Próbnik” to take another off the map, „Rozmiar pędzla”, and the line that
 * says what a stroke does. Before the table is read
 * the tool holds „Bez barwy”; once it is, an author who chose nothing yet gets its first tint, so a first
 * stroke paints.
 */
export function createObjectTintOptions(
  words: EditorMessages,
  table: Promise<readonly number[] | null>,
  samples: ObjectTintSamples,
  onChange: (next: Partial<ObjectTintOptions>) => void,
  sample: () => void,
): ObjectTintPanel {
  const own = words.objects.tint;
  const root = element('div', 'editor-objects__tint');
  let recent: readonly number[] = [];
  let chosen = NO_OBJECT_TINT;
  let colours: readonly number[] = [];
  let arts = new Map<string, ObjectSampleArt>();
  let offered: readonly string[] = [];
  let shown = '';
  let stale = true;
  /** The last listing asked for, so an older one that is read later is dropped. */
  let listing = 0;
  /** The tint under the pointer in the palette, which the preview shows over the chosen one. */
  let hovered: number | null = null;

  const palette = createTintPalette(
    words.terrain,
    { pick: (entry) => onChange({ entry }), showOn: (name) => showKind(name) },
    {
      noneTip: own.noneTip,
      sample: own.sample,
      sampleTip: own.sampleTip,
      sampleThing: own.sampleThing,
      sampler: { tip: own.samplerTip, arm: sample },
      nameOf: samples.label,
    },
  );
  const preview = element('div', 'editor-objects__tint-preview');
  const canvas = document.createElement('canvas');
  const caption = element('p', '');
  preview.append(canvas, caption);
  const size = createSlider(words.terrain.size, words.terrain.sizeTip, BRUSH_SIZE, (value) =>
    onChange({ size: value }),
  );
  root.append(preview, palette.element, size.element, noteLine(own.note));

  const drawPreview = (): void => {
    const art = arts.get(shown);
    preview.hidden = art === undefined;
    if (art === undefined) return;
    const entry = hovered ?? chosen;
    canvas.width = art.pixels.width;
    canvas.height = art.pixels.height;
    canvas.style.width = `${SAMPLE_PX}px`;
    canvas.style.height = `${SAMPLE_PX}px`;
    const pixels = entry === NO_OBJECT_TINT ? art.pixels : tintedPixels(art, colours[entry] ?? 0);
    canvas.getContext('2d')?.putImageData(pixels, 0, 0);
    const tint =
      entry === NO_OBJECT_TINT
        ? words.terrain.tint.none
        : tintName(words.terrain.tint, colours[entry] ?? 0, entry);
    write(caption, `${samples.label(shown)}: ${tint}`);
  };
  function showKind(name: string): void {
    if (!arts.has(name)) return;
    shown = name;
    palette.showOn(name, offered);
    drawPreview();
  }
  /** List the map's kinds again and read the pictures of the ones not read yet. */
  const relist = (): void => {
    stale = false;
    const kinds = samples.kinds();
    const asked = ++listing;
    void Promise.all(
      kinds.map(async (kind) => [kind.name, arts.get(kind.name) ?? (await samples.art(kind))] as const),
    ).then((read) => {
      if (asked !== listing) return;
      arts = new Map(read.flatMap(([name, art]) => (art === null ? [] : [[name, art] as const])));
      offered = [...arts.keys()];
      const swatches = new Map<string, TintSample>(
        [...arts].map(([name, art]) => [
          name,
          { colour: art.colour, picture: art.picture, brightens: art.brightens },
        ]),
      );
      palette.setSwatches(swatches);
      showKind(arts.has(shown) ? shown : (offered[0] ?? ''));
    });
  };
  palette.element.addEventListener('pointerover', (event) => {
    const swatch = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tint]') : null;
    const next = swatch === null ? null : Number(swatch.dataset.tint);
    if (next === hovered) return;
    hovered = next;
    drawPreview();
  });
  palette.element.addEventListener('pointerleave', () => {
    hovered = null;
    drawPreview();
  });
  void table.then((read) => {
    colours = read ?? [];
    palette.setTable(read);
    if (chosen === NO_OBJECT_TINT && recent.length === 0) onChange({ entry: palette.first() });
    drawPreview();
  });
  return {
    element: root,
    show(options) {
      chosen = options.entry;
      palette.show(options.entry, recent);
      size.show(options.size);
      if (!root.hidden && stale) relist();
      drawPreview();
    },
    used(entry) {
      recent = withRecent(recent, entry);
      palette.show(chosen, recent);
    },
    kindsChanged(box) {
      samples.changed(box);
      stale = true;
    },
    showOn(name) {
      if (arts.has(name)) showKind(name);
      else {
        // A kind placed since the list was read: the list is read again and shows it.
        shown = name;
        relist();
      }
    },
  };
}
