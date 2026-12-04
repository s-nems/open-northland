import { describe, expect, it } from 'vitest';
import type { Draft } from '../../src/edits/handler.js';
import { brokenReferences } from '../../src/edits/references.js';
import { agentModel } from '../support/agent-map.js';

const draftOf = (model: ReturnType<typeof agentModel>, script = model.main.script): Draft => ({
  script,
  texts: model.main.texts,
  briefing: model.main.briefing,
  editor: model.editor,
  meta: model.meta,
  main: true,
  parts: new Set(),
  touched: [],
  notes: [],
});

describe('the references a batch breaks', () => {
  it('names a reference the draft leaves dangling that the stored scope did not hold, and nothing else', () => {
    const model = agentModel(undefined, { subMaps: false });
    const { script } = model.main;
    expect(brokenReferences(model, null, draftOf(model))).toEqual([]);
    const broken = { ...script, places: [] };

    const problems = brokenReferences(model, null, draftOf(model, broken));

    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]?.code).toBe('danglingReference');
    expect(problems[0]?.message).toMatch(
      /^rule r\d+ \(folders\.\d+\.rules\.\d+\.\w+\.\d+\.\w+\) names "[pa]\d+", which the scope does not hold once the batch is applied/u,
    );
  });
});
