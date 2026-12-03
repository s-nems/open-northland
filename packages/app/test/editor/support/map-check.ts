import { type CheckContent, mapChecks } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { CONTENT_NAMES } from '../../../../editor/test/fixtures/map.js';
import { JOB_OF } from '../../../../editor/test/fixtures/people.js';
import { createMapProblems, type MapProblems } from '../../../src/editor/check/problems.js';
import { type CheckLink, createGameStageCheck } from '../../../src/editor/check/worker/link.js';
import type { CheckResponse } from '../../../src/editor/check/worker/protocol.js';
import { type CheckPort, serveChecks } from '../../../src/editor/check/worker/serve.js';

/** The editor fixture's content for the check: every pattern walks as land, no house is a
 *  headquarters. */
export const FIXTURE_CHECK_CONTENT = {
  names: CONTENT_NAMES,
  ground: { patterns: [], triangleTypes: [] },
  headquarters: [],
  houses: [],
} as const;

/** The editor fixture's content for the page's checks: no house is a headquarters or of a tribe, no
 *  link is known. */
export const FIXTURE_EDITOR_CHECKS: CheckContent = {
  isHeadquarters: () => false,
  houseNation: () => undefined,
  houseType: () => undefined,
  isMonster: () => false,
  links: { building: () => undefined, person: () => ({ home: false, work: false }), jobOf: JOB_OF },
};

/** A check worker served in this thread, its messages cloned as a worker's would be. */
export function inThreadCheck(): CheckLink {
  let receive: (response: CheckResponse) => void = () => undefined;
  const port: CheckPort = { postMessage: (response) => receive(structuredClone(response)), onmessage: null };
  serveChecks(port);
  return {
    post: (request) => port.onmessage?.({ data: structuredClone(request) }),
    listen(take) {
      receive = take;
    },
    close: () => undefined,
  };
}

/** The problems of `model` as the editor checks them, its worker in this thread. */
export function fixtureProblems(model: MapModel, history: History = createHistory()): MapProblems {
  return createMapProblems({
    model,
    history,
    checks: mapChecks(model, FIXTURE_EDITOR_CHECKS),
    game: createGameStageCheck(model, FIXTURE_CHECK_CONTENT, inThreadCheck),
  });
}
