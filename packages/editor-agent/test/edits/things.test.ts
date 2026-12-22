import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { MAX_LABEL_CHARS, MAX_TEXT_CHARS, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../editor/test/fixtures/map.js';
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

const held = (map: MapPort) => ({ script: map.model.main.script, texts: map.model.main.texts });

describe('apply_edits on the things rules name', () => {
  it('creates an area, a group, a text and a rule naming them as one undo step', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);
    const before = held(map);

    const reply = await apply(ports, {
      note: 'Guard the camp',
      ops: [
        { op: 'create', type: 'area', as: '$camp', value: { node: '2,1', range: 1, label: 'Obóz' } },
        { op: 'create', type: 'group', as: '$guard', value: { kind: 'people', label: 'Straż' } },
        { op: 'create', type: 'text', as: '$goal', value: { pol: 'Dojdź do obozu', eng: 'Reach the camp' } },
        {
          op: 'create',
          type: 'rule',
          as: '$reach',
          value: {
            label: 'Straż w obozie',
            visible: true,
            objective: '$goal',
            conditions: [{ kind: 'groupInArea', group: '$guard', area: '$camp' }],
            actions: [
              { kind: 'showInfoText', seat: 0, infoLine: 0, text: { pol: 'Jesteś', eng: 'You made it' } },
            ],
          },
        },
      ],
    });

    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 1 | map texts in pol
      Applied 4 ops as one undo step: Guard the camp
      names: $camp=a3, $guard=gp201, $goal=t2, $reach=r6
      a3 area "Obóz" at 2,1 range 1 | new | etag 9dabc0ccc47d
      gp201 people group "Straż" | new | etag 12a44453173e
      t2 text pol "Dojdź do obozu", eng "Reach the camp" | new | etag df91ab0fa01f
      r6 [on, visible, objective t2 "Dojdź do obozu"] "Straż w obozie": When groupInArea group="Straż" (gp201) area="Obóz" (a3) (people): showInfoText seat=0 infoLine=1 ("infoLine": 0) text="Jesteś" (t3) (seat). Once.
        etag 0d1c926eeb93 | new
      t3 text pol "Jesteś", eng "You made it" | new | etag 092f2380b3f4
      note: ops[3].value.actions[0].text: new text t3.
      checks after the write: no change"
    `);
    expect(map.model.main.texts.texts).toMatchObject({
      t2: { pol: 'Dojdź do obozu', eng: 'Reach the camp' },
      t3: { pol: 'Jesteś', eng: 'You made it' },
    });
    expect(map.history.undo()?.name).toMatchObject({ params: { note: 'Guard the camp' } });
    expect(held(map)).toEqual(before);
    expect(map.history.undo()).toBeNull();
  });

  it('hands a label over within one batch: from a deleted thing, and between two things', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);
    const labels = () => map.model.main.script.places.map((place) => [place.id, place.label]);

    const handed = await apply(ports, {
      note: 'Rename the village',
      ops: [
        { op: 'delete', type: 'area', id: 'a1', uses: 'remove_lines' },
        { op: 'patch', type: 'area', id: 'a2', value: { label: 'Wioska' } },
      ],
    });
    expect(handed.text).toContain('a2 area "Wioska" at 30,32 range 8 | changed');
    expect(labels()).toEqual([
      ['p1', 'Plaża'],
      ['a2', 'Wioska'],
      ['sq1', undefined],
    ]);

    await apply(ports, {
      note: 'Forest',
      ops: [{ op: 'create', type: 'point', value: { node: '1,1', label: 'Las' } }],
    });
    const swapped = await apply(ports, {
      note: 'Swap the names',
      ops: [
        { op: 'patch', type: 'point', id: 'p1', value: { label: 'Las' } },
        { op: 'patch', type: 'point', id: 'p2', value: { label: 'Plaża' } },
      ],
    });
    expect(swapped.isError).toBe(false);
    expect(labels()).toEqual([
      ['p1', 'Las'],
      ['a2', 'Wioska'],
      ['sq1', undefined],
      ['p2', 'Plaża'],
    ]);

    const taken = await apply(ports, {
      note: 'Clash',
      ops: [{ op: 'create', type: 'point', value: { node: '2,2', label: 'Las' } }],
    });
    expect(taken.text).toContain('ops[0].value.label  labelTaken  got "Las", which p1 already has');
  });

  it("takes a label within a kind once, as the editor's naming does, and lets rules and folders share one", async () => {
    const ports = bilingualPorts();
    const label = 'Brzeg';
    const shared = await apply(ports, {
      note: 'Shared names',
      ops: [
        { op: 'create', type: 'point', value: { node: '1,1', label } },
        { op: 'create', type: 'area', value: { node: '2,2', range: 1, label } },
        { op: 'create', type: 'group', value: { kind: 'people', label } },
        { op: 'create', type: 'group', value: { kind: 'animals', label } },
        { op: 'create', type: 'signal', value: { label } },
        { op: 'create', type: 'tribute', value: { label } },
        { op: 'create', type: 'folder', value: { label } },
        { op: 'create', type: 'rule', value: { label } },
        { op: 'create', type: 'rule', value: { label } },
      ],
    });
    expect(shared.isError).toBe(false);

    const twice = await apply(ports, {
      note: 'Clash',
      ops: [
        { op: 'create', type: 'group', value: { kind: 'people', label } },
        { op: 'create', type: 'signal', value: { label } },
      ],
    });
    expect(twice.text.split('\n').slice(2)).toEqual([
      expect.stringMatching(
        /^ops\[0\]\.value\.label {2}labelTaken {2}got "Brzeg", which gp\d+ already has; each people group has a label of its own\.$/,
      ),
      expect.stringMatching(
        /^ops\[1\]\.value\.label {2}labelTaken {2}got "Brzeg", which sg\d+ already has; each signal has a label of its own\.$/,
      ),
    ]);
  });

  it('creates a counter a line names in the same batch, then patches its start and deletes it', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);
    const made = await apply(ports, {
      note: 'Count the waves',
      ops: [
        { op: 'create', type: 'counter', as: '$waves', value: { label: 'Fale', start: -2 } },
        {
          op: 'create',
          type: 'rule',
          value: { actions: [{ kind: 'addToCounter', counter: '$waves', amount: 1 }] },
        },
      ],
    });
    expect(made.isError).toBe(false);
    expect(made.text).toContain('$waves=ct1');
    expect(map.model.main.script.counters).toEqual([{ id: 'ct1', label: 'Fale', start: -2 }]);

    const patched = await apply(ports, {
      note: 'Start at zero',
      ops: [{ op: 'patch', type: 'counter', id: 'ct1', value: { start: 0 } }],
    });
    expect(patched.isError).toBe(false);
    expect(map.model.main.script.counters).toEqual([{ id: 'ct1', label: 'Fale', start: 0 }]);

    const kept = await apply(ports, { note: 'Drop', ops: [{ op: 'delete', type: 'counter', id: 'ct1' }] });
    expect(kept.isError).toBe(true);
    const dropped = await apply(ports, {
      note: 'Drop',
      ops: [{ op: 'delete', type: 'counter', id: 'ct1', uses: 'remove_lines' }],
    });
    expect(dropped.isError).toBe(false);
    expect(map.model.main.script.counters ?? []).toEqual([]);
  });

  it('answers a patch that writes what the thing already holds as unchanged', async () => {
    const ports = agentPorts(agentMapPort());
    const answers = [{ text: '$yes' }, { text: '$no' }];
    const made = await apply(ports, {
      note: 'Things',
      scope: 'main',
      ops: [
        { op: 'create', type: 'text', as: '$yes', value: { pol: 'Tak' } },
        { op: 'create', type: 'text', as: '$no', value: { pol: 'Nie' } },
        { op: 'create', type: 'counter', value: { start: 2 } },
        { op: 'create', type: 'question', value: { title: '$yes', answers } },
      ],
    });
    expect(made.isError, made.text).toBe(false);
    const { script } = held(mapOf(ports));
    const again = await apply(ports, {
      note: 'The same',
      scope: 'main',
      ops: [
        { op: 'patch', type: 'counter', id: 'ct1', value: { start: 2 } },
        { op: 'patch', type: 'question', id: 'q1', value: { answers: script.questions?.[0]?.answers } },
      ],
    });
    expect(again.text).toContain('unchanged, etags stand: main:ct1, main:q1');
    expect(held(mapOf(ports)).script).toBe(script);
  });

  it('creates a shared counter with named values that a sub-map names and only the main map writes', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    const weapon = { label: 'Broń', shared: true, values: [{ value: 1, label: 'miecz' }] };
    const made = await apply(ports, {
      note: 'Share',
      scope: 'main',
      ops: [{ op: 'create', type: 'counter', value: weapon }],
    });
    expect(made.isError).toBe(false);
    expect(made.text).toContain('sc1 shared counter "Broń" starting at 0, values 1 "miecz"');
    const { shared: _, ...held } = weapon;
    expect(map.model.main.script.sharedCounters).toEqual([{ id: 'sc1', start: 0, ...held }]);

    const inCave = (ops: readonly unknown[]) => apply(ports, { note: 'Cave', scope: SUB_MAP, ops });
    const refused = await inCave([{ op: 'patch', type: 'counter', id: 'sc1', value: { start: 2 } }]);
    expect(refused.text).toContain('write them in a call on scope main');
    const line = { kind: 'addToCounter', counter: 'sc1', amount: 1 };
    const named = await inCave([
      { op: 'create', type: 'folder', as: '$cave', value: { label: 'Jaskinia' } },
      { op: 'create', type: 'rule', value: { folder: '$cave', actions: [line] } },
    ]);
    expect(named.text).not.toContain('unknownId');
    expect(named.isError).toBe(false);
    const kept = await apply(ports, {
      note: 'Drop',
      scope: 'main',
      ops: [{ op: 'delete', type: 'counter', id: 'sc1', uses: 'remove_lines' }],
    });
    expect(kept.text).toContain('inUse');
  });

  it('gives a counter an option titled by texts of the same batch, which its texts name as their user', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    const text = (as: string, pol: string) => ({ op: 'create', type: 'text', as, value: { pol } });
    const option = {
      title: '$title',
      choices: [
        { value: 0, title: '$calm' },
        { value: 2, title: '$hard' },
      ],
    };
    const ops = [
      text('$title', 'Potwory'),
      text('$calm', 'Spokojnie'),
      text('$hard', 'Ciężko'),
      { op: 'create', type: 'counter', value: { label: 'Potwory', option } },
    ];
    const made = await apply(ports, { note: 'Choice', scope: 'main', ops });
    expect(made.text).toContain('picked before the game under t');
    expect(made.isError).toBe(false);
    const counter = map.model.main.script.counters?.find(({ label }) => label === 'Potwory');
    const { title, choices } = counter?.option ?? {};
    expect(title === undefined ? undefined : map.model.main.texts.texts[title]).toEqual({ pol: 'Potwory' });
    expect(choices?.map(({ value }) => value)).toEqual([0, 2]);

    const dropped = await apply(ports, {
      note: 'Drop title',
      scope: 'main',
      ops: [{ op: 'delete', type: 'text', id: title }],
    });
    expect(dropped.text).toContain(`the option of counter ${counter?.id}`);
    const one = { title, choices: [{ value: 0, title }] };
    const refused = await apply(ports, {
      note: 'One choice',
      scope: 'main',
      ops: [{ op: 'patch', type: 'counter', id: counter?.id, value: { option: one } }],
    });
    expect(refused.text).toContain('2 to 8 choices');
  });

  it('makes a counter, a group and a tribute one for each seat, and keeps an option off such a counter', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);
    const made = await apply(ports, {
      note: 'Each seat',
      ops: [
        { op: 'create', type: 'counter', as: '$kills', value: { label: 'Kills', perSeat: true } },
        { op: 'create', type: 'group', as: '$guard', value: { kind: 'people', perSeat: true } },
        { op: 'create', type: 'tribute', as: '$toll', value: { perSeat: true } },
      ],
    });
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('counter "Kills" starting at 0, one for each seat');
    const { script } = held(map);
    const counter = script.counters?.find(({ label }) => label === 'Kills');
    expect(counter?.perSeat).toBe(true);
    expect(script.groups.filter((group) => group.perSeat === true)).toHaveLength(1);
    expect(script.tributes.filter((tribute) => tribute.perSeat === true)).toHaveLength(1);

    const option = { title: 't1', choices: [0, 1].map((value) => ({ value, title: 't1' })) };
    const patch = (value: object) =>
      apply(ports, { note: 'Pick', ops: [{ op: 'patch', type: 'counter', id: counter?.id, value }] });
    expect((await patch({ option })).text).toContain('gives no option');
    const forAll = await patch({ option, perSeat: false });
    expect(forAll.isError, forAll.text).toBe(false);
    expect(held(map).script.counters?.find(({ label }) => label === 'Kills')).toEqual({
      id: counter?.id,
      label: 'Kills',
      start: 0,
      option,
    });
  });

  it('refuses a label or text past its limit and a value setting what the server assigns', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);
    const before = held(map);
    const label = 'x'.repeat(MAX_LABEL_CHARS + 1);
    const words = 'y'.repeat(MAX_TEXT_CHARS + 1);

    const reply = await apply(ports, {
      note: 'Too much',
      ops: [
        { op: 'create', type: 'point', value: { node: '1,1', label } },
        { op: 'create', type: 'text', value: { pol: words, eng: 'Short' } },
        { op: 'create', type: 'group', value: { kind: 'people', number: 7 } },
        { op: 'patch', type: 'signal', id: 'sg1', value: { slot: 4 } },
      ],
    });

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(
      `ops[0].value.label  tooLong  got ${MAX_LABEL_CHARS + 1} characters. A label holds at most ${MAX_LABEL_CHARS}.`,
    );
    expect(reply.text).toContain(
      `ops[1].value.pol  tooLong  got ${MAX_TEXT_CHARS + 1} characters. A text holds at most ${MAX_TEXT_CHARS} in each language.`,
    );
    expect(reply.text).toContain('ops[2].value.number  serverAssigned');
    expect(reply.text).toContain('ops[3].value.slot  serverAssigned');
    expect(held(map)).toEqual(before);
  });

  it('refuses deleting a thing rules name, listing them, and removes their lines on request', async () => {
    const ports = bilingualPorts();
    const map = mapOf(ports);

    const kept = await apply(ports, {
      note: 'Drop tr1',
      ops: [{ op: 'delete', type: 'tribute', id: 'tr1' }],
    });
    const planned = await apply(ports, {
      note: 'Drop gp200',
      ops: [{ op: 'delete', type: 'group', id: 'gp200', uses: 'remove_lines' }],
    });

    expect(kept.text).toContain(
      'ops[0].id  inUse  tr1 is named by r2 (openTribute). Write "uses": "remove_lines"',
    );
    expect(planned.text).toContain(
      'ops[0].id  inUse  gp200 is named by the plan of seat 1, which "uses": "remove_lines" cannot take away',
    );

    const removed = await apply(ports, {
      note: 'Drop tr1',
      ops: [{ op: 'delete', type: 'tribute', id: 'tr1', uses: 'remove_lines' }],
    });

    expect(removed.isError).toBe(false);
    expect(removed.text).toContain('tr1 deleted');
    expect(removed.text).toContain('lines naming tr1 removed');
    expect(map.model.main.script.tributes).toEqual([]);
    expect(map.model.main.script.folders[0]?.rules[1]?.actions.map((action) => action.kind)).toEqual([
      'setSignal',
      'switchOnRule',
    ]);
  });

  it('refuses a tribute or signal once every slot of the game is held, saying a deletion frees one', async () => {
    const script = rulesScript();
    const tributes = Array.from({ length: MISSION_TRIBUTE_SLOTS }, (_, slot) => ({ id: `tr${slot}` }));
    const full = ScriptDocument.parse({ ...script, tributes });
    const reply = await apply(agentPorts(agentMapPort(agentModel(full, { subMaps: false }))), {
      note: 'One more',
      ops: [{ op: 'create', type: 'tribute', value: { label: 'Toll' } }],
    });
    expect(reply.text).toContain(
      `ops[0]  noFreeSlot  No slot is left for a new tribute: the game has ${MISSION_TRIBUTE_SLOTS} and the scope's tributes hold them all.`,
    );
  });
});
