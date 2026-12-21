import { messages } from '@open-northland/i18n';
import { TILE_HALF_H, TILE_HALF_W } from '@open-northland/render';
import { setTip } from '@open-northland/ui/parts/dom';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import type { KitPiece } from '@open-northland/world-view/placement/wall-pieces';

/** Joint units per half-cell node along a row and per map row down, as the joints count them. */
const JOINT_UNITS = 4;
/** The icon's half extent in its own units, and the world px it spans: a straight piece ends 95 px out. */
const ICON_HALF = 12;
const ICON_REACH_PX = 100;
/** Of the line between a gate's ends, the middle part its doors take. */
const GATE_GAP = 0.36;
/** A gate post's radius, in icon units. */
const POST_RADIUS = 1.8;
/** Icon coordinates keep one decimal. */
const DECIMALS = 10;

const round = (value: number): number => Math.round(value * DECIMALS) / DECIMALS;

/**
 * A plan of `piece` as the map shows it, drawn from its joints: a straight piece as a line between its
 * ends, a corner as two arms meeting at its anchor, a gate as a line broken by two posts.
 */
export function wallPieceIcon(piece: KitPiece): string {
  const scale = ICON_HALF / ICON_REACH_PX;
  const ends = piece.joints.map((joint) => ({
    x: round(((joint.q * TILE_HALF_W) / JOINT_UNITS) * scale),
    y: round(((joint.r * TILE_HALF_H) / JOINT_UNITS) * scale),
  }));
  const [a, b] = ends;
  if (a === undefined || b === undefined) return '';
  let marks: string;
  if (piece.shape === 'corner') {
    marks = `<path d="M${a.x} ${a.y}L0 0L${b.x} ${b.y}"/>`;
  } else if (piece.shape === 'gate') {
    const at = (t: number) => ({ x: round(a.x + (b.x - a.x) * t), y: round(a.y + (b.y - a.y) * t) });
    const p = at((1 - GATE_GAP) / 2);
    const q = at((1 + GATE_GAP) / 2);
    marks =
      `<path d="M${a.x} ${a.y}L${p.x} ${p.y}M${q.x} ${q.y}L${b.x} ${b.y}"/>` +
      `<path class="on-piece-palette__door" d="M${p.x} ${p.y}L${q.x} ${q.y}"/>` +
      `<circle cx="${p.x}" cy="${p.y}" r="${POST_RADIUS}"/><circle cx="${q.x}" cy="${q.y}" r="${POST_RADIUS}"/>`;
  } else {
    marks = `<path d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
  }
  const box = `${-ICON_HALF} ${-ICON_HALF} ${2 * ICON_HALF} ${2 * ICON_HALF}`;
  return `<svg class="on-piece-palette__icon" viewBox="${box}" aria-hidden="true">${marks}</svg>`;
}

/** The row of the stone wall kit inside the placement strip while the tool is held: a press holds that
 *  piece, and the held one stays lit as the turn key or a laid corner changes it. */
export interface WallPiecePalette {
  /** Light kit index `held`, or hide the row for null. */
  show(held: number | null): void;
  dispose(): void;
}

export function createWallPiecePalette(
  mount: (row: HTMLElement) => void,
  kit: readonly KitPiece[],
  tooltip: TipChip,
  onPick: (index: number) => void,
): WallPiecePalette {
  const copy = messages().hud;
  const element = document.createElement('div');
  element.className = 'on-piece-palette';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', copy.stoneWall);
  element.hidden = true;
  const buttons = kit.map((piece, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'on-piece-palette__piece';
    const name = copy.construction.wallPiece[piece.shape];
    button.setAttribute('aria-label', name);
    setTip(button, name);
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = wallPieceIcon(piece);
    // A press on the palette must not reach the map under it as a placement click.
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onPick(index);
    });
    element.append(button);
    return button;
  });
  const tips = attachTipLayer(element, tooltip);
  mount(element);
  return {
    show: (held) => {
      if (held === null) {
        tips.hide();
        element.hidden = true;
        return;
      }
      buttons.forEach((button, index) => {
        button.setAttribute('aria-pressed', index === held ? 'true' : 'false');
      });
      element.hidden = false;
    },
    dispose: () => {
      tips.dispose();
      element.remove();
    },
  };
}
