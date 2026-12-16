import { formatMessage, messages } from '@open-northland/i18n';
import { FIGURE, GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  onPress as onPressNode,
  setAttribute,
  setClass,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { type GoodIconPainter, goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { ALL_SCOPE, type GroupKindIcon, type GroupScopeModel } from '../../details-panel/model/index.js';

/** A tab's kind icon (design px): a weapon reads at the glyphs' size. */
const TAB_ICON_PX = 14;

/** What a press on a kind's tab does: show the kind, select only it, or drop it from the group. */
export type ScopePress = 'show' | 'narrow' | 'drop';

export function scopePress(
  scope: string,
  event: Pick<MouseEvent, 'detail' | 'shiftKey' | 'ctrlKey' | 'metaKey'>,
): ScopePress {
  if (scope === ALL_SCOPE) return 'show';
  if (event.shiftKey) return 'drop';
  return event.detail >= 2 || event.ctrlKey || event.metaKey ? 'narrow' : 'show';
}

const KIND_GLYPH: Readonly<Record<Extract<GroupKindIcon, { glyph: string }>['glyph'], string>> = {
  people: GLYPH.people,
  banner: GLYPH.banner,
  swords: GLYPH.swords,
  tool: GLYPH.tool,
  man: FIGURE.man,
  woman: FIGURE.woman,
  child: FIGURE.man,
  siege: GLYPH.crosshair,
  ship: GLYPH.anchor,
  cart: GLYPH.wheel,
};

function iconMarkup(icon: GroupKindIcon): string {
  if ('good' in icon) return goodIconMarkup(TAB_ICON_PX);
  const size = icon.glyph === 'child' ? 'on-scope__glyph on-scope__glyph--child' : 'on-scope__glyph';
  // The shared glyph gets the tab's own size class beside its own.
  const glyph = KIND_GLYPH[icon.glyph].replace(/class="(on-glyph|on-figure)"/, `class="$1 ${size}"`);
  return `<span class="on-scope__icon">${glyph}</span>`;
}

/** The kinds in the group as one line of tabs, the whole group first; a tab scopes the members, orders
 *  and gear below it. A tab names its kind while every name fits the line, else shows the kind's icon
 *  with its count. Hidden while the group holds one kind. */
export interface ScopeTabs {
  readonly element: HTMLElement;
  update(scopes: readonly GroupScopeModel[], open: string): void;
}

export function createScopeTabs(
  onPress: (scope: string, press: ScopePress) => void,
  icons: GoodIconPainter,
): ScopeTabs {
  const root = element('div', 'on-scopes');
  root.setAttribute('role', 'tablist');
  // A line too long for the panel scrolls with the plain wheel; it shows no scrollbar.
  root.addEventListener(
    'wheel',
    (event) => {
      if (root.scrollWidth <= root.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      root.scrollLeft += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );
  let opened = '';
  let shown = '';
  let measured = '';
  let tabs: { readonly key: string; readonly node: HTMLButtonElement }[] = [];
  return {
    element: root,
    update(scopes, open): void {
      const copy = messages().hud.groupPanel;
      setAttribute(root, 'aria-label', copy.tabs);
      root.hidden = scopes.length < 2;
      const key = scopes.map((scope) => scope.key).join(',');
      if (key !== shown) {
        shown = key;
        tabs = scopes.map((scope) => {
          const node = button(
            'on-scope',
            `${iconMarkup(scope.icon)}<span class="on-scope__label"></span><b class="on-scope__count"></b>`,
          );
          const frame = node.querySelector('.on-good__frame');
          if ('good' in scope.icon && frame instanceof HTMLElement)
            icons(frame, scope.icon.good, TAB_ICON_PX);
          node.setAttribute('role', 'tab');
          onPressNode(node, (event) => onPress(scope.key, scopePress(scope.key, event)));
          return { key: scope.key, node };
        });
        root.replaceChildren(...tabs.map((tab) => tab.node));
      }
      scopes.forEach((scope, index) => {
        const tab = tabs[index];
        if (tab === undefined) return;
        const label = tab.node.querySelector('.on-scope__label');
        const count = tab.node.querySelector('.on-scope__count');
        if (label !== null) write(label, scope.label);
        if (count !== null) write(count, String(scope.ids.length));
        setAttribute(tab.node, 'aria-selected', String(scope.key === open));
        setAttribute(tab.node, 'aria-label', `${scope.label} · ${scope.ids.length}`);
        setTip(
          tab.node,
          scope.key === ALL_SCOPE ? copy.allTooltip : formatMessage(copy.tabTooltip, { label: scope.label }),
        );
      });
      // Measured only when a name or a count's length changed: the names show unless they overflow the
      // line, and the counts' digits are tabular (foundation.css `.on-scope__count`), so a count that
      // keeps its digits keeps the line's width. Measuring lays the line out in both modes.
      const text = scopes.map((scope) => `${scope.label} ${String(scope.ids.length).length}`).join('|');
      if (text !== measured && !root.hidden) {
        measured = text;
        setClass(root, 'on-scopes--icons', false);
        setClass(root, 'on-scopes--icons', root.scrollWidth > root.clientWidth);
      }
      const openTab = tabs.find((tab) => tab.key === open)?.node;
      if (open !== opened && openTab !== undefined && !root.hidden) {
        opened = open;
        const { offsetLeft, offsetWidth } = openTab;
        if (offsetLeft < root.scrollLeft) root.scrollLeft = offsetLeft;
        else if (offsetLeft + offsetWidth > root.scrollLeft + root.clientWidth)
          root.scrollLeft = offsetLeft + offsetWidth - root.clientWidth;
      }
    },
  };
}
