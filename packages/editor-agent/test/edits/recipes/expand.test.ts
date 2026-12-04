import { CHEST_TYPES, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { commitDocumentEdit } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  BriefingDocument,
  ScriptDocument,
  TextsDocument,
  writeMapDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { recipeExample } from '../../../src/catalogue/recipes.js';
import { createBatch } from '../../../src/edits/batch.js';
import { MAX_BATCH_OPS, MAX_RECIPE_OPS } from '../../../src/edits/envelope.js';
import { recipeWrite } from '../../../src/edits/recipes/expand.js';
import { RECIPE_NAMES } from '../../../src/edits/recipes/table.js';
import type { TestPorts } from '../../support/agent-map.js';
import { applyOps, CHEST_NODE, mapOf, recipePorts } from '../../support/recipe-map.js';

/** The canonical text of every document a recipe writes. */
const documents = (model: MapModel) =>
  [
    writeMapDocument(ScriptDocument, model.main.script),
    writeMapDocument(TextsDocument, model.main.texts),
    writeMapDocument(BriefingDocument, model.main.briefing),
  ].join('\n');

/** The documents with the places in id order: a batch creates points before areas and squares, where
 *  the editor's recipe adds them in the order it names them. */
function byId(model: MapModel): string {
  const { script } = model.main;
  const places = [...script.places].sort((a, b) => a.id.localeCompare(b.id));
  return documents({ ...model, main: { ...model.main, script: { ...script, places } } });
}

/** The plain ops an expand answer prints. */
function expandedOps(text: string): unknown[] {
  const json = text.split('\n').find((line) => line.startsWith('{'));
  if (json === undefined) throw new Error(`test: no plain ops in\n${text}`);
  const parsed: { readonly ops: unknown[] } = JSON.parse(json);
  return parsed.ops;
}

/** What the editor's recipe writes for `op` on the map `ports` holds, committed straight. */
function editorDirect(ports: TestPorts, op: Readonly<Record<string, unknown>>): void {
  const { model, history } = mapOf(ports);
  const { script, texts, briefing } = model.main;
  const input = { map: model, scope: null, documents: { script, texts, briefing } };
  const batch = createBatch(
    { ...input, editor: model.editor, meta: model.meta, ports, placing: null },
    [],
    new Map(),
    new Set(),
    new Set(),
  );
  const written = recipeWrite(op, 0, batch);
  if (!written.ok) throw new Error(`test: the recipe was refused: ${JSON.stringify(written.problems)}`);
  commitDocumentEdit(model, history, written.edit.edit);
}

const refusal = (text: string) => text.split('\n').filter((line) => line.startsWith('ops['));

describe('a recipe op', () => {
  it.each(RECIPE_NAMES)(
    'applies the catalogue example of %s as the editor writes it, in one undo step',
    async (name) => {
      const op = recipeExample(name);
      const ports = recipePorts();
      const { model, history } = mapOf(ports);
      const before = documents(model);
      const reply = await applyOps(ports, [op]);
      expect(reply.isError, reply.text).toBe(false);
      expect(reply.text).toContain('Applied 1 op as one undo step: Recipe');
      const written = documents(model);

      const direct = recipePorts();
      editorDirect(direct, op);
      expect(byId(mapOf(direct).model)).toBe(byId(model));

      const plain = recipePorts();
      const expanded = await applyOps(plain, [{ ...op, expand: true }]);
      expect(expanded.text).toContain('Expanded: nothing was applied.');
      expect(documents(mapOf(plain).model)).toBe(before);
      const again = await applyOps(plain, expandedOps(expanded.text));
      expect(again.isError, again.text).toBe(false);
      expect(documents(mapOf(plain).model)).toBe(written);

      history.undo();
      expect(documents(model)).toBe(before);
      expect(history.nextUndo).toBeNull();
    },
  );

  it('refuses more recipe ops than a call takes, and recipes that expand past the ops a call takes', async () => {
    const op = recipeExample('defeatOnDeath');
    const many = await applyOps(
      recipePorts(),
      Array.from({ length: MAX_RECIPE_OPS + 1 }, () => op),
    );
    const expanded = await applyOps(recipePorts(), [
      ...Array.from({ length: MAX_BATCH_OPS - 1 }, () => ({
        op: 'create',
        type: 'text',
        value: { pol: 'x' },
      })),
      op,
    ]);

    expect(many.text).toContain(
      `ops  tooManyOps  got ${MAX_RECIPE_OPS + 1} recipe ops. A call takes at most ${MAX_RECIPE_OPS}: send the rest in another call.`,
    );
    expect(expanded.text).toMatch(/ops {2}tooManyOps {2}the batch expands to \d+ ops with its recipes\./u);
  });

  it('takes a place an earlier op of the batch creates, and names its parts after "as" for later ops', async () => {
    const ports = recipePorts();
    const reply = await applyOps(ports, [
      { op: 'create', type: 'area', as: '$camp', value: { node: '4,2', range: 2, label: 'Camp' } },
      {
        op: 'recipe',
        recipe: 'objective',
        as: '$camp_goal',
        params: {
          player: 0,
          text: { eng: 'Hold the camp' },
          ask: { kind: 'reached', who: { seat: 0 }, area: '$camp' },
        },
      },
      { op: 'add_lines', id: 'r1', actions: [{ kind: 'switchOnRule', rule: '$camp_goal_rule1' }] },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    const { script } = mapOf(ports).model.main;
    const camp = script.places.filter((place) => place.label === 'Camp');
    expect(camp).toHaveLength(1);
    const rule = script.folders.at(-1)?.rules[0];
    expect(rule?.conditions).toEqual([{ kind: 'seatInArea', seat: 0, area: camp[0]?.id }]);
    const r1 = script.folders.flatMap((folder) => folder.rules).find((each) => each.id === 'r1');
    expect(r1?.actions.at(-1)).toEqual({ kind: 'switchOnRule', rule: rule?.id });
  });

  it('loses a seat once its headquarters falls, putting the headquarters into a group of its own', async () => {
    const ports = recipePorts();
    const { model } = mapOf(ports);
    const { script } = model.main;
    const units = script.units.map((unit) =>
      unit.id === 'u2' ? { ...unit, seat: 0, group: undefined } : unit,
    );
    model.setDocument(null, 'script', { ...script, units }, ['units']);
    const reply = await applyOps(ports, [
      { op: 'recipe', recipe: 'defeatOnDeath', params: { headquarters: 0, loser: 0 } },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    const after = mapOf(ports).model.main.script;
    const group = after.units.find((unit) => unit.id === 'u2');
    const id = group !== undefined && 'group' in group ? group.group : undefined;
    expect(after.groups.find((each) => each.id === id)).toMatchObject({ kind: 'buildings', label: 'Defeat' });
    expect(after.folders.at(-1)?.rules[0]).toMatchObject({
      conditions: [{ kind: 'groupGone', group: id }],
      actions: [{ kind: 'loseMatch', seat: 0 }, { kind: 'switchOffAllRules' }],
    });
  });

  it('refuses a defeat naming no group or two, and a headquarters a new group would take from another', async () => {
    const ports = recipePorts();
    const none = await applyOps(ports, [{ op: 'recipe', recipe: 'defeatOnDeath', params: { loser: 0 } }]);
    expect(refusal(none.text)).toEqual([
      'ops[0].params  invalidValue  got none of them. Give exactly one of hero, buildings, headquarters: the group whose loss loses the match.',
    ]);
    const { model } = mapOf(ports);
    const { script } = model.main;
    const beside = {
      id: 'u9',
      kind: 'building',
      hx: 8,
      hy: 8,
      seat: 0,
      houseType: 'viking hq',
      set: 'viking',
      group: 'go300',
    };
    model.setDocument(null, 'script', ScriptDocument.parse({ ...script, units: [...script.units, beside] }), [
      'units',
    ]);
    const two = await applyOps(ports, [
      { op: 'recipe', recipe: 'defeatOnDeath', params: { buildings: 'go300', hero: 'gp200', loser: 1 } },
    ]);
    expect(refusal(two.text)).toEqual([
      'ops[0].params  invalidValue  got 2 of them. Give exactly one of hero, buildings, headquarters: the group whose loss loses the match.',
    ]);
    const mixed = await applyOps(ports, [
      { op: 'recipe', recipe: 'defeatOnDeath', params: { headquarters: 1, loser: 1 } },
    ]);
    expect(refusal(mixed.text)).toEqual([
      'ops[0].params.headquarters  invalidValue  got 1; seat 1\'s headquarters stands in go300 beside other units, and a new group would take it out of go300. Name "buildings": "go300" to lose once all of go300 is gone, or move the headquarters out of it first.',
    ]);
  });

  describe('of a seat with two headquarters', () => {
    /** The fixture with a second headquarters of seat 1, ungrouped, and seat 1's u2 in `u2Group`. */
    function twoHeadquarters(u2Group: string | undefined) {
      const ports = recipePorts();
      const { model } = mapOf(ports);
      const { script } = model.main;
      const second = {
        id: 'u9',
        kind: 'building',
        hx: 8,
        hy: 8,
        seat: 1,
        houseType: 'viking hq',
        set: 'viking',
      };
      const units = [
        ...script.units.map((unit) => (unit.id === 'u2' ? { ...unit, group: u2Group } : unit)),
        second,
      ];
      model.setDocument(null, 'script', ScriptDocument.parse({ ...script, units }), ['units']);
      return ports;
    }
    const defeat = { op: 'recipe', recipe: 'defeatOnDeath', params: { headquarters: 1, loser: 1 } };

    it('refuses where one stands alone in a group and the other in none, naming the group', async () => {
      const ports = twoHeadquarters('go300');
      const reply = await applyOps(ports, [defeat]);
      expect(refusal(reply.text)).toEqual([
        'ops[0].params.headquarters  invalidValue  got 1; seat 1\'s headquarters stand apart: u2 in go300, u9 in no group, and a new group of them all would take u2 out of go300. Put them all into one group that holds nothing else, or name "buildings" instead.',
      ]);
    });

    it('puts both into a new group where neither is grouped', async () => {
      const ports = twoHeadquarters(undefined);
      const reply = await applyOps(ports, [defeat]);
      expect(reply.isError, reply.text).toBe(false);
      const { units } = mapOf(ports).model.main.script;
      const groups = units
        .filter((unit) => unit.id === 'u2' || unit.id === 'u9')
        .map((unit) => ('group' in unit ? unit.group : undefined));
      expect(groups[0]).toBeDefined();
      expect(groups[1]).toBe(groups[0]);
      expect(mapOf(ports).model.main.script.folders.at(-1)?.rules[0]?.conditions).toEqual([
        { kind: 'groupGone', group: groups[0] },
      ]);
    });
  });

  it('names the parts of a recipe op before it', async () => {
    const ports = recipePorts();
    const reply = await applyOps(ports, [
      {
        op: 'recipe',
        recipe: 'objective',
        as: '$second',
        params: { player: 0, text: { eng: 'Build up' }, active: false, ask: { kind: 'people', amount: 30 } },
      },
      {
        op: 'recipe',
        recipe: 'followUp',
        params: { trigger: { kind: 'time', seconds: 60 }, after: { next: '$second_rule1' } },
      },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toMatch(/\$second_rule1=(r\d+)/);
  });

  it('writes a text in each language given, says which it misses, and takes a text the map holds', async () => {
    const ports = recipePorts();
    const both = await applyOps(ports, [
      {
        op: 'recipe',
        recipe: 'objective',
        params: { player: 0, text: { eng: 'Survive', pol: 'Przetrwaj' }, ask: { kind: 'people', amount: 5 } },
      },
    ]);
    expect(both.isError, both.text).toBe(false);
    const { model } = mapOf(ports);
    const goal = model.main.script.folders.at(-1)?.rules[0]?.objective;
    expect(model.main.texts.texts[goal ?? 't0']).toEqual({ eng: 'Survive', pol: 'Przetrwaj' });
    expect(both.text).not.toContain('missing pol');

    const one = await applyOps(ports, [
      {
        op: 'recipe',
        recipe: 'objective',
        params: { player: 0, text: { eng: 'Grow' }, ask: { kind: 'people', amount: 9 } },
      },
    ]);
    expect(one.text).toMatch(/note: t\d+ missing pol\./);
    const held = await applyOps(ports, [
      {
        op: 'recipe',
        recipe: 'objective',
        params: { player: 0, text: 't1', ask: { kind: 'people', amount: 9 } },
      },
    ]);
    expect(held.isError, held.text).toBe(false);
    expect(mapOf(ports).model.main.script.folders.at(-1)?.rules[0]?.objective).toBe('t1');
  });

  it('writes into the folder given, at its end, and into a new folder named after the recipe without one', async () => {
    const ports = recipePorts();
    const op = {
      op: 'recipe',
      recipe: 'victory',
      params: { winner: 0, trigger: { kind: 'defeated', player: 1 } },
    };
    const folders = mapOf(ports).model.main.script.folders.length;
    const into = await applyOps(ports, [{ ...op, folder: 'f1', labels: { rule: 'Jarl wins' } }]);
    expect(into.isError, into.text).toBe(false);
    const { script } = mapOf(ports).model.main;
    expect(script.folders).toHaveLength(folders);
    expect(script.folders[0]?.rules.at(-1)).toMatchObject({ label: 'Jarl wins' });
    await applyOps(ports, [op]);
    expect(mapOf(ports).model.main.script.folders.at(-1)).toMatchObject({ label: 'Victory' });
  });

  it('answers a dry run with the same batch in plain ops, applying nothing', async () => {
    const ports = recipePorts();
    const before = documents(mapOf(ports).model);
    const reply = await applyOps(ports, [recipeExample('victory')], { dry_run: true });
    expect(reply.text).toContain('The same batch in plain ops, which apply as the recipe ops do:');
    expect(expandedOps(reply.text)).toHaveLength(2);
    expect(documents(mapOf(ports).model)).toBe(before);
  });

  it('refuses the recipes it does not run by name, saying why', async () => {
    const ports = recipePorts();
    for (const name of ['openPath', 'animalLair', 'subMapTrip']) {
      const reply = await applyOps(ports, [{ op: 'recipe', recipe: name, params: {} }]);
      expect(reply.isError).toBe(true);
      expect(refusal(reply.text)[0]).toMatch(
        new RegExp(`^ops\\[0\\]\\.recipe  unwritableRecipe  got "${name}"\\. The op does not run it: `),
      );
    }
    const wrong = await applyOps(ports, [{ op: 'recipe', recipe: 'objectiv', params: {} }]);
    expect(refusal(wrong.text)[0]).toContain('nearest: objective');
  });

  it('refuses a chest it would have to lay or empty, naming at', async () => {
    const ports = recipePorts();
    const reply = await applyOps(ports, [
      { op: 'recipe', recipe: 'chestReward', params: { at: '2,2', player: 0 } },
    ]);
    expect(refusal(reply.text)).toEqual([
      `ops[0].params.at  invalidValue  got "2,2", where no object stands there. The op lays no chest and empties none, which writes the terrain: it takes the node of a chest of contents "empty" or "nothing", which hand out nothing. Lay or empty the chest with the editor's objects first.`,
    ]);
    const { terrain } = mapOf(ports).model.main;
    terrain.lanes.objectChest[CHEST_NODE.hy * terrain.width * HALF_CELLS_PER_CELL + CHEST_NODE.hx] =
      CHEST_TYPES.food;
    const full = await applyOps(ports, [
      { op: 'recipe', recipe: 'chestReward', params: { at: `${CHEST_NODE.hx},${CHEST_NODE.hy}`, player: 0 } },
    ]);
    expect(refusal(full.text)[0]).toContain('where the chest there holds "food".');
    terrain.lanes.objectChest[CHEST_NODE.hy * terrain.width * HALF_CELLS_PER_CELL + CHEST_NODE.hx] =
      CHEST_TYPES.nothing;
    const nothing = await applyOps(ports, [
      { op: 'recipe', recipe: 'chestReward', params: { at: `${CHEST_NODE.hx},${CHEST_NODE.hy}`, player: 0 } },
    ]);
    expect(nothing.isError, nothing.text).toBe(false);
  });

  it('refuses a bad parameter at its path, saying what would work', async () => {
    const ports = recipePorts();
    const before = documents(mapOf(ports).model);
    const reply = await applyOps(ports, [
      {
        op: 'recipe',
        recipe: 'objective',
        params: { player: 0, ask: { kind: 'goods', good: 'woood', amount: 0, area: 'a1' }, extra: 1 },
      },
    ]);
    expect(refusal(reply.text)).toEqual([
      'ops[0].params.extra  unknownKey  got key "extra". Keys: player, text, active, ask, reward, after.',
      'ops[0].params.ask.good  contentNames.missing  got "woood". Nearest: wood, spear_wooden.',
      'ops[0].params.ask.amount  invalidValue  got 0. amount takes a whole number 1 or more.',
    ]);
    expect(documents(mapOf(ports).model)).toBe(before);
  });

  it('runs two recipes of one call as one undo step, each part under a label of its own', async () => {
    const goal = {
      op: 'recipe',
      recipe: 'objective',
      params: {
        player: 0,
        ask: { kind: 'goods', good: 'wood', amount: 20, area: { node: '4,2', range: 3 } },
        reward: { kind: 'units', job: 'carrier', amount: 3, point: { node: '2,2' } },
      },
    };
    const ports = recipePorts();
    const { model, history } = mapOf(ports);
    const before = documents(model);
    const reply = await applyOps(ports, [goal, goal]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain('Applied 2 ops as one undo step: Recipe');
    const labels = (kind: string) =>
      model.main.script.places.filter((place) => place.kind === kind).map((place) => place.label);
    expect(labels('area')).toEqual(expect.arrayContaining(['Objective', 'Objective (2)']));
    expect(labels('point')).toEqual(expect.arrayContaining(['Objective', 'Objective (2)']));
    history.undo();
    expect(documents(model)).toBe(before);
  });

  it('labels a part apart from a place an earlier plain op of the call creates', async () => {
    const ports = recipePorts();
    const reply = await applyOps(ports, [
      { op: 'create', type: 'point', value: { node: '2,2', label: 'Gate' } },
      recipeExample('objective'),
    ]);
    expect(reply.isError, reply.text).toBe(false);
    const points = mapOf(ports).model.main.script.places.filter((place) => place.kind === 'point');
    expect(points.map((place) => place.label)).toEqual(expect.arrayContaining(['Gate', 'Gate (2)']));
  });
});
