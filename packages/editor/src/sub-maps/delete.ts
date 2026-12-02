import type { SubMapId } from '@open-northland/data';
import type { RuleId } from '@open-northland/data/map-format';
import { commitDocumentEdit, type DocumentSwap, type History } from '../history/index.js';
import { type CellSize, type MapContent, type MapModel, scopeOf } from '../model/index.js';
import { clearSubMap } from '../rules/script/delete.js';
import { ruleStep } from '../rules/script/edit.js';

/** A rule whose start of a deleted sub-map stays with that field empty. */
interface EmptiedRule {
  /** The scope holding the rule: the main map (null) or another sub-map. */
  readonly subMap: SubMapId | null;
  readonly rule: RuleId;
}

/** What deleting a sub-map takes with it, which the question before it names. */
interface SubMapRemoval {
  readonly size: CellSize;
  readonly rules: number;
  readonly pages: number;
  readonly texts: number;
  /** The rules elsewhere that start it, in scope order, the main map first. */
  readonly emptied: readonly EmptiedRule[];
}

/** What deleting sub-map `id` of `map` takes and the scripts it changes. */
function removal(map: MapContent, id: SubMapId): { losses: SubMapRemoval; swaps: DocumentSwap[] } {
  const gone = scopeOf(map, id);
  const emptied: EmptiedRule[] = [];
  const swaps: DocumentSwap[] = [];
  for (const scope of [map.main, ...map.subMaps.values()]) {
    if (scope.subMap === id) continue;
    const base = scope.script;
    const { script, parts } = clearSubMap(base, id);
    if (script === base) continue;
    const before = new Set(base.folders.flatMap((folder) => folder.rules));
    for (const rule of script.folders.flatMap((folder) => folder.rules)) {
      if (!before.has(rule)) emptied.push({ subMap: scope.subMap, rule: rule.id });
    }
    swaps.push({ document: 'script', subMap: scope.subMap, base, next: script, parts });
  }
  const losses: SubMapRemoval = {
    size: { width: gone.terrain.width, height: gone.terrain.height },
    rules: gone.script.folders.reduce((count, folder) => count + folder.rules.length, 0),
    pages: gone.briefing.pages.length,
    texts: Object.keys(gone.texts.texts).length,
    emptied,
  };
  return { losses, swaps };
}

/** What deleting sub-map `id` takes with it. Throws for a sub-map the map does not hold. */
export function subMapRemoval(map: MapContent, id: SubMapId): SubMapRemoval {
  return removal(map, id).losses;
}

/**
 * Deletes sub-map `id` with its documents as one undo step of the Rules stage, named after its title in
 * the map's required language. Every rule field of the main map and the other sub-maps that starts it
 * is emptied, which the game refuses until the author fills it, every entry of the meta document
 * listing it goes, two of a hostile document's alike, and so do its intended marks in the editor's
 * document. The undo puts the
 * very sub-map, those fields and marks back. Throws for a sub-map the map does not hold.
 */
export function deleteSubMap(model: MapModel, history: History, id: SubMapId): void {
  const { meta } = model;
  const entry = meta.subMaps.find((listed) => listed.id === id);
  if (entry === undefined) throw new Error(`sub-maps: the map lists no sub-map ${id}`);
  const { swaps } = removal(model, id);
  const title = entry.title[meta.language] ?? Object.values(entry.title)[0] ?? id;
  const name = ruleStep('deleteSubMap', { title });
  // Its „Tak ma być” marks go with it, so a sub-map added later under its id starts without them.
  const { editor } = model;
  const intended = editor.intended.filter((mark) => mark.subMap !== id);
  if (intended.length < editor.intended.length)
    swaps.push({ document: 'editor', base: editor, next: { ...editor, intended }, parts: ['rules'] });
  const listed = { ...meta, subMaps: meta.subMaps.filter((listedEntry) => listedEntry.id !== id) };
  history.begin(name);
  try {
    commitDocumentEdit(model, history, { stage: 'rules', subMap: null, step: name, swaps });
    history.record(model.removeSubMap(listed, id, { stage: 'rules', name }));
  } finally {
    history.end();
  }
}
