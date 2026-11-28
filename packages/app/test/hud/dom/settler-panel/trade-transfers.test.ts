// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTradeTransfers } from '../../../../src/hud/dom/settler-panel/trade-transfers.js';
import { messages } from '../../../../src/i18n/index.js';
import { SWORD, transfer } from '../../../support/trade-route.js';

const NO_ICONS = (): void => {};

function emptyLine(list: HTMLElement): HTMLButtonElement {
  const link = list.querySelector<HTMLButtonElement>('.on-trade-line--empty button');
  if (link === null) throw new Error('the empty-route line is missing');
  return link;
}

describe('the trade summary’s transfer lines', () => {
  it('says an own route with no mark moves nothing and links to the trade window, until a good is marked', () => {
    let opened = 0;
    const lines = createTradeTransfers(NO_ICONS, () => {
      opened++;
    });
    lines.update([]);
    const link = emptyLine(lines.element);
    expect(link.closest('li')?.hidden).toBe(false);
    expect(link.textContent).toBe(messages().hud.settlerPanel.tradeNoTransfers);
    link.click();
    expect(opened).toBe(1);

    lines.update([transfer(SWORD, 'toB')]);
    expect(emptyLine(lines.element).closest('li')?.hidden).toBe(true);
    lines.update([]);
    expect(emptyLine(lines.element).closest('li')?.hidden).toBe(false);
  });

  it('drops the line for a panel that does not fit and brings it back for the next measure', () => {
    const lines = createTradeTransfers(NO_ICONS, () => {});
    lines.update([]);
    lines.cap({ lines: 0, more: 0 });
    expect(emptyLine(lines.element).closest('li')?.hidden).toBe(true);
    lines.uncap();
    expect(emptyLine(lines.element).closest('li')?.hidden).toBe(false);
  });
});
