import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapPath } from '../real-map-world.js';
import { servedScript, servedTextDocuments } from './served-documents.js';

/** Maps whose source files a correction under `tools/asset-pipeline/corrections/` rewrites. */
const SIGURD = 'northland-campaign_02_03';
const BAGHDAD = 'asgard-campaign_01_10';
const FENRIR = 'northland-campaign_02_05';
const RANSOM = 'asgard-campaign_01_02';
const BYZANTIUM = 'asgard-campaign_01_07';
const CORRECTED = [SIGURD, BAGHDAD, FENRIR, RANSOM, BYZANTIUM];

const hidden = (id: string): number[] =>
  servedScript(id)
    .document.relationFlags.filter((lock) => lock.kind === 'hidden' && lock.a === 0)
    .map((lock) => lock.b);

describe.runIf(hasRealIr() && CORRECTED.every((id) => existsSync(realMapPath(id))))(
  'source corrections in the v1 documents',
  () => {
    it("keep Sigurd's cake tribute live once the wolves are dealt with", () => {
      const rule = servedScript(SIGURD).document.folders[0]?.rules.find((each) => each.id === 'r15');
      expect(rule?.actions).toEqual([]);
    });

    it("hide the scripts' helper seats from the player in Baghdad and Fenrir's Hordes", () => {
      expect(hidden(BAGHDAD)).toEqual(expect.arrayContaining([8, 9, 10]));
      expect(hidden(FENRIR)).toContain(8);
    });

    it('let the armorer make the ransom spears, the short bow banned in his place', () => {
      const banned = servedScript(RANSOM)
        .document.start.bans.filter((row) => row.seat === 0)
        .map((row) =>
          row.kind === 'profession'
            ? `profession ${row.profession}`
            : row.kind === 'good'
              ? `good ${row.good}`
              : row.kind,
        );
      expect(banned).toContain('good bow_short');
      expect(banned).not.toContain('profession armorer');
    });

    it('give the tribute and Byzantium-attack pages a text in every language', () => {
      const pages = servedTextDocuments(BYZANTIUM).briefing.pages.filter(
        (page) => page.id === 'pg15' || page.id === 'pg16',
      );
      const languages = (page: (typeof pages)[number]) =>
        'converted' in page ? Object.keys(page.converted).sort() : [];
      expect(pages.map(languages)).toEqual([
        ['chs', 'cht', 'eng', 'ger', 'ita', 'pol', 'rus'],
        ['chs', 'cht', 'eng', 'ger', 'ita', 'pol', 'rus'],
      ]);
    });
  },
);
