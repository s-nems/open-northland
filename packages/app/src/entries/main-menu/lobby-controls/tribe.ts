import type { MapSelectPeople } from '@open-northland/content/map-source/listing';
import { CIVILIZATION_TRIBES, isPlayableTribe } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { node } from '../dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STAR_PATH = 'M12 2l2.9 6.9 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 9.5l7.1-.6z';
/** Gap in CSS pixels between the button and its opened list, and between the list and the viewport edge. */
const MENU_GAP_PX = 4;
/** The thumbnail's class on the button and in every list entry. */
const EMBLEM_CLASS = 'lobby-tribe__emblem';

/** The map's own civilization's mark; the note beside it says what it means. */
function star(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('lobby-tribe__star');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', STAR_PATH);
  svg.append(path);
  return svg;
}

/** The name of a civilization: a map's custom people or a built-in one. */
export function lobbyPeopleName(tribe: number, peoples: readonly MapSelectPeople[]): string {
  return peoples.find((people) => people.typeId === tribe)?.name ?? tribeName(tribe);
}

/** The emblem of a civilization: a custom people's chosen icon or a built-in people's emblem. */
function peopleEmblem(tribe: number, peoples: readonly MapSelectPeople[], className: string): HTMLElement {
  const people = peoples.find((candidate) => candidate.typeId === tribe);
  if (people?.icon?.kind === 'picture' && people.icon.url !== undefined) {
    const box = node('span', className);
    box.setAttribute('aria-hidden', 'true');
    const image = document.createElement('img');
    image.src = people.icon.url;
    image.alt = '';
    box.append(image);
    return box;
  }
  if (people?.icon?.kind === 'tribe') return tribeEmblem(people.icon.typeId, className);
  if (people !== undefined) {
    const box = node('span', className);
    box.textContent = people.name.slice(0, 1);
    box.setAttribute('aria-hidden', 'true');
    return box;
  }
  return tribeEmblem(tribe, className);
}

/** A list entry's name, over a small starred line on the map's own civilization. */
function caption(tribe: number, authored: number, peoples: readonly MapSelectPeople[]): HTMLElement {
  const root = node('span', 'lobby-tribe__caption');
  root.append(node('span', 'lobby-tribe__name', lobbyPeopleName(tribe, peoples)));
  if (tribe === authored) {
    const note = node('span', 'lobby-tribe__note');
    note.append(star(), messages().mainMenu.lobby.tribeMapDefault);
    root.append(note);
  }
  return root;
}

/**
 * A seat's civilization picker, shared by the local lobby and a network room: the chosen
 * civilization's icon, opening a named list of all of them with the map's own starred.
 */
export function tribePicker(
  authored: number,
  change: (tribe: number) => void,
  className = '',
  peoples: readonly MapSelectPeople[] = [],
) {
  const copy = messages().mainMenu.lobby;
  const root = node('div', `lobby-tribe ${className}`.trim());
  const label = node('span', 'lobby-tribe__label', copy.tribe);
  const button = node('button', 'lobby-tribe__button');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  let current = authored;
  let buttonEmblem = peopleEmblem(authored, peoples, EMBLEM_CLASS);
  button.append(buttonEmblem);

  const menu = node('div', 'lobby-tribe__menu');
  menu.popover = 'auto';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', copy.tribe);
  // The button invokes the list natively, so a second click closes it instead of light-dismissing
  // and reopening it.
  button.popoverTargetElement = menu;
  const listed = [
    ...CIVILIZATION_TRIBES.map((tribe) => ({ tribe, people: undefined })),
    ...peoples
      .filter((people) => !CIVILIZATION_TRIBES.includes(people.typeId))
      .map((people) => ({ tribe: people.typeId, people })),
  ];
  const options = listed.map(({ tribe }) => {
    const option = node('button', 'lobby-tribe__option');
    option.type = 'button';
    option.setAttribute('role', 'option');
    option.append(peopleEmblem(tribe, peoples, EMBLEM_CLASS), caption(tribe, authored, peoples));
    option.addEventListener('click', () => {
      menu.hidePopover();
      if (tribe !== current) change(tribe);
    });
    menu.append(option);
    return { tribe, option };
  });
  root.append(label, button, menu);

  const place = (): void => {
    const anchor = button.getBoundingClientRect();
    const below = window.innerHeight - anchor.bottom;
    const height = menu.offsetHeight;
    const top =
      below >= height + MENU_GAP_PX || below >= anchor.top
        ? anchor.bottom + MENU_GAP_PX
        : anchor.top - MENU_GAP_PX - height;
    const left = Math.min(anchor.left, window.innerWidth - menu.offsetWidth - MENU_GAP_PX);
    menu.style.top = `${Math.max(MENU_GAP_PX, top)}px`;
    menu.style.left = `${Math.max(MENU_GAP_PX, left)}px`;
  };
  // Esc anywhere closes the open list before the menu reads it as back-navigation, even with focus
  // outside the picker (a click on the list's padding, a Tab past its last entry).
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    menu.hidePopover();
    button.focus();
  };
  menu.addEventListener('beforetoggle', (event) => {
    // The next frame runs once the opened list has a size, and before it is first painted.
    if (event.newState === 'open') requestAnimationFrame(place);
  });
  menu.addEventListener('toggle', (event) => {
    const open = event.newState === 'open';
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      window.addEventListener('keydown', onKeydown, true);
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
      options.find(({ tribe }) => tribe === current)?.option.focus();
    } else {
      window.removeEventListener('keydown', onKeydown, true);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    }
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const at = options.findIndex(({ option }) => option === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next =
      at === -1 ? (step > 0 ? 0 : options.length - 1) : (at + step + options.length) % options.length;
    options[next]?.option.focus();
  });

  return {
    root,
    button,
    update(chosen: number, disabled: boolean): void {
      // The world plays the map's own tribe for any other value a relay passes on.
      const customIds = peoples.map((people) => people.typeId);
      const tribe = isPlayableTribe(chosen, customIds)
        ? chosen
        : isPlayableTribe(authored, customIds)
          ? authored
          : (CIVILIZATION_TRIBES[0] ?? authored);
      if (tribe !== current) {
        const next = peopleEmblem(tribe, peoples, EMBLEM_CLASS);
        buttonEmblem.replaceWith(next);
        buttonEmblem = next;
      }
      current = tribe;
      const name = lobbyPeopleName(tribe, peoples);
      button.setAttribute('aria-label', `${copy.tribe}: ${name}`);
      button.title = `${
        tribe === authored
          ? `${name} (${copy.tribeMapDefault})`
          : `${name}. ${formatMessage(copy.tribeMapChoice, { tribe: lobbyPeopleName(authored, peoples) })}.`
      }\n${copy.tribeTitle}`;
      button.disabled = disabled;
      if (disabled && menu.matches(':popover-open')) menu.hidePopover();
      for (const { tribe: entry, option } of options) {
        const selected = entry === tribe;
        option.classList.toggle('is-current', selected);
        option.setAttribute('aria-selected', String(selected));
      }
    },
  };
}
