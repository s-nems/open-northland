import { openMapModel } from '@open-northland/editor/model';
import * as editorRules from '@open-northland/editor/rules';
import { type MapContentNames, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../editor/test/fixtures/map.js';
import { largeScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { HARD_CAP_CHARS } from '../../src/budget/index.js';
import { applyEdits, EXAMPLE_BATCH } from '../../src/edits/index.js';
import { MAX_CHECKED_BATCHES, MAX_REMEMBERED_REQUESTS } from '../../src/edits/requests.js';
import { foldedNotes } from '../../src/edits/result.js';
import { endingEtag, settingEtag } from '../../src/players/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { etagOf, foldRule } from '../../src/script/index.js';
import { type AgentSession, createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';
import { terrainPorts } from '../support/terrain-map.js';

/** A map title past the room a write's answer leaves its header, a long $name and enough creates of
 *  them that their names alone pass the cap. Test design values. */
const LONG_TITLE_CHARS = 3000;
const LONG_NAME_CHARS = 120;
const MANY_TEXTS = 400;

/** A gear schedule the module write switches on. */
const GEAR = { seats: [1], steps: [{ atSeconds: 600, grants: [{ goods: ['sword'] }] }] };

/** The fixture's ports with the good the gear schedule hands out; the fixture's pack lists none. */
function gearPorts(): TestPorts {
  const ports = portsOf();
  return { ...ports, content: { ...ports.content, names: { ...ports.content.names, goods: ['sword'] } } };
}

const endingEtagOf = (map: MapPort) =>
  endingEtag({ editor: map.model.editor, script: map.model.main.script });

const portsOf = (script: ScriptDocument = rulesScript()) =>
  agentPorts(agentMapPort(agentModel(script, { subMaps: false })));

/** The fixture map with English as its main language and its people group as gp1, which the
 *  description's example writes in. */
function englishPorts(): TestPorts {
  const { map } = openedFixture();
  const meta = { ...map.meta, language: 'eng' as const, subMaps: [] };
  const script = ScriptDocument.parse(JSON.parse(JSON.stringify(rulesScript()).replaceAll('gp200', 'gp1')));
  const main = { ...map.main, script };
  return agentPorts(agentMapPort(openMapModel({ ...map, meta, main, subMaps: new Map() })));
}

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

/** The documents an edit replaces, to compare by identity after a refusal or an undo. */
const held = (map: MapPort) => ({
  script: map.model.main.script,
  texts: map.model.main.texts,
  editor: map.model.editor,
});

const apply = (ports: TestPorts, args: unknown, session: AgentSession = createAgentSession()) =>
  applyEdits(ports, session, args);

/** The rule of `script` with `id`. */
function ruleOf(script: ScriptDocument, id: string) {
  for (const folder of script.folders) {
    const rule = folder.rules.find((each) => each.id === id);
    if (rule !== undefined) return { rule, folder: folder.id };
  }
  throw new Error(`test: no rule ${id}`);
}

const line = (overrides: object) => ({ op: 'create', type: 'rule', value: overrides });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('apply_edits', () => {
  it('applies its example, an area, a rule with an inline text and a line naming it, as one step one undo reverts', async () => {
    const ports = englishPorts();
    const map = mapOf(ports);
    const before = held(map);

    const reply = await apply(ports, EXAMPLE_BATCH);

    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b" | scope main | rev 1 | map texts in eng
      Applied 3 ops as one undo step: Add the beach quest
      names: $beach=a3, $arrive=r6
      a3 area "Beach" at 4,2 range 2 | new | etag 7cd71a92778f
      r6 [off] "Bjarni reaches the beach": When groupInArea group="Bjarni" (gp1) area="Beach" (a3) (people): showInfoText seat=0 infoLine=1 ("infoLine": 0) text="Bjarni is at the beach" (t2) (seat). Once.
        etag 9ba5017c8799 | new
      t2 text eng "Bjarni is at the beach" | new | etag eb4c2212b315
      r1 + actions[3] switchOnRule rule="Bjarni reaches the beach" (r6) | etag 05cc5d06e318
      note: ops[1].value.actions[0].text: new text t2.
      note: t2 missing pol.
      checks after the write: 1 new
      + texts.missingTranslations: check.problems.texts.missingTranslations {"count":1,"language":"pol","fallback":"eng"}
      hint: where the player wants a new warning as it is, mark it intended: {"op":"patch","type":"check","id":"texts.missingTranslations","value":{"intended":true}}; the mark is about the whole map and hides every texts.missingTranslations warning, also later ones"
    `);
    expect(map.model.main.script.places.at(-1)).toEqual({
      id: 'a3',
      kind: 'area',
      hx: 4,
      hy: 2,
      range: 2,
      label: 'Beach',
    });
    expect(ruleOf(map.model.main.script, 'r6').rule).toMatchObject({
      conditions: [{ kind: 'groupInArea', group: 'gp1', area: 'a3' }],
      actions: [{ kind: 'showInfoText', seat: 0, infoLine: 0, text: 't2' }],
    });
    expect(ruleOf(map.model.main.script, 'r1').rule.actions.at(-1)).toEqual({
      kind: 'switchOnRule',
      rule: 'r6',
    });
    expect(map.model.main.texts.texts.t2).toEqual({ eng: 'Bjarni is at the beach' });
    expect(map.history.undo()?.name).toEqual({
      key: 'rules.steps.agent',
      params: { note: 'Add the beach quest' },
    });
    expect(held(map)).toEqual(before);
    expect(map.model.main.script).toBe(before.script);
    expect(map.history.undo()).toBeNull();
  });

  it('refuses every mistake of a batch at its path and applies nothing', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const before = held(map);

    const reply = await apply(ports, {
      note: 'Send Bjarni on',
      ops: [
        line({ conditions: [{ kind: 'groupInArea', group: 'gp200', area: 'a9' }] }),
        { op: 'patch', type: 'rule', id: 'r2', value: { require: 'most' } },
        line({ actions: [{ kind: 'sendGroup', group: 'gp200', point: 'p1', speed: 3 }] }),
      ],
    });

    expect(reply.isError).toBe(true);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Nothing was applied. 3 problems in 3 ops.
      ops[0].value.conditions[0].area  unknownId  got "a9". Nearest places: a2, a1 "Wioska".
      ops[1].value.require  invalidValue  got "most". require takes how many conditions must hold: "all", "any", "half", "none".
      ops[2].value.actions[0].speed  unknownKey  got key "speed". sendGroup takes: group, point."
    `);
    expect(map.model.main.script).toBe(before.script);
    expect(map.model.editor).toBe(before.editor);
    expect(map.history.undo()).toBeNull();
  });

  it('folds the warnings of one check about one subject after the first', async () => {
    const model = agentModel(rulesScript(), { subMaps: false });
    const { texts } = model.main;
    const complete = (text: object) => ({ pol: 'a', ...text, eng: 'a', ger: 'a', rus: 'a' });
    const others = Object.fromEntries(Object.entries(texts.texts).map(([id, text]) => [id, complete(text)]));
    model.setDocument(null, 'texts', TextsDocument.parse({ ...texts, texts: others }), ['texts']);
    const shown = { kind: 'showInfoText', seat: 0, infoLine: 0, text: { pol: 'Raz' } };
    const create = { op: 'create', type: 'rule', value: { label: 'Hi', actions: [shown] } };
    const reply = await apply(agentPorts(agentMapPort(model)), { note: 'Hi', ops: [create] });
    expect(reply.text).toMatch(
      /\n[+~] texts\.missingTranslations: [^\n]+\n[+~] and 2 more texts\.missingTranslations$/m,
    );
  });

  it('spells out how to mark a new warning intended once a session', async () => {
    const ports = portsOf();
    const session = createAgentSession();
    const create = { op: 'create', type: 'rule', as: '$later', value: { label: 'Later', active: false } };
    const first = (await apply(ports, { note: 'Later', ops: [create] }, session)).text;
    expect(first).toContain('hint: where the player wants a new warning as it is, mark it intended:');
    const id = /names: \$later=(r\d+)/.exec(first)?.[1] ?? '';
    await apply(ports, { note: 'Drop', ops: [{ op: 'delete', type: 'rule', id }] }, session);
    const again = (await apply(ports, { note: 'Later', ops: [create] }, session)).text;
    expect(again).toContain(
      'hint: to keep the new rules.neverSwitchedOn warning, mark it intended as shown before (type check).',
    );
  });

  it('refuses a field written beside value with where it goes', async () => {
    const reply = await apply(portsOf(), {
      note: 'Add a rule',
      ops: [{ op: 'create', type: 'rule', folder: 'f1', value: { label: 'New' } }],
    });
    expect(reply.text).toContain(
      'ops[0].folder  unknownKey  got key "folder". A field of the entity goes inside value: {"value": {"folder": ...}}. Keys: op, type, as, value.',
    );
  });

  it.each([
    [
      'an unknown kind with the nearest kinds',
      { kind: 'groupInArae', group: 'gp200', area: 'a1' },
      'ops[0].value.conditions[0].kind  unknownKind  got "groupInArae". Nearest conditions: groupInArea',
    ],
    [
      'an unknown key with the fields the kind takes',
      { kind: 'groupInArea', group: 'gp200', area: 'a1', seat: 1 },
      'ops[0].value.conditions[0].seat  unknownKey  got key "seat". groupInArea takes: group, area',
    ],
    [
      'a reference to nothing with the nearest ids',
      { kind: 'groupInArea', group: 'gp200', area: 'a7' },
      'ops[0].value.conditions[0].area  unknownId  got "a7". Nearest places: a2, a1 "Wioska".',
    ],
    [
      'a missing field with what it takes',
      { kind: 'groupInArea', group: 'gp200' },
      'ops[0].value.conditions[0].area  missingField  groupInArea needs area: ',
    ],
  ])('refuses %s', async (_name, written, row) => {
    const reply = await apply(portsOf(), { note: 'One line', ops: [line({ conditions: [written] })] });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(row);
  });

  it('refuses a content name the data pack lacks with its nearest names', async () => {
    const ports = portsOf();
    const names: MapContentNames = ports.content.names;
    const job = names.jobs[0] ?? 'carrier';
    const typo = `${job}x`;
    const spawn = { kind: 'spawnPeople', seat: 1, tribe: 'viking', job: typo, point: 'p1', count: 2 };
    const reply = await apply(ports, { note: 'Spawn', ops: [line({ actions: [spawn] })] });
    expect(reply.text).toMatch(
      new RegExp(
        `ops\\[0\\]\\.value\\.actions\\[0\\]\\.job  contentNames\\.missing  got "${typo}"\\. Nearest: [^\\n]*${job}`,
      ),
    );
  });

  it('refuses a stale replace with the rule and etag as they stand now', async () => {
    const ports = portsOf();
    const { rule, folder } = ruleOf(mapOf(ports).model.main.script, 'r3');
    const value = foldRule(rule, folder, new Set()).rule;

    const reply = await apply(ports, {
      note: 'Pause r3 longer',
      ops: [{ op: 'replace', type: 'rule', id: 'r3', if_match: '000000000000', value }],
    });

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(
      `ops[0].if_match  stale  got "000000000000"; r3 changed since it was read. Now: etag ${etagOf(rule)} json ${JSON.stringify(value)}`,
    );
  });

  it('writes every rule of the largest script back unchanged', async () => {
    const ports = portsOf(largeScript());
    const map = mapOf(ports);
    const before = map.model.main.script;
    const own = editorRules.ownGroups(before);
    const ops = before.folders.flatMap((folder) =>
      folder.rules.map((rule) => ({
        op: 'replace',
        type: 'rule',
        id: rule.id,
        if_match: etagOf(rule),
        value: foldRule(rule, folder.id, own).rule,
      })),
    );

    const reply = await apply(ports, { note: 'Write every rule back', ops });

    expect(reply.isError).toBe(false);
    expect(reply.text).toContain('nothing changed, so no undo step was recorded.');
    expect(map.model.main.script).toBe(before);
    expect(map.history.undo()).toBeNull();
  });

  it("writes beside a player's edit of another rule and reports it in the header", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    session.begin(map, null);
    const { rule, folder } = ruleOf(map.model.main.script, 'r3');
    const value = foldRule(rule, folder, new Set()).rule;
    const relabelled = editorRules.withRule(map.model.main.script, 'r1', (each) => ({
      ...each,
      label: 'Gracz',
    }));
    map.model.setDocument(null, 'script', relabelled, ['rules']);

    const reply = await apply(
      ports,
      {
        note: 'Name r3',
        ops: [
          {
            op: 'replace',
            type: 'rule',
            id: 'r3',
            if_match: etagOf(rule),
            value: { ...value, label: 'Wait' },
          },
        ],
      },
      session,
    );

    expect(reply.isError).toBe(false);
    expect(reply.text.split('\n')[0]).toContain('| 1 player edit since your last call: r1');
    expect(ruleOf(map.model.main.script, 'r3').rule.label).toBe('Wait');
    expect(ruleOf(map.model.main.script, 'r1').rule.label).toBe('Gracz');
  });

  it('replays a retried request id and refuses one reused for another batch', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const args = {
      note: 'Name r2',
      request_id: 'q1',
      ops: [{ op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } }],
    };

    const first = await apply(ports, args, session);
    const retry = await apply(ports, args, session);
    const reused = await apply(ports, { ...args, note: 'Name r2 again' }, session);

    expect(first.isError).toBe(false);
    expect(retry.isError).toBe(false);
    expect(retry.text).toContain(`replay: request_id "q1" was applied before; nothing was applied now.`);
    expect(retry.text).toContain(first.text.split('\n').slice(1).join('\n'));
    expect(reused.isError).toBe(true);
    expect(reused.text).toContain('request_id  requestIdReused  got "q1"');
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
  });

  it('refuses a retried request id once the player undid its step, and replays it after a redo', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const args = {
      note: 'Name r2',
      request_id: 'q1',
      ops: [{ op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } }],
    };

    await apply(ports, args, session);
    map.history.undo();
    const undone = await apply(ports, args, session);
    map.history.redo();
    const redone = await apply(ports, args, session);

    expect(undone.isError).toBe(true);
    expect(undone.text).toContain(
      'request_id  requestUndone  "q1" was applied, then the player undid it; nothing of it is applied now. Ask the player whether it should apply again; to apply it, send the batch with a new request_id.',
    );
    expect(redone.text).toContain('replay: request_id "q1" was applied before');
    expect(ruleOf(map.model.main.script, 'r2').rule.label).toBe('Go');
  });

  it("names the layer's step the player undid before the player's edits in the next header", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const patch = (id: string, label: string) => ({
      note: `Name ${id}`,
      ops: [{ op: 'patch', type: 'rule', id, value: { label } }],
    });

    await apply(ports, patch('r2', 'Go'), session);
    map.history.undo();
    const next = await apply(ports, patch('r3', 'Wait'), session);

    expect(next.text.split('\n')[0]).toBe(
      'map "Dolina" | scope main | rev 3 | the player undid your step "Name r2"',
    );
  });

  it.each([
    ['a rule', portsOf, () => [{ op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } }]],
    ['a thing', portsOf, () => [{ op: 'create', type: 'point', value: { node: '4,2' } }]],
    [
      'a page with its text',
      portsOf,
      () => [
        {
          op: 'create',
          type: 'page',
          value: { label: 'Wieści', layout: [{ kind: 'body', text: { pol: 'Wróg' } }] },
        },
      ],
    ],
    [
      'a unit',
      terrainPorts,
      () => [{ op: 'create', type: 'unit', value: { kind: 'person', seat: 0, job: 'carrier', at: '6,10' } }],
    ],
    ['a stance', portsOf, () => [{ op: 'patch', type: 'stance', id: '2->0', value: { stance: 'enemy' } }]],
    [
      'the ending',
      portsOf,
      (map: MapPort) => [
        { op: 'replace', type: 'ending', if_match: endingEtagOf(map), value: { choice: 'eliminate' } },
      ],
    ],
    [
      'a module',
      gearPorts,
      () => [
        { op: 'replace', type: 'module', id: 'gearSchedule', if_match: settingEtag(undefined), value: GEAR },
      ],
    ],
    [
      'a plan',
      portsOf,
      () => [
        {
          op: 'add_task',
          id: 2,
          value: { kind: 'defend', condition: 'always', area: 'a1', soldiers: { min: 0 } },
        },
      ],
    ],
  ] as const)(
    "tells the player's undo of %s as an undo, not also as a player edit",
    async (_, make, opsOf) => {
      const ports = make();
      const map = mapOf(ports);
      const session = createAgentSession();
      const written = await apply(ports, { note: 'Agent step', ops: opsOf(map) }, session);
      expect(written.isError, written.text).toBe(false);
      map.history.undo();

      expect(session.begin(map, null)).toMatchObject({ undone: ['Agent step'], playerEdits: [] });
    },
  );

  it('answers a dry run with what the batch would write, committing nothing, and the write after it in short', async () => {
    const ports = englishPorts();
    const map = mapOf(ports);
    const before = held(map);
    const session = createAgentSession();
    const batch = { ...(EXAMPLE_BATCH as object), request_id: 'q2' };

    const tried = await apply(ports, { ...batch, dry_run: true }, session);
    const refused = await apply(
      ports,
      { note: 'Bad', dry_run: true, ops: [{ op: 'delete', type: 'rule', id: 'r9' }] },
      session,
    );

    expect(tried.isError).toBe(false);
    expect(tried.text.split('\n').slice(1, 3)).toEqual([
      'Dry run: nothing was applied. The 3 ops would apply as one undo step: Add the beach quest. Ids and etags below are provisional; the last line applies it.',
      'names (provisional): $beach=a3, $arrive=r6',
    ]);
    expect(tried.text).toContain('When groupInArea group="Bjarni" (gp1) area="Beach" (a3) (people)');
    expect(tried.text).toContain('checks: not run on a dry run; they run on the applied batch');
    expect(refused.text).toContain('ops[0].id  unknownId  got "r9".');
    expect(held(map)).toEqual(before);
    expect(map.history.undo()).toBeNull();

    const applied = await apply(ports, batch, session);
    expect(applied.text.split('\n').slice(1, 4)).toEqual([
      'Applied 3 ops as one undo step: Add the beach quest',
      'names: $beach=a3, $arrive=r6',
      'written, as the dry run showed them (read_script or find_things with ids prints them): a3 7cd71a92778f, r6 9ba5017c8799, t2 eb4c2212b315, r1 05cc5d06e318',
    ]);
    expect(applied.text).not.toContain('When groupInArea');
    const again = await apply(englishPorts(), batch, createAgentSession());
    expect(again.text).toContain('When groupInArea group="Bjarni" (gp1) area="Beach" (a3) (people)');
  });

  it('folds notes that differ only by the ids they name into the first', () => {
    expect(
      foldedNotes([
        'r6 has no actions yet.',
        'r7 has no actions yet.',
        't2 missing pol.',
        'r8 has no actions yet.',
      ]),
    ).toEqual(['r6 has no actions yet. (likewise r7, r8)', 't2 missing pol.']);
  });

  it('keeps the header and the line saying the batch was applied when a long header pushes the answer past the cap', async () => {
    const { map } = openedFixture();
    const title = 'T'.repeat(LONG_TITLE_CHARS);
    const meta = { ...map.meta, language: 'eng' as const, title: { eng: title }, subMaps: [] };
    const ports = agentPorts(agentMapPort(openMapModel({ ...map, meta, subMaps: new Map() })));
    const ops = Array.from({ length: MANY_TEXTS }, (_, at) => ({
      op: 'create',
      type: 'text',
      as: `$${'n'.repeat(LONG_NAME_CHARS)}${at}`,
      value: { eng: `Text ${at}` },
    }));

    const reply = await apply(ports, { note: 'Many texts', ops });

    expect(reply.isError).toBe(false);
    expect(reply.text.length).toBeLessThanOrEqual(HARD_CAP_CHARS);
    const lines = reply.text.split('\n');
    expect(lines[0]).toContain(title);
    expect(lines[1]).toBe(`Applied ${MANY_TEXTS} ops as one undo step: Many texts`);
    expect(lines.at(-1)).toBe('[cut at the cap; the batch was applied, do not send it again]');
  });

  it('refuses while the player is busy and says not to poll', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const before = map.model.main.script;
    ports.host.busyWith = 'a terrain stroke';

    const reply = await apply(ports, {
      note: 'Name r2',
      ops: [{ op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } }],
    });

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(
      'busy  The player has a terrain stroke open; an edit now would join it. Do not poll',
    );
    expect(map.model.main.script).toBe(before);
  });

  it('leaves the map untouched when an editor function throws while applying', async () => {
    const ports = englishPorts();
    const map = mapOf(ports);
    const before = held(map);
    vi.spyOn(editorRules, 'withRule').mockImplementation(() => {
      throw new Error('rules: broken');
    });

    const reply = await apply(ports, EXAMPLE_BATCH);

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('internal  rules: broken. Retrying will not help.');
    expect(map.model.main.script).toBe(before.script);
    expect(map.model.main.texts).toBe(before.texts);
    expect(map.model.editor).toBe(before.editor);
    expect(map.history.undo()).toBeNull();
  });
});

/** The token a dry run's answer ends with. */
function tokenOf(text: string): string {
  const token = /\{"apply": "([0-9a-f]+)"\}$/.exec(text)?.[1];
  if (token === undefined) throw new Error(`test: no token in ${text}`);
  return token;
}

const NAME_R2 = { note: 'Name r2', ops: [{ op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } }] };

describe('apply_edits applying a checked batch', () => {
  it('commits what the dry run checked in short, with its note or a new one, once', async () => {
    const ports = englishPorts();
    const map = mapOf(ports);
    const session = createAgentSession();
    const tried = await apply(ports, { ...(EXAMPLE_BATCH as object), dry_run: true }, session);
    const token = tokenOf(tried.text);

    const applied = await apply(ports, { apply: token, note: 'Beach quest' }, session);
    const again = await apply(ports, { apply: token }, session);

    expect(tried.text.split('\n').at(-1)).toBe(`apply it as checked: {"apply": "${token}"}`);
    expect(applied.isError, applied.text).toBe(false);
    expect(applied.text.split('\n').slice(1, 4)).toEqual([
      'Applied 3 ops as one undo step: Beach quest',
      'names: $beach=a3, $arrive=r6',
      'written, as the dry run showed them (read_script or find_things with ids prints them): a3 7cd71a92778f, r6 9ba5017c8799, t2 eb4c2212b315, r1 05cc5d06e318',
    ]);
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
    expect(again.isError).toBe(true);
    expect(again.text).toContain(
      `apply  unknownToken  got "${token}", which applied its batch already; a token applies once, so nothing was applied now. Read what it wrote with read_script or find_things; sending the batch again would write it twice.`,
    );
  });

  it('remembers the request id it applied under, as a write does, and replays a retry of the apply', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const token = tokenOf((await apply(ports, { ...NAME_R2, dry_run: true }, session)).text);

    const applied = await apply(ports, { apply: token, request_id: 'q7' }, session);
    const retried = await apply(ports, { apply: token, request_id: 'q7' }, session);
    const retry = await apply(ports, { ...NAME_R2, request_id: 'q7' }, session);

    expect(applied.isError).toBe(false);
    for (const reply of [retried, retry]) {
      expect(reply.isError, reply.text).toBe(false);
      expect(reply.text).toContain('replay: request_id "q7" was applied before; nothing was applied now.');
    }
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
  });

  it('refuses a token the session never gave, or one of a session switched off', async () => {
    const ports = portsOf();
    const token = tokenOf((await apply(ports, { ...NAME_R2, dry_run: true })).text);

    const reply = await apply(ports, { apply: token });
    const wrong = await apply(ports, { apply: 7, ops: [] });

    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(
      new RegExp(
        `^map "Dolina" \\| rev 0\nNothing was applied..*\napply {2}unknownToken {2}got "${token}"`,
        's',
      ),
    );
    expect(wrong.text).toContain('apply  invalidValue  got 7. apply takes the token a dry run answered.');
    expect(wrong.text).toContain(
      'ops  unknownKey  got key "ops". The token applies the checked batch as it was.',
    );
  });

  it("refuses once the scope's documents changed, saying which", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const token = tokenOf((await apply(ports, { ...NAME_R2, dry_run: true }, session)).text);
    const relabelled = editorRules.withRule(map.model.main.script, 'r1', (each) => ({
      ...each,
      label: 'Gracz',
    }));
    map.model.setDocument(null, 'script', relabelled, ['rules']);

    const reply = await apply(ports, { apply: token }, session);
    const retry = await apply(ports, { apply: token }, session);

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(
      "apply  scopeChangedSinceCheck  the scope's script changed since the check at rev 0.",
    );
    expect(ruleOf(map.model.main.script, 'r2').rule.label).not.toBe('Go');
    expect(retry.text).toContain('which applies nothing: the map changed after its check.');
  });

  it('refuses once another scope changed, though its own documents stand', async () => {
    const ports = agentPorts();
    const map = mapOf(ports);
    const session = createAgentSession();
    const tried = await apply(ports, { ...NAME_R2, scope: 'main', dry_run: true }, session);
    const other = map.model.subMaps.get('s1');
    if (other === undefined) throw new Error('test: the fixture has no sub-map s1');
    map.model.setDocument('s1', 'script', { ...other.script, folders: [...other.script.folders] }, ['rules']);

    const reply = await apply(ports, { apply: tokenOf(tried.text) }, session);

    expect(reply.isError).toBe(true);
    expect(reply.text.split('\n')[0]).toMatch(/^map "Dolina" \| scope main \| rev 1/);
    expect(reply.text).toContain(
      'apply  mapChangedSinceCheck  the map moved from rev 0 to rev 1 since the check',
    );
  });

  it('keeps the token while the player is busy', async () => {
    const ports = portsOf();
    const session = createAgentSession();
    const token = tokenOf((await apply(ports, { ...NAME_R2, dry_run: true }, session)).text);
    ports.host.busyWith = 'a dialog';

    const busy = await apply(ports, { apply: token }, session);
    ports.host.busyWith = null;
    const applied = await apply(ports, { apply: token }, session);

    expect(busy.text).toContain('busy  The player has a dialog open');
    expect(applied.isError, applied.text).toBe(false);
    expect(ruleOf(mapOf(ports).model.main.script, 'r2').rule.label).toBe('Go');
  });

  it('keeps a token a refused apply did not spend, and refuses a spent one', async () => {
    const ports = portsOf();
    const session = createAgentSession();
    const other = { note: 'Name r3', request_id: 'q9', ops: [{ ...NAME_R2.ops[0], id: 'r3' }] };
    expect((await apply(ports, other, session)).isError).toBe(false);
    const token = tokenOf((await apply(ports, { ...NAME_R2, dry_run: true }, session)).text);

    const reused = await apply(ports, { apply: token, request_id: 'q9' }, session);
    const applied = await apply(ports, { apply: token }, session);
    const spent = await apply(ports, { apply: token }, session);

    expect(reused.text).toContain('request_id  requestIdReused  got "q9"');
    expect(applied.isError, applied.text).toBe(false);
    expect(spent.text).toContain(`got "${token}", which applied its batch already`);
  });

  it('keeps the newest checked batches, spent tokens not counted, and says why an older token is gone', async () => {
    const ports = portsOf();
    const session = createAgentSession();
    const named = (id: string, label: string) => ({
      note: `Name ${id}`,
      ops: [{ op: 'patch', type: 'rule', id, value: { label } }],
    });
    const kept = tokenOf((await apply(ports, { ...named('r2', 'Kept'), dry_run: true }, session)).text);
    const label = ruleOf(mapOf(ports).model.main.script, 'r3').rule.label ?? '';
    // Each spends a token on a batch that changes nothing, so the kept token's map stands.
    for (let at = 0; at < MAX_CHECKED_BATCHES; at++) {
      const same = { ...named('r3', label), note: `Same ${at}` };
      const each = tokenOf((await apply(ports, { ...same, dry_run: true }, session)).text);
      expect((await apply(ports, { apply: each }, session)).isError).toBe(false);
    }
    const applied = await apply(ports, { apply: kept }, session);
    const old = tokenOf((await apply(ports, { ...named('r4', 'Old'), dry_run: true }, session)).text);
    for (let at = 0; at < MAX_CHECKED_BATCHES; at++)
      await apply(ports, { ...named('r4', `N${at}`), dry_run: true }, session);
    const forgotten = await apply(ports, { apply: old }, session);

    expect(applied.isError, applied.text).toBe(false);
    expect(forgotten.text).toContain(
      `got "${old}", which applies nothing: this session holds no batch under it: it was never given, or is forgotten, as a session keeps the ${MAX_CHECKED_BATCHES} newest checked batches of the open map.`,
    );
  });
});

describe('apply_edits remembering request ids', () => {
  it('replays the newest request ids and forgets the oldest past the most it keeps', async () => {
    const ports = portsOf();
    const session = createAgentSession();
    const named = (at: number) => ({
      note: `Name r2 ${at}`,
      request_id: `q${at}`,
      ops: [{ op: 'patch', type: 'rule', id: 'r2', value: { label: `L${at}` } }],
    });
    for (let at = 0; at <= MAX_REMEMBERED_REQUESTS; at++) await apply(ports, named(at), session);

    const newest = await apply(ports, named(MAX_REMEMBERED_REQUESTS), session);
    const oldest = await apply(ports, named(0), session);

    expect(newest.text).toContain(`replay: request_id "q${MAX_REMEMBERED_REQUESTS}" was applied before`);
    expect(oldest.text).toContain('Applied 1 op as one undo step: Name r2 0');
    expect(ruleOf(mapOf(ports).model.main.script, 'r2').rule.label).toBe('L0');
  });

  it('remembers an applied batch though the findings after it could not be read, so a retry replays it', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const reads = { count: 0 };
    ports.open = {
      ...map,
      problems: async () => {
        reads.count += 1;
        if (reads.count > 1) throw new Error('test: the worker is gone');
        return map.problems();
      },
    };
    const args = { ...NAME_R2, request_id: 'q1' };

    const applied = await apply(ports, args, session);
    const retry = await apply(ports, args, session);

    expect(applied.isError, applied.text).toBe(false);
    expect(applied.text).toContain(
      "checks after the write: the editor's problems could not be read; get_problems reads them",
    );
    expect(retry.text).toContain('replay: request_id "q1" was applied before; nothing was applied now.');
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
  });

  it.each([
    [
      'an edit',
      (map: MapPort) => map.model.setDocument(null, 'script', { ...map.model.main.script }, ['rules']),
    ],
    ['an undo', (map: MapPort) => map.history.undo()],
  ])('refuses a batch when %s changes the map while the call reads its problems', async (_, change) => {
    const ports = portsOf();
    const map = mapOf(ports);
    await apply(ports, {
      note: 'First',
      ops: [{ op: 'patch', type: 'rule', id: 'r3', value: { label: 'A' } }],
    });
    ports.open = {
      ...map,
      problems: async () => {
        change(map);
        return map.problems();
      },
    };

    const reply = await apply(ports, NAME_R2);

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('changedDuringCall  The map changed while the call ran');
    expect(ruleOf(map.model.main.script, 'r2').rule.label).not.toBe('Go');
  });
});
