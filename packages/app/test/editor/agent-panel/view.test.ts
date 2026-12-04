import { beforeAll, describe, expect, it } from 'vitest';
import { agentPanelView, openingPage } from '../../../src/editor/agent-panel/view.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { formatMessage } from '../../../src/i18n/index.js';

const PORT = 52847;
const MOVED_PORT = 52849;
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

  it('switched off names its state and says what switching on allows, without an address', () => {
    const view = agentPanelView({ enabled: false, port: null, defaultPort: PORT }, words);
    expect([view.state, view.switchedOn, view.name, view.summary, view.address]).toEqual([
      'off',
      false,
      words.off,
      words.offSummary,
      null,
    ]);
  });

  it('switched on before the server holds a port reads as starting, not as a failure', () => {
    const view = agentPanelView({ enabled: true, port: null, defaultPort: PORT }, words);
    expect([view.state, view.switchedOn, view.address, view.warning]).toEqual(['starting', true, null, null]);
    expect([view.name, view.summary]).toEqual([words.starting, words.startingSummary]);
  });

  it('on says an agent can connect while the editor is open, and gives the address', () => {
    const view = agentPanelView({ enabled: true, port: PORT, defaultPort: PORT }, words);
    expect([view.state, view.name, view.summary, view.warning]).toEqual([
      'on',
      words.on,
      words.onSummary,
      null,
    ]);
    expect(view.address).toBe(`http://127.0.0.1:${PORT}/mcp`);
  });

  it('on another port warns that clients set up earlier need the new address', () => {
    const view = agentPanelView({ enabled: true, port: MOVED_PORT, defaultPort: PORT }, words);
    expect([view.state, view.summary]).toEqual(['moved', words.onSummary]);
    expect(view.address).toBe(`http://127.0.0.1:${MOVED_PORT}/mcp`);
    expect(view.warning).toBe(formatMessage(words.moved, { port: PORT }));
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

describe('openingPage', () => {
  it('opens on the activity once the agent called, else on how to connect', () => {
    expect([openingPage(0), openingPage(1)]).toEqual(['connect', 'activity']);
  });
});
