import { textButton } from '../../dom.js';
import { selectControl as lobbySelect } from '../../lobby-controls/select.js';

export const button = (text: string, action: () => void): HTMLButtonElement =>
  textButton('network-room__button', text, action);

export function selectControl(
  label: string,
  choices: readonly (readonly [string, string])[],
  change: (value: string) => void,
) {
  return lobbySelect(
    label,
    choices.map(([id, text]) => ({ id, label: text })),
    change,
    'network-room__field',
  );
}
