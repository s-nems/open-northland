import { MapScript } from '@open-northland/data';
import {
  extractMapScript,
  extractStaticObjects,
  type MapStaticObjects,
  parseIniSections,
} from '@open-northland/formats/ini';
import { type LiftedScript, liftScript } from '../../src/script/lift.js';
import { TABLES } from './maps.js';

/** A 20 x 20 cell map's lattice, which the test scripts place their units on. */
export const LATTICE = { width: 40, height: 40 };

/** The script of the plaintext sections `ini`, and the units its `[StaticObjects]` places. */
export function scriptOf(ini: string): { script: MapScript; entities: MapStaticObjects | undefined } {
  const sections = parseIniSections(ini);
  return {
    script: extractMapScript(sections, { file: 'map.ini' }) ?? MapScript.parse({}),
    entities: extractStaticObjects(sections, () => {}),
  };
}

/** The lift of the plaintext sections `ini` over the test content. */
export function liftIni(ini: string): LiftedScript {
  return liftScript({ id: 'wyspa', ...scriptOf(ini), lattice: LATTICE }, TABLES.script);
}

/** One rule of `lines`, each a `goal` or `result` line as a map writes it. */
export function ruleOf(...lines: string[]): string {
  return `[MissionData]\ndebuginfo "rule"\ndescription -1\n${lines.join('\n')}\n`;
}
