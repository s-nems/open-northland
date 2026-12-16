import { createProblemChecker, gameStageFindings, mapChecks } from '@open-northland/editor/check';
import { createHistory } from '@open-northland/editor/history';
import { decodedTerrainOf, type MapModel, openMapModel } from '@open-northland/editor/model';
import { groundTable, type ScriptDocument } from '@open-northland/map-format';
import { CONTENT_NAMES, openedFixture } from '../../../editor/test/fixtures/map.js';
import { PEOPLE } from '../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { checkContent } from '../../../editor/test/support/check-findings.js';
import { GROUND_VIEW } from '../../../editor/test/support/ground.js';
import { CHECK_SECONDS, testVocabulary } from '../../../editor/test/support/rule-vocabulary.js';
import type { AgentPorts, HostPort, HostView, MapPort, PlacementPort } from '../../src/ports/index.js';

const CHECKS = checkContent();
/** Trades that let a person hold every good and keep his own body. */
const HOLDS_ANYTHING = { holds: () => true, takesBody: () => true, people: PEOPLE };

/** The editor's fixture map with `script` as its main script; with `subMaps` false its sub-map `s1`
 *  is left out. */
export function agentModel(script: ScriptDocument = rulesScript(), { subMaps = true } = {}): MapModel {
  const { map } = openedFixture();
  const main = { ...map.main, script };
  if (subMaps) return openMapModel({ ...map, main });
  return openMapModel({ ...map, meta: { ...map.meta, subMaps: [] }, main, subMaps: new Map() });
}

/** The files {@link withFilms} adds, by asset id; the film's is the one the catalogue's examples name. */
export const FILES = {
  film: '0123456789abcdef',
  poster: 'f000000000000001',
  subtitles: 'f000000000000002',
  unnamedFilm: 'f000000000000003',
} as const;

/** `model` holding a film "Intro" with its poster and English subtitles, then an unlabelled film nothing
 *  uses that shares the poster. */
export function withFilms(model: MapModel): MapModel {
  const film = { type: 'video/webm', bytes: 1_572_864, poster: FILES.poster } as const;
  model.setMeta(
    {
      ...model.meta,
      assets: [
        ...model.meta.assets,
        { ...film, id: FILES.film, subtitles: { eng: FILES.subtitles }, label: 'Intro' },
        { id: FILES.poster, type: 'image/png', bytes: 2048, width: 320, height: 180 },
        { id: FILES.subtitles, type: 'text/vtt', bytes: 300 },
        { ...film, id: FILES.unnamedFilm },
      ],
    },
    [],
  );
  return model;
}

/** `model` open with a history of its own; its problems are the editor's checks and the game's
 *  stages, as the host's page and worker find them. */
export function agentMapPort(model: MapModel = agentModel()): MapPort {
  return {
    model,
    history: createHistory(),
    problems: async () => [
      ...createProblemChecker(mapChecks(model, CHECKS)).refresh(model),
      ...gameStageFindings(model, CONTENT_NAMES, (scope) => decodedTerrainOf(scope.terrain)).findings,
    ],
  };
}

/** A host whose state a test sets. */
export interface TestHost extends HostPort {
  busyWith: string | null;
  shown: HostView | null;
}

/** Ports whose open map a test swaps. */
export interface TestPorts extends AgentPorts {
  open: MapPort | null;
  readonly host: TestHost;
}

/** A host that gives no placement ground, as before its world is built. */
export const NO_PLACEMENT: PlacementPort = {
  ground: async () => null,
  unavailable: 'The test host builds no ground.',
  houseOf: () => undefined,
  sails: () => false,
};

/** The ports of a Node host over the editor's fixtures, in the editor's test vocabulary; a catalogue
 *  text reads as its key and parameters. */
export function agentPorts(open: MapPort | null = agentMapPort(), placement = NO_PLACEMENT): TestPorts {
  const host: TestHost = {
    busyWith: null,
    shown: null,
    busy: () => (host.busyWith === null ? null : { kind: 'held', what: host.busyWith }),
    view: () => host.shown,
  };
  const ports: TestPorts = {
    words: {
      vocabulary: testVocabulary(),
      text: ({ key, params }) =>
        Object.keys(params).length === 0 ? key : `${key} ${JSON.stringify(params)}`,
    },
    content: {
      names: CONTENT_NAMES,
      people: PEOPLE,
      checks: CHECKS,
      ground: groundTable(GROUND_VIEW),
      checkSeconds: CHECK_SECONDS,
      trade: HOLDS_ANYTHING,
    },
    open,
    map: () => ports.open,
    host,
    placement,
  };
  return ports;
}
