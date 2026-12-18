import { MISSION_QUESTION_MAX_ANSWERS, MISSION_QUESTION_MIN_ANSWERS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import {
  agentMapPort,
  agentModel,
  agentPorts,
  FILES,
  type TestPorts,
  withFilms,
} from '../support/agent-map.js';

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, args: unknown) => applyEdits(ports, createAgentSession(), args);

/** A batch that makes question $druid of three answers from texts of its own, which a rule asks seat 0
 *  and another waits on for seat 0's pick of the third. */
const DRUID = {
  note: 'Druid',
  scope: 'main',
  ops: [
    { op: 'create', type: 'text', as: '$title', value: { pol: 'Druid' } },
    { op: 'create', type: 'text', as: '$swords', value: { pol: 'Miecze' } },
    { op: 'create', type: 'text', as: '$bows', value: { pol: 'Łuki' } },
    { op: 'create', type: 'text', as: '$spears', value: { pol: 'Włócznie' } },
    {
      op: 'create',
      type: 'question',
      as: '$druid',
      value: {
        label: 'Druid',
        title: '$title',
        answers: [{ text: '$swords', icon: 'sword' }, { text: '$bows' }, { text: '$spears' }],
        computerAnswer: 2,
      },
    },
    {
      op: 'create',
      type: 'rule',
      value: { actions: [{ kind: 'askQuestion', question: '$druid', seat: 0 }] },
    },
    {
      op: 'create',
      type: 'rule',
      value: { conditions: [{ kind: 'questionAnswered', question: '$druid', answer: 3, seat: 0 }] },
    },
  ],
};

describe('apply_edits on questions', () => {
  it('creates a question of texts of the batch, which rules ask and wait for', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    const made = await apply(ports, DRUID);
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('$druid=main:q1');
    const [question] = map.model.main.script.questions ?? [];
    expect(question).toMatchObject({ id: 'q1', label: 'Druid', computerAnswer: 2 });
    expect(question?.answers.map((answer) => answer.icon)).toEqual(['sword', undefined, undefined]);
    const words = (question?.answers ?? []).map(({ text }) => map.model.main.texts.texts[text]);
    expect(words).toEqual([{ pol: 'Miecze' }, { pol: 'Łuki' }, { pol: 'Włócznie' }]);
  });

  it('patches a question, refuses answers or a computer pick past what it offers, and deletes it with its lines', async () => {
    const ports = agentPorts(agentMapPort());
    const map = mapOf(ports);
    expect((await apply(ports, DRUID)).isError).toBe(false);
    const first = map.model.main.script.questions?.[0]?.answers[0]?.text;

    const shrunk = await apply(ports, {
      note: 'Two answers',
      scope: 'main',
      ops: [
        { op: 'patch', type: 'question', id: 'q1', value: { answers: [{ text: first }, { text: first }] } },
      ],
    });
    // A rule waits for the third answer, which two answers would leave it waiting for in vain.
    expect(shrunk.isError).toBe(true);
    expect(shrunk.text).toContain('"q1 answer 3"');
    expect(map.model.main.script.questions?.[0]?.answers).toHaveLength(3);

    const past = await apply(ports, {
      note: 'Past',
      scope: 'main',
      ops: [{ op: 'patch', type: 'question', id: 'q1', value: { computerAnswer: 4 } }],
    });
    expect(past.isError).toBe(true);
    expect(past.text).toContain('computerAnswer takes');

    const one = await apply(ports, {
      note: 'One answer',
      scope: 'main',
      ops: [
        { op: 'patch', type: 'question', id: 'q1', value: { answers: [{ text: first, icon: 'teapot' }] } },
      ],
    });
    expect(one.isError).toBe(true);
    expect(one.text).toContain(
      `answers takes ${MISSION_QUESTION_MIN_ANSWERS}..${MISSION_QUESTION_MAX_ANSWERS} answers`,
    );

    const cleared = await apply(ports, {
      note: 'Leave it open',
      scope: 'main',
      ops: [{ op: 'patch', type: 'question', id: 'q1', value: { computerAnswer: null, text: first } }],
    });
    expect(cleared.isError, cleared.text).toBe(false);
    expect(map.model.main.script.questions?.[0]).not.toHaveProperty('computerAnswer');
    expect(map.model.main.script.questions?.[0]?.text).toBe(first);

    const kept = await apply(ports, {
      note: 'Drop',
      scope: 'main',
      ops: [{ op: 'delete', type: 'question', id: 'q1' }],
    });
    expect(kept.isError).toBe(true);
    const dropped = await apply(ports, {
      note: 'Drop',
      scope: 'main',
      ops: [{ op: 'delete', type: 'question', id: 'q1', uses: 'remove_lines' }],
    });
    expect(dropped.isError, dropped.text).toBe(false);
    expect(map.model.main.script.questions).toBeUndefined();
  });

  it("writes, reads and takes off a question's picture, a picture file of the map", async () => {
    const ports = agentPorts(agentMapPort(withFilms(agentModel())));
    const map = mapOf(ports);
    expect((await apply(ports, DRUID)).isError).toBe(false);
    const patch = (picture: unknown) =>
      apply(ports, {
        note: 'Portrait',
        scope: 'main',
        ops: [{ op: 'patch', type: 'question', id: 'q1', value: { picture } }],
      });

    const pictured = await patch(FILES.poster);
    expect(pictured.isError, pictured.text).toBe(false);
    expect(map.model.main.script.questions?.[0]?.picture).toBe(FILES.poster);
    expect(pictured.text).toContain(`picture ${FILES.poster}`);

    // Subtitles are no picture: the refusal names the picture files there are.
    const subtitles = await patch(FILES.subtitles);
    expect(subtitles.isError).toBe(true);
    expect(subtitles.text).toContain(`Nearest picture files: ${FILES.poster}`);

    const cleared = await patch(null);
    expect(cleared.isError, cleared.text).toBe(false);
    expect(map.model.main.script.questions?.[0]).not.toHaveProperty('picture');
  });

  it('refuses a question without a title or with too few answers', async () => {
    const reply = await apply(agentPorts(agentMapPort()), {
      note: 'Bare',
      scope: 'main',
      ops: [{ op: 'create', type: 'question', value: { answers: [{ text: 't1' }] } }],
    });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('A question needs its title');
    expect(reply.text).toContain(
      `answers takes ${MISSION_QUESTION_MIN_ANSWERS}..${MISSION_QUESTION_MAX_ANSWERS} answers`,
    );
  });
});
