import { describe, expect, it } from 'vitest';
import { leavePromptFor } from '../../src/window/leave-prompt.js';

const PAGE = 'app://game/index.html';

describe('leavePromptFor', () => {
  it('tells Simplified from Traditional Chinese by script, else by region', () => {
    expect(leavePromptFor(`${PAGE}?lang=chs`, 'en-US').leave).toBe('关闭');
    expect(leavePromptFor(`${PAGE}?lang=zh-Hant`, 'en-US').leave).toBe('關閉');
    expect(leavePromptFor(`${PAGE}?lang=zh`, 'en-US').leave).toBe('关闭');
    expect(leavePromptFor(PAGE, 'zh-TW').leave).toBe('關閉');
    expect(leavePromptFor(PAGE, 'zh-Hans-HK').leave).toBe('关闭');
    expect(leavePromptFor(PAGE, 'zh-CN').leave).toBe('关闭');
  });

  it('falls back to the system language, then to English', () => {
    expect(leavePromptFor(PAGE, 'pl-PL').leave).toBe('Zamknij');
    expect(leavePromptFor(PAGE, 'fr-FR').leave).toBe('Close');
    expect(leavePromptFor(`${PAGE}?lang=xx`, 'de').leave).toBe('Schließen');
  });
});
