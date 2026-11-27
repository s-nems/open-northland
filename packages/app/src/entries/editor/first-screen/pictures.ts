import { patternSrcRect } from '@open-northland/render';
import type { ContentIr } from '../../../content/ir/rows.js';
import { buildGroundPatternIndex } from '../../../content/map/terrain.js';
import { contentUrl } from '../../../content/url.js';
import { createStaticPictures } from '../../../hud/dom/static-picture.js';
import { groundRulesOf } from '../view/scene.js';
import { DEFAULT_GROUND } from './request.js';

/** The picture's size in px, an editor design value. */
const PICTURE = { width: 360, height: 150 } as const;
/** A hex of the editor's grid at full zoom: half a cell wide, a row step tall (UI.md "View layers"). */
const HEX = { width: 34, height: 38 } as const;
const GRID_INK = 'rgba(16, 20, 18, 0.28)';
const FRAME_INK = 'rgba(239, 210, 143, 0.85)';
const FRAME_DASH = [6, 4] as const;
const FRAME_INSET = 1.5;

const pictures = createStaticPictures();

/**
 * „Pusta mapa”: a piece of the ground a new map starts as, drawn from the content's own texture of
 * that ground, under the hex grid the editor shows and a dashed frame, as a page of the map still to
 * paint. Null where the content holds no such ground or its page did not load.
 */
export async function blankMapPicture(ir: ContentIr): Promise<string | null> {
  const rules = groundRulesOf(ir);
  const pattern = buildGroundPatternIndex(ir).get(rules.patternAt(rules.rankOf(DEFAULT_GROUND), 0, 0));
  if (pattern === undefined) return null;
  const page = new Image();
  page.src = contentUrl(`/textures/${pattern.pageKey}.png`);
  try {
    await page.decode();
  } catch {
    return null;
  }
  const rect = patternSrcRect(pattern.coordsA, pattern.coordsB);
  const piece = await createImageBitmap(page, rect.x, rect.y, Math.max(1, rect.w), Math.max(1, rect.h));
  try {
    return (
      pictures.picture(`blank:${pattern.pageKey}`, PICTURE.width, PICTURE.height, (ctx) => {
        const ground = ctx.createPattern(piece, 'repeat');
        if (ground !== null) {
          ctx.fillStyle = ground;
          ctx.fillRect(0, 0, PICTURE.width, PICTURE.height);
        }
        ctx.strokeStyle = GRID_INK;
        ctx.lineWidth = 1;
        ctx.beginPath();
        // Two families of lines, each a hex's slope, cross into the grid's diamonds.
        const rise = PICTURE.height * (HEX.width / 2 / (HEX.height / 2));
        for (let x = -rise; x < PICTURE.width + rise; x += HEX.width) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x + rise, PICTURE.height);
          ctx.moveTo(x, PICTURE.height);
          ctx.lineTo(x + rise, 0);
        }
        ctx.stroke();
        ctx.strokeStyle = FRAME_INK;
        ctx.setLineDash([...FRAME_DASH]);
        ctx.strokeRect(
          FRAME_INSET,
          FRAME_INSET,
          PICTURE.width - 2 * FRAME_INSET,
          PICTURE.height - 2 * FRAME_INSET,
        );
      })?.url ?? null
    );
  } finally {
    piece.close();
  }
}
