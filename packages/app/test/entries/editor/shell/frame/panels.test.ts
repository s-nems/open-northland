// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { createStagePanels } from '../../../../../src/entries/editor/shell/frame/panels.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

afterEach(() => document.body.replaceChildren());

describe('the stage panels', () => {
  it("hand the keyboard to the open stage's first control a Tab reaches", async () => {
    const words = await loadEditorMessages('pol');
    const body = document.createElement('div');
    body.innerHTML =
      '<p hidden><button>hidden</button></p><button disabled>off</button><button tabindex="-1">walked</button><button id="first">first</button>';
    const other = () => ({ body: document.createElement('div') });
    const panels = createStagePanels(words, {
      terrain: { body },
      objects: other(),
      players: other(),
      rules: other(),
      texts: other(),
      check: other(),
    });
    document.body.append(panels.element);
    panels.show('terrain');
    panels.focusFirst('terrain');
    expect(document.activeElement?.id).toBe('first');
  });
});
