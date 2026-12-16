import { loadRealTerrain } from '@open-northland/content/map/terrain';
import { loadHumanSpriteSheet, syntheticSpriteSheet } from '@open-northland/content/sprite-sheet/index';
import { floatParam, intParam } from '@open-northland/platform/url-params';
import {
  buildHud,
  buildSpriteScene,
  createPixiApp,
  layoutHud,
  placeHud,
  WorldRenderer,
} from '@open-northland/render';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { personJobResolver } from '@open-northland/world/game/snapshot/index';
import { runDemoWorld, terrainSceneFor } from '@open-northland/world/game/world/index';
import { cameraFor } from '@open-northland/world-view/camera/index';
import { standingLooks } from '@open-northland/world-view/runtime/world/sheet';
import { hudLabels } from '../view/projections/index.js';

/**
 * The deterministic headless render entry the screenshot harness waits on: advance N ticks at seed S,
 * draw one frame, then signal ready, with no `requestAnimationFrame` loop.
 *
 * The same `?shot&seed=…&ticks=…` produces the same draw list, but the GPU rasteriser still varies the
 * pixels, so the output is eyeballed for gross correctness and never byte-compared.
 */

/** Set on `window` once the single frame has been drawn, so Playwright can wait deterministically. */
declare global {
  interface Window {
    __opennorthlandShotReady?: boolean;
  }
}

const CANVAS_W = 960;
const CANVAS_H = 540;

/** Returns once the frame is on the GPU and the ready flag is set. */
export async function renderShot(canvas: HTMLCanvasElement): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const seed = intParam(params, 'seed', 7);
  const ticks = intParam(params, 'ticks', 20);

  // The grass strip, so `npm run shot` stays reproducible without the gitignored maps. Owned rather
  // than neutral, so the HUD panel below has a seat to aggregate.
  const sim = runDemoWorld(seed, ticks, { owner: HUMAN_PLAYER });
  const snap = sim.snapshot();
  const terrainGrid = terrainSceneFor();

  const app = await createPixiApp(canvas, CANVAS_W, CANVAS_H);
  // `?atlas=real` binds the decoded human-body atlas; `?atlas` or `?atlas=synthetic` exercises the
  // textured-sprite path without copyrighted data. Absent, sprites draw as placeholder geometry, the
  // byte-reproducible default the committed shot PNG depends on.
  const sheet =
    params.get('atlas') === 'real'
      ? await loadHumanSpriteSheet([], undefined, [], { content: sim.content, load: standingLooks(snap) })
      : wantsSyntheticAtlas(params)
        ? syntheticSpriteSheet()
        : undefined;
  // `?zoom=N` magnifies and re-centres on the sprites, so a human can judge a decoded bob's pixels.
  const camera = cameraFor(buildSpriteScene(snap), floatParam(params, 'zoom', 1), CANVAS_W, CANVAS_H);
  // `?terrain` draws the ground from decoded `text_*.pcx` textures through the approximated
  // typeId-to-pattern map. Absent, terrain stays the flat-tint default the committed PNG depends on.
  const terrain = params.has('terrain') ? await loadRealTerrain() : undefined;

  const renderer = new WorldRenderer(app, { sheet });
  renderer.setTerrain(terrainGrid, terrain);
  // `?hud=0` gives a clean sprite-inspection frame. The sim's tick draws the tick-driven animation for
  // this exact step.
  const hud =
    params.get('hud') !== '0'
      ? {
          placement: placeHud(
            layoutHud(buildHud(snap, HUMAN_PLAYER, undefined, personJobResolver(sim.content)), hudLabels()),
            'top-left',
            {
              width: CANVAS_W,
              height: CANVAS_H,
            },
          ),
        }
      : undefined;
  renderer.update({ snapshot: snap, camera, tick: snap.tick, hud });

  window.__opennorthlandShotReady = true;
}

function wantsSyntheticAtlas(params: URLSearchParams): boolean {
  if (!params.has('atlas')) return false;
  const v = params.get('atlas');
  return v === '' || v === 'synthetic' || v === '1' || v === 'true';
}
