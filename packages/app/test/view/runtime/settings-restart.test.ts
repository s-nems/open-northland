import { defaultSettings } from '@open-northland/client-shell/settings/store';
import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteRestartOnLeave, settingsAwaitingRestart } from '../../../src/view/runtime/settings-restart.js';

const locale = currentLocale();
beforeEach(() => setActiveLocale('eng'));
afterEach(() => setActiveLocale(locale));

describe('settings needing a map restart', () => {
  const opened = defaultSettings();

  it('lists the restart-bound settings left changed, in list order', () => {
    const language = opened.language === 'pol' ? 'eng' : 'pol';
    const closed = { ...opened, language, renderScale: opened.renderScale / 2 } as const;
    expect(settingsAwaitingRestart(opened, closed)).toEqual(['renderScale', 'language']);
  });

  it('measures each visit against the settings the map started on', () => {
    const note = vi.fn();
    const leave = noteRestartOnLeave(opened, note);
    const halfScale = { ...opened, renderScale: opened.renderScale / 2 };
    leave(opened, halfScale);
    // A later visit's change keeps naming the earlier one still waiting.
    const noFx = { ...halfScale, postFxEnabled: !opened.postFxEnabled };
    leave(halfScale, noFx);
    // Undoing both withdraws the note, since the running map already shows them.
    leave(noFx, opened);
    expect(note.mock.calls).toEqual([[['Render scale']], [['Render scale', 'Post-processing']], [[]]]);
  });
});
