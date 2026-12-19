/** One node of a list: `shows` is everything it draws, so a node is built again only when that changed. */
export interface KeyedNode {
  readonly key: string;
  readonly shows: string;
  readonly build: () => HTMLElement;
}

export interface KeyedList {
  write(entries: readonly KeyedNode[]): void;
}

/** A list in `body` patched by key: a node whose key and content stayed is left in place, so a focused
 *  button keeps the focus; a node built again or moved while it held the focus takes it back. */
export function createKeyedList(body: HTMLElement): KeyedList {
  let held = new Map<string, { readonly shows: string; readonly node: HTMLElement }>();
  return {
    write(entries) {
      const active = document.activeElement;
      const next = new Map<string, { readonly shows: string; readonly node: HTMLElement }>();
      const nodes: HTMLElement[] = [];
      let focus: HTMLElement | null = null;
      for (const entry of entries) {
        const old = held.get(entry.key);
        const kept = old !== undefined && old.shows === entry.shows;
        const node = kept ? old.node : entry.build();
        if (old?.node.contains(active) === true && active instanceof HTMLElement)
          focus = kept ? active : node;
        next.set(entry.key, { shows: entry.shows, node });
        nodes.push(node);
      }
      held = next;
      const same = body.children.length === nodes.length && nodes.every((n, at) => body.children[at] === n);
      if (same) return;
      body.replaceChildren(...nodes);
      focus?.focus({ preventScroll: true });
    },
  };
}
