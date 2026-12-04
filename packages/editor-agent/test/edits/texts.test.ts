import { type Rule, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { MAX_BATCH_OPS } from '../../src/edits/envelope.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { etagOf, foldRule } from '../../src/script/index.js';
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

const info = (text: unknown) => ({ kind: 'showInfoText', seat: 0, infoLine: 0, text });

/** The stored rule `id` of the open map. */
function ruleOf(ports: TestPorts, id: string): Rule {
  const rule = mapOf(ports)
    .model.main.script.folders.flatMap((folder) => folder.rules)
    .find((each) => each.id === id);
  if (rule === undefined) throw new Error(`test: no rule ${id}`);
  return rule;
}

/** Ports whose new rule r6 shows text t2, which nothing else names. */
async function soleTextPorts(): Promise<TestPorts> {
  const ports = bilingualPorts();
  await apply(ports, {
    note: 'Greet',
    ops: [{ op: 'create', type: 'rule', value: { actions: [info({ pol: 'Stary', eng: 'Old' })] } }],
  });
  return ports;
}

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
  it('gives as many new texts as a call takes consecutive ids, its inline texts the ids after them', async () => {
    const ports = bilingualPorts();
    const creates = MAX_BATCH_OPS - 1;
    const ops = [
      ...Array.from({ length: creates }, (_, at) => ({
        op: 'create',
        type: 'text',
        value: { pol: `Tekst ${at}`, eng: `Text ${at}` },
      })),
      { op: 'create', type: 'rule', value: { actions: [info({ pol: 'Nowy', eng: 'New' })] } },
    ];

    const reply = await apply(ports, { note: 'Many texts', ops });

    expect(reply.isError, reply.text).toBe(false);
    const { texts } = mapOf(ports).model.main.texts;
    const last = creates + 1;
    expect(Object.keys(texts)).toHaveLength(last + 1);
    expect(texts[`t${last}`]).toEqual({ pol: `Tekst ${creates - 1}`, eng: `Text ${creates - 1}` });
    expect(texts[`t${last + 1}`]).toEqual({ pol: 'Nowy', eng: 'New' });
    expect(mapOf(ports).history.undo()).not.toBeNull();
    expect(Object.keys(mapOf(ports).model.main.texts.texts)).toEqual(['t1']);
  });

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

  it('keeps the old text where the batch still names it, in the replaced rule or another op', async () => {
    const ports = await soleTextPorts();
    const map = mapOf(ports);
    const r6 = ruleOf(ports, 'r6');
    const value = { ...foldRule(r6, 'f2', new Set()).rule, actions: [info({ pol: 'Nowy' }), info('t2')] };

    const replaced = await apply(ports, {
      note: 'Word r6',
      ops: [{ op: 'replace', type: 'rule', id: 'r6', if_match: etagOf(r6), value }],
    });
    const named = await apply(ports, {
      note: 'Word r6 again',
      ops: [
        {
          op: 'set_fields',
          id: 'r6',
          list: 'actions',
          index: 0,
          expect: { kind: 'showInfoText' },
          set: { text: { pol: 'Inny' } },
        },
        { op: 'add_lines', id: 'r1', actions: [info('t3')] },
      ],
    });

    expect(replaced.text).toContain('note: ops[0].value.actions[0].text: new text t3.');
    expect(named.text).toContain('note: ops[0].set.text: new text t4.');
    expect(map.model.main.texts.texts).toMatchObject({
      t2: { pol: 'Stary', eng: 'Old' },
      t3: { pol: 'Nowy' },
      t4: { pol: 'Inny' },
    });
  });

  it('keeps the old text where a page of the batch names it', async () => {
    const ports = await soleTextPorts();
    const map = mapOf(ports);
    const reply = await apply(ports, {
      note: 'Word r6 and show it',
      ops: [
        {
          op: 'set_fields',
          id: 'r6',
          list: 'actions',
          index: 0,
          expect: { kind: 'showInfoText' },
          set: { text: { pol: 'Inny' } },
        },
        { op: 'create', type: 'page', value: { label: 'Wieści', layout: [{ kind: 'body', text: 't2' }] } },
      ],
    });

    expect(reply.text).toContain('note: ops[0].set.text: new text t3.');
    expect(map.model.main.texts.texts).toMatchObject({
      t2: { pol: 'Stary', eng: 'Old' },
      t3: { pol: 'Inny' },
    });
  });

  it('takes inline words for an objective, rewriting the text only that objective names', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);

    const created = await apply(ports, {
      note: 'Goal',
      ops: [{ op: 'create', type: 'rule', value: { visible: true, objective: { pol: 'Cel', eng: 'Goal' } } }],
    });
    const patched = await apply(ports, {
      note: 'Goal again',
      ops: [
        { op: 'patch', type: 'rule', id: 'r6', value: { objective: { pol: 'Nowy cel', eng: 'New goal' } } },
      ],
    });

    expect(created.text).toContain('note: ops[0].value.objective: new text t2.');
    expect(patched.text).toContain('note: ops[0].value.objective: rewrote t2, which only that field used.');
    expect(ruleOf(ports, 'r6').objective).toBe('t2');
    expect(map.model.main.texts.texts.t2).toEqual({ pol: 'Nowy cel', eng: 'New goal' });
  });

  it('names the text op shortcut when a text field gets words as a plain string', async () => {
    const reply = await apply(bilingualPorts(), {
      note: 'Greet',
      ops: [{ op: 'create', type: 'rule', value: { actions: [info('Hello there')] } }],
    });
    expect(reply.text).toContain(
      'ops[0].value.actions[0].text  invalidValue  got "Hello there". text takes a text id "t<n>", or its words inline: {"<language>": "..."} in the map\'s languages; or create a text op with "as": "$name" and pass that $name.',
    );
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
      `ops[0].value.pol  missingField  pol is needed: it is the map's main language. The map is written in pol, eng.`,
    );
    expect(applied.isError).toBe(false);
    expect(applied.text).toContain('note: t2 missing eng.');
    expect(map.model.main.texts.texts.t2).toEqual({ pol: 'Cześć' });
  });
});
