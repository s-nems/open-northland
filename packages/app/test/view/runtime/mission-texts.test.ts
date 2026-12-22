// @vitest-environment jsdom

import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
import type { MissionBriefSource } from '@open-northland/world/game/map/mission-brief';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mapTextTranslator } from '../../../src/map-translation/engine.js';
import { createMissionTexts, type MissionTextsDeps } from '../../../src/view/runtime/mission-texts.js';

const SOURCE: MissionBriefSource = {
  page: () => null,
  fallback: { title: 'Wyspy', description: 'Wybrzeże.', lang: null },
  skirmishGoal: null,
};

const deps = (missionText: MissionTextsDeps['missionText']): MissionTextsDeps => ({
  source: SOURCE,
  world: { tick: () => 0, status: () => [], outcome: () => 'undecided' },
  mapText: () => undefined,
  missionText,
  language: 'pol',
});

describe('createMissionTexts', () => {
  beforeEach(() => {
    localStorage.clear();
    // Spies, not `vi.mock`: another file in the worker may have loaded the module first.
    vi.spyOn(mapTextTranslator, 'translate').mockImplementation(async (texts) => texts);
  });

  it("leaves a scene's own texts alone: no language menu, nothing to release", () => {
    const release = vi.spyOn(mapTextTranslator, 'release').mockImplementation(() => undefined);
    const texts = createMissionTexts(deps(undefined));
    expect(texts.book).toBeUndefined();
    expect(texts.mission?.page(null).blocks).toEqual([{ kind: 'text', style: 'body', text: 'Wybrzeże.' }]);
    texts.dispose();
    expect(release).not.toHaveBeenCalled();
  });

  it('rebuilds the book for a pick that names the language already read, and releases the engine', async () => {
    const release = vi.spyOn(mapTextTranslator, 'release').mockImplementation(() => undefined);
    await patchStoredSettings({ mapTextTranslation: true, missionBookLanguage: 'auto' });
    const texts = createMissionTexts(deps(() => undefined));
    expect(texts.book?.language.choice()).toBe('auto');
    const before = texts.version();

    texts.book?.language.pick('pol');
    await Promise.resolve();
    expect(texts.book?.language.choice()).toBe('pol');
    expect(texts.version()).toBeGreaterThan(before);

    texts.dispose();
    expect(release).toHaveBeenCalledOnce();
  });
});
