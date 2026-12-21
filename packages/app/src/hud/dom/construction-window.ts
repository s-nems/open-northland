import type { UiCue } from '@open-northland/audio';
import { CATALOGUE_VIEWS, type CatalogueView } from '@open-northland/client-shell/settings/catalogue-view';
import type { UiControl } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import type { HudModel } from '@open-northland/render';
import type { Paper } from '@open-northland/sim';
import { GLYPH, paintedIcon } from '@open-northland/ui/icons';
import { escapeHtml, setTip } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { hasWords, searchWords } from '@open-northland/ui/parts/name-search';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { selectTextTab, type TextTab, textTab, textTabStrip } from '@open-northland/ui/parts/text-tabs';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import { PICTURE_SLOT } from '@open-northland/ui/static-picture';
import { centralWindowPlacer, createHudWindow } from '@open-northland/ui/window';
import type { BuildingThumbs } from '@open-northland/world-view/art/building-thumb';
import { goodIconPicture, goodIconStyle } from '@open-northland/world-view/art/good-art';
import type { PresentationPack } from '@open-northland/world-view/presentation-pack';
import type { HudControls } from '../highlights.js';
import {
  BUILDING_CATEGORIES,
  type BuildingCategory,
  CONSTRUCTION_TOOLS,
  type ConstructionPage,
  type ConstructionTool,
  type ConstructionWindowState,
  INITIAL_CONSTRUCTION_STATE,
  type MenuBuildingEntry,
  nationChoice,
} from '../tool-panel/building-menu.js';
import {
  availabilityKey,
  type CatalogueRow,
  costSlots,
  partitionCatalogue,
  tabCounts,
} from '../tool-panel/construction-catalog.js';
import { type PaperCard, paperCards, paperCardsKey, plansCount } from '../tool-panel/paper-cards.js';
import type { HouseLook } from '../tool-panel/placement.js';
import type { ToolWindow } from '../tool-panel/window-shell.js';

/** Design px: the window width, sized so the widest bill in the content (eight goods, the top house) sits in
 *  one row beside the picture; the head's painted icon, a card's picture box and a cost slot's icon box. */
const CONSTRUCTION_WINDOW_W = 640;
const TITLE_ART_PX = 43;
/** Wall ms between two reads of the entries' availability while the window is open. Each read at a
 *  newer tick asks the host again for every entry, so a read per tick would keep a request per entry
 *  in flight; a discovery or a ban shows within this. */
export const AVAILABILITY_REFRESH_MS = 250;
const THUMB_BOX_PX = 72;
const COST_ICON_BOX_PX = 16;
/** Raster size of the nation switch's emblem. */
const NATION_ART_PX = 28;
const VIEW_GLYPH: Readonly<Record<CatalogueView, string>> = { grid: GLYPH.grid, list: GLYPH.list };
const TOOL_GLYPH: Readonly<Record<ConstructionTool, string>> = {
  road: GLYPH.road,
  palisade: GLYPH.palisade,
  gate: GLYPH.gate,
  stoneWall: GLYPH.stoneWall,
  wallDemolish: GLYPH.demolish,
};
/** The name a map script highlights a quick-row tool by; the wall brush takes none. */
export const TOOL_CONTROLS: Readonly<Partial<Record<ConstructionTool, UiControl>>> = {
  road: 'roadTool',
  palisade: 'palisadeTool',
  gate: 'gateTool',
};

export interface ConstructionWindowDeps {
  readonly plane: HTMLElement;
  /** Where the quick-row tools and each building's card are marked for a script highlight. */
  readonly highlights: HudControls;
  readonly entries: readonly MenuBuildingEntry[];
  readonly thumbs: BuildingThumbs;
  /** The pack the map draws with, or null for the original's art; the cost icons come from the same. */
  readonly pack: PresentationPack | null;
  /** A cost line's good by content type id; `undefined` skips its icon. */
  readonly goodIdOf: (goodType: number) => string | undefined;
  readonly goodLabel: (goodType: number) => string;
  /** The seat's papers in slot order; the papers page lists the plans among them, once a tick. */
  readonly papers: () => readonly Paper[];
  /** Whether the game bans papers, which the empty papers page says instead of where they come from. */
  readonly papersBanned: () => boolean;
  readonly paperLabel: (paper: Paper) => string;
  /** The house a plan names, for its card's "?" label. */
  readonly buildingLabel: (typeId: number) => string;
  /** The seat's own nation: the default, and the one the quick-row tools lay for. */
  readonly homeTribe: number;
  /** The nations the seat may build houses of, its own first; read once a tick. More than one shows
   *  the nation switch. */
  readonly buildTribes: () => readonly number[];
  /** Bumped when one of the answers above changes. They land after the frame that asked, and a paused
   *  world brings no new model, so the listing follows this too. */
  readonly answersVersion: () => number;
  /** The building whose body stands for a nation on the switch; absent, the nation's initial does. */
  readonly emblemType?: number;
  /** A catalogue card was pressed: the nation's default look of its type. */
  readonly onPick: (house: HouseLook) => void;
  /** The quick-row tools this game offers; the others show disabled. */
  readonly tools: readonly ConstructionTool[];
  /** The chip the window's tooltips show in. */
  readonly tooltip: TipChip;
  /** A quick-row tool's tooltip, where it has one. */
  readonly toolHints?: Partial<Readonly<Record<ConstructionTool, string>>>;
  /** A quick-row tool was pressed; the window has already hidden for its placement. */
  readonly onPickTool: (tool: ConstructionTool) => void;
  /** The looks a seat building with `tribe` may start a type as, its default look first; the catalogue
   *  lists a type only where there is one, and a plan naming a type with several first lists them all to
   *  choose from. */
  readonly houseLooks: (typeId: number, tribe: number) => readonly HouseLook[];
  /** A plan card was pressed: the owner starts the placement it pays for (a named house, as the chosen
   *  look), or holds it for the catalogue pick (a place-any plan, `house` null), which the window has
   *  already turned to. */
  readonly onPickPaper: (paper: Paper, house: HouseLook | null) => void;
  /** A card's "?": the building's Knowledge entry. */
  readonly onHelp: (typeId: number) => void;
  /** The grid or list view the window opens with; a toggle reports the new one to `onViewChange`. */
  readonly view?: CatalogueView;
  readonly onViewChange?: (view: CatalogueView) => void;
  readonly cue: (cue: UiCue) => void;
}

/** The construction window on the DOM plane: the quick row, then either the catalogue page (the category tabs
 *  with the grid or list toggle, the parchment of permit-like cards with the locked entries at the end) or
 *  the papers page (a back tab, the same toggle, the plans as cards). A pick hides the window for the
 *  placement and Esc brings it back as it was. */
export interface ConstructionWindow extends ToolWindow {
  /** Re-place an open window against the plane's design-px size; call once per frame. */
  place(): void;
  /** The tick's model: it re-sorts the cards, relists the plans and marks the cost lines the seat
   *  cannot cover; the same model twice costs nothing. */
  update(model: HudModel): void;
  /** Hide for a placement without closing the window's state; `resume` brings it back. */
  suspend(): void;
  /** A placement was called off: show the window again as it was, the picked card focused. */
  resume(): void;
  /** The close medallion was pressed; the owner returns focus to the beam. */
  onDismiss(listener: () => void): void;
  dispose(): void;
}

interface Card {
  readonly row: CatalogueRow;
  readonly tribe: number;
  readonly element: HTMLElement;
  readonly pick: HTMLButtonElement;
  readonly slots: readonly CostSlotView[];
  /** Takes the card's highlight mark away. */
  readonly unmark: () => void;
}

/** A cost line on a card and what its tooltip was last written from: whether the seat was short of the
 *  good and, if so, how much it had. `short` is null until the first write. */
interface CostSlotView {
  readonly element: HTMLElement;
  readonly goodType: number;
  short: boolean | null;
  have: number;
}

function button(className: string, html: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.innerHTML = html;
  return element;
}

export interface BuildingCardView {
  readonly title: string;
  /** The amount of each cost line, in bill order. */
  readonly cost: readonly number[];
  /** Indices into `cost` the seat cannot cover. */
  readonly short?: readonly number[];
  /** The picture box's content: a picture slot, or the house glyph. */
  readonly thumb: string;
  readonly helpLabel: string;
  /** True for a card waiting on a discovery: it cannot be picked. */
  readonly locked?: boolean;
  readonly picked?: boolean;
}

/** A card's inner markup, shared with the gallery board. */
export function buildingCardMarkup(view: BuildingCardView): string {
  const locked = view.locked === true;
  const slots = view.cost
    .map(
      (amount, index) =>
        `<i class="on-cost__slot${view.short?.includes(index) === true ? ' on-cost__slot--short' : ''}">${goodIconMarkup(COST_ICON_BOX_PX)}<b>${amount}</b></i>`,
    )
    .join('');
  const pressed = locked ? ' disabled' : ` aria-pressed="${view.picked === true}"`;
  return `<button type="button" class="on-bcard__pick"${pressed}><span class="on-bcard__thumb">${view.thumb}</span><span class="on-bcard__body"><strong class="on-bcard__title">${escapeHtml(view.title)}</strong><span class="on-cost">${slots}</span></span></button><button type="button" class="on-medallion on-bcard__help" aria-label="${escapeHtml(view.helpLabel)}">?</button>`;
}

interface PaperCardView {
  readonly title: string;
  /** What spending the plan does, under the name. */
  readonly effect: string;
  /** The badge for alike plans held more than once ("×3"); empty for a single one. */
  readonly tally: string;
  readonly thumb: string;
  /** The named house's Knowledge label; absent for a place-any plan, which has no "?". */
  readonly helpLabel?: string;
}

/** A plan card's inner markup, in the building card's frame. */
function paperCardMarkup(view: PaperCardView): string {
  const tally = view.tally === '' ? '' : `<b class="on-tally">${escapeHtml(view.tally)}</b>`;
  const help =
    view.helpLabel === undefined
      ? ''
      : `<button type="button" class="on-medallion on-bcard__help" aria-label="${escapeHtml(view.helpLabel)}">?</button>`;
  return `<button type="button" class="on-bcard__pick"><span class="on-bcard__thumb">${view.thumb}</span><span class="on-bcard__body"><strong class="on-bcard__title">${escapeHtml(view.title)}</strong>${tally}<span class="on-bcard__effect">${escapeHtml(view.effect)}</span></span></button>${help}`;
}

export function createConstructionWindow(deps: ConstructionWindowDeps): ConstructionWindow {
  const copy = messages().hud.construction;
  const shellCopy = messages().hud.shell;
  const categoryCopy = messages().hud.categories;
  const window = createHudWindow(deps.plane, {
    title: copy.title,
    art: paintedIcon('build', TITLE_ART_PX),
    closeLabel: shellCopy.close,
    width: CONSTRUCTION_WINDOW_W,
  });
  window.element.classList.add('on-window--construction');
  window.body.classList.add('on-window__body--column');
  const tips = attachTipLayer(window.element, deps.tooltip);
  let disposed = false;
  let state: ConstructionWindowState = {
    ...INITIAL_CONSTRUCTION_STATE,
    view: deps.view ?? INITIAL_CONSTRUCTION_STATE.view,
  };

  /** The highlight marks of the controls built once, taken away with the window. */
  const unmarks: (() => void)[] = [];
  // The quick row: search, the available line and gate tools, nations and papers.
  const quick = document.createElement('div');
  quick.className = 'on-toolrow';
  // The tools show their glyphs alone and tell their names in the tooltip; Papers keeps its label, so
  // it is found at a glance.
  for (const tool of CONSTRUCTION_TOOLS) {
    const control = button('on-button on-button--glyph', TOOL_GLYPH[tool]);
    control.setAttribute('aria-label', copy[tool]);
    if (deps.tools.includes(tool)) {
      setTip(control, deps.toolHints?.[tool] ?? copy[tool]);
      control.addEventListener('click', () => {
        deps.cue('confirm');
        suspend();
        deps.onPickTool(tool);
      });
    } else {
      control.disabled = true;
      setTip(control, `${copy[tool]}: ${copy.notInThisVersion}`);
    }
    const name = TOOL_CONTROLS[tool];
    if (name !== undefined) unmarks.push(deps.highlights.mark({ kind: 'control', control: name }, control));
    quick.append(control);
  }
  const papers = button(
    'on-button on-button--accent',
    `${GLYPH.papers}<span></span><span class="on-count"></span>`,
  );
  setTip(papers, copy.papersHint);
  const papersLabel = papers.querySelector('span');
  const papersCount = papers.querySelector('.on-count');
  if (papersLabel === null || !(papersCount instanceof HTMLElement))
    throw new Error('construction: papers button');
  papersLabel.textContent = copy.papers;
  papers.addEventListener('click', () => {
    deps.cue('confirm');
    showPage(state.page === 'papers' ? 'catalog' : 'papers');
  });

  // The nation switch, beside Papers since it turns both pages: one emblem per nation the seat may
  // build houses of, shown only when there is more than one.
  const nations = document.createElement('fieldset');
  nations.className = 'on-view on-nations';
  nations.innerHTML = `<legend class="on-sr"></legend>`;
  const nationsLegend = nations.querySelector('legend');
  if (nationsLegend !== null) nationsLegend.textContent = copy.nationLabel;
  nations.hidden = true;
  quick.append(nations, papers);
  const nationButtons = new Map<number, HTMLButtonElement>();
  let offered: readonly number[] = [deps.homeTribe];
  const shown = (): number => nationChoice(state.tribe, offered, deps.homeTribe).shown;
  const markNation = (): void => {
    const tribe = shown();
    for (const [id, control] of nationButtons) control.setAttribute('aria-pressed', String(id === tribe));
  };
  /** Paint the look `tribe` raises `typeId` as; false where it has none drawn. */
  const paintType = (
    image: HTMLImageElement,
    typeId: number | undefined,
    px: number,
    tribe: number,
  ): boolean => {
    const look = typeId === undefined ? undefined : deps.thumbs.lookOf(typeId, tribe);
    return look !== undefined && deps.thumbs.paint(image, look, px);
  };
  const nationButton = (tribe: number): HTMLButtonElement => {
    const name = tribeName(tribe);
    const control = button('on-view__button on-nation', PICTURE_SLOT);
    control.setAttribute('aria-label', name);
    setTip(control, formatMessage(copy.nationHint, { tribe: name }));
    const emblem = control.querySelector('img');
    if (emblem !== null && !paintType(emblem, deps.emblemType, NATION_ART_PX, tribe)) {
      emblem.outerHTML = `<span class="on-nation__initial" aria-hidden="true"></span>`;
      const initial = control.querySelector('.on-nation__initial');
      if (initial !== null) initial.textContent = name.slice(0, 1);
    }
    control.addEventListener('click', () => {
      deps.cue('confirm');
      showTribe(tribe);
    });
    return control;
  };
  // The list moves when a settler of another nation joins or the last one leaves, so it is rebuilt then.
  let offeredKey = '';
  const layoutNations = (): void => {
    const next = deps.buildTribes();
    const key = next.join(',');
    if (key === offeredKey) return;
    const before = shown();
    offeredKey = key;
    offered = next;
    const choice = nationChoice(state.tribe, offered, deps.homeTribe);
    for (const control of nationButtons.values()) control.remove();
    nationButtons.clear();
    for (const tribe of choice.nations) nationButtons.set(tribe, nationButton(tribe));
    nations.append(...nationButtons.values());
    nations.hidden = !choice.switchable;
    markNation();
    if (shown() !== before) relistTribe();
  };

  const searchField = document.createElement('label');
  searchField.className = 'on-res-field on-construction-search';
  searchField.innerHTML = `${GLYPH.search}<input type="search">`;
  const input = searchField.querySelector('input');
  if (input === null) throw new Error('construction: search field');
  const search = quietTextField(input);
  search.placeholder = copy.searchPlaceholder;
  search.setAttribute('aria-label', copy.search);
  search.addEventListener('input', () => {
    state = { ...state, query: search.value, scrollTop: 0 };
    showCategory('all');
    parchment.scrollTop = 0;
  });
  search.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      window.dismiss();
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    listedCards.find((card) => !card.element.hidden && !card.pick.disabled)?.pick.click();
  });

  quick.prepend(searchField);

  // The tabs, with the grid or list toggle at their right end; the papers page swaps the category
  // tabs for one back tab and keeps the toggle.
  const tabs = textTabStrip();
  const back = button('on-tab on-tab--back', `${GLYPH.back}<span></span>`);
  const backLabel = back.querySelector('span');
  if (backLabel !== null) backLabel.textContent = copy.catalog;
  back.addEventListener('click', () => {
    deps.cue('confirm');
    if (choosing !== null) {
      chooseHouse(null);
      return;
    }
    showPage('catalog');
    tabButtons.get(state.category)?.button.focus(); // the tab hid itself under the focus
  });
  tabs.append(back);
  const tabButtons = new Map<BuildingCategory, TextTab>();
  for (const tab of BUILDING_CATEGORIES) {
    const control = textTab(categoryCopy[tab.id]);
    control.button.addEventListener('click', () => {
      deps.cue('confirm');
      showCategory(tab.id);
    });
    tabButtons.set(tab.id, control);
    tabs.append(control.button);
  }
  const viewToggle = document.createElement('fieldset');
  viewToggle.className = 'on-view';
  viewToggle.innerHTML = `<legend class="on-sr"></legend>`;
  const legend = viewToggle.querySelector('legend');
  if (legend !== null) legend.textContent = copy.viewLabel;
  const viewButtons = new Map<CatalogueView, HTMLButtonElement>();
  for (const view of CATALOGUE_VIEWS) {
    const control = button('on-view__button', VIEW_GLYPH[view]);
    control.setAttribute('aria-pressed', 'false');
    setTip(control, view === 'grid' ? copy.gridView : copy.listView);
    control.addEventListener('click', () => {
      deps.cue('confirm');
      showView(view);
      deps.onViewChange?.(view);
    });
    viewButtons.set(view, control);
    viewToggle.append(control);
  }
  tabs.append(viewToggle);

  // The parchment: the open cards, the locked cards under their own note, or the empty note.
  const parchment = document.createElement('div');
  parchment.className = 'on-parchment on-catalog';
  const note = (text: string): { note: HTMLElement; label: HTMLElement; count: HTMLElement } => {
    const element = document.createElement('p');
    element.className = 'on-parchment__note';
    element.innerHTML = `<span></span><span class="on-parchment__count"></span>`;
    const [label, count] = element.querySelectorAll('span');
    if (!(label instanceof HTMLElement) || !(count instanceof HTMLElement))
      throw new Error('construction: note');
    label.textContent = text;
    return { note: element, label, count };
  };
  const openNote = note(copy.availableNow);
  const openGrid = document.createElement('div');
  openGrid.className = 'on-build-grid';
  const lockedNote = note(copy.locked);
  lockedNote.note.classList.add('on-parchment__note--locked');
  lockedNote.count.textContent = '';
  const lockedGrid = document.createElement('div');
  lockedGrid.className = 'on-build-grid';
  const empty = document.createElement('div');
  empty.className = 'on-catalog__empty';
  empty.innerHTML = `<strong></strong><span></span>`;
  const [emptyTitle, emptyText] = empty.children;
  if (emptyTitle !== undefined) emptyTitle.textContent = copy.emptyTitle;
  if (emptyText !== undefined) emptyText.textContent = copy.emptyText;
  const emptyTab = document.createElement('p');
  emptyTab.className = 'on-catalog__empty';
  emptyTab.textContent = copy.emptyCategory;
  parchment.append(openNote.note, openGrid, lockedNote.note, lockedGrid, empty, emptyTab);
  // Kept live: a hidden element reads its scroll as 0, so the close cannot read it back.
  parchment.addEventListener('scroll', () => {
    state = { ...state, scrollTop: parchment.scrollTop };
  });

  // The papers page: the plans under their own note, or the empty note saying where papers come from
  // or that the game bans them.
  const plans = document.createElement('div');
  plans.className = 'on-parchment on-catalog';
  const plansNote = note(copy.plans);
  const plansGrid = document.createElement('div');
  plansGrid.className = 'on-build-grid';
  const plansEmpty = document.createElement('div');
  plansEmpty.className = 'on-catalog__empty';
  plansEmpty.innerHTML = `<strong></strong><span></span>`;
  const [plansEmptyTitle, plansEmptyText] = plansEmpty.children;
  if (plansEmptyTitle !== undefined) plansEmptyTitle.textContent = copy.papersEmptyTitle;
  plans.append(plansNote.note, plansGrid, plansEmpty);
  window.body.append(quick, tabs, parchment, plans);
  window.onDismiss(() => {
    state = { ...state, suspended: false };
  });

  // One card per nation and entry, built once; a tick moves the shown nation's cards between the grids
  // and marks their slots. Another nation's cards stay built while away, so switching back is cheap.
  const cards = new Map<string, Card>();
  const cardKey = (tribe: number, typeId: number): string => `${tribe}:${typeId}`;
  let listedCards: Card[] = [];
  const buildCard = (row: CatalogueRow, tribe: number): Card => {
    const { entry } = row;
    const element = document.createElement('article');
    element.className = 'on-bcard';
    element.dataset.category = row.category;
    element.innerHTML = buildingCardMarkup({
      title: entry.label,
      cost: entry.cost.map((line) => line.amount),
      thumb: PICTURE_SLOT,
      helpLabel: formatMessage(copy.help, { name: entry.label }),
    });
    const pick = element.querySelector('.on-bcard__pick');
    const thumb = element.querySelector('img');
    const help = element.querySelector('.on-bcard__help');
    if (!(pick instanceof HTMLButtonElement) || thumb === null || !(help instanceof HTMLButtonElement)) {
      throw new Error('construction: card markup');
    }
    if (!paintType(thumb, entry.typeId, THUMB_BOX_PX, tribe)) thumb.outerHTML = GLYPH.house;
    setTip(help, copy.helpHint);
    const slots = [...element.querySelectorAll('.on-cost__slot')].flatMap((slot, index) => {
      const line = entry.cost[index];
      if (!(slot instanceof HTMLElement) || line === undefined) return [];
      const frame = slot.querySelector('.on-good__frame');
      const goodId = deps.goodIdOf(line.goodType);
      if (frame instanceof HTMLElement && goodId !== undefined) {
        void goodIconPicture(goodId, deps.pack, null).then((source) => {
          if (!disposed && source !== null) frame.style.cssText = goodIconStyle(source, COST_ICON_BOX_PX);
        });
      }
      return [{ element: slot, goodType: line.goodType, short: null, have: 0 }];
    });
    pick.addEventListener('click', () => {
      const house = deps.houseLooks(entry.typeId, tribe)[0];
      if (house === undefined) return;
      deps.cue('confirm');
      setPicked(entry.typeId);
      suspend();
      deps.onPick(house);
    });
    help.addEventListener('click', () => {
      deps.cue('confirm');
      deps.onHelp(entry.typeId);
    });
    const unmark = deps.highlights.mark({ kind: 'building', houseType: entry.typeId }, element);
    return { row, tribe, element, pick, slots, unmark };
  };

  const setPicked = (typeId: number | null): void => {
    state = { ...state, picked: typeId };
    for (const card of cards.values()) {
      if (!card.pick.disabled)
        card.pick.setAttribute('aria-pressed', String(card.row.entry.typeId === typeId));
    }
  };

  // A card of the plans page: a house's picture with the house's "?", or the house glyph where the card
  // names no house.
  const buildPlanPageCard = (card: {
    readonly title: string;
    readonly effect: string;
    readonly tally: string;
    readonly house: number | null;
    /** The look the card pictures; absent, the house glyph stands in. */
    readonly look: number | undefined;
    readonly onPick: () => void;
  }): HTMLElement => {
    const { house } = card;
    const element = document.createElement('article');
    element.className = 'on-bcard on-bcard--paper';
    element.innerHTML = paperCardMarkup({
      title: card.title,
      effect: card.effect,
      tally: card.tally,
      thumb: house === null ? GLYPH.house : PICTURE_SLOT,
      ...(house === null ? {} : { helpLabel: formatMessage(copy.help, { name: deps.buildingLabel(house) }) }),
    });
    const pick = element.querySelector('.on-bcard__pick');
    if (!(pick instanceof HTMLButtonElement)) throw new Error('construction: plan card markup');
    const thumb = element.querySelector('img');
    if (
      thumb !== null &&
      (house === null || card.look === undefined || !deps.thumbs.paint(thumb, card.look, THUMB_BOX_PX))
    ) {
      thumb.outerHTML = GLYPH.house;
    }
    pick.addEventListener('click', () => {
      deps.cue('confirm');
      card.onPick();
    });
    const help = element.querySelector('.on-bcard__help');
    if (help instanceof HTMLButtonElement && house !== null) {
      setTip(help, copy.helpHint);
      help.addEventListener('click', () => {
        deps.cue('confirm');
        deps.onHelp(house);
      });
    }
    return element;
  };

  // A held plan. A named house goes to placement at once, so the window hides for it, unless it may
  // stand as more than one house; a place-any plan turns the window to the catalogue, where the next
  // pick spends it.
  const buildPaperCard = (card: PaperCard, tribe: number): HTMLElement => {
    const { house } = card;
    const offered = house === null ? [] : deps.houseLooks(house, tribe);
    const element = buildPlanPageCard({
      title: deps.paperLabel(card.paper),
      effect: copy.paperEffect[card.paper.kind],
      tally: card.count > 1 ? formatMessage(copy.tally, { count: card.count }) : '',
      house,
      look: offered[0]?.look,
      onPick: () => {
        if (offered.length > 1) {
          chooseHouse(card);
          return;
        }
        const look = offered[0];
        if (house !== null && look === undefined) {
          // The shown nation builds no look of the plan's house.
          deps.cue('fail');
          return;
        }
        if (house === null) showPage('catalog');
        else suspend();
        deps.onPickPaper(card.paper, look ?? null);
      },
    });
    if (house === null) element.classList.add('on-bcard--any');
    return element;
  };

  // One look a plan may stand as: the house's name over its picture. The original names every record of
  // a type alike, so the pictures tell them apart.
  const buildHouseChoiceCard = (card: PaperCard, look: HouseLook) =>
    buildPlanPageCard({
      title: deps.buildingLabel(look.typeId),
      effect: '',
      tally: '',
      house: look.typeId,
      look: look.look,
      onPick: () => {
        suspend();
        deps.onPickPaper(card.paper, look);
      },
    });

  // The plans follow the tick and the nation: a found or spent plan relists the page and recounts the
  // button, and a nation switch pictures them in the chosen nation's houses. While a plan's houses are
  // listed to choose from, the page shows them instead, until the plan is gone.
  let shownPlans: string | null = null;
  let choosing: PaperCard | null = null;
  /** The held plan `plan` names and the looks it may stand as; undefined once it is spent or when its
   *  house has at most one look for `tribe`. */
  const houseChoiceOf = (plan: PaperCard, listed: readonly PaperCard[], tribe: number) => {
    const card = listed.find((c) => c.paper.kind === plan.paper.kind && c.paper.param === plan.paper.param);
    if (card === undefined || card.house === null) return undefined;
    const looks = deps.houseLooks(card.house, tribe);
    return looks.length > 1 ? { card, looks } : undefined;
  };
  const layoutPapers = (): void => {
    const emptyText = deps.papersBanned() ? copy.papersBannedText : copy.papersEmptyText;
    if (plansEmptyText !== undefined && plansEmptyText.textContent !== emptyText) {
      plansEmptyText.textContent = emptyText;
    }
    const listed = paperCards(deps.papers());
    const tribe = shown();
    const choice = choosing === null ? undefined : houseChoiceOf(choosing, listed, tribe);
    if (choice === undefined) choosing = null;
    const key = `${tribe}|${paperCardsKey(listed)}|${choice?.looks.map((house) => house.look).join(',') ?? ''}`;
    if (key === shownPlans) return;
    shownPlans = key;
    const count = plansCount(listed);
    if (choice !== undefined) {
      const { card, looks } = choice;
      plansGrid.replaceChildren(...looks.map((look) => buildHouseChoiceCard(card, look)));
      plansNote.label.textContent = copy.chooseHouse;
      plansNote.count.textContent = '';
    } else {
      plansGrid.replaceChildren(...listed.map((card) => buildPaperCard(card, tribe)));
      plansNote.label.textContent = copy.plans;
      plansNote.count.textContent = String(count);
    }
    if (backLabel !== null) backLabel.textContent = choice === undefined ? copy.catalog : copy.plans;
    plansNote.note.hidden = listed.length === 0;
    plansGrid.hidden = listed.length === 0;
    plansEmpty.hidden = listed.length > 0;
    papersCount.textContent = String(count);
    papersCount.hidden = count === 0;
  };
  /** List a plan's houses to choose from, or (null) the plans again; the relisted grid takes the focus
   *  its pressed card had. */
  const chooseHouse = (card: PaperCard | null): void => {
    choosing = card;
    layoutPapers();
    plansGrid.querySelector<HTMLButtonElement>('.on-bcard__pick')?.focus();
  };

  const showPage = (page: ConstructionPage): void => {
    state = { ...state, page };
    if (choosing !== null) {
      choosing = null;
      layoutPapers();
    }
    const onPapers = page === 'papers';
    papers.setAttribute('aria-pressed', String(onPapers));
    searchField.hidden = onPapers;
    back.hidden = !onPapers;
    for (const tab of tabButtons.values()) tab.button.hidden = onPapers;
    parchment.hidden = onPapers;
    plans.hidden = !onPapers;
    // Hidden, the parchment forgot its scroll; the state kept it.
    if (!onPapers && window.isOpen()) parchment.scrollTop = state.scrollTop;
  };

  // The category filter hides cards; a note goes with its grid when nothing of it is shown.
  const showCategory = (category: BuildingCategory): void => {
    state = { ...state, category };
    for (const [id, tab] of tabButtons) selectTextTab(tab, id === category);
    let open = 0;
    let locked = 0;
    const words = searchWords(state.query);
    for (const card of listedCards) {
      card.element.hidden =
        (category !== 'all' && card.row.category !== category) || !hasWords(card.row.entry.label, words);
      if (card.element.hidden) continue;
      if (card.pick.disabled) locked += 1;
      else open += 1;
    }
    openNote.count.textContent = String(open);
    lockedNote.count.textContent = String(locked);
    emptyTab.textContent = state.query.trim() ? copy.noMatches : copy.emptyCategory;
    openNote.note.hidden = open === 0;
    openGrid.hidden = open === 0;
    lockedNote.note.hidden = locked === 0;
    lockedGrid.hidden = locked === 0;
    empty.hidden = listedCards.length > 0;
    emptyTab.hidden = listedCards.length === 0 || open + locked > 0;
  };

  const showView = (view: CatalogueView): void => {
    state = { ...state, view };
    parchment.dataset.view = view;
    plans.dataset.view = view;
    for (const [id, control] of viewButtons) control.setAttribute('aria-pressed', String(id === view));
  };

  // Availability: cards keep their order inside each grid; a discovery moves a card up into the open
  // grid, a script's ban drops it, a nation switch lists that nation's cards, and the tab counts follow.
  let shownAvailability = '';
  const layoutCards = (): boolean => {
    const tribe = shown();
    // A type the shown nation builds no look of is no card of its catalogue.
    const partition = partitionCatalogue(
      deps.entries.filter((entry) => deps.houseLooks(entry.typeId, tribe).length > 0),
      tribe,
    );
    const key = `${tribe}|${availabilityKey(partition)}`;
    if (key === shownAvailability) return false;
    shownAvailability = key;
    const listed = new Set<string>();
    listedCards = [];
    const place = (rows: readonly CatalogueRow[], grid: HTMLElement, locked: boolean): void => {
      for (const row of rows) {
        const id = cardKey(tribe, row.entry.typeId);
        let card = cards.get(id);
        if (card === undefined) {
          card = buildCard(row, tribe);
          cards.set(id, card);
        }
        listed.add(id);
        listedCards.push(card);
        card.element.classList.toggle('on-bcard--locked', locked);
        card.pick.disabled = locked;
        if (locked) card.pick.removeAttribute('aria-pressed');
        else card.pick.setAttribute('aria-pressed', String(row.entry.typeId === state.picked));
        grid.append(card.element);
      }
    };
    place(partition.open, openGrid, false);
    place(partition.locked, lockedGrid, true);
    for (const [id, card] of cards) {
      if (listed.has(id)) continue;
      card.element.remove();
      if (card.tribe !== tribe) continue;
      card.unmark();
      cards.delete(id);
    }
    const counts = tabCounts(partition.open);
    for (const [id, tab] of tabButtons) tab.count.textContent = String(counts[id]);
    openNote.count.textContent = String(partition.open.length);
    lockedNote.count.textContent = String(partition.locked.length);
    return true;
  };

  const markStocks = (model: HudModel): void => {
    const stock = new Map(model.stocks.map((line) => [line.goodType, line.amount]));
    const stockOf = (goodType: number): number => stock.get(goodType) ?? 0;
    for (const card of listedCards) {
      const slots = costSlots(card.row.entry.cost, stockOf);
      for (const [index, slot] of card.slots.entries()) {
        const line = slots[index];
        if (line === undefined) continue;
        // A covered line's tooltip names the good and the amount alone, so only a short one follows the stock.
        if (slot.short === line.short && (!line.short || slot.have === line.have)) continue;
        slot.short = line.short;
        slot.have = line.have;
        const name = deps.goodLabel(line.goodType);
        setTip(
          slot.element,
          line.short
            ? formatMessage(copy.costShort, { name, have: line.have, amount: line.amount })
            : formatMessage(copy.costLine, { name, amount: line.amount }),
        );
        slot.element.classList.toggle('on-cost__slot--short', line.short);
      }
    }
  };

  // The tick moves availability, papers and stocks, and their answers land a frame or more later, so the
  // listing follows the model and the answers' version; a frame that moves neither costs nothing.
  let model: HudModel | null = null;
  let shownModel: HudModel | null = null;
  let shownAnswers = -1;
  /** When the entries' availability was last read, and whether a tick or an answer came since. */
  let availabilityReadAt = Number.NEGATIVE_INFINITY;
  let availabilityDue = false;
  /** Reads availability afresh; true when the cards were laid out again, which already shows the category. */
  const relist = (): boolean => {
    availabilityDue = false;
    availabilityReadAt = performance.now();
    const relaid = layoutCards();
    if (relaid) showCategory(state.category);
    return relaid;
  };
  // Both pages follow the nation; the new nation's cards get the stock marks the old ones had.
  const relistTribe = (): void => {
    relist();
    layoutPapers();
    if (model !== null) markStocks(model);
  };
  const showTribe = (tribe: number): void => {
    state = { ...state, tribe: tribe === deps.homeTribe ? null : tribe };
    markNation();
    if (window.isOpen()) relistTribe();
  };
  const present = (): void => {
    const answers = deps.answersVersion();
    if (model !== shownModel || answers !== shownAnswers) {
      shownModel = model;
      shownAnswers = answers;
      availabilityDue = true;
      layoutNations();
      if (performance.now() - availabilityReadAt >= AVAILABILITY_REFRESH_MS) relist();
      layoutPapers();
      if (model !== null) markStocks(model);
    } else if (availabilityDue && performance.now() - availabilityReadAt >= AVAILABILITY_REFRESH_MS) {
      relist();
      if (model !== null) markStocks(model);
    }
  };

  const placeWindow = centralWindowPlacer(window, deps.plane, CONSTRUCTION_WINDOW_W);
  const open = (resumePlacement = false): void => {
    if (!resumePlacement) {
      showPage('catalog');
      search.value = '';
      state = { ...state, query: '', category: 'all', scrollTop: 0 };
    }
    layoutNations();
    if (!relist()) showCategory(state.category);
    layoutPapers();
    shownModel = null;
    present();
    window.open();
    placeWindow(); // the catalogue needs its height bound before a kept scroll can land
    parchment.scrollTop = state.scrollTop;
    if (!resumePlacement) search.focus({ preventScroll: true });
  };
  // A close from any path also forgets a pending resume: another window opened over a placement
  // takes the window's place, and the placement's cancel then leaves it away (one window at a time).
  const close = (): void => {
    state = { ...state, suspended: false };
    tips.hide();
    window.close();
  };
  const suspend = (): void => {
    if (!window.isOpen()) return;
    state = { ...state, suspended: true };
    tips.hide();
    window.close();
  };
  const resume = (): void => {
    if (!state.suspended) return;
    state = { ...state, suspended: false };
    open(true);
    const picked =
      state.page === 'catalog' && state.picked !== null
        ? cards.get(cardKey(shown(), state.picked))
        : undefined;
    if (picked !== undefined && !picked.pick.disabled) picked.pick.focus();
  };
  // Build cards and rasterize their thumbnails during HUD boot, before the game loop starts.
  // Opening still checks availability so discoveries and bans made since boot are reflected.
  layoutNations();
  layoutCards();
  showCategory(state.category);
  showView(state.view);
  showPage(state.page);

  return {
    isOpen: window.isOpen,
    toggle: () => (window.isOpen() ? close() : open()),
    close,
    place: () => {
      placeWindow();
      tips.refresh();
    },
    update: (next) => {
      model = next;
      if (window.isOpen()) present();
    },
    suspend,
    resume,
    onDismiss: window.onDismiss,
    dispose: () => {
      disposed = true;
      for (const unmark of unmarks) unmark();
      for (const card of cards.values()) card.unmark();
      tips.dispose();
      window.dispose();
    },
  };
}
