import type { Language } from '@open-northland/data';
import type { ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import type { IdRefusal } from '../../model/index.js';
import type { TextScriptEdit } from '../script/edit.js';
import { type ModuleNotice, noticed, writtenNotice } from './notice.js';
import { type Siege, type SiegeStep, siegeEdit, siegeOf } from './siege.js';

/** Where a notice of the siege shows: when any attack sets out, when launch `row` does in its place,
 *  when ships set out. */
export type NoticeAt =
  | { readonly at: 'attacks' }
  | { readonly at: 'launch'; readonly row: number }
  | { readonly at: 'landings' };

/** The notice at `where`, undefined where none shows. */
export function siegeNotice(siege: Siege, where: NoticeAt): ModuleNotice | undefined {
  switch (where.at) {
    case 'attacks':
      return siege.attacks.notice;
    case 'launch':
      return siege.attacks.launches[where.row]?.notice;
    case 'landings':
      return siege.landings?.notice;
  }
}

function withNotice(siege: Siege, where: NoticeAt, notice: ModuleNotice | undefined): Siege {
  switch (where.at) {
    case 'attacks':
      return { ...siege, attacks: noticed(siege.attacks, notice) };
    case 'launch': {
      const launches = siege.attacks.launches.map((launch, at) =>
        at === where.row ? noticed(launch, notice) : launch,
      );
      return { ...siege, attacks: { ...siege.attacks, launches } };
    }
    case 'landings': {
      const landings = siege.landings;
      if (landings === undefined) throw new Error("rules: the siege's landings are off");
      return { ...siege, landings: noticed(landings, notice) };
    }
  }
}

const NOTICE_STEPS: Readonly<Record<NoticeAt['at'], SiegeStep>> = {
  attacks: 'attackNotice',
  launch: 'launchNotice',
  landings: 'landingNotice',
};

/**
 * Line `line` of the notice at `where` reads `typed` in `language`, as `writtenNotice` writes a
 * notice's line, `kept` included, committed with the script as one step.
 */
export function setSiegeNotice(
  script: ScriptDocument,
  strings: StringsDocument,
  where: NoticeAt,
  line: 'title' | 'description',
  language: Language,
  typed: string,
  kept?: ModuleNotice,
): TextScriptEdit & { readonly refused: IdRefusal | null } {
  const siege = siegeOf(script);
  const old = siegeNotice(siege, where);
  const written = writtenNotice(strings, old, line, language, typed, kept);
  const changed = written.notice === old ? siege : withNotice(siege, where, written.notice);
  const params = where.at === 'launch' ? { n: where.row + 1 } : {};
  return {
    ...siegeEdit(script, changed, NOTICE_STEPS[where.at], params),
    baseStrings: strings,
    records: written.records,
    refused: written.refused,
  };
}
