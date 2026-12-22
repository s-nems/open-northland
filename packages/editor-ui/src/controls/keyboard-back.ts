/** The keyboard on `control` where a step left it on the page: a dialog that closed, or a control that
 *  went. A control under another open dialog cannot take it. */
export function takeLostKeyboard(control: HTMLElement): void {
  const at = document.activeElement;
  if (at === null || at === document.body) control.focus();
}

/** What gives the keyboard back to the control holding it now, once a dialog about to open closed and
 *  left it nowhere; to `fallback` where that control is gone by then. */
export function keyboardBackToOpener(fallback?: HTMLElement): () => void {
  const opener = document.activeElement;
  return () => {
    const stands = opener instanceof HTMLElement && opener !== document.body && opener.isConnected;
    const back = stands ? opener : fallback;
    if (back !== undefined) takeLostKeyboard(back);
  };
}
