import type { MapNode, NodeBox, PeopleIndex, SubMapId } from '@open-northland/data';
import type { CheckContent, Finding } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import type { BuildingHouse, TradeRules } from '@open-northland/editor/objects';
import type { StartGround, WalkingGround } from '@open-northland/editor/players';
import type { RuleVocabulary } from '@open-northland/editor/rules';
import type { GroundTable, MapContentNames, ScriptDocument } from '@open-northland/map-format';

/** The English words the layer writes with; the host owns every translated catalogue. */
export interface WordsPort {
  readonly vocabulary: RuleVocabulary;
  /** An editor catalogue entry (a step name, a problem) in English. */
  text(message: CatalogueText): string;
}

/** The content names that have an English name in the game's own string tables. */
export type DisplayedContent = 'tribe' | 'job' | 'vehicleType' | 'good' | 'houseType';

/** A good and how many of it one production cycle gives or takes. */
export interface GoodAmount {
  readonly good: string;
  readonly amount: number;
}

/** What a building type makes, one recipe per product, and the jobs that work in it. */
export interface Production {
  readonly recipes: readonly {
    readonly makes: readonly GoodAmount[];
    readonly needs: readonly GoodAmount[];
  }[];
  readonly jobs: readonly string[];
}

/** What a landscape object is, by the parts of the editor's Objects stage: its plants split into trees,
 *  bushes, mushrooms, crops and the meadow's grass, reeds, ferns and flowers. */
export const OBJECT_KINDS = [
  'tree',
  'bush',
  'mushroom',
  'crop',
  'meadow',
  'rock',
  'deposit',
  'good',
  'chest',
  'wall',
  'decor',
  'effect',
  'other',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

/** What the layer reads of the data pack. */
export interface ContentPort {
  readonly names: MapContentNames;
  /** Who each job of the content is and the jobs each people plays a person as. */
  readonly people: PeopleIndex;
  readonly checks: CheckContent;
  /** The triangle grounds that continents and the ground checks read. */
  readonly ground: GroundTable;
  /** Seconds of game time between two passes over the rules. */
  readonly checkSeconds: number;
  /** What each trade lets its person hold and be, which a change of a person's job keeps to. */
  readonly trade: TradeRules;
  /** The English name the game shows for content name `slug` of `kind`; undefined for one it names
   *  not. Left out, answers print the slugs alone. */
  displayName?(kind: DisplayedContent, slug: string): string | undefined;
  /** The names the game shows for content name `slug` of `kind` in its other languages, which a search
   *  finds it by. Left out, a search finds content by its slug and English name only. */
  otherNames?(kind: DisplayedContent, slug: string): readonly string[];
  /** What building type `houseType` makes and from what, and who works it; undefined for one that makes
   *  nothing. Left out, the catalogue prints no production. */
  production?(houseType: string): Production | undefined;
  /** What the landscape object of name `name` (the terrain's object names) is; undefined for a name the
   *  content lacks. Left out, answers name objects but count no kinds and find_spots searches none. */
  objectKind?(name: string): ObjectKind | undefined;
}

/** The map open in the editor, with the history its edits are recorded in. */
export interface MapPort {
  readonly model: MapModel;
  readonly history: History;
  /** Every current finding, the host's worker checks included. */
  problems(): Promise<readonly Finding[]>;
}

/** What the player is looking at. */
export interface HostView {
  readonly scope: SubMapId | null;
  /** Ids of the things the player has selected, unqualified. */
  readonly selected: readonly string[];
  readonly visible: NodeBox;
}

/** What an edit must wait for: something the player holds open, which the player ends, named in
 *  English as "the player has ... open" says it (a stroke, a dialog); or the map view the host is still
 *  building, which ends by itself. */
export type HostBusy = { readonly kind: 'held'; readonly what: string } | { readonly kind: 'loading' };

export interface HostPort {
  /** What an edit must wait for now; null when nothing is. */
  busy(): HostBusy | null;
  /** Null while no map view is shown. */
  view(): HostView | null;
}

/** What a node's ground allows with nothing standing on it. */
export interface BareGround {
  /** Whether a settler could stand on it: false on a slope too steep and on ground nobody walks. */
  walks(hx: number, hy: number): boolean;
  /** Whether a building's margin could cover it. */
  builds(hx: number, hy: number): boolean;
}

/** What the editor judges placement by on one scope, as the host's world of its documents answers it,
 *  no unit leaving its node. */
export interface PlacementGround {
  readonly start: StartGround;
  /** The lattice's walking edges and the nodes a settler may step onto. */
  readonly walking: WalkingGround;
  readonly bare: BareGround;
  /** {@link start} with what `units` take waived, as if they had left their nodes: the units a write
   *  moves or deletes. Left out, they keep their ground until the write is applied. */
  without?(units: readonly ScriptDocument['units'][number][]): StartGround;
  /** What takes node `(hx, hy)` in the host's world, null where nothing does or nothing it can name.
   *  Left out, an answer says a node is blocked without saying by what. */
  taker?(hx: number, hy: number): NodeTaker | null;
}

/** What takes a node: a landscape object's body or margin by the object's name, or a unit of the script
 *  by the node it stands on. */
export type NodeTaker =
  | { readonly kind: 'object'; readonly name: string }
  | { readonly kind: 'unit'; readonly at: MapNode };

export interface PlacementPort {
  /** The ground of `scope` as its documents stand; null while the host has none to give, such as while
   *  its world is still building. */
  ground(scope: SubMapId | null): Promise<PlacementGround | null>;
  /** Why {@link ground} answers null, in English, for the refusal. */
  readonly unavailable: string;
  /** The look people `tribe` raise building type `houseType` as, at the stage they put it up at;
   *  undefined where they have none. */
  houseOf(houseType: string, tribe: string): BuildingHouse | undefined;
  /** Whether vehicle type `vehicle` sails, as a ship does on water alone. */
  sails(vehicle: string): boolean;
}

export interface AgentPorts {
  readonly words: WordsPort;
  readonly content: ContentPort;
  /** Null while no map is open in the editor. */
  map(): MapPort | null;
  readonly host: HostPort;
  readonly placement: PlacementPort;
}
