import type { LoweringRows, MapFileSuffix, MapFiles } from '@open-northland/map-format';
import { storedMapOf } from '../../src/io/save.js';

/** The content rows the fixture's script lowers through. */
export const LOWERING: LoweringRows = {
  tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
  jobs: [{ typeId: 7, id: 'carrier' }],
};

/** Stored document texts as the files the validator reads, without asset files. */
export function filesOf(texts: ReadonlyMap<MapFileSuffix, string>): MapFiles {
  return { copy: 'whole', ...storedMapOf(texts), assets: null };
}
