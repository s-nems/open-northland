import type { Language } from '@open-northland/data';

/**
 * The translations „do sprawdzenia” (UI.md "Tab „Teksty reguł”"): written for a required text the
 * author changed since, for the rest of the editor session. The format keeps no source text beside a
 * translation, so the marks live only here. A mark leaves when its translation is written again, or
 * when the required text is back to the one the translation was written for.
 */
export interface StaleMarks {
  /** The required text of `key` changes from `before`; its translations in `translated` were written
   *  for it, unless a mark already says what they were written for. */
  requiredChanged(key: string, before: string | undefined, translated: readonly Language[]): void;
  /** The translation of `key` in `language` was written anew. */
  translated(key: string, language: Language): void;
  isStale(key: string, language: Language, required: string | undefined): boolean;
}

export function createStaleMarks(): StaleMarks {
  /** Per text, the required text each marked translation was written for. */
  const marks = new Map<string, Map<Language, string | undefined>>();
  return {
    requiredChanged(key, before, translated) {
      const own = marks.get(key) ?? new Map<Language, string | undefined>();
      for (const language of translated) if (!own.has(language)) own.set(language, before);
      if (own.size > 0) marks.set(key, own);
    },
    translated(key, language) {
      const own = marks.get(key);
      own?.delete(language);
      if (own?.size === 0) marks.delete(key);
    },
    isStale(key, language, required) {
      const own = marks.get(key);
      return own?.has(language) === true && own.get(language) !== required;
    },
  };
}
