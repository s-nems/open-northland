/// <reference types="vite/client" />

import type { PresentationPack } from '@open-northland/world-view/presentation-pack';

/** The seam's types, which a checkout's `custom/pack.ts` imports from here. */
export type { GoodIconSource, PresentationPack } from '@open-northland/world-view/presentation-pack';

interface PackModule {
  readonly presentationPack: (params: URLSearchParams) => PresentationPack | null;
}

// A checkout with custom art adds this module; without it the game draws the original's art.
const checkout = Object.values(import.meta.glob<PackModule>('../custom/pack.ts', { eager: true }))[0];

/** The pack drawing the world for this session, or null for the original game's art. */
export function presentationPack(params: URLSearchParams): PresentationPack | null {
  return checkout?.presentationPack(params) ?? null;
}
