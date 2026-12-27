import { GLYPH } from '@open-northland/ui/icons';
import { element, setTip } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';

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
 * that holds text, and leaves an empty one, for `leave` where it is given, which
 * takes the keyboard. Its tip goes while the author types in it, so it never covers the hits.
 */
export function createSearchField(
  words: SearchFieldWords,
  className: string,
  onSearch: () => void,
  leave?: () => void,
): SearchField {
  const field = element('label', `on-res-field on-res-field--search ${className}`, GLYPH.search);
  const input = quietTextField(element('input', ''));
  input.type = 'search';
  input.placeholder = words.placeholder;
  input.setAttribute('aria-label', words.label);
  field.append(input);
  const showTip = (): void =>
    setTip(field, document.activeElement === input && input.value !== '' ? '' : words.tip);
  const search = (): void => {
    showTip();
    onSearch();
  };
  showTip();
  input.addEventListener('input', search);
  input.addEventListener('search', search);
  input.addEventListener('focus', showTip);
  input.addEventListener('blur', showTip);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (input.value === '') {
      if (leave === undefined) input.blur();
      else leave();
      return;
    }
    event.preventDefault();
    input.value = '';
    search();
  });
  return { element: field, input };
}
