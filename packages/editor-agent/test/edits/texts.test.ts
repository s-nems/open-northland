import { TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

/** The fixture map, its texts written in Polish and English. */
function bilingualPorts(): TestPorts {
  const model = agentModel(rulesScript(), { subMaps: false });
  const texts = TextsDocument.parse({ ...model.main.texts, texts: { t1: { pol: 'Witaj', eng: 'Hello' } } });
  model.setDocument(null, 'texts', texts, ['texts']);
  return agentPorts(agentMapPort(model));
}

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, args: unknown) => applyEdits(ports, createAgentSession(), args);

/** A set_fields of r2's tribute line, which names `text` now, to the inline words `words`. */
const tributeText = (text: string, words: object) => ({
  note: 'Word the tribute',
  ops: [
    {
      op: 'set_fields',
      id: 'r2',
      list: 'actions',
      index: 0,
      expect: { kind: 'openTribute', text },
      set: { text: words },
    },
  ],
});

describe('apply_edits on texts', () => {
  it('writes an inline text over the record only its field names, else into a new one', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);

    const fresh = await apply(ports, tributeText('t1', { pol: 'Daj', eng: 'Give' }));
    expect(fresh.text).toContain('note: ops[0].set.text: new text t2.');
    expect(map.model.main.texts.texts.t1).toEqual({ pol: 'Witaj', eng: 'Hello' });

    const rewritten = await apply(ports, tributeText('t2', { pol: 'Daj więcej', eng: 'Give more' }));
    expect(rewritten.text).toContain('note: ops[0].set.text: rewrote t2, which only that field used.');
    expect(map.model.main.texts.texts.t2).toEqual({ pol: 'Daj więcej', eng: 'Give more' });
    expect(map.model.main.texts.texts.t3).toBeUndefined();

    const deleted = await apply(ports, {
      note: 'Drop r2',
      ops: [{ op: 'delete', type: 'rule', id: 'r2', uses: 'remove_lines' }],
    });
    expect(deleted.text).toContain('note: nothing names t2 any more;');
    expect(map.model.main.texts.texts.t2).toEqual({ pol: 'Daj więcej', eng: 'Give more' });
  });

  it("refuses a text without the map's main language and lists the other languages it lacks", async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);

    const refused = await apply(ports, {
      note: 'Greet',
      ops: [{ op: 'create', type: 'text', value: { eng: 'Hi', deu: 'Hallo' } }],
    });
    const applied = await apply(ports, {
      note: 'Greet',
      ops: [{ op: 'create', type: 'text', value: { pol: 'Cześć' } }],
    });

    expect(refused.text).toContain(
      'ops[0].value.deu  unknownLanguage  got key "deu". The map is written in pol, eng; pol is required.',
    );
    expect(refused.text).toContain(
      `ops[0].value.pol  missingField  pol is needed: the map's main language. Write "pol", "eng".`,
    );
    expect(applied.isError).toBe(false);
    expect(applied.text).toContain('note: t2 missing eng.');
    expect(map.model.main.texts.texts.t2).toEqual({ pol: 'Cześć' });
  });
});
