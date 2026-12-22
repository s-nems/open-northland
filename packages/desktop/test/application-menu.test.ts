import { describe, expect, it } from 'vitest';
import { applicationMenuTemplate } from '../src/application-menu.js';

describe('applicationMenuTemplate', () => {
  it('drops the View menu whose reload and zoom keys would end or rescale a game', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      const template = applicationMenuTemplate(platform, true) ?? [];
      expect(template.map((item) => item.role)).not.toContain('viewMenu');
      expect(JSON.stringify(template)).not.toMatch(/reload|zoom/i);
    }
  });
});
