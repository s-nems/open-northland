import { en } from '@open-northland/i18n/en';
import { describe, expect, it } from 'vitest';
import { createMessageFeed } from '../../../../src/hud/tool-panel/messages/feed.js';
import type { MessageNaming } from '../../../../src/hud/tool-panel/messages/raise.js';
import {
  clearSettingsRestart,
  settingsRestartNote,
} from '../../../../src/hud/tool-panel/messages/settings-restart.js';
import { composeMessageText, type NoticeCopy } from '../../../../src/hud/tool-panel/messages/text.js';

const TICK = 100;
const IMPORTANT = 2;

function namingIn(copy: NoticeCopy): Pick<MessageNaming, 'text'> {
  return { text: (type, parts) => composeMessageText(type, parts, copy) };
}

describe('settings restart note', () => {
  it('shows as one important note, and a later one replaces it even after a dismissal', () => {
    const feed = createMessageFeed();
    const naming = namingIn(en.userMessages);
    const first = settingsRestartNote(['Render scale'], naming);
    clearSettingsRestart(feed, TICK);
    expect(feed.add(first.pending, TICK, first.compose)).toBe('accepted');
    expect(feed.displayed().map((m) => m.priority)).toEqual([IMPORTANT]);
    const [shown] = feed.displayed();
    if (shown === undefined) throw new Error('no note shown');
    feed.remove(shown.id, TICK + 1);

    const second = settingsRestartNote(['Language'], naming);
    expect(feed.add(second.pending, TICK + 2, second.compose)).toBe('duplicate');
    clearSettingsRestart(feed, TICK + 2);
    expect(feed.add(second.pending, TICK + 2, second.compose)).toBe('accepted');
    expect(feed.displayed().map((m) => m.text.full.endsWith(': Language.'))).toEqual([true]);
  });
});
