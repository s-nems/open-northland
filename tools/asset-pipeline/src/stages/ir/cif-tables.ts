import { readFile } from 'node:fs/promises';
import {
  cifLinesToSections,
  iniBytesToSections,
  type RuleSection,
  type SourceRef,
} from '@open-northland/formats/ini';
import { readCifSourceLines, resolveSourceFile, type SourceRoots } from '../../roots.js';

/**
 * Loads a `.cif`-only table at `relFile` (the mod ships patched copies of several base `.cif` tables)
 * through its CIF correction and runs `extract` over its sections. An absent file degrades to
 * `fallback`; a present but undecodable one throws, so corrupt input is not mistaken for absent input.
 */
export async function loadCifTable<T>(
  roots: SourceRoots,
  relFile: string,
  extract: (sections: RuleSection[], src: SourceRef) => T,
  fallback: T,
): Promise<T> {
  const read = async (path: string) => cifLinesToSections(await readCifSourceLines(roots, path));
  return loadRuleTable(roots, relFile, read, extract, fallback);
}

/** {@link loadCifTable} for a table the mod ships as readable `.ini` text instead. */
export async function loadIniTable<T>(
  roots: SourceRoots,
  relFile: string,
  extract: (sections: RuleSection[], src: SourceRef) => T,
  fallback: T,
): Promise<T> {
  const read = async (path: string) => iniBytesToSections(await readFile(path));
  return loadRuleTable(roots, relFile, read, extract, fallback);
}

async function loadRuleTable<T>(
  roots: SourceRoots,
  relFile: string,
  read: (path: string) => Promise<RuleSection[]>,
  extract: (sections: RuleSection[], src: SourceRef) => T,
  fallback: T,
): Promise<T> {
  const path = await resolveSourceFile(roots, relFile);
  if (path === undefined) return fallback;
  return extract(await read(path), { file: relFile, layer: 'base' });
}
