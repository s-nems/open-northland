import type { MapContent } from '@open-northland/editor/model';
import {
  type BriefingDocument,
  type FolderId,
  type Page,
  type Place,
  ROUTE_NODES_MIN,
  type ScriptDocument,
  type TextId,
  type TextsDocument,
} from '@open-northland/map-format';
import { type Batch, type BatchName, isGroupKind } from '../batch.js';
import { isRecord } from '../envelope.js';
import { ruleAsWritten } from './shapes.js';

/** The map a recipe runs on: the scope with a stand-in for each thing the batch creates so far, so the
 *  recipe takes the ones it names as held and labels its own parts apart from all of them; and the
 *  $name each named stand-in's id stands for. */
export interface Stub {
  readonly map: MapContent;
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
  readonly names: ReadonlyMap<string, string>;
}

/** The kind a new group is made of where its create names none. */
const DEFAULT_GROUP_KIND = 'people';

/** `batch`'s scope with a stand-in for each of its creates; `named` holds the ones the recipe's
 *  parameters name by $name, by id. */
export function stubbed(batch: Batch, named: ReadonlyMap<string, BatchName>): Stub {
  let { script, texts, briefing } = batch.documents;
  const main = batch.map.meta.language;
  for (const [index, id] of batch.created) {
    const op = batch.ops[index];
    if (op === null || op === undefined || op.op !== 'create') continue;
    const value = isRecord(op.value) ? op.value : {};
    const own = typeof value.label === 'string' ? { label: value.label } : {};
    switch (op.type) {
      case 'point':
      case 'area':
      case 'square': {
        const place = {
          id,
          kind: op.type,
          hx: 0,
          hy: 0,
          ...(op.type === 'point' ? {} : { range: 0 }),
          ...own,
        };
        // A stand-in place takes the id the batch gives it.
        script = { ...script, places: [...script.places, place as Place] };
        break;
      }
      case 'route': {
        const nodes = Array.from({ length: ROUTE_NODES_MIN }, () => ({ hx: 0, hy: 0 }));
        // A stand-in route takes the id the batch gives it, of the route prefix.
        const route = { id, kind: 'route', nodes, ...own } as Place;
        script = { ...script, places: [...script.places, route] };
        break;
      }
      case 'group': {
        const kind = isGroupKind(value.kind) ? value.kind : DEFAULT_GROUP_KIND;
        // A stand-in group takes the id the batch gives it, of its kind's prefix.
        const group = { id, kind, ...own } as ScriptDocument['groups'][number];
        script = { ...script, groups: [...script.groups, group] };
        break;
      }
      case 'tribute': {
        // A stand-in tribute takes the id the batch gives it, of the tribute prefix.
        const tribute = { id, ...own } as ScriptDocument['tributes'][number];
        script = { ...script, tributes: [...script.tributes, tribute] };
        break;
      }
      case 'folder':
        script = { ...script, folders: [...script.folders, { id: id as FolderId, rules: [], ...own }] };
        break;
      case 'rule': {
        const [first, ...rest] = script.folders;
        if (first !== undefined)
          script = {
            ...script,
            folders: [{ ...first, rules: [...first.rules, ruleAsWritten(value, id)] }, ...rest],
          };
        break;
      }
      case 'text':
        // A text id carries the text prefix.
        texts = { ...texts, texts: { ...texts.texts, [id as TextId]: { [main]: id } } };
        break;
      case 'page':
        briefing = { ...briefing, pages: [...briefing.pages, { id, label: id, layout: [] } as Page] };
        break;
      default:
        break;
    }
  }
  const scope = { ...scopeOfBatch(batch), script, texts, briefing };
  const map: MapContent =
    batch.scope === null
      ? { ...batch.map, main: scope }
      : { ...batch.map, subMaps: new Map(batch.map.subMaps).set(batch.scope, scope) };
  const names = new Map([...named].map(([id, entry]) => [id, entry.name]));
  return { map, script, texts, briefing, names };
}

const scopeOfBatch = (batch: Batch) =>
  batch.scope === null ? batch.map.main : (batch.map.subMaps.get(batch.scope) ?? batch.map.main);
