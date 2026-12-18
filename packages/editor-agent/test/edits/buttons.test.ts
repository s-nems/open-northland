import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentPorts, type TestPorts } from '../support/agent-map.js';

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, args: unknown) => applyEdits(ports, createAgentSession(), args);

describe('apply_edits on buttons', () => {
  it('creates a button captioned by a text of the batch, which rules show and wait for', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    const made = await apply(ports, {
      note: 'Help button',
      scope: 'main',
      ops: [
        { op: 'create', type: 'text', as: '$caption', value: { pol: 'Pomoc' } },
        {
          op: 'create',
          type: 'button',
          as: '$help',
          value: { label: 'Pomoc', text: '$caption', icon: 'horn', pinned: true },
        },
        {
          op: 'create',
          type: 'rule',
          value: { actions: [{ kind: 'showButton', button: '$help', seat: 0 }] },
        },
        {
          op: 'create',
          type: 'rule',
          value: {
            repeat: true,
            conditions: [{ kind: 'buttonPressed', button: '$help', seat: 0 }],
            actions: [{ kind: 'hideButton', button: '$help', seat: 0 }],
          },
        },
      ],
    });
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('$help=main:bt1');
    const caption = map.model.main.script.buttons?.[0]?.text;
    expect(map.model.main.script.buttons).toEqual([
      { id: 'bt1', label: 'Pomoc', text: caption, icon: 'horn', pinned: true },
    ]);
    expect(caption === undefined ? undefined : map.model.main.texts.texts[caption]).toEqual({ pol: 'Pomoc' });
  });

  it('patches a button, takes its hover text away with null, and deletes it with the lines naming it', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    const made = await apply(ports, {
      note: 'Button',
      scope: 'main',
      ops: [
        { op: 'create', type: 'text', as: '$caption', value: { pol: 'Pomoc' } },
        { op: 'create', type: 'text', as: '$hint', value: { pol: 'Wzywa pomoc' } },
        { op: 'create', type: 'button', as: '$help', value: { text: '$caption', hint: '$hint' } },
        {
          op: 'create',
          type: 'rule',
          value: { actions: [{ kind: 'showButton', button: '$help', seat: 0 }] },
        },
      ],
    });
    expect(made.isError, made.text).toBe(false);
    const patched = await apply(ports, {
      note: 'Once',
      scope: 'main',
      ops: [{ op: 'patch', type: 'button', id: 'bt1', value: { hint: null, once: true, icon: 'shield' } }],
    });
    expect(patched.isError, patched.text).toBe(false);
    expect(map.model.main.script.buttons?.[0]).toMatchObject({ icon: 'shield', once: true });
    expect(map.model.main.script.buttons?.[0]).not.toHaveProperty('hint');

    const wrong = await apply(ports, {
      note: 'Wrong',
      scope: 'main',
      ops: [{ op: 'patch', type: 'button', id: 'bt1', value: { icon: 'teapot', cooldownSeconds: 0 } }],
    });
    expect(wrong.isError).toBe(true);
    expect(wrong.text).toContain('icon takes one of');
    expect(wrong.text).toContain('cooldownSeconds takes whole seconds');

    const kept = await apply(ports, {
      note: 'Drop',
      scope: 'main',
      ops: [{ op: 'delete', type: 'button', id: 'bt1' }],
    });
    expect(kept.isError).toBe(true);
    const dropped = await apply(ports, {
      note: 'Drop',
      scope: 'main',
      ops: [{ op: 'delete', type: 'button', id: 'bt1', uses: 'remove_lines' }],
    });
    expect(dropped.isError, dropped.text).toBe(false);
    expect(map.model.main.script.buttons).toBeUndefined();
  });

  it('gives a button a cost of goods of the pack, refuses one it cannot hold, and frees it with null', async () => {
    const base = agentPorts(agentMapPort());
    const names = { ...base.content.names, goods: ['wood', 'sword'] };
    const ports = { ...base, content: { ...base.content, names } };
    const map = mapOf(ports);
    const cost = [
      { good: 'sword', amount: 40 },
      { good: 'wood', amount: 5 },
    ];
    const made = await apply(ports, {
      note: 'Catapult',
      scope: 'main',
      ops: [
        { op: 'create', type: 'text', as: '$caption', value: { pol: 'Katapulta' } },
        { op: 'create', type: 'button', value: { text: '$caption', cost } },
      ],
    });
    expect(made.isError, made.text).toBe(false);
    expect(map.model.main.script.buttons?.[0]?.cost).toEqual(cost);

    const wrong = await apply(ports, {
      note: 'Wrong',
      scope: 'main',
      ops: [
        {
          op: 'patch',
          type: 'button',
          id: 'bt1',
          value: {
            cost: [
              { good: 'swrod', amount: 1 },
              { good: 'wood', amount: 1 },
              { good: 'wood', amount: 2 },
            ],
          },
        },
      ],
    });
    expect(wrong.isError).toBe(true);
    expect(wrong.text).toContain('cost[0].good  contentNames.missing  got "swrod"');
    expect(wrong.text).toContain('A button costs each good once');
    const empty = await apply(ports, {
      note: 'Empty',
      scope: 'main',
      ops: [{ op: 'patch', type: 'button', id: 'bt1', value: { cost: [] } }],
    });
    expect(empty.text).toContain('cost takes 1..');

    const free = await apply(ports, {
      note: 'Free',
      scope: 'main',
      ops: [{ op: 'patch', type: 'button', id: 'bt1', value: { cost: null } }],
    });
    expect(free.isError, free.text).toBe(false);
    expect(map.model.main.script.buttons?.[0]).not.toHaveProperty('cost');
  });

  it('refuses a button without a caption', async () => {
    const reply = await apply(agentPorts(agentMapPort()), {
      note: 'Bare',
      scope: 'main',
      ops: [{ op: 'create', type: 'button', value: { icon: 'star' } }],
    });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('A button needs its caption');
  });
});
