import type { CheckContent } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import type { TradeRules } from '@open-northland/editor/objects';
import type {
  AgentPorts,
  ContentPort,
  HostPort,
  MapPort,
  PlacementPort,
  WordsPort,
} from '@open-northland/editor-agent/ports';
import { bcp47Tag } from '@open-northland/i18n';
import { type GroundTable, isRefusalReason, type MapContentNames } from '@open-northland/map-format';
import { type EditorMessages, editorText } from '../../i18n/editor/index.js';
import type { MapProblems } from '../check/problems.js';
import { shownParams } from '../check/sentence.js';
import { CHECK_SECONDS } from '../reading/reading.js';
import { shownMapText } from '../shell/map-text.js';
import { UNBUILT_PLACEMENT } from './placement.js';

/** What the agent's ports are built from; the host keeps each live. */
export interface AgentPortsSource {
  /** The editor's English catalogue: the agent reads English whatever language the player reads. */
  readonly english: EditorMessages;
  readonly content: {
    readonly names: MapContentNames;
    /** The player choices' people: the job each identity is played as. */
    readonly people: ContentPort['people'];
    readonly checks: CheckContent;
    readonly ground: GroundTable;
    /** What each trade lets its person hold: the player choices' equipment holds and body takes. */
    readonly trade: TradeRules;
    /** The game's English names of content names (`englishNames`); left out, answers print slugs. */
    readonly displayName?: NonNullable<ContentPort['displayName']>;
    /** The game's names in its other languages (`otherNames`); left out, a search finds content by its
     *  slug and English name only. */
    readonly otherNames?: NonNullable<ContentPort['otherNames']>;
    /** What each building type makes (`buildingProduction`); left out, the catalogue prints none. */
    readonly production?: NonNullable<ContentPort['production']>;
    /** What each landscape object is (`objectKinds`); left out, answers count no kinds of object. */
    readonly objectKind?: NonNullable<ContentPort['objectKind']>;
  };
  /** The map open in the editor; null while none is. */
  readonly map: () => MapPort | null;
  readonly host: HostPort;
  /** The ground the terrain tools place on; left out, they answer that it is not built yet. */
  readonly placement?: PlacementPort;
}

const ENGLISH_TAG = bcp47Tag('eng');

/** A seat of `model`'s main map as the agent reads it: its typed name in the main language, else its
 *  lobby colour as the format stores it. */
function agentSeatName(model: MapModel | undefined, seat: number): string | undefined {
  if (model === undefined) return undefined;
  const { script, texts } = model.main;
  const entry = script.seats.find((row) => row.seat === seat);
  if (entry === undefined) return undefined;
  const typed = entry.name === undefined ? '' : (texts.texts[entry.name]?.[model.meta.language] ?? '');
  return typed === '' ? entry.color : shownMapText(typed);
}

/** The parameter of a refusal naming the data pack a map was checked against: a hash that names
 *  nothing an agent can change. */
const PACK_PARAM = 'pack';

/** A refusal reason of the game's stages, whose sentence the game's own catalogue holds in the
 *  player's language: the agent reads that the game refuses the map, and the parameters but the pack. */
function refusalWords(params: CatalogueText['params']): string {
  const named = Object.entries(params)
    .filter(([name]) => name !== PACK_PARAM)
    .map(([name, value]) => `${name}: ${value}`);
  return `The game refuses to play the map here${named.length === 0 ? '' : ` (${named.join(', ')})`}.`;
}

/** The editor's catalogue texts in English. A text read without a `count` speaks of one finding. */
export function agentWords(english: EditorMessages, map: () => MapPort | null): WordsPort {
  return {
    vocabulary: english.rules.vocabulary,
    text({ key, params }) {
      if (isRefusalReason(key)) return refusalWords(params);
      const seats = { name: (seat: number) => agentSeatName(map()?.model, seat) };
      const shown = { ...shownParams(english, params, seats), count: params.count ?? 1 };
      return editorText(english, { key, params: shown }, ENGLISH_TAG);
    },
  };
}

/** The agent's ports over what the app holds; built once per host, reading the open map anew each
 *  call. */
export function agentPortsOf(source: AgentPortsSource): AgentPorts {
  return {
    words: agentWords(source.english, source.map),
    content: { ...source.content, checkSeconds: CHECK_SECONDS },
    map: source.map,
    host: source.host,
    placement: source.placement ?? UNBUILT_PLACEMENT,
  };
}

/** An open map as the agent edits it: its model and history, and every finding its problems list
 *  once the check worker read the map as it stands. */
export function agentMapPort(
  model: MapModel,
  history: History,
  problems: Pick<MapProblems, 'settled'>,
): MapPort {
  return {
    model,
    history,
    problems: async () => (await problems.settled()).flatMap((row) => row.findings),
  };
}
