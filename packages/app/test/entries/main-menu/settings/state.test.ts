import { DEFAULT_VOLUMES } from '@open-northland/audio';
import {
  RULE_PRESETS_VERSION,
  STANDARD_PRESET_RULES,
} from '@open-northland/client-shell/match-rules/presets';
import type { MenuSettings } from '@open-northland/client-shell/settings/store';
import {
  defaultSettings,
  parseStoredSettings,
  patchStoredSettings,
  persistSettings,
  RENDER_SCALE_MAX,
  RENDER_SCALE_MIN,
} from '@open-northland/client-shell/settings/store';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { UI_SCALE_FACTOR_MAX, UI_SCALE_FACTOR_MIN } from '@open-northland/ui/layout/ui-scale';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adoptSettings, carriedSettingParams } from '../../../../src/entries/main-menu/settings/state.js';

// The default language, and so the param the URL elides, comes from the browser rather than a constant.
beforeEach(() => vi.stubGlobal('navigator', { languages: ['pl-PL'] }));
afterEach(() => vi.unstubAllGlobals());

describe('parseStoredSettings', () => {
  it('falls back to defaults for an empty store, garbage, or a non-object', () => {
    expect(parseStoredSettings(null)).toEqual(defaultSettings());
    expect(parseStoredSettings('not json')).toEqual(defaultSettings());
    expect(parseStoredSettings('42')).toEqual(defaultSettings());
    expect(parseStoredSettings('null')).toEqual(defaultSettings());
  });

  it('round-trips a full settings object', () => {
    const settings = {
      displayMode: 'fullscreen',
      renderScale: 0.75,
      backingDensity: 'whole',
      uiScaleFactor: 1.25,
      postFxEnabled: false,
      spriteSmoothing: false,
      enhancedSampling: false,
      pixelArtScaler: 'xbrz',
      softShadows: true,
      enhancedWater: false,
      environmentMotion: false,
      groundedBuildings: false,
      buildingDamage: false,
      distantDetail: true,
      dayNight: false,
      occlusionFill: true,
      occlusionOutline: true,
      weather: false,
      blood: false,
      bonesFade: false,
      equipmentEffects: false,
      fpsLimit: 30,
      fpsCounter: true,
      cursorTheme: 'amber',
      cursorSize: 24,
      selectionStyle: 'outline',
      hoverOutline: false,
      cursorHints: false,
      groupNumbers: true,
      teamColorStrength: 1,
      colorBlindFilter: 'off',
      minimapFrame: 'urnes',
      minimapFilters: {
        layers: {
          civilians: true,
          soldiers: true,
          heroes: false,
          buildings: false,
          vehicles: true,
          animals: false,
          roads: true,
          signposts: true,
          selection: false,
          chests: true,
        },
        scope: 'hostile',
        ground: 'muted',
        markerSize: 'small',
        colours: 'stance',
      },
      minimapSize: 'l',
      constructionView: 'list',
      soundEnabled: false,
      volumes: { master: 65, music: 40, responses: 90, world: 100, ambient: 0, ui: 75 },
      soundInBackground: true,
      monoSound: true,
      jinglesEnabled: false,
      noticeNewSoldier: false,
      noticeAdultMan: true,
      noticeAdultWoman: false,
      unitResponses: 'off',
      musicSource: 'nation',
      narrationRate: 1.5,
      soundQuality: 'lossless',
      language: 'eng',
      mapTextTranslation: false,
      missionBookLanguage: 'ger',
      keyboardScrollSpeed: 1.25,
      edgeScrollSpeed: 2.25,
      dragScrollSpeed: 1.75,
      edgeScrollEnabled: false,
      cursorConfine: 'fullscreen',
      invertDragScroll: true,
      integerScaling: true,
      netNick: 'Ania',
      netFlag: 'PL',
      netCustomRelayUrl: 'ws://localhost:8768',
      debugToolsEnabled: true,
      autoErrorReports: false,
      originalGameVerified: true,
      originalGameLabel: 'Cultures: Northland (PL)',
      originalGameFolder: 'Cultures Northland',
      autosaveEveryMinutes: 15,
      autosaveCount: 3,
      editorAutosave: false,
      editorMinimapSize: 'l',
      editorMinimapFilters: {
        scope: 'everyone',
        colours: 'players',
        ground: 'dark',
        markerSize: 'large',
        layers: {
          civilians: false,
          soldiers: true,
          heroes: true,
          buildings: true,
          vehicles: false,
          animals: true,
          roads: true,
          signposts: false,
          chests: true,
          selection: true,
        },
      },
      editorWheelSizes: true,
      menuNews: {
        news: { collapsed: true, seen: ['0a1b2c3d'] },
        versions: { collapsed: false, seen: ['89abcdef', '01234567'] },
      },
      rulePresets: {
        version: RULE_PRESETS_VERSION,
        slots: [null, { name: 'Quick game', rules: { ...STANDARD_PRESET_RULES, buildingCost: 2 } }, null],
      },
    } as const;
    expect(
      parseStoredSettings(JSON.stringify({ ...settings, changedKeyBindings: { pauseToggle: 'KeyJ' } })),
    ).toEqual({ ...settings, keyBindings: { ...DEFAULT_KEY_BINDINGS, pauseToggle: 'KeyJ' } });
  });

  it('falls back per field, not per blob', () => {
    const parsed = parseStoredSettings(
      '{"language":"eng","uiScaleFactor":"big","displayMode":"borderless","renderScale":"max","backingDensity":"half","postFxEnabled":1,"fpsLimit":45,"minimapSize":"huge","constructionView":"tiles","menuNews":{"news":{"collapsed":true,"seen":["a long mark",7,"0a1b2c3d"]},"versions":"open"}}',
    );
    expect(parsed.language).toBe('eng');
    expect(parsed.uiScaleFactor).toBe(defaultSettings().uiScaleFactor);
    expect(parsed.displayMode).toBe('window');
    expect(parsed.renderScale).toBe(defaultSettings().renderScale);
    expect(parsed.backingDensity).toBe('auto');
    expect(parsed.postFxEnabled).toBe(defaultSettings().postFxEnabled);
    expect(parsed.fpsLimit).toBe(defaultSettings().fpsLimit);
    expect(parsed.soundEnabled).toBe(defaultSettings().soundEnabled);
    expect(parsed.keyBindings).toEqual(DEFAULT_KEY_BINDINGS);
    expect(parsed.minimapSize).toBe(defaultSettings().minimapSize);
    expect(parsed.constructionView).toBe(defaultSettings().constructionView);
    expect(parsed.menuNews).toEqual({
      news: { collapsed: true, seen: ['0a1b2c3d'] },
      versions: defaultSettings().menuNews.versions,
    });
  });

  it('clamps an out-of-range stored factor instead of dropping it', () => {
    expect(parseStoredSettings('{"uiScaleFactor":9}').uiScaleFactor).toBe(UI_SCALE_FACTOR_MAX);
    expect(parseStoredSettings('{"uiScaleFactor":0.1}').uiScaleFactor).toBe(UI_SCALE_FACTOR_MIN);
    expect(parseStoredSettings('{"renderScale":9}').renderScale).toBe(RENDER_SCALE_MAX);
    expect(parseStoredSettings('{"renderScale":0.1}').renderScale).toBe(RENDER_SCALE_MIN);
  });

  it('starts a player with nothing stored in the browser language, English when it ships no catalog', () => {
    vi.stubGlobal('navigator', { languages: ['en-GB'] });
    expect(parseStoredSettings(null).language).toBe('eng');
    vi.stubGlobal('navigator', { languages: ['ja-JP'] });
    expect(parseStoredSettings(null).language).toBe('eng');
    vi.stubGlobal('navigator', { languages: ['zh-CN'] });
    expect(parseStoredSettings(null).language).toBe('chs');
    vi.stubGlobal('navigator', { languages: ['pl'] });
    expect(parseStoredSettings(null).language).toBe('pol');
  });
});

describe('persistSettings', () => {
  function storedBlob(settings: MenuSettings): Record<string, unknown> {
    const setItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { setItem } });
    persistSettings(settings);
    return JSON.parse(String(setItem.mock.calls[0]?.[1])) as Record<string, unknown>;
  }

  it('leaves out a language matching the browser, so a later browser change still reaches the player', () => {
    const blob = storedBlob({ ...defaultSettings(), soundEnabled: false });
    expect('language' in blob).toBe(false);
    expect(blob.soundEnabled).toBe(false);
  });

  it('keeps only the bindings a player changed, so an untouched key follows a new default', () => {
    const blob = storedBlob({
      ...defaultSettings(),
      keyBindings: { ...DEFAULT_KEY_BINDINGS, pauseToggle: 'KeyJ', attackMove: null },
    });
    expect(blob.changedKeyBindings).toEqual({ pauseToggle: 'KeyJ', attackMove: null });
    expect('keyBindings' in blob).toBe(false);
    // A full map an earlier build stored is not this format, and holds nobody's choices back.
    expect(parseStoredSettings('{"keyBindings":{"hudToggle":"KeyH"}}').keyBindings).toEqual(
      DEFAULT_KEY_BINDINGS,
    );
  });

  it('patches one live setting without overwriting the rest of the stored choices', () => {
    const setItem = vi.fn();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ renderScale: 1.5, volumes: { ...DEFAULT_VOLUMES, music: 80 } }),
        setItem,
      },
    });

    const next = patchStoredSettings({ volumes: { ...DEFAULT_VOLUMES, music: 25 } });

    expect(next.renderScale).toBe(1.5);
    expect(next.volumes.music).toBe(25);
    expect(JSON.parse(String(setItem.mock.calls[0]?.[1]))).toMatchObject({
      renderScale: 1.5,
      volumes: { music: 25 },
    });
  });
});

describe('adoptSettings', () => {
  const stored = { ...defaultSettings(), language: 'eng', soundEnabled: false } as const;

  it('adopts stored non-defaults into empty params and reports them for the URL', () => {
    const params = new URLSearchParams('');
    const { session, adopted } = adoptSettings(stored, params);
    expect(session).toEqual(stored);
    expect(params.get('lang')).toBe('eng');
    expect(params.get('sound')).toBe('off');
    expect(adopted).toEqual([
      { param: 'lang', value: 'eng' },
      { param: 'sound', value: 'off' },
    ]);
  });

  it('lets an explicit URL param win for the session without reporting it as adopted', () => {
    const params = new URLSearchParams('lang=pol');
    const { session, adopted } = adoptSettings(stored, params);
    expect(session.language).toBe('pol');
    expect(adopted).toEqual([{ param: 'sound', value: 'off' }]);
  });
});

describe('carriedSettingParams', () => {
  it('projects non-default values onto lang/sound and keeps store-only settings out', () => {
    const rows = carriedSettingParams({
      ...defaultSettings(),
      language: 'eng',
      uiScaleFactor: 1.25,
      renderScale: 2,
      postFxEnabled: false,
      fpsLimit: 60,
      soundEnabled: false,
    });
    expect(rows).toEqual([
      { key: 'language', param: 'lang', value: 'eng' },
      { key: 'soundEnabled', param: 'sound', value: 'off' },
    ]);
  });
});
