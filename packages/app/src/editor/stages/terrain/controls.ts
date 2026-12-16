import { HEIGHT_RANGE, ROAD_WIDTH, SMOOTH_TARGETS, STRENGTHS } from '@open-northland/editor/terrain';
import { formatMessage } from '@open-northland/i18n';
import { ROAD_GROUND_PATTERN } from '@open-northland/render/data';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import type { Tile } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { KEY_ATTRIBUTE } from '../../controls/control-key.js';
import { noteLine } from '../../controls/note.js';
import { createNumberField } from '../../controls/number-field.js';
import { createSlider } from '../../controls/slider.js';
import { createBrushRows } from '../../controls/tool-card/brush-rows.js';
import { controlRow, switchRow } from '../../controls/tool-card/rows.js';
import { walkStripWithArrows } from '../../controls/walk.js';
import { type BannerPick, focusBack } from '../../shell/map/armed.js';
import { roadKindName, type TerrainOptions } from './options.js';
import { roadBlockersText } from './road-blockers.js';

const ENTER_KEY = 'Enter';

/** The keys of the tools' controls, which find each again whatever the order they are laid in. */
export const TERRAIN_KEYS = {
  roadMode: 'terrain.road.mode',
  roadKind: 'terrain.road.kind',
  roadWidth: 'terrain.road.width',
  lift: 'terrain.lift',
  strength: 'terrain.strength',
  height: 'terrain.height',
  smooth: 'terrain.smooth',
  protect: 'terrain.protect',
  landOnly: 'terrain.landOnly',
} as const;

export interface TerrainControlsDeps {
  readonly words: EditorMessages['terrain'];
  /** The words every brush of the editor shares. */
  readonly brush: EditorMessages['shell']['brush'];
  readonly arm: (pick: BannerPick) => void;
  /** The height of the map at the vertex nearest a node. */
  readonly heightAt: (node: Tile) => number | undefined;
  readonly options: () => TerrainOptions;
  readonly choose: (next: Partial<TerrainOptions>) => void;
  /** The road kinds of the content besides stone, by ground pattern. */
  readonly roadKinds: readonly string[];
}

/** The options of the Terrain tools as controls, each block shown for the tools it serves. */
export interface TerrainControls {
  /** „Droga”: lay or remove, its kind, its width, and what its marks on the map mean. */
  readonly road: HTMLElement;
  readonly lift: HTMLElement;
  readonly strength: HTMLElement;
  /** The height „Wyrównaj” levels to, typed, slid or picked from the map. */
  readonly height: HTMLElement;
  readonly smooth: HTMLElement;
  readonly brushSize: HTMLElement;
  readonly brushShape: HTMLElement;
  readonly protect: HTMLElement;
  readonly landOnly: HTMLElement;
  /** Show `options`. */
  show(options: TerrainOptions): void;
}

export function createTerrainControls(deps: TerrainControlsDeps): TerrainControls {
  const { words, choose } = deps;
  const roadMode = createSegmented(['lay', 'remove'] as const, words.road.mode, (road) => choose({ road }));
  const syncRoadKeys = walkStripWithArrows(roadMode.element);
  // The stone road goes by its own ground pattern here, and by null in the options.
  const kindKeys = [ROAD_GROUND_PATTERN, ...deps.roadKinds];
  const roadKind = createSegmented(kindKeys, words.road.kind, (kind) =>
    choose({ roadKind: kind === ROAD_GROUND_PATTERN ? null : kind }),
  );
  const syncKindKeys = walkStripWithArrows(roadKind.element);
  roadMode.element.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.roadMode);
  roadKind.element.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.roadKind);
  const kindRow = controlRow(words.road.kind, roadKind.element);
  setTip(kindRow, words.road.kindTip);
  // A content of one road has nothing to choose.
  kindRow.hidden = deps.roadKinds.length === 0;
  const kindModels = Object.fromEntries(kindKeys.map((kind) => [kind, { label: roadKindName(words, kind) }]));
  const roadWidth = createSlider(words.road.width, words.road.widthTip, { ...ROAD_WIDTH, step: 1 }, (value) =>
    choose({ roadWidth: value }),
  );
  roadWidth.input.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.roadWidth);
  const roadNote = noteLine(words.road.note);
  const roadLegend = element('ul', 'editor-terrain__legend');
  for (const [look, text] of [
    ['laid', words.road.legendLaid],
    ['waiting', formatMessage(words.road.legendWaiting, { blockers: roadBlockersText(words.road, null) })],
  ] as const) {
    const line = element('li', `editor-terrain__legend-${look}`);
    write(line, text);
    roadLegend.append(line);
  }
  const roadBox = element('div', 'editor-terrain__section');
  roadBox.append(
    controlRow(words.road.mode, roadMode.element),
    kindRow,
    roadWidth.element,
    roadNote,
    roadLegend,
  );

  const lift = createSegmented(['raise', 'lower'] as const, words.lift.label, (next) =>
    choose({ lift: next }),
  );
  const syncLiftKeys = walkStripWithArrows(lift.element);
  lift.element.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.lift);
  const liftRow = controlRow(words.lift.label, lift.element);
  setTip(liftRow, words.lift.tip);

  const strength = createSlider(
    words.strength,
    words.strengthTip,
    { least: STRENGTHS[0] ?? 1, most: STRENGTHS[STRENGTHS.length - 1] ?? 1, step: 1 },
    (value) => choose({ strength: STRENGTHS.find((known) => known === value) ?? deps.options().strength }),
  );
  strength.input.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.strength);
  const heightTip = formatMessage(words.heightTip, { min: HEIGHT_RANGE.least, max: HEIGHT_RANGE.most });
  const height = createSlider(words.height, heightTip, { ...HEIGHT_RANGE, step: 1 }, (value) =>
    choose({ height: value }),
  );
  height.input.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.height);
  const pickHeight = button('on-button editor-terrain__pick');
  write(pickHeight, words.pickHeight);
  setTip(pickHeight, words.pickHeightTip);
  const takeHeight = (at: Tile): void => {
    choose({ height: deps.heightAt(at) ?? deps.options().height });
    focusBack(pickHeight);
  };
  pickHeight.addEventListener('click', () =>
    deps.arm({
      purpose: words.pickingHeight,
      mouse: words.mouse.pickHeight,
      drag: null,
      stays: false,
      picked: (at) => takeHeight(at),
      enter: (at) => takeHeight(at),
      cancelled: () => focusBack(pickHeight),
    }),
  );
  const exactHeight = createNumberField(
    words.heightExact,
    heightTip,
    HEIGHT_RANGE,
    formatMessage(words.heightRefused, { min: HEIGHT_RANGE.least, max: HEIGHT_RANGE.most }),
    (value) => choose({ height: value }),
  );
  const heightLine = element('div', 'editor-terrain__height');
  heightLine.append(height.element, exactHeight.input);
  const heightBox = element('div', 'editor-terrain__section');
  heightBox.append(heightLine, exactHeight.note, pickHeight);

  const smoothTarget = createSegmented(SMOOTH_TARGETS, words.smooth.label, (next) =>
    choose({ smoothTarget: next }),
  );
  const syncSmoothKeys = walkStripWithArrows(smoothTarget.element);
  smoothTarget.element.setAttribute(KEY_ATTRIBUTE, TERRAIN_KEYS.smooth);
  const smoothRow = controlRow(words.smooth.label, smoothTarget.element);
  setTip(smoothRow, words.smooth.tip);

  const brush = createBrushRows(deps.brush, {
    size: (size) => choose({ size }),
    shape: (shape) => choose({ shape }),
  });
  // A switch takes Enter: Space grabs the map.
  const switchTip = (tip: string): string => formatMessage(words.toolTip, { tip, key: ENTER_KEY });
  const protect = switchRow(words.protect, switchTip(words.protectTip), TERRAIN_KEYS.protect, (next) =>
    choose({ protect: next }),
  );
  const landOnly = switchRow(
    words.tint.landOnly,
    switchTip(words.tint.landOnlyTip),
    TERRAIN_KEYS.landOnly,
    (next) => choose({ landOnly: next }),
  );
  setTip(landOnly.row, switchTip(words.tint.landOnlyTip));

  return {
    road: roadBox,
    lift: liftRow,
    strength: strength.element,
    height: heightBox,
    smooth: smoothRow,
    brushSize: brush.size,
    brushShape: brush.shape,
    protect: protect.row,
    landOnly: landOnly.row,
    show(options) {
      roadMode.update({ lay: { label: words.road.lay }, remove: { label: words.road.remove } }, options.road);
      syncRoadKeys();
      roadKind.update(kindModels, options.roadKind ?? ROAD_GROUND_PATTERN);
      syncKindKeys();
      lift.update({ raise: { label: words.lift.raise }, lower: { label: words.lift.lower } }, options.lift);
      syncLiftKeys();
      roadWidth.show(options.roadWidth);
      strength.show(options.strength);
      smoothTarget.update(
        { mean: { label: words.smooth.mean }, plane: { label: words.smooth.plane } },
        options.smoothTarget,
      );
      syncSmoothKeys();
      height.show(options.height);
      exactHeight.show(options.height);
      brush.show(options.size, options.shape);
      protect.control.update(options.protect, true);
      landOnly.control.update(options.landOnly, true);
    },
  };
}
