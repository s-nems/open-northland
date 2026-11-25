import { GLYPH } from '../../../hud/dom/icons.js';
import { element, setTip } from '../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../hud/dom/parts/text-field.js';

export interface SearchFieldWords {
  readonly placeholder: string;
  readonly label: string;
  readonly tip: string;
}

export interface SearchField {
  readonly element: HTMLLabelElement;
  readonly input: HTMLInputElement;
}

/**
 * A stage's search field. Typing, the field's cross and Esc each call `onSearch`: Esc empties a field
 * that holds text, and leaves an empty one (UI.md "Keyboard").
 */
export function createSearchField(
  words: SearchFieldWords,
  className: string,
  onSearch: () => void,
): SearchField {
  const field = element('label', `on-res-field on-res-field--search ${className}`, GLYPH.search);
  const input = quietTextField(element('input', ''));
  input.type = 'search';
  input.placeholder = words.placeholder;
  input.setAttribute('aria-label', words.label);
  setTip(field, words.tip);
  field.append(input);
  input.addEventListener('input', onSearch);
  input.addEventListener('search', onSearch);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (input.value === '') {
      input.blur();
      return;
    }
    event.preventDefault();
    input.value = '';
    onSearch();
  });
  return { element: field, input };
}
