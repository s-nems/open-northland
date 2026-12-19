import { LANGUAGE_INFO, LANGUAGES, type Language, type MapTextLanguage } from '@open-northland/data';
import { chs } from './chs.js';
import { cht } from './cht.js';
import { de } from './de.js';
import { en, type Messages } from './en.js';
import { it } from './it.js';
import { pl } from './pl.js';
import { ru } from './ru.js';

/** Every UI language ships a catalog, so the locales are the registry's languages. */
export const LOCALE_CODES = LANGUAGES;

export type Locale = Language;

/** Where a preferred language with no shipped catalog lands. */
const FALLBACK_LOCALE: Locale = 'eng';

const LOCALES: Readonly<Record<Locale, Messages>> = { pol: pl, eng: en, ger: de, rus: ru, ita: it, chs, cht };
let activeLocale: Locale | undefined;

/** Display names that replace authored catalog entries, keyed as each catalog table keys them. */
export interface NameOverlay {
  readonly goods?: Readonly<Record<string, string>>;
  readonly building?: Readonly<Record<string, string>>;
  readonly profession?: Readonly<Record<string, string>>;
  readonly roleNames?: Readonly<Record<string, string>>;
  readonly heroNames?: Readonly<Record<string, string>>;
  readonly soldierClass?: Readonly<Record<string, string>>;
  /** `hud.groupPanel.professions`, the plural of `profession`. */
  readonly professions?: Readonly<Record<string, string>>;
  /** `hud.groupPanel.soldierClasses`, the plural of `soldierClass`. */
  readonly soldierClasses?: Readonly<Record<string, string>>;
  /** `hud.groupPanel.role`, a settler role's name, and `roles`, its plural. */
  readonly groupRole?: Readonly<Record<string, string>>;
  readonly groupRoles?: Readonly<Record<string, string>>;
  readonly trackLabels?: Readonly<Record<string, string>>;
  readonly weaponXp?: Readonly<Record<string, string>>;
  readonly tribeNames?: Readonly<Record<number, string>>;
}

const overlaid = new Map<Locale, Messages>();

/** Make `messages(locale)` answer the overlay's names over the authored catalog; every entry the overlay
 *  lacks keeps its authored text. A later install for the same locale replaces the earlier one. */
export function installNameOverlay(locale: Locale, names: NameOverlay): void {
  const base = LOCALES[locale];
  const { hud } = base;
  overlaid.set(locale, {
    ...base,
    goods: { ...base.goods, ...names.goods },
    building: { ...base.building, ...names.building },
    profession: { ...base.profession, ...names.profession },
    roleNames: { ...base.roleNames, ...names.roleNames },
    heroNames: { ...base.heroNames, ...names.heroNames },
    tribeNames: { ...base.tribeNames, ...names.tribeNames },
    hud: {
      ...hud,
      trackLabels: { ...hud.trackLabels, ...names.trackLabels },
      weaponXp: { ...hud.weaponXp, ...names.weaponXp },
      groupPanel: {
        ...hud.groupPanel,
        soldierClass: { ...hud.groupPanel.soldierClass, ...names.soldierClass },
        soldierClasses: { ...hud.groupPanel.soldierClasses, ...names.soldierClasses },
        professions: { ...hud.groupPanel.professions, ...names.professions },
        role: { ...hud.groupPanel.role, ...names.groupRole },
        roles: { ...hud.groupPanel.roles, ...names.groupRoles },
      },
    },
  });
}

/** The map text language a UI locale reads: the two share their codes. */
export function mapTextLanguage(locale: Locale): MapTextLanguage {
  return locale;
}

export function isLocale(value: unknown): value is Locale {
  return LOCALE_CODES.some((code) => code === value);
}

/** The language, script and region subtags of a BCP-47 tag, lowercased; the rest is ignored. */
interface TagParts {
  readonly language: string;
  readonly script: string | undefined;
  readonly region: string | undefined;
}

const SCRIPT_SUBTAG = /^[a-z]{4}$/;
const REGION_SUBTAG = /^(?:[a-z]{2}|\d{3})$/;

function tagParts(tag: string): TagParts {
  const [language = '', second, third] = tag.toLowerCase().split(/[-_]/);
  const script = second !== undefined && SCRIPT_SUBTAG.test(second) ? second : undefined;
  const regionSlot = script === undefined ? second : third;
  const region = regionSlot !== undefined && REGION_SUBTAG.test(regionSlot) ? regionSlot : undefined;
  return { language, script, region };
}

const CHINESE = 'zh';
const SIMPLIFIED_HAN = 'hans';
const TRADITIONAL_HAN = 'hant';
/** Regions whose Chinese is written in Traditional characters (CLDR likely subtags); a Chinese tag with
 *  no script reads Simplified elsewhere and without a region. */
const TRADITIONAL_CHINESE_REGIONS: ReadonlySet<string> = new Set(['tw', 'hk', 'mo']);

function likelyScript({ language, script, region }: TagParts): string | undefined {
  if (script !== undefined || language !== CHINESE) return script;
  return region !== undefined && TRADITIONAL_CHINESE_REGIONS.has(region) ? TRADITIONAL_HAN : SIMPLIFIED_HAN;
}

const CATALOG_TAGS: readonly (readonly [Locale, TagParts])[] = LOCALE_CODES.map((code) => [
  code,
  tagParts(LANGUAGE_INFO[code].tag),
]);

/** The catalog whose tag `tag` asks for: the same language and, where a catalog names a script, the
 *  script the tag names or implies. */
function localeOfTag(tag: string): Locale | undefined {
  const wanted = tagParts(tag);
  const script = likelyScript(wanted);
  return CATALOG_TAGS.find(
    ([, claimed]) =>
      claimed.language === wanted.language && (claimed.script === undefined || claimed.script === script),
  )?.[0];
}

/** The first shipped catalog claimed by `preferred` (BCP-47 tags, most wanted first). */
export function resolveLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const match = localeOfTag(tag);
    if (match !== undefined) return match;
  }
  return FALLBACK_LOCALE;
}

/** The app is imported under Node in tests, where there is no navigator to ask. */
function preferredLanguages(): readonly string[] {
  return typeof navigator === 'undefined' ? [] : navigator.languages;
}

/** The language a player with no stored and no explicit choice starts in. */
export function defaultLocale(): Locale {
  return resolveLocale(preferredLanguages());
}

/** Accepts the locale code or a language tag (`pl`, `zh-Hant`, a bare `zh`); anything else takes the
 *  default. */
export function localeParam(params: URLSearchParams): Locale {
  const value = params.get('lang')?.toLowerCase();
  if (value === undefined) return defaultLocale();
  return LOCALE_CODES.find((code) => code === value) ?? localeOfTag(value) ?? defaultLocale();
}

export function bcp47Tag(locale: Locale = currentLocale()): string {
  return LANGUAGE_INFO[locale].tag;
}

const labelCollators = new Map<string, Intl.Collator>();

/** Orders names a player reads, as `tag`'s language sorts them, digits by value ("Mission 2" before
 *  "Mission 10"). ICU collation may vary by host, so nothing deterministic may sort with it. */
export function compareLabels(tag: string = bcp47Tag()): (a: string, b: string) => number {
  let collator = labelCollators.get(tag);
  if (collator === undefined) {
    collator = new Intl.Collator(tag, { numeric: true });
    labelCollators.set(tag, collator);
  }
  return collator.compare;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/** Whether a number shows its sign: a minus only, or a plus too on a change (zero stays bare). */
export type NumberSign = 'auto' | 'exceptZero';

/** The typographic minus a player reads, where `Intl` leads a negative number with a hyphen. Every
 *  caller writes the result on screen; none parses it or puts it in a field. */
const MINUS_SIGN = '\u2212';
const LEADING_HYPHEN = /^-/;

function cachedNumberFormat(key: string, make: () => Intl.NumberFormat): Intl.NumberFormat {
  let format = numberFormats.get(key);
  if (format === undefined) {
    format = make();
    numberFormats.set(key, format);
  }
  return format;
}

/** `value` as the reader's language writes it, with `least` to `most` fraction digits, a whole number by
 *  default, and a real minus sign, through one cached formatter per locale and options. */
export function formatNumber(
  value: number,
  most = 0,
  least = 0,
  grouping = true,
  sign: NumberSign = 'auto',
): string {
  const tag = bcp47Tag();
  const format = cachedNumberFormat(
    `${tag}|${least}|${most}|${grouping}|${sign}`,
    () =>
      new Intl.NumberFormat(tag, {
        minimumFractionDigits: least,
        maximumFractionDigits: most,
        useGrouping: grouping,
        signDisplay: sign,
      }),
  );
  return format.format(value).replace(LEADING_HYPHEN, MINUS_SIGN);
}

/** The units a duration is written in, largest first. */
export type DurationUnit = 'day' | 'hour' | 'minute';

const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
/** Below this many of a unit a duration keeps one decimal: "1,5 h", but "12 h". */
const DECIMAL_BELOW = 10;

/** A span of game minutes in the largest unit it reaches, as the reader's language writes it: narrow
 *  for a figure in a column ("45 min", "3,5 h", "2 d."), short for a label ("1 godz."). */
export function formatDuration(minutes: number, display: 'narrow' | 'short' = 'narrow'): string {
  const tag = bcp47Tag();
  const hours = minutes / MINUTES_PER_HOUR;
  const days = hours / HOURS_PER_DAY;
  const [unit, amount]: readonly [DurationUnit, number] =
    days >= 1 ? ['day', days] : hours >= 1 ? ['hour', hours] : ['minute', minutes];
  const digits = unit !== 'minute' && amount < DECIMAL_BELOW ? 1 : 0;
  const format = cachedNumberFormat(
    `${tag}|unit|${unit}|${digits}|${display}`,
    () =>
      new Intl.NumberFormat(tag, {
        style: 'unit',
        unit,
        unitDisplay: display,
        maximumFractionDigits: digits,
      }),
  );
  return format.format(amount);
}

const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** The local hour and minute of `epochMs`, written as `tag`'s language writes a time of day. */
export function formatClockTime(epochMs: number, tag: string = bcp47Tag()): string {
  let format = clockFormats.get(tag);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit' });
    clockFormats.set(tag, format);
  }
  return format.format(epochMs);
}

export function setActiveLocale(locale: Locale): void {
  activeLocale = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = bcp47Tag(locale);
}

export function currentLocale(): Locale {
  return activeLocale ?? defaultLocale();
}

/** A tribe's localized name. The authored catalog names only the playable tribes, so without the game's
 *  own tables an animal species falls back to `contentName`, the content's untranslated id, and then to
 *  the bare tribe code. */
export function tribeName(tribe: number | undefined, contentName?: string): string {
  if (tribe === undefined) return '-';
  return messages().tribeNames[tribe] ?? contentName ?? `#${tribe}`;
}

export function messages(locale: Locale = currentLocale()): Messages {
  return overlaid.get(locale) ?? LOCALES[locale];
}

/** A good's display name by its content slug; a good no catalog names keeps its content name, then its
 *  slug. */
export function goodName(
  good: { readonly id: string; readonly name?: string | undefined },
  locale: Locale = currentLocale(),
): string {
  const names: Readonly<Record<string, string | undefined>> = messages(locale).goods;
  return names[good.id] ?? good.name ?? good.id;
}

/** The menu title and summary of scene `id`, or undefined for an id the catalog does not know. */
export function sceneCopy(
  id: string,
  locale: Locale = currentLocale(),
): Messages['scene'][keyof Messages['scene']] | undefined {
  const scenes = LOCALES[locale].scene;
  return Object.hasOwn(scenes, id) ? scenes[id as keyof typeof scenes] : undefined;
}

/** A scene's own string table, the stand-in for a map's `strings.ini`, keyed by string id; undefined
 *  for a scene whose copy carries none. */
export function sceneStrings(
  id: string,
  locale: Locale = currentLocale(),
): Readonly<Record<string, string>> | undefined {
  const entry = sceneCopy(id, locale);
  return entry !== undefined && 'strings' in entry ? entry.strings : undefined;
}

/** A scene's briefing pages by cutscene id, the stand-in for a map's `text/<lang>/briefings/`;
 *  undefined for a scene whose script plays none. */
export function scenePages(
  id: string,
  locale: Locale = currentLocale(),
): Readonly<Record<string, string>> | undefined {
  const entry = sceneCopy(id, locale);
  return entry !== undefined && 'pages' in entry ? entry.pages : undefined;
}

/** A scene's stage and stage-button labels by key; undefined for a scene without stages. */
export function sceneStageLabels(
  id: string,
  locale: Locale = currentLocale(),
): Readonly<Record<string, string>> | undefined {
  const entry = sceneCopy(id, locale);
  return entry !== undefined && 'stages' in entry ? entry.stages : undefined;
}

export function formatMessage(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (match, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : match,
  );
}

export function professionLabel(key: keyof Messages['profession'], locale: Locale = currentLocale()): string {
  return messages(locale).profession[key];
}

export function categoryLabel(key: keyof Messages['category'], locale: Locale = currentLocale()): string {
  return messages(locale).category[key];
}

export function uiLabel(key: keyof Messages['hud'], locale: Locale = currentLocale()): string {
  const value = messages(locale).hud[key];
  return typeof value === 'string' ? value : key;
}

export type { Messages } from './en.js';

export interface PluralForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

const pluralRulesByTag = new Map<string, Intl.PluralRules>();

/** Picks the CLDR plural form for `count`; categories beyond one/few (`many`, `other`) fall to
 *  `many`, which is also English's plural. One `Intl.PluralRules` per locale: lists ask per row. */
export function pluralForm(count: number, forms: PluralForms, localeTag: string): string {
  let rules = pluralRulesByTag.get(localeTag);
  if (rules === undefined) {
    rules = new Intl.PluralRules(localeTag);
    pluralRulesByTag.set(localeTag, rules);
  }
  const category = rules.select(count);
  return category === 'one' ? forms.one : category === 'few' ? forms.few : forms.many;
}

/** `forms` in the plural form `tag`'s language takes for `count`, filled with `count` and `values`; a
 *  `count` in `values` is the number as written. */
export function countText(
  forms: PluralForms,
  count: number,
  tag: string = bcp47Tag(),
  values: Readonly<Record<string, string | number>> = {},
): string {
  return formatMessage(pluralForm(count, forms, tag), { count, ...values });
}
