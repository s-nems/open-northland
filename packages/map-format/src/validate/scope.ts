import type { SubMapId } from '@open-northland/data';
import type { MapDocuments, MapScope } from '../files.js';
import type { Group, SharedCounter, Unit } from '../script/document.js';

/** Everything one script can name by id, and the seats its roster lists. */
export interface ScopeIds {
  readonly places: ReadonlySet<string>;
  readonly groups: ReadonlyMap<string, Group['kind']>;
  readonly units: ReadonlyMap<string, Unit['kind']>;
  readonly rules: ReadonlySet<string>;
  readonly folders: ReadonlySet<string>;
  readonly tributes: ReadonlySet<string>;
  readonly buttons: ReadonlySet<string>;
  readonly questions: ReadonlySet<string>;
  readonly signals: ReadonlySet<string>;
  /** The script's own counters and those the main script shares. */
  readonly counters: ReadonlySet<string>;
  readonly texts: ReadonlySet<string>;
  readonly pages: ReadonlySet<string>;
  readonly seats: ReadonlySet<number>;
}

/** The main map or a sub-map with its documents and the ids they declare. */
export interface ValidatedScope {
  /** Null on the main map. */
  readonly subMap: SubMapId | null;
  readonly documents: MapScope;
  readonly ids: ScopeIds;
}

/** The main map, then each sub-map in listed order. */
export function scopesOf(map: MapDocuments): ValidatedScope[] {
  const shared = map.main.script.sharedCounters ?? [];
  return [
    { subMap: null, documents: map.main, ids: scopeIds(map.main, shared) },
    ...[...map.subMaps].map(([subMap, documents]) => ({
      subMap,
      documents,
      ids: scopeIds(documents, shared),
    })),
  ];
}

function scopeIds({ script, texts, briefing }: MapScope, shared: readonly SharedCounter[]): ScopeIds {
  const idsOf = (rows: readonly { readonly id: string }[]) => new Set(rows.map((row) => row.id));
  return {
    places: idsOf(script.places),
    groups: new Map(script.groups.map((group) => [group.id, group.kind])),
    units: new Map(script.units.map((unit) => [unit.id, unit.kind])),
    rules: idsOf(script.folders.flatMap((folder) => folder.rules)),
    folders: idsOf(script.folders),
    tributes: idsOf(script.tributes),
    buttons: idsOf(script.buttons ?? []),
    questions: idsOf(script.questions ?? []),
    signals: idsOf(script.signals),
    counters: idsOf([...shared, ...(script.counters ?? [])]),
    texts: new Set(Object.keys(texts.texts)),
    pages: idsOf(briefing.pages),
    seats: new Set(script.seats.map((row) => row.seat)),
  };
}
