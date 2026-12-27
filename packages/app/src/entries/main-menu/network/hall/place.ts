/** Makes `children` the content of `list`, moving none that already stands where it should. */
export function place(list: HTMLElement, children: readonly HTMLElement[]): void {
  const wanted = new Set<Element>(children);
  for (const child of [...list.children]) if (!wanted.has(child)) child.remove();
  let at = list.firstElementChild;
  for (const child of children) {
    if (child === at) at = at.nextElementSibling;
    else list.insertBefore(child, at);
  }
}
