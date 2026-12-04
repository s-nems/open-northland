// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { codeBlock } from '../../../src/editor/agent-panel/code-block.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';

let words: EditorMessages['agent'];
beforeAll(async () => {
  words = (await loadEditorMessages('eng')).agent;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('codeBlock', () => {
  it('says a copy failed only until a later copy succeeds', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockRejectedValueOnce(new Error('not allowed')).mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const block = document.body.appendChild(codeBlock('http://127.0.0.1:1/mcp', words));
    const copy = block.querySelector<HTMLButtonElement>('.editor-agent__copy');
    const failed = block.querySelector<HTMLElement>('.editor-agent__copy-failed');
    if (copy === null || failed === null) throw new Error('the block has no copy button or note');
    copy.click();
    await vi.waitFor(() => expect(failed.hidden).toBe(false));
    copy.click();
    await vi.waitFor(() => expect(copy.dataset.copied).toBe('true'));
    expect(failed.hidden).toBe(true);
  });
});
