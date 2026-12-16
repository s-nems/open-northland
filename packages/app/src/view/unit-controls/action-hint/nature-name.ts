import type { UiString } from '@open-northland/content/gui/gfx';
import {
  chestName,
  countedLabel,
  creatureName,
  goodLabel,
  resourceName,
} from '@open-northland/content/labels';
import type { ContentSet } from '@open-northland/data';
import { entityById, type WorldSnapshot } from '@open-northland/sim';
import { chestKindOf, type SnapshotEntity, settlerTribeOf } from '@open-northland/world/game/snapshot/index';
import type { PointHits } from '../unit-targets.js';
import type { HintTarget, PlanHint } from './plan-hint.js';

export interface NatureNameContext {
  readonly snapshot: WorldSnapshot;
  readonly content: ContentSet;
  readonly uiString: UiString;
  /** An observer's line for what a closed chest holds; absent for a player, to whom it stays a surprise. */
  readonly chestContents?: (chest: SnapshotEntity) => string | null;
}

/**
 * The nature thing the label names: the one the main order aims at, else the frontmost animal, goods
 * heap, chest or resource under the cursor. Nothing over a person, vehicle, building or site, whose
 * card names it; an animal a seat owns opens no card, so it is named.
 */
export function natureTargetOf(hit: PointHits, hint: PlanHint | null): HintTarget | null {
  if (hint?.tone === 'action' && hint.target !== null) return hint.target;
  const cards = [hit.ownSettler, hit.ownVehicle, hit.building, hit.site, hit.enemy];
  if (cards.some((ref) => ref !== null && ref !== hit.creature)) return null;
  if (hit.creature !== null) return { kind: 'creature', ref: hit.creature };
  if (hit.pile !== null) return { kind: 'pile', ref: hit.pile.ref };
  if (hit.chest !== null) return { kind: 'chest', ref: hit.chest };
  if (hit.resource !== null) return { kind: 'resource', ref: hit.resource.ref };
  return null;
}

/** The localized name of `target`, read off the hit it came from; null when it left the world. */
export function natureName(ctx: NatureNameContext, target: HintTarget, hit: PointHits): string | null {
  switch (target.kind) {
    case 'creature': {
      const entity = entityById(ctx.snapshot, target.ref);
      const tribe = entity === undefined ? undefined : settlerTribeOf(entity);
      return tribe === undefined ? null : creatureName(ctx.content, tribe);
    }
    case 'pile': {
      const pile = hit.pile;
      if (pile === null) return null;
      return countedLabel(goodLabel(ctx.content, pile.goodType), pile.amount);
    }
    case 'chest': {
      const entity = entityById(ctx.snapshot, target.ref);
      const kind = entity === undefined ? undefined : chestKindOf(entity);
      if (entity === undefined || kind === undefined) return null;
      const name = chestName(ctx.uiString, kind);
      const held = ctx.chestContents?.(entity) ?? null;
      return held === null ? name : `${name} · ${held}`;
    }
    case 'resource': {
      const resource = hit.resource;
      return resource === null ? null : resourceName(ctx.content, ctx.uiString, resource.goodType);
    }
  }
}
