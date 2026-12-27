import { node, textButton } from '../dom.js';

export const button = (text: string, action: () => void): HTMLButtonElement =>
  textButton('main-menu__ghost', text, action);

export function field(text: string, input: HTMLElement): HTMLLabelElement {
  const label = node('label', 'network-menu__field');
  label.append(node('span', '', text), input);
  return label;
}
