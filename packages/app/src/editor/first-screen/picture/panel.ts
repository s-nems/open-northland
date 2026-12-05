import { type CellSize, MAP_SIDE } from '@open-northland/editor/model';
import {
  type PictureColour,
  type PicturePixels,
  type PicturePlan,
  type PictureRefusal,
  planPicture,
  stretchedPlan,
} from '@open-northland/editor/terrain';
import {
  button,
  element,
  setClass,
  setColourVar,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, formatNumber } from '../../../i18n/index.js';
import { groundName } from '../../stages/terrain/options.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import { DEFAULT_GROUND } from '../request.js';
import { mapCanvas, pictureCanvas, STRANGE_PINK } from './draw.js';
import { MOST_PICTURE_MIB, type PictureReadRefusal, readMapPicture } from './read.js';
import './picture.css';

/** The legend's columns, read top to bottom so a family of grounds stays together. An editor design
 *  value the stylesheet's grid takes. */
const LEGEND_COLUMNS = 4;
const HEX_DIGITS = 6;
const MIB = 1024 * 1024;
/** A file's name without its last extension, which a new map takes as its name. */
const EXTENSION = /\.[^.]*$/;
/** Below a percent a share shows one significant digit. */
const SMALL_SHARE = 0.01;

/** A picture the panel read into a plan. */
export interface ReadPicture {
  readonly plan: PicturePlan;
  /** The file's name without its extension. */
  readonly name: string;
}

export interface PicturePanelDeps {
  readonly words: EditorMessages;
  /** The rows of the legend the content's grounds have (`pictureLegend`). */
  readonly legend: readonly PictureColour[];
  /** Each ground's swatch, whose mean colour the map preview paints with, asked for once the panel
   *  first shows. */
  readonly swatches: () => Promise<ReadonlyMap<string, GroundSwatch>>;
  /** The picture read changed: a new plan, or none after a refusal. */
  readonly changed: (read: ReadPicture | null) => void;
  /** The size the map is laid at, which the map preview stretches the plan over; null while a side is
   *  refused, when it shows the plan as read. */
  readonly size: () => CellSize | null;
}

/** „Własny obraz”: the picture chosen and the map it lays, the way to choose one, and the legend of
 *  colours with what share of the picture each takes. */
export interface PicturePanel {
  readonly element: HTMLElement;
  /** The panel shows: its swatches load the first time. */
  shown(): void;
  /** The picture read, null while none is. */
  read(): ReadPicture | null;
  /** The button that chooses a picture, the keyboard's stop in the panel. */
  readonly choose: HTMLButtonElement;
  /** The map's size changed: the map preview stretches the plan again. */
  resized(): void;
}

const hexOf = (colour: number): string => `#${colour.toString(16).padStart(HEX_DIGITS, '0').toUpperCase()}`;

/** The panel of `deps`. A picture is read off the file chooser or a file dropped on the previews; a
 *  read that a later choice overtook is dropped. */
export function createPicturePanel(deps: PicturePanelDeps): PicturePanel {
  const { words, legend } = deps;
  const own = words.first.newMap.picture;
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  const smallPercent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumSignificantDigits: 1 });
  /** The share of `plan`'s cells `count` takes, a share under a percent to one digit, so it never
   *  reads as none. */
  const shareText = (count: number, plan: PicturePlan): string => {
    const share = count / (plan.size.width * plan.size.height);
    return (share < SMALL_SHARE ? smallPercent : percent).format(share);
  };
  const nameOf = (material: string): string => groundName(words.terrain, material);
  let current: ReadPicture | null = null;
  let reads = 0;
  let colours: ReadonlyMap<string, GroundSwatch> | null = null;
  let swatchesAsked = false;

  const root = element('div', 'editor-picture');
  const top = element('div', 'editor-picture__top');
  const previews = element('div', 'editor-picture__previews');
  const frame = (caption: string) => {
    const figure = element('figure', 'editor-picture__frame');
    const holder = element('div', 'editor-picture__canvas');
    const label = element('figcaption', '');
    write(label, caption);
    figure.append(holder, label);
    return { figure, holder };
  };
  const shownPicture = frame(own.picture);
  const shownMap = frame(own.map);
  const empty = element('p', 'editor-picture__empty');
  write(empty, own.drop);
  previews.append(shownPicture.figure, shownMap.figure, empty);

  const about = element('div', 'editor-picture__about');
  const file = element('b', 'editor-picture__file');
  const summary = element('p', 'editor-note editor-picture__summary');
  const problem = element('p', 'editor-fieldnote editor-picture__problem');
  problem.setAttribute('role', 'status');
  const problemText = element('span', '');
  const strangers = element('span', 'editor-picture__strangers');
  problem.append(problemText, strangers);
  const buttons = element('div', 'editor-picture__buttons');
  const choose = button('on-button on-button--primary');
  write(choose, own.choose);
  setTip(choose, own.chooseTip);
  const input = element('input', '');
  input.type = 'file';
  input.accept = '.pcx,.png,image/png,image/x-pcx';
  input.hidden = true;
  buttons.append(choose, input);
  about.append(file, summary, problem, buttons);
  top.append(previews, about);

  const legendLabel = element('h3', 'editor-first__label');
  write(legendLabel, own.legend);
  const list = element('ul', 'editor-picture__legend');
  setStyleVar(list, '--editor-picture-columns', String(LEGEND_COLUMNS));
  setStyleVar(list, '--editor-picture-rows', String(Math.ceil(legend.length / LEGEND_COLUMNS)));
  const rows = legend.map((row) => {
    const item = element('li', 'editor-picture__row');
    const chip = element('i', 'editor-picture__chip');
    setColourVar(chip, '--editor-picture-colour', row.colour);
    const name = element('span', 'editor-picture__name');
    write(name, nameOf(row.material));
    const share = element('small', 'editor-picture__share');
    setTip(
      item,
      formatMessage(own.colourTip, {
        ground: nameOf(row.material),
        hex: hexOf(row.colour),
        index: row.index,
      }),
    );
    item.append(chip, name, share);
    list.append(item);
    return { row, item, share };
  });
  root.append(top, legendLabel, list);

  /** The colour the map preview paints `material` with: its ground's mean, else its legend colour. */
  const colourOf = (material: string): number =>
    colours?.get(material)?.colour ?? legend.find((row) => row.material === material)?.colour ?? STRANGE_PINK;

  /** The map preview of `plan` stretched over the map's size. */
  /** What the map preview last drew, a plan at a size, so a change of the name or another field
   *  redraws nothing; null asks for a redraw. */
  let drawn: { plan: PicturePlan | null; width: number; height: number } | null = null;
  function showMap(plan: PicturePlan | null): void {
    const size = deps.size();
    const width = size?.width ?? plan?.size.width ?? 0;
    const height = size?.height ?? plan?.size.height ?? 0;
    if (drawn?.plan === plan && drawn.width === width && drawn.height === height) return;
    drawn = { plan, width, height };
    const laid = plan === null || size === null ? plan : stretchedPlan(plan, size);
    shownMap.holder.replaceChildren(...(laid === null ? [] : [mapCanvas(laid, colourOf)]));
  }

  function showPreviews(pixels: PicturePixels | null, plan: PicturePlan | null): void {
    shownPicture.holder.replaceChildren(...(pixels === null ? [] : [pictureCanvas(pixels)]));
    showMap(plan);
    setHidden(shownPicture.figure, pixels === null);
    setHidden(shownMap.figure, plan === null);
    setHidden(empty, pixels !== null);
  }

  function showShares(plan: PicturePlan | null): void {
    for (const { row, item, share } of rows) {
      const at = plan?.names.indexOf(row.material) ?? -1;
      const count = plan === null || at === -1 ? 0 : (plan.counts[at] ?? 0);
      write(share, plan === null || count === 0 ? '' : shareText(count, plan));
      setClass(item, 'editor-picture__row--absent', plan !== null && count === 0);
    }
  }

  function showStrangers(plan: PicturePlan | null): void {
    const shown = plan === null || plan.unrecognised === 0 ? [] : plan.strangeColours;
    strangers.replaceChildren(
      ...shown.flatMap(({ colour }) => {
        if (colour === null) return [];
        const chip = element('i', 'editor-picture__chip');
        setColourVar(chip, '--editor-picture-colour', colour);
        setTip(chip, formatMessage(own.strangeTip, { hex: hexOf(colour) }));
        return [chip];
      }),
    );
    setHidden(strangers, strangers.childElementCount === 0);
  }

  function say(text: string | null): void {
    write(problemText, text ?? '');
    setHidden(problem, text === null);
  }

  function refusalText(refusal: PictureReadRefusal | PictureRefusal): string {
    const sides = { least: MAP_SIDE.least, most: MAP_SIDE.most };
    switch (refusal.refused) {
      case 'fileSize':
        return formatMessage(own.refusals.fileSize, {
          size: formatNumber(refusal.bytes / MIB, 1),
          most: MOST_PICTURE_MIB,
        });
      case 'side':
        return formatMessage(own.refusals.side, {
          ...sides,
          width: 'size' in refusal ? refusal.size.width : refusal.width,
          height: 'size' in refusal ? refusal.size.height : refusal.height,
        });
      default:
        return own.refusals[refusal.refused];
    }
  }

  function showIdle(): void {
    write(file, own.none);
    write(summary, formatMessage(own.hint, { least: MAP_SIDE.least, most: MAP_SIDE.most }));
  }

  /** A refused picture: no plan, the picture shown where it was read, and why beside it. */
  function refuse(refusal: PictureReadRefusal | PictureRefusal, pixels: PicturePixels | null): void {
    current = null;
    showPreviews(pixels, null);
    showShares(null);
    showStrangers(null);
    setHidden(summary, true);
    say(refusalText(refusal));
    deps.changed(null);
  }

  async function take(chosen: File): Promise<void> {
    const read = ++reads;
    write(file, chosen.name);
    write(summary, own.reading);
    setHidden(summary, false);
    say(null);
    const pixels = await readMapPicture(chosen);
    if (read !== reads) return;
    if ('refused' in pixels) {
      refuse(pixels, null);
      return;
    }
    const plan = planPicture(pixels, legend);
    if ('refused' in plan) {
      refuse(plan, pixels);
      return;
    }
    current = { plan, name: chosen.name.replace(EXTENSION, '') };
    showPreviews(pixels, plan);
    showShares(plan);
    showStrangers(plan);
    write(summary, formatMessage(own.size, { width: plan.size.width, height: plan.size.height }));
    say(
      plan.unrecognised === 0
        ? null
        : formatMessage(own.strange, {
            share: shareText(plan.unrecognised, plan),
            ground: nameOf(DEFAULT_GROUND),
          }),
    );
    deps.changed(current);
  }

  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const [chosen] = input.files ?? [];
    input.value = '';
    if (chosen !== undefined) void take(chosen);
  });
  // A picture dropped on the panel is the panel's: the first screen under the dialog reads dropped maps.
  root.addEventListener('dragover', (event) => {
    event.preventDefault();
    event.stopPropagation();
    previews.dataset.over = 'true';
  });
  root.addEventListener('dragleave', () => {
    delete previews.dataset.over;
  });
  root.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    delete previews.dataset.over;
    const dropped = event.dataTransfer?.files[0];
    if (dropped !== undefined) void take(dropped);
  });

  showIdle();
  showPreviews(null, null);
  showShares(null);
  showStrangers(null);
  say(null);

  return {
    element: root,
    choose,
    read: () => current,
    resized: () => showMap(current?.plan ?? null),
    shown() {
      if (swatchesAsked) return;
      swatchesAsked = true;
      void deps.swatches().then((held) => {
        colours = held;
        drawn = null;
        showMap(current?.plan ?? null);
      });
    },
  };
}
