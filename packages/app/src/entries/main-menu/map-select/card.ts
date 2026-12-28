import { segControl } from '@open-northland/client-shell/settings/controls';
import { refusalNaming, refusalText } from '@open-northland/content/map/refusal-text';
import type { LocalizedMapString } from '@open-northland/content/map/strings';
import { mapVersionText } from '@open-northland/content/map/version-text';
import { type MapSelectItem, mapCategory } from '@open-northland/content/map-source/listing';
import { bcp47Tag, formatMessage, messages, pluralForm, tribeName } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { type MapTextLanguageControl, mapTextLanguageMenu } from '../../../hud/dom/map-text-language-menu.js';
import { node } from '../dom.js';
import { contenderCount, mapItemLineup } from '../lineup/model.js';
import { lineupLabel } from '../lineup/view.js';
import { gameSourceLabel } from './game-logo.js';
import { defaultMapPreview, type MapPreviewView, mapPreviewUrl, mapPreviewViews } from './model.js';
import { traitLines } from './traits.js';

/**
 * The map details card shown by both map select and the lobby. The owning screen appends its own
 * controls into `actions`, which stay under the scrolling details; an empty row collapses through CSS.
 */
export interface MapDetailsCard {
  /** Starts hidden until `show`. */
  readonly root: HTMLElement;
  /** The bottom actions row the owning screen fills. */
  readonly actions: HTMLElement;
  show(item: MapSelectItem): void;
  hide(): void;
}

/** Fills a row or room thumb with the map's default preview, or the one named, or leaves it empty. */
export function paintMapThumb(
  thumb: HTMLElement,
  item: MapSelectItem,
  view: MapPreviewView | null = defaultMapPreview(item),
): void {
  if (view === null) {
    thumb.replaceChildren();
    return;
  }
  const img = document.createElement('img');
  img.src = mapPreviewUrl(item, view);
  img.alt = '';
  img.loading = 'lazy';
  img.dataset.view = view;
  // A missing file leaves the thumb's gradient instead of a broken-image glyph.
  img.addEventListener('error', () => img.remove());
  thumb.replaceChildren(img);
}

/** The row/card meta line: category name, plus the number of listed seats a person may take and
 *  a multiplayer map's lineup. */
export function metaLine(item: MapSelectItem): string {
  const select = messages().mainMenu.mapSelect;
  const category = select.categoryNames[mapCategory(item)];
  if (item.tutorialStep !== undefined)
    return `${category} · ${formatMessage(select.tutorialStep, { step: item.tutorialStep })}`;
  const seatable = item.players.filter((slot) => slot.claimable && !slot.hidden).length;
  if (seatable === 0) return category;
  const players = playerCount(seatable);
  const lineup = mapItemLineup(item);
  return lineup === null ? `${category} · ${players}` : `${category} · ${players} · ${lineupLabel(lineup)}`;
}

/** A lesson's authored title counts itself, `3) …`, beside its place in the course. */
const LESSON_COUNT = /^\d+\)\s*/;

export const shownTitle = (item: MapSelectItem): string =>
  item.tutorialStep === undefined ? item.title : item.title.replace(LESSON_COUNT, '');

/** What tells the maps of one list apart: who plays a multiplayer map, what a single-player one is like. */
export function listLine(item: MapSelectItem): string {
  const lineup = mapItemLineup(item);
  if (lineup !== null) return `${playerCount(contenderCount(lineup))} · ${lineupLabel(lineup)}`;
  const { style } = item.traits;
  return style === undefined ? metaLine(item) : messages().mainMenu.mapSelect.traits.style[style];
}

const playerCount = (count: number): string =>
  formatMessage(pluralForm(count, messages().mainMenu.mapSelect.players, bcp47Tag()), { count });

/** The card's credit line: the original game a map comes from, else its author, and the year it was made
 *  in; null when none is known, as for a map downloaded from the catalogue. */
function creditLabel(item: MapSelectItem): string | null {
  const { author, game, traits } = item;
  const by =
    game !== undefined
      ? gameSourceLabel(game)
      : author === undefined
        ? null
        : formatMessage(messages().mainMenu.mapSelect.author, { author });
  const parts = [...(by === null ? [] : [by]), ...(traits.year === undefined ? [] : [String(traits.year)])];
  return parts.length === 0 ? null : parts.join(' · ');
}

/** "Game types: <base>, <modes>" for a base map that offers modes, "Game type: <mode>" for a map that
 *  names the rules it plays by, else null. */
function modeTagLabel(item: MapSelectItem): string | null {
  const select = messages().mainMenu.mapSelect;
  if (item.modes.length > 0) {
    const base = item.mode?.name ?? messages().mainMenu.lobby.mapModeOriginal;
    const names = [base, ...item.modes.map((mode) => mode.mode?.name ?? mode.title)];
    return formatMessage(select.modeTags, { modes: names.join(', ') });
  }
  if (item.mode === undefined) return null;
  return formatMessage(select.modeTag, { mode: item.mode.name });
}

/** Whether ranked games are played on the row's map or on a mode it offers. */
const isRanked = (item: MapSelectItem): boolean =>
  item.ranked === true || item.modes.some((mode) => mode.ranked === true);

/** A row's mark of a map ranked games are played on, named for a screen reader and on hover; null for any
 *  other map. */
export function rankedBadge(item: MapSelectItem): HTMLElement | null {
  if (!isRanked(item)) return null;
  const label = messages().mainMenu.mapSelect.rankedMap;
  const badge = node('span', 'main-menu__ranked-mark');
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', label);
  badge.title = label;
  badge.innerHTML = GLYPH.swords;
  return badge;
}

/** The tags after a map's name: „Z edytora” on the author's own map, and why the game will not play
 *  one it will not. */
function mapTags(item: MapSelectItem): readonly { readonly text: string; readonly refused: boolean }[] {
  const words = messages().refusedMap;
  const refused =
    item.refused === undefined ? [] : [item.refused.kind === 'draft' ? words.draftTag : words.newerTag];
  return [
    ...(item.editor ? [{ text: messages().mapCatalogue.installedView.fromEditor, refused: false }] : []),
    ...refused.map((text) => ({ text, refused: true })),
  ];
}

/** Why the game will not play the map, in one sentence: a draft's first reason, or the release that
 *  made a map of a newer format; null for a map it plays. */
export function refusedReason(item: MapSelectItem): string | null {
  const { refused } = item;
  if (refused === undefined) return null;
  if (refused.kind === 'draft') return refusalText(refused.stage, refusalNaming(item.players, item.editor));
  return refusalText({
    refusals: [{ reason: 'version.newer', params: { release: refused.release } }],
    omitted: 0,
  });
}

/** The version a map's author named, as it stands beside the title; null for a map without one. */
function versionLabel(item: MapSelectItem): string | null {
  return item.version === undefined
    ? null
    : mapVersionText(item.version, messages().mainMenu.mapSelect.versionChanged);
}

/** {@link versionLabel} as the element after a map's title; null for a map without one. */
export function versionElement(item: MapSelectItem): HTMLElement | null {
  const label = versionLabel(item);
  if (label === null) return null;
  const version = document.createElement('span');
  version.className = 'main-menu__map-version';
  version.textContent = label;
  return version;
}

/** The tag elements of {@link mapTags}. */
export function tagElements(item: MapSelectItem): readonly HTMLElement[] {
  return mapTags(item).map(({ text, refused }) => {
    const tag = document.createElement('span');
    tag.className = refused ? 'main-menu__map-tag main-menu__map-tag--refused' : 'main-menu__map-tag';
    tag.textContent = text;
    return tag;
  });
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A rolled briefing scroll with sound waves leaving it. */
const NARRATOR_GLYPH_PATH =
  'M6 4h8v13a3 3 0 0 1-3 3H5a2 2 0 0 1-2-2v-1h8M6 4a2 2 0 0 0-2 2v9M8.5 8.5h3M8.5 12h3M17 9.5a3.5 3.5 0 0 1 0 5M19.5 7a7 7 0 0 1 0 10';

/** "Narrated briefing: <languages>" for a map whose briefing ships narration in any language, else null. */
function narrationLabel(item: MapSelectItem): string | null {
  if (item.narration.length === 0) return null;
  const select = messages().mainMenu.mapSelect;
  const languages = item.narration.map((lang) => select.narratedLanguageNames[lang]).join(', ');
  return formatMessage(select.narrated, { languages });
}

function narratorGlyph(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('main-menu__narrator-glyph');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', NARRATOR_GLYPH_PATH);
  svg.append(path);
  return svg;
}

/** The row's narrator mark, named for a screen reader and on hover; null for an unnarrated map. */
export function narratorBadge(item: MapSelectItem): HTMLElement | null {
  const label = narrationLabel(item);
  if (label === null) return null;
  const badge = document.createElement('span');
  badge.className = 'main-menu__narrator-badge';
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', label);
  badge.title = label;
  badge.append(narratorGlyph());
  return badge;
}

/** The peoples the map itself plays, each once with how many of its seats it holds. */
function mapTribes(item: MapSelectItem): readonly HTMLElement[] {
  const seats = new Map<number, number>();
  for (const { tribeId, claimable, hidden } of item.players)
    if (!claimable && !hidden) seats.set(tribeId, (seats.get(tribeId) ?? 0) + 1);
  return [...seats].map(([tribe, count]) => {
    const chip = node('span', 'main-menu__map-tribe');
    chip.append(tribeEmblem(tribe, 'main-menu__map-tribe-emblem'), tribeName(tribe));
    if (count > 1) chip.append(node('span', 'main-menu__map-tribe-count', `×${count}`));
    return chip;
  });
}

/** A card's language menu, and how it reads a map's description in the chosen language. */
export interface MapDescriptionTranslation {
  readonly language: MapTextLanguageControl;
  /** Absent on a screen that hides the description: the menu still sets what the mission book reads in. */
  readonly text?: (found: LocalizedMapString) => string;
}

/** A refused map's note on the card: that the game will not load it, why, and for a draft that it
 *  returns to the list once fixed in the editor; hidden for a map the game plays. */
function showRefusal(note: HTMLElement, item: MapSelectItem): void {
  const reason = refusedReason(item);
  note.hidden = reason === null;
  if (item.refused === undefined || reason === null) {
    note.replaceChildren();
    return;
  }
  const words = messages().refusedMap;
  const lead = document.createElement('strong');
  lead.textContent = item.refused.kind === 'draft' ? words.title : words.newerTitle;
  const parts = [lead, ` ${reason}`];
  note.replaceChildren(...parts, ...(item.refused.kind === 'draft' ? [` ${words.draftNote}`] : []));
}

/** The facts a player picks a map by, each its caption and value: who plays it and its labels. */
function factElements(item: MapSelectItem): readonly HTMLElement[] {
  const captions = messages().mainMenu.mapSelect.traitCaptions;
  const lineup = mapItemLineup(item);
  const played =
    lineup === null
      ? []
      : [
          { caption: captions.players, value: String(contenderCount(lineup)) },
          { caption: captions.lineup, value: lineupLabel(lineup) },
        ];
  return [...played, ...traitLines(item)].map(({ caption, value }) => {
    const fact = node('div', 'main-menu__map-fact');
    fact.append(node('dt', '', caption), node('dd', '', value));
    return fact;
  });
}

export function createMapDetailsCard(translation?: MapDescriptionTranslation): MapDetailsCard {
  const select = messages().mainMenu.mapSelect;

  const card = document.createElement('div');
  card.className = 'main-menu__map-card';
  card.hidden = true;
  const frame = document.createElement('div');
  frame.className = 'main-menu__map-preview';
  // The picture again, blurred behind itself, so one of any proportions fills the frame.
  const previewFill = node('img', 'main-menu__map-preview-fill');
  previewFill.alt = '';
  const previewImg = node('img', 'main-menu__map-preview-picture');
  previewImg.alt = '';
  previewImg.hidden = true;
  const frameLabel = document.createElement('div');
  frameLabel.className = 'main-menu__map-preview-label';
  // A peek for the shown map only: every newly shown map opens on its default view again.
  let shown: MapSelectItem | null = null;
  const viewSwitch = segControl<MapPreviewView>(
    [
      { id: 'picture', label: select.previewViews.picture },
      { id: 'map', label: select.previewViews.map },
    ],
    'picture',
    (view) => {
      if (shown !== null) showPreview(shown, view);
    },
    select.previewSwitch,
  );
  viewSwitch.root.classList.add('main-menu__map-preview-switch');
  frame.append(previewFill, previewImg, frameLabel, viewSwitch.root);
  const details = document.createElement('div');
  details.className = 'main-menu__map-details';
  const name = document.createElement('div');
  name.className = 'main-menu__map-name';
  const meta = document.createElement('div');
  meta.className = 'main-menu__map-meta';
  const modeTag = document.createElement('div');
  modeTag.className = 'main-menu__map-mode-tag';
  const credit = document.createElement('div');
  credit.className = 'main-menu__map-credit';
  const facts = node('dl', 'main-menu__map-facts');
  const narration = document.createElement('div');
  narration.className = 'main-menu__map-narration';
  const narrationText = document.createElement('span');
  narration.append(narratorGlyph(), narrationText);
  const tribes = node('div', 'main-menu__map-tribes');
  const description = document.createElement('p');
  description.className = 'main-menu__map-desc';
  const tags = document.createElement('div');
  tags.className = 'main-menu__map-tags';
  const refusal = document.createElement('div');
  refusal.className = 'main-menu__map-refusal';
  refusal.setAttribute('role', 'note');
  const actions = document.createElement('div');
  actions.className = 'main-menu__map-actions';
  details.append(name, tags, modeTag, meta, credit, facts, refusal, description, tribes, narration);
  const scroll = node('div', 'main-menu__map-card-scroll');
  scroll.append(frame, details);
  card.append(scroll, actions);
  const languageMenu =
    translation === undefined ? null : mapTextLanguageMenu('main-menu__map-translate', translation.language);
  if (languageMenu !== null) card.append(languageMenu.root);

  // A missing file collapses to the empty frame instead of a broken-image glyph.
  previewImg.addEventListener('error', () => {
    hidePicture();
  });
  const hidePicture = (): void => {
    previewImg.hidden = true;
    previewImg.removeAttribute('src');
    previewFill.hidden = true;
    previewFill.removeAttribute('src');
  };

  const showPreview = (item: MapSelectItem, view: MapPreviewView | null): void => {
    shown = item;
    viewSwitch.root.hidden = mapPreviewViews(item).length < 2;
    if (view !== null) viewSwitch.setActive(view);
    frameLabel.textContent = item.kind === 'scene' ? select.noPreview : '';
    if (view === null) {
      hidePicture();
      return;
    }
    previewImg.dataset.view = view;
    for (const img of [previewFill, previewImg]) {
      img.src = mapPreviewUrl(item, view);
      img.hidden = false;
    }
  };

  return {
    root: card,
    actions,
    show(item) {
      card.hidden = false;
      const version = versionElement(item);
      name.replaceChildren(shownTitle(item), ...(version === null ? [] : [version]));
      const ranked = isRanked(item)
        ? [
            node(
              'span',
              'main-menu__map-tag main-menu__map-tag--ranked',
              messages().mainMenu.mapSelect.rankedMap,
            ),
          ]
        : [];
      tags.replaceChildren(...ranked, ...tagElements(item));
      tags.hidden = tags.childElementCount === 0;
      showRefusal(refusal, item);
      const mode = modeTagLabel(item);
      modeTag.textContent = mode ?? '';
      modeTag.hidden = mode === null;
      facts.replaceChildren(...factElements(item));
      facts.hidden = facts.childElementCount === 0;
      // The facts say what the line would, and more.
      meta.textContent = metaLine(item);
      meta.hidden = !facts.hidden;
      const credited = creditLabel(item);
      credit.textContent = credited ?? '';
      credit.hidden = credited === null;
      const narrated = narrationLabel(item);
      narrationText.textContent = narrated ?? '';
      narration.hidden = narrated === null;
      const own = item.tutorialStep === undefined ? mapTribes(item) : [];
      tribes.replaceChildren(node('span', '', select.mapTribes), ...own);
      tribes.hidden = own.length === 0;
      const authored = item.description;
      const hasDescription = authored !== undefined && authored.text.trim() !== '';
      // A scene's texts are the app's own, already in the reader's language.
      const authoredMap = item.kind !== 'scene';
      description.textContent = !hasDescription
        ? ''
        : authoredMap
          ? (translation?.text?.(authored) ?? authored.text)
          : authored.text;
      description.hidden = !hasDescription;
      if (languageMenu !== null) {
        languageMenu.sync();
        // The menu also sets what the mission book reads in, so a map with seats keeps it.
        const hasSeats = item.tutorialStep === undefined && item.seats.length > 0;
        if (!authoredMap || (!hasDescription && !hasSeats)) languageMenu.root.hidden = true;
      }
      // The map shown already, drawn anew, keeps the player's place and the view they switched to.
      const again = shown?.id === item.id;
      if (!again) scroll.scrollTop = 0;
      const kept = again ? mapPreviewViews(item).find((view) => view === previewImg.dataset.view) : undefined;
      showPreview(item, kept ?? defaultMapPreview(item));
    },
    hide() {
      card.hidden = true;
      shown = null;
      hidePicture();
      frameLabel.textContent = '';
    },
  };
}
