import { MapScript } from '@open-northland/data';
import { extractMapScript, extractStaticObjects, parseIniSections } from '@open-northland/formats/ini';
import { type LiftedScript, liftScript } from '../../src/script/lift.js';
import { TABLES } from './maps.js';

/** A 20 x 20 cell map's lattice, which the test scripts place their units on. */
export const LATTICE = { width: 40, height: 40 };

/** The script of the plaintext sections `ini`, with the units its `[StaticObjects]` places. */
export function scriptOf(ini: string): MapScript {
  const sections = parseIniSections(ini);
  const entities = extractStaticObjects(sections, () => {});
  const script = extractMapScript(sections, { file: 'map.ini' }) ?? MapScript.parse({});
  return entities === undefined ? script : { ...script, entities };
}

/** The lift of the plaintext sections `ini` over the test content. */
export function liftIni(ini: string): LiftedScript {
  return liftScript({ id: 'wyspa', script: scriptOf(ini), lattice: LATTICE }, TABLES.script);
}

/** One rule of `lines`, each a `goal` or `result` line as a map writes it. */
export function ruleOf(...lines: string[]): string {
  return `[MissionData]\ndebuginfo "rule"\ndescription -1\n${lines.join('\n')}\n`;
}
