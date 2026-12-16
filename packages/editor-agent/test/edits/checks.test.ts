import { TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Checks', ops });

const NEVER_ON = 'rules.neverSwitchedOn';
const mark = (intended: unknown) => ({ op: 'patch', type: 'check', id: NEVER_ON, value: { intended } });

/** The fixture with its text in Polish and English, so a Polish-only text misses English. */
function bilingualPorts(): TestPorts {
  const model = agentModel(rulesScript(), { subMaps: false });
  const texts = TextsDocument.parse({ ...model.main.texts, texts: { t1: { pol: 'Witaj', eng: 'Hello' } } });
  model.setDocument(null, 'texts', texts, ['texts']);
  return agentPorts(agentMapPort(model));
}

const POLISH_ONLY = {
  op: 'create',
  type: 'rule',
  value: { actions: [{ kind: 'showInfoText', seat: 0, infoLine: 0, text: { pol: 'Wróg nadchodzi' } }] },
};

describe('apply_edits checks', () => {
  it("marks a check's warnings intended as the check list does, naming what they are about, and takes the marks back", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const written = await apply(ports, [
      { op: 'create', type: 'rule', value: { active: false, actions: [{ kind: 'winMatch', seat: 0 }] } },
    ]);
    expect(written.text.split('\n').slice(-3)).toEqual([
      `+ ${NEVER_ON} r6: check.problems.${NEVER_ON}`,
      'fix for r6: add {"kind": "switchOnRule", "rule": "r6"} to a rule that runs, one line per rule, or patch the rule {"active": true}.',
      `hint: where the player wants a new warning as it is, mark it intended: ${JSON.stringify({ ...mark(true), value: { intended: true, subjects: ['r6'] } })}`,
    ]);

    const marked = await apply(ports, [mark(true)]);
    expect(marked.text).toContain(`\n${NEVER_ON} marked intended: 1 warning about r6\n`);
    expect(map.model.editor.intended).toEqual([{ check: NEVER_ON, target: { kind: 'id', id: 'r6' } }]);

    const unmarked = await apply(ports, [mark(false)]);
    expect(unmarked.text).toContain(`\n${NEVER_ON} unmarked: 1 warning about r6\n`);
    expect(map.model.editor.intended).toEqual([]);
  });

  it('marks the warning a create of the same batch raises, in the same undo step, only about the subjects named', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const off = (as: string) => ({ op: 'create', type: 'rule', as, value: { active: false, actions: [] } });
    const reply = await apply(ports, [
      off('$wave'),
      off('$spare'),
      { ...mark(true), value: { intended: true, subjects: ['$wave'] } },
    ]);

    expect(reply.isError).toBe(false);
    expect(reply.text).toContain(`\n${NEVER_ON} marked intended: 1 warning about r6\n`);
    expect(reply.text).toContain(`+ ${NEVER_ON} r7: `);
    expect(reply.text).not.toContain(`+ ${NEVER_ON} r6: `);
    expect(map.model.editor.intended).toEqual([{ check: NEVER_ON, target: { kind: 'id', id: 'r6' } }]);
    map.history.undo();
    expect(map.model.editor.intended).toEqual([]);
  });

  it('says a mark of a warning about the whole map hides the whole check, and marks nothing for a subject', async () => {
    const ports = bilingualPorts();
    const missing = {
      op: 'patch',
      type: 'check',
      id: 'texts.missingTranslations',
      value: { intended: true },
    };
    const subject = await apply(ports, [
      POLISH_ONLY,
      { ...missing, value: { intended: true, subjects: ['t2'] } },
    ]);
    expect(subject.text).toContain(
      'texts.missingTranslations nothing marked: its warnings are about the whole map, not one thing. Leave subjects out to mark them; the mark is about the whole map, so it hides every texts.missingTranslations warning, also ones later edits raise',
    );

    const whole = await apply(bilingualPorts(), [POLISH_ONLY, missing]);
    expect(whole.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 1 | map texts in pol
      Applied 2 ops as one undo step: Checks
      r6 [on]: At start: showInfoText seat=0 infoLine=1 ("infoLine": 0) text="Wróg nadchodzi" (t2) (seat). Once.
        etag 0b0db2788b90 | new
      t2 text pol "Wróg nadchodzi" | new | etag 60256f048dfa
      texts.missingTranslations marked intended: 1 warning; the mark is about the whole map, so it hides every texts.missingTranslations warning, also ones later edits raise
      note: ops[0].value.actions[0].text: new text t2.
      note: t2 missing eng.
      checks after the write: no change"
    `);
  });

  it('refuses a step, an unknown id, a check the game finds that does not fire, and a value other than true or false', async () => {
    const reply = await apply(portsOf(), [
      { ...mark(true), id: 'texts.writeDescription' },
      { ...mark(true), id: 'rules.neverSwitchedOm' },
      { ...mark(true), id: 'objects.fishOffWater' },
      { ...mark('yes'), id: 'rules.untaggedGroup' },
    ]);
    expect(reply.text.split('\n').slice(2)).toMatchInlineSnapshot(`
      [
        "ops[0].id  notMarkable  got "texts.writeDescription", a step before the first game rather than a warning; only warnings are marked intended.",
        "ops[1].id  unknownId  got "rules.neverSwitchedOm". Nearest: rules.neverSwitchedOn, rules.counterNeverChanges, rules.noWayToWin.",
        "ops[2].id  notMarkable  got "objects.fishOffWater", which the game's checks find after a write and which raises no warning in this scope now: a batch cannot mark the warnings it raises itself. Send the mark in a call after this one; get_problems lists the warnings.",
        "ops[3].value.intended  invalidValue  got "yes". intended takes true to mark the check's warnings intended, or false to take the marks back.",
      ]
    `);
  });
});
