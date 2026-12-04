import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import { endingEtag } from '../../../src/players/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Ending', ops });

const etagOf = (map: MapPort) => endingEtag({ editor: map.model.editor, script: map.model.main.script });

describe('apply_edits ending', () => {
  it("replaces the ending as the editor's choice does, writing its rule in a folder of its own", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const folders = map.model.main.script.folders.length;
    const reply = await apply(ports, [
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'soldiers', amount: 40 } },
    ]);
    expect(reply.isError).toBe(false);
    expect(reply.text).toContain('ending: Player 0 wins once it has 40 soldiers.');
    expect(reply.text).toContain(
      'A win (winMatch) or a loss (loseMatch) is still declared in 1 other played rule; the ending leaves them as they are.',
    );
    expect(map.model.editor.ending).toEqual({ choice: 'soldiers', folder: 'f3' });
    expect(map.model.main.script.folders).toHaveLength(folders + 1);
  });

  it('refuses a stale etag with the ending as it stands, and a choice the kind of map does not offer', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const before = map.model.main.script;
    const stale = await apply(ports, [
      { op: 'replace', type: 'ending', if_match: 'abc', value: { choice: 'eliminate' } },
    ]);
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain(`stale`);
    expect(stale.text).toContain(`etag ${etagOf(map)} json {"choice":"ownRules"}`);
    expect(map.model.main.script).toBe(before);

    map.model.setEditor({ ...map.model.editor, kind: 'skirmish' }, ['rules']);
    const offered = await apply(ports, [
      {
        op: 'replace',
        type: 'ending',
        if_match: etagOf(map),
        value: { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      },
    ]);
    expect(offered.text).toContain(
      'ops[0].value.choice  endingNotOffered  got "timeLimit" on a skirmish. A skirmish offers eliminate, goods, inhabitants, soldiers, ownRules.',
    );
  });
});
