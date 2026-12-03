import type { NodeBox, SubMapId } from '@open-northland/data';
import type { CheckContent, Finding } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import type { RuleVocabulary } from '@open-northland/editor/rules';
import type { GroundTable, MapContentNames } from '@open-northland/map-format';

/** The English words the layer writes with; the host owns every translated catalogue. */
export interface WordsPort {
  readonly vocabulary: RuleVocabulary;
  /** An editor catalogue entry (a step name, a problem) in English. */
  text(message: CatalogueText): string;
}

/** What the layer reads of the data pack. */
export interface ContentPort {
  readonly names: MapContentNames;
  readonly checks: CheckContent;
  /** The triangle grounds that continents and the ground checks read. */
  readonly ground: GroundTable;
  /** Seconds of game time between two passes over the rules. */
  readonly checkSeconds: number;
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

export interface HostPort {
  /** In English, what the player has open that an edit must wait for (a stroke, a dialog); null when
   *  nothing is. */
  busy(): string | null;
  /** Null while no map view is shown. */
  view(): HostView | null;
}

export interface AgentPorts {
  readonly words: WordsPort;
  readonly content: ContentPort;
  /** Null while no map is open in the editor. */
  map(): MapPort | null;
  readonly host: HostPort;
}
