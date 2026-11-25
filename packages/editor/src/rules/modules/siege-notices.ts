import type { Language } from '@open-northland/data';
import type { ScriptDocument, StringsDocument, TextId } from '@open-northland/data/map-format';
import type { RecordChange } from '../../history/index.js';
import { newTextId, writeRecord } from '../../texts/records.js';
import type { TextScriptEdit } from '../script/edit.js';
import { type Siege, type SiegeStep, siegeEdit, siegeOf } from './siege.js';

/** A centre-screen notice of the siege: a title and an optional second line, each a text of the map. */
export type SiegeNotice = NonNullable<Siege['attacks']['notice']>;

/** Where a notice of the siege shows: when any attack sets out, when launch `row` does in its place,
 *  when ships set out. */
export type NoticeAt =
  | { readonly at: 'attacks' }
  | { readonly at: 'launch'; readonly row: number }
  | { readonly at: 'landings' };

/** The notice at `where`, undefined where none shows. */
export function siegeNotice(siege: Siege, where: NoticeAt): SiegeNotice | undefined {
  switch (where.at) {
    case 'attacks':
      return siege.attacks.notice;
    case 'launch':
      return siege.attacks.launches[where.row]?.notice;
    case 'landings':
      return siege.landings?.notice;
  }
}

/** `holder` with `notice`, or without one for undefined. */
function noticed<Holder extends { readonly notice?: SiegeNotice | undefined }>(
  holder: Holder,
  notice: SiegeNotice | undefined,
): Holder {
  const { notice: _, ...rest } = holder;
  return (notice === undefined ? rest : { ...rest, notice }) as Holder;
}

function withNotice(siege: Siege, where: NoticeAt, notice: SiegeNotice | undefined): Siege {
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
 * Line `line` of the notice at `where` reads `typed` in `language`, its ends trimmed. A line with a
 * text writes it into the text the notice names, or into a new text; an emptied title takes the
 * notice out and an emptied second line the line, leaving their texts to the Texts stage, which lists
 * them as unused (UI.md „Teksty reguł”). A second line needs a title.
 */
export function setSiegeNotice(
  script: ScriptDocument,
  strings: StringsDocument,
  where: NoticeAt,
  line: 'title' | 'detail',
  language: Language,
  typed: string,
): TextScriptEdit {
  const siege = siegeOf(script);
  const notice = siegeNotice(siege, where);
  const text = typed.trim();
  const params = where.at === 'launch' ? { n: where.row + 1 } : {};
  const edit = (
    next: SiegeNotice | undefined,
    records: ReadonlyMap<TextId, RecordChange> = new Map(),
  ): TextScriptEdit => {
    const changed = next === notice ? siege : withNotice(siege, where, next);
    return { ...siegeEdit(script, changed, NOTICE_STEPS[where.at], params), baseStrings: strings, records };
  };
  if (line === 'title') {
    if (text === '') return edit(undefined);
    if (notice !== undefined) return edit(notice, writeRecord(strings, notice.title, language, text));
    const title = newTextId(strings);
    return edit({ title }, writeRecord(strings, title, language, text));
  }
  if (notice === undefined) throw new Error('rules: a second line needs a notice with a title');
  const { detail: _, ...titled } = notice;
  if (text === '') return edit(notice.detail === undefined ? notice : titled);
  if (notice.detail !== undefined) return edit(notice, writeRecord(strings, notice.detail, language, text));
  const detail = newTextId(strings);
  return edit({ ...titled, detail }, writeRecord(strings, detail, language, text));
}
