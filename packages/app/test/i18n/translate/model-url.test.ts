import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRANSLATE_MODEL_URL,
  TRANSLATE_MODELS_PARAM,
  translateModelBaseUrl,
} from '../../../src/i18n/translate/model-url.js';

describe('translateModelBaseUrl', () => {
  it('answers the production server unless the query names another', () => {
    expect(translateModelBaseUrl('')).toBe(DEFAULT_TRANSLATE_MODEL_URL);
    expect(translateModelBaseUrl(`?${TRANSLATE_MODELS_PARAM}=http://localhost:8787/models`)).toBe(
      'http://localhost:8787/models',
    );
  });

  it('strips a trailing slash and falls back on anything that is not an http(s) URL', () => {
    expect(translateModelBaseUrl(`?${TRANSLATE_MODELS_PARAM}=https://cdn.example.test/pack/`)).toBe(
      'https://cdn.example.test/pack',
    );
    expect(translateModelBaseUrl(`?${TRANSLATE_MODELS_PARAM}=not-a-url`)).toBe(DEFAULT_TRANSLATE_MODEL_URL);
    expect(translateModelBaseUrl(`?${TRANSLATE_MODELS_PARAM}=ftp://files.example.test/pack`)).toBe(
      DEFAULT_TRANSLATE_MODEL_URL,
    );
  });
});
