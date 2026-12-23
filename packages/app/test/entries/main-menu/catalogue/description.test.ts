// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  decodeEntities,
  descriptionBlocks,
} from '../../../../src/entries/main-menu/catalogue/description.js';

const html = (raw: string): string =>
  descriptionBlocks(raw)
    .map((block) => block.outerHTML)
    .join('');

describe('decodeEntities', () => {
  it('preserves out-of-range numeric entities without breaking the description', () => {
    const invalid = '&#1114112; &#x110000; &#999999999999999999999999999999999999999;';
    expect(decodeEntities(invalid)).toBe(invalid);
    expect(descriptionBlocks(`Opis ${invalid}`)[0]?.textContent).toBe(`Opis ${invalid}`);
  });

  it('decodes text the upstream escaped more than once', () => {
    expect(decodeEntities('test tak zwanej &amp;quot;Massive War&amp;quot;')).toBe(
      'test tak zwanej "Massive War"',
    );
    expect(decodeEntities('Emil &amp;amp;amp;amp; Mikulus, D&amp;#39;uppa')).toBe("Emil & Mikulus, D'uppa");
  });
});

describe('descriptionBlocks', () => {
  it('renders bold-only lines as headings, numbered and quoted lines as lists, and bold inline', () => {
    const raw = [
      '**Legenda**',
      '',
      '1. Zawartość pliku',
      '2. Instalacja',
      '',
      '**1. Zawartość pliku**',
      'Archiwum zawiera mapy w formacie *.DAT.',
      '&gt; multiplayer - dla trybu &quot;Wolnej gry&quot;,',
      '&gt; singleplayer - z **fabułą**.',
    ].join('\r\n');
    expect(html(raw)).toBe(
      '<h4 class="catalogue-desc__heading">Legenda</h4>' +
        '<ol class="catalogue-desc__list"><li>Zawartość pliku</li><li>Instalacja</li></ol>' +
        '<h4 class="catalogue-desc__heading">1. Zawartość pliku</h4>' +
        '<p class="catalogue-desc__paragraph">Archiwum zawiera mapy w formacie *.DAT.</p>' +
        '<ul class="catalogue-desc__list"><li>multiplayer - dla trybu "Wolnej gry",</li>' +
        '<li>singleplayer - z <strong>fabułą</strong>.</li></ul>',
    );
  });

  it('never builds markup out of the text itself', () => {
    expect(html('<script>alert(1)</script> &lt;b&gt;x&lt;/b&gt;')).toBe(
      '<p class="catalogue-desc__paragraph">&lt;script&gt;alert(1)&lt;/script&gt; &lt;b&gt;x&lt;/b&gt;</p>',
    );
  });
});
