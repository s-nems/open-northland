import type { SubMapId } from '@open-northland/data';
import type {
  BriefingDocument,
  Header,
  ListingType,
  MetaDocument,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/map-format';
import { defaultEditorDocument, type EditorDocument } from '../model/index.js';
import type { SaveStamp } from './save-documents.js';

/** What a copy is made with: its new id, the release and instant that make it, and the data pack
 *  the running game checks its content names against. */
export interface CopyStamp {
  /** A lowercase UUID v4 (MAP-FORMAT.md "Identifiers"). */
  readonly id: string;
  readonly made: SaveStamp;
  /** The SHA-256 of the data pack, 64 lowercase hex digits. */
  readonly pack: string;
  /** The copy's own title; it keeps the map's without one. */
  readonly title?: MetaDocument['title'];
}

/** The menu lists an editor map of each kind shows in (MAP-FORMAT.md "Meta document"). */
export const LISTINGS_OF_KIND: Readonly<Record<EditorDocument['kind'], readonly ListingType[]>> = {
  skirmish: ['userSinglePlayer', 'userMultiplayer'],
  scenario: ['userSinglePlayer'],
};

/** `listing` of an editor map of `kind`: the lists its kind names, no campaign place, which only a
 *  converted original holds, and a scenario not kept to multiplayer, which would hide it from „Wolna gra”. */
export function listingOfKind(
  listing: MetaDocument['listing'],
  kind: EditorDocument['kind'],
): MetaDocument['listing'] {
  const { campaignMission: _, multiplayerOnly, ...rest } = listing;
  const kept = kind === 'skirmish' && multiplayerOnly !== undefined ? { multiplayerOnly } : {};
  return { ...rest, ...kept, types: [...LISTINGS_OF_KIND[kind]] };
}

/** The documents of the main map or a sub-map, the terrain in whichever form its holder keeps it. */
interface CopiedScope {
  readonly terrain: { readonly header: Header };
  readonly script: ScriptDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}

/** A map's documents, as the format decodes them or as the editor's model holds them, with the
 *  editor's document where the map holds one. */
interface CopiedMap<Scope extends CopiedScope, Meta extends MetaDocument = MetaDocument> {
  readonly meta: Meta;
  readonly editor?: EditorDocument | undefined;
  readonly main: Scope;
  readonly subMaps: ReadonlyMap<SubMapId, Scope>;
}

/** Whether a copy of `map` leaves out what only a converted original holds: a siege, whose design
 *  stays free to change while no map made in the editor holds one (MAP-FORMAT.md "Modules"). */
export function copyLeavesOutSiege(map: CopiedMap<CopiedScope>): boolean {
  return [map.main, ...map.subMaps.values()].some((scope) => scope.script.modules.siege !== undefined);
}

/**
 * `map` as a new editor map under `stamp.id`, the map it was copied from left as it is: every
 * document names the new id, the editor's document too, and the meta document starts an identity at
 * revision 1 that says which map, at which revision, it copies. A converted original joins the lists
 * its kind names and leaves its campaign, so
 * the copy shows among the author's maps and never as a mission. The copy shares the map's lanes and
 * leaves out a siege ({@link copyLeavesOutSiege}).
 */
export function copyAsEditorMap<Scope extends CopiedScope, Meta extends MetaDocument>(
  map: CopiedMap<Scope, Meta>,
  stamp: CopyStamp,
): CopiedMap<Scope, Meta> & { readonly editor: EditorDocument } {
  const under = <Document extends { readonly header: Header }>(document: Document): Document => ({
    ...document,
    header: { ...document.header, map: stamp.id },
  });
  const withoutSiege = (script: ScriptDocument): ScriptDocument => {
    const { siege: _, ...modules } = script.modules;
    return { ...script, modules };
  };
  const scope = (copied: Scope): Scope => ({
    ...copied,
    terrain: under(copied.terrain),
    script: withoutSiege(under(copied.script)),
    texts: under(copied.texts),
    briefing: under(copied.briefing),
  });
  const { meta } = map;
  const editor = map.editor ?? defaultEditorDocument(meta.header.map, meta.listing.types, map.main.script);
  return {
    meta: {
      ...under(meta),
      ...(stamp.title === undefined ? {} : { title: stamp.title }),
      identity: { revision: 1, created: stamp.made, saved: stamp.made },
      checkedAgainst: { pack: stamp.pack },
      origin: { kind: 'editor', copyOf: { map: meta.header.map, revision: meta.identity.revision } },
      listing: meta.origin.kind === 'original' ? listingOfKind(meta.listing, editor.kind) : meta.listing,
    },
    editor: { ...editor, map: stamp.id },
    main: scope(map.main),
    subMaps: new Map([...map.subMaps].map(([id, subMap]) => [id, scope(subMap)])),
  };
}
