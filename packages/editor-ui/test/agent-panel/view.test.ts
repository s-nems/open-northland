import { formatMessage } from '@open-northland/i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import { agentPanelView } from '../../src/agent-panel/view.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';

const PORT = 52847;
let words: EditorMessages['agent'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent;
});

describe('agentPanelView', () => {
  it('in a browser offers no switch and says the desktop version has the connection', () => {
    const view = agentPanelView(null, words);
    expect([view.state, view.switchedOn, view.address]).toEqual(['web', null, null]);
    expect(view.summary).toBe(words.web);
  });

  it('a server that failed to start keeps the switch on and says why', () => {
    const taken = agentPanelView(
      { enabled: true, port: null, defaultPort: PORT, failed: 'portsTaken' },
      words,
    );
    expect([taken.state, taken.switchedOn, taken.name, taken.address]).toEqual([
      'failed',
      true,
      words.failed,
      null,
    ]);
    expect(taken.summary).toBe(formatMessage(words.portsTaken, { port: PORT }));
    const broken = agentPanelView(
      { enabled: true, port: null, defaultPort: PORT, failed: 'notStarted' },
      words,
    );
    expect(broken.summary).toBe(words.notStarted);
  });
});
