import { isRefusalReason } from '@open-northland/data/map-format';
import type { Finding } from '@open-northland/editor/check';
import { commitDocumentEdit, createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES, openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { type CheckLink, createGameStageCheck } from '../../../../../src/entries/editor/check/worker/link.js';
import type { CheckResponse } from '../../../../../src/entries/editor/check/worker/protocol.js';
import { type CheckPort, serveChecks } from '../../../../../src/entries/editor/check/worker/serve.js';

/** The fixture's content: every pattern walks as land, and no house is a headquarters. */
const CONTENT = { names: CONTENT_NAMES, ground: { patterns: [], triangleTypes: [] }, headquarters: [] };
/** The game's own refusals among what the worker found. */
const refusals = (findings: readonly Finding[]) =>
  findings.filter((finding) => isRefusalReason(finding.check));

/** A check worker served in this thread, its answers handed back as a worker's would be. */
function inThread(): CheckLink {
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

function takeUnits(model: MapModel): void {
  commitDocumentEdit(model, createHistory(), {
    stage: 'players',
    subMap: null,
    step: { key: 'players.steps.deleteUnits', params: {} },
    swaps: [
      {
        document: 'script',
        subMap: null,
        base: model.main.script,
        next: { ...model.main.script, units: [] },
        parts: ['units'],
      },
    ],
  });
}

describe('the check worker', () => {
  it("reads the map through the game's stages, kept up with what changed since the last check", async () => {
    const model = openMapModel(openedFixture().map);
    const check = createGameStageCheck(model, CONTENT, inThread);
    await check.check();
    expect([refusals(check.findings), check.checkedAt]).toEqual([[], model.generation]);
    takeUnits(model);
    await check.check();
    expect(refusals(check.findings).map((finding) => [finding.check, finding.subject])).toEqual([
      ['playable.personSeatWithoutUnit', { subMap: null, thing: { kind: 'seat', seat: 0 } }],
    ]);
    expect(check.checkedAt).toBe(model.generation);
  });

  it('starts a worker that died again with the map as it stands, and keeps the last findings meanwhile', async () => {
    const model = openMapModel(openedFixture().map);
    const links: { failed: (error: Error) => void }[] = [];
    const check = createGameStageCheck(model, CONTENT, () => {
      const link = inThread();
      return {
        ...link,
        listen(take, failed) {
          link.listen(take, failed);
          links.push({ failed });
        },
      };
    });
    takeUnits(model);
    await check.check();
    links[0]?.failed(new Error('gone'));
    await check.check();
    expect([links.length, refusals(check.findings).map((finding) => finding.check)]).toEqual([
      2,
      ['playable.personSeatWithoutUnit'],
    ]);
  });
});
