import { clamp01, lerp } from '../math.js';
import { frac } from './random.js';

/**
 * Cut ice painted into an RGBA frame, an Open Northland addition tuned by eye. A crystal is a height
 * field: the lowest of its facets' planes under a flat front face, so each facet has one normal and
 * takes one light. A frame draws the highest of its crystals, which lets spikes stand out of a block.
 */

/** One cut face: it meets the frame's plane `reach` texels from its crystal's centre along the outward
 *  unit normal (`nx`, `ny`), and climbs `slope` texels of height per texel inwards. */
export interface IceFacet {
  readonly nx: number;
  readonly ny: number;
  readonly reach: number;
  readonly slope: number;
}

export interface IceCrystal {
  readonly cx: number;
  readonly cy: number;
  /** Height of the flat face towards the viewer, texels. */
  readonly cap: number;
  readonly facets: readonly IceFacet[];
}

/** A fracture inside the ice, drawn as a pale hairline. */
export interface IceCrack {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

export interface IcePainting {
  readonly crystals: readonly IceCrystal[];
  readonly cracks: readonly IceCrack[];
  /** Share of the frame's height, from its foot, that rime clouds; 0 for none. */
  readonly rime: number;
  readonly seed: number;
}

const RGBA = 4;
const BYTE_MAX = 255;

const DEEP_ICE = [34, 84, 150] as const;
const MID_ICE = [112, 172, 222] as const;
const PALE_ICE = [240, 250, 255] as const;

/** Towards the light: over the viewer's left shoulder, as the world's sprites are lit. */
const LIGHT_X = -0.47;
const LIGHT_Y = -0.66;
const LIGHT_Z = 0.59;

/** Texels over which the outline's coverage fades, and its bright edge after that. */
const EDGE_SOFT_PX = 1.1;
const RIM_PX = 1.6;
const RIM_LIGHT = 0.4;
const RIM_ALPHA = 0.82;
/** Height difference under which two facets count as meeting in an edge, and that edge's light. */
const RIDGE_HEIGHT = 0.9;
const RIDGE_LIGHT = 0.3;
const RIDGE_ALPHA = 0.22;
/** Height difference under which two crystals count as meeting in a crease. */
const CREASE_HEIGHT = 1.1;
const CREASE_SHADE = 0.16;

/** A cut face's light in shadow, the power its glare falls off with, and the glare's strength. */
const FACET_SHADE = 0.12;
const GLARE_POWER = 10;
const GLARE_LIGHT = 0.3;
/** How solid a cut face is in shadow and facing the light: glare hides what is behind it. */
const FACET_ALPHA_DARK = 0.46;
const FACET_ALPHA_LIT = 0.9;

/** The front face: nearly clear, lighter towards the light, with a broken sheen across its top. */
const FRONT_LIGHT = 0.5;
const FRONT_LIGHT_FALL = 0.28;
const FRONT_ALPHA = 0.25;
const SHEEN_LIGHT = 0.5;
const SHEEN_ALPHA = 0.45;
/** The sheen's two bands, as centre and half-width along the frame's diagonal. */
const SHEEN_BANDS = [
  [0.6, 0.075],
  [0.78, 0.025],
] as const;
const SHEEN_SLANT = 0.55;
const SHEEN_FADES_BY = 0.9;

const CRACK_CORE_PX = 0.7;
const CRACK_HALO_PX = 2.2;
const CRACK_LIGHT = 0.5;
const CRACK_ALPHA = 0.55;
const CRACK_HALO_ALPHA = 0.2;

/** Cloudiness: texels per cell of the noise, and how far it moves light and solidity. */
const CLOUD_CELL_PX = 9;
const CLOUD_LIGHT = 0.14;
const CLOUD_ALPHA = 0.08;
const RIME_LIGHT = 0.6;
const RIME_ALPHA = 0.7;
/** The share of texels holding a trapped bubble, and its glint. */
const BUBBLE_SHARE = 0.005;
const BUBBLE_LIGHT = 0.3;
const BUBBLE_ALPHA = 0.3;

interface Surface {
  height: number;
  /** Texels inwards from the outline. */
  inside: number;
  /** How well the surface faces the light, 0..1. */
  facing: number;
  front: boolean;
  /** Height to the next facet of the same crystal, and to the next crystal under this one. */
  ridge: number;
  crease: number;
}

function surfaceAt(out: Surface, crystals: readonly IceCrystal[], x: number, y: number): void {
  out.height = Number.NEGATIVE_INFINITY;
  let under = Number.NEGATIVE_INFINITY;
  for (const crystal of crystals) {
    let lowest = crystal.cap;
    let second = Number.POSITIVE_INFINITY;
    let cut: IceFacet | undefined;
    for (const facet of crystal.facets) {
      const height =
        facet.slope * (facet.reach - ((x - crystal.cx) * facet.nx + (y - crystal.cy) * facet.ny));
      if (height < lowest) {
        second = lowest;
        lowest = height;
        cut = facet;
      } else if (height < second) {
        second = height;
      }
    }
    if (lowest <= out.height) {
      under = Math.max(under, lowest);
      continue;
    }
    under = out.height;
    out.height = lowest;
    out.ridge = second - lowest;
    out.front = cut === undefined;
    if (cut === undefined) {
      out.inside = lowest;
      out.facing = LIGHT_Z;
    } else {
      out.inside = lowest / cut.slope;
      const length = Math.hypot(cut.slope, 1);
      out.facing = Math.max(
        0,
        (cut.nx * cut.slope * LIGHT_X + cut.ny * cut.slope * LIGHT_Y + LIGHT_Z) / length,
      );
    }
  }
  out.crease = under > 0 ? out.height - under : Number.POSITIVE_INFINITY;
}

/** Smooth noise in 0..1 over cells `cell` texels wide. */
function cloud(seed: number, x: number, y: number, cell: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const fx = gx - ix;
  const fy = gy - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (cx: number, cy: number): number => frac(seed, cx * 7919 + cy * 104729);
  return lerp(lerp(at(ix, iy), at(ix + 1, iy), sx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), sx), sy);
}

function crackDistance(cracks: readonly IceCrack[], x: number, y: number): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (const crack of cracks) {
    const ex = crack.bx - crack.ax;
    const ey = crack.by - crack.ay;
    const along = clamp01(((x - crack.ax) * ex + (y - crack.ay) * ey) / (ex * ex + ey * ey));
    nearest = Math.min(nearest, Math.hypot(x - crack.ax - ex * along, y - crack.ay - ey * along));
  }
  return nearest;
}

function sheenAt(u: number, v: number): number {
  const along = u + v * SHEEN_SLANT;
  let sheen = 0;
  for (const [centre, halfWidth] of SHEEN_BANDS) {
    sheen = Math.max(sheen, 1 - clamp01(Math.abs(along - centre) / halfWidth));
  }
  return sheen * clamp01(1 - v / SHEEN_FADES_BY);
}

/**
 * Paint `painting` as premultiplied RGBA into the `width` by `height` frame whose left edge is texel
 * `left` of `pixels`, a buffer `stride` texels wide.
 */
export function paintIce(
  pixels: Uint8Array,
  stride: number,
  left: number,
  width: number,
  height: number,
  painting: IcePainting,
): void {
  const surface: Surface = { height: 0, inside: 0, facing: 0, front: false, ridge: 0, crease: 0 };
  const { seed } = painting;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      surfaceAt(surface, painting.crystals, px, py);
      const coverage = clamp01(surface.inside / EDGE_SOFT_PX);
      if (surface.height <= 0 || coverage === 0) continue;
      const u = px / width;
      const v = py / height;
      let light: number;
      let alpha: number;
      if (surface.front) {
        const sheen = sheenAt(u, v) * (0.45 + 0.55 * cloud(seed + 1, px, py, CLOUD_CELL_PX / 2));
        light = FRONT_LIGHT - FRONT_LIGHT_FALL * ((u + v) / 2) + sheen * SHEEN_LIGHT;
        alpha = FRONT_ALPHA + sheen * SHEEN_ALPHA;
        const crack = crackDistance(painting.cracks, px, py);
        const core = 1 - clamp01(crack / CRACK_CORE_PX);
        const halo = 1 - clamp01(crack / CRACK_HALO_PX);
        light += core * CRACK_LIGHT + halo * CRACK_HALO_ALPHA;
        alpha += core * CRACK_ALPHA + halo * CRACK_HALO_ALPHA;
      } else {
        const lit = surface.facing;
        light = FACET_SHADE + (1 - FACET_SHADE) * lit + lit ** GLARE_POWER * GLARE_LIGHT;
        alpha = lerp(FACET_ALPHA_DARK, FACET_ALPHA_LIT, lit * Math.sqrt(lit));
      }
      const murk = cloud(seed, px, py, CLOUD_CELL_PX) - 0.5;
      light += murk * CLOUD_LIGHT;
      alpha += murk * CLOUD_ALPHA;
      const ridge = 1 - clamp01(surface.ridge / RIDGE_HEIGHT);
      light += ridge * RIDGE_LIGHT;
      alpha += ridge * RIDGE_ALPHA;
      light -= (1 - clamp01(surface.crease / CREASE_HEIGHT)) * CREASE_SHADE;
      if (painting.rime > 0) {
        const rime = clamp01((v - (1 - painting.rime)) / painting.rime);
        const settled = rime * rime * (0.55 + 0.45 * cloud(seed + 2, px, py, CLOUD_CELL_PX / 3));
        light += settled * RIME_LIGHT;
        alpha += settled * RIME_ALPHA;
      }
      if (frac(seed, y * width + x) < BUBBLE_SHARE) {
        light += BUBBLE_LIGHT;
        alpha += BUBBLE_ALPHA;
      }
      const rim = 1 - clamp01((surface.inside - EDGE_SOFT_PX) / RIM_PX);
      light = clamp01(light + rim * RIM_LIGHT);
      alpha = coverage * clamp01(Math.max(alpha, rim * RIM_ALPHA));
      const at = (y * stride + left + x) * RGBA;
      for (let c = 0; c < DEEP_ICE.length; c++) {
        const mid = MID_ICE[c] ?? 0;
        const colour =
          light < 0.5 ? lerp(DEEP_ICE[c] ?? 0, mid, light * 2) : lerp(mid, PALE_ICE[c] ?? 0, light * 2 - 1);
        pixels[at + c] = Math.round(colour * alpha);
      }
      pixels[at + 3] = Math.round(alpha * BYTE_MAX);
    }
  }
}
