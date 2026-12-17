import { draftEntry, editorEntry } from '@open-northland/client-shell/address/editor-address';
import {
  convertedFor,
  type InstalledMapRecord,
  MAX_INSTALLED_MAP_BYTES,
} from '@open-northland/content/map-source/installed';
import { listedIn, mapItem } from '@open-northland/content/map-source/listing';
import { listedRefusal, RUNNING_CONTENT } from '@open-northland/content/map-source/sources';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { node } from '../dom.js';
import { hasClaimableSeat } from '../lobby/roster-state.js';
import { refusedReason } from '../map-select/card.js';
import {
  badge,
  type CatalogueContext,
  downloadButton,
  editButton,
  pickButton,
  removeButton,
  thumbImage,
} from './card.js';
import { type InstalledGroup, installedMapRows } from './model.js';
import { formatBytes } from './query.js';

function installedDate(at: number): string {
  return new Intl.DateTimeFormat(bcp47Tag(), { dateStyle: 'medium' }).format(new Date(at));
}

/** Whether `group` holds maps of the editor, which count against no limit. */
const authored = (group: InstalledGroup): boolean =>
  group.records.some((record) => record.source === 'editor');

interface InstalledActions {
  pick(record: InstalledMapRecord): void;
  rebuild(entryId: string): void;
}
function groupRow(
  group: InstalledGroup,
  ctx: CatalogueContext,
  local: InstalledActions,
  map: InstalledMapRecord | null,
): HTMLElement {
  const text = messages().mapCatalogue;
  const { row } = group;
  const element = node('div', 'catalogue-installed__row');
  element.dataset.entryId = group.entryId;
  const thumb = node('div', 'catalogue-installed__thumb');
  const img = row === null ? null : thumbImage(ctx.thumbnail(row.entry));
  if (img !== null) thumb.append(img);
  if (map !== null) element.dataset.mapId = map.mapId;
  const title =
    row?.entry.title ?? (map === null ? (group.source?.name ?? group.entryId) : mapItem(map.index).title);
  const name = node('div', 'catalogue-installed__title', title);
  const fromEditor = authored(group);
  const parts = [
    formatMessage(pluralForm(map === null ? group.records.length : 1, text.installedView.maps, bcp47Tag()), {
      count: map === null ? group.records.length : 1,
    }),
    formatBytes(map?.size ?? group.bytes, bcp47Tag()),
    ...(group.records.length > 0
      ? [
          formatMessage(fromEditor ? text.installedView.savedOn : text.installedView.installedOn, {
            date: installedDate(group.installedAt),
          }),
        ]
      : []),
    ...(group.source !== undefined
      ? [text.localImport.local]
      : fromEditor
        ? [text.installedView.fromEditor]
        : row === null
          ? [text.installedView.notListed]
          : []),
  ];
  const meta = node('div', 'catalogue-installed__meta', parts.join(' · '));
  const info = node('div', 'catalogue-installed__info');
  const state = row === null ? null : badge(row);
  info.append(name, meta);
  if (state !== null) name.append(state);
  const actions = node('div', 'catalogue-installed__actions');
  const editorMap = fromEditor ? group.records[0] : undefined;
  if (editorMap !== undefined) {
    // A draft opens as New Game opens it: on Sprawdzenie, its first row that blocks play marked.
    const draft = listedRefusal(editorMap, RUNNING_CONTENT)?.kind === 'draft';
    const entry = draft ? draftEntry(editorMap.mapId) : editorEntry(editorMap.mapId);
    if (ctx.edit !== null) actions.append(editButton(entry, ctx.edit));
  } else if (ctx.canStore) actions.append(removeButton(group.entryId, ctx));
  if (row !== null && (row.status === 'updatable' || row.status === 'redownload') && ctx.canStore)
    actions.append(downloadButton(row, ctx, 'main-menu__ghost is-accent'));
  if (row !== null && row.playableMapId !== null) actions.append(pickButton(row, ctx, 'main-menu__primary'));
  if (row === null) {
    const playable = group.records.filter((record) => convertedFor(record, IR_VERSION));
    const selected = map !== null && convertedFor(map, IR_VERSION) ? map : undefined;
    if (selected !== undefined) {
      const pick = node('button', 'main-menu__primary', ctx.purpose === 'choose' ? text.choose : text.play);
      pick.type = 'button';
      const refused = listedRefusal(selected, RUNNING_CONTENT);
      const notForRoom =
        ctx.purpose === 'choose' &&
        (!listedIn(mapItem(selected.index), 'multiplayer') ||
          !hasClaimableSeat(selected.index.players ?? []));
      // A map the game will not play is neither played nor chosen, and its button says why.
      pick.disabled = refused !== null || notForRoom;
      pick.title =
        refused !== null
          ? (refusedReason({ ...mapItem(selected.index), refused }) ?? '')
          : notForRoom
            ? text.notMultiplayer
            : '';
      pick.addEventListener('click', () => local.pick(selected));
      actions.append(pick);
    }
    if (group.source !== undefined && playable.length !== group.source.maps.length) {
      info.append(node('p', 'catalogue-import__status', text.localImport.stale));
      const rebuild = node('button', 'main-menu__ghost', text.localImport.rebuild);
      rebuild.type = 'button';
      rebuild.addEventListener('click', () => local.rebuild(group.entryId));
      actions.append(rebuild);
    }
  }
  const failure = ctx.failure(group.entryId);
  if (failure !== undefined) info.append(node('p', 'catalogue-import__status is-error', failure));
  element.append(thumb, info, actions);
  if (row !== null) {
    element.classList.add('is-listed');
    element.addEventListener('click', () => ctx.open(group.entryId));
  }
  return element;
}

/** What is on disk: space used, updates waiting, and each installed entry with its actions. */
export function installedPane(ctx: CatalogueContext, local: InstalledActions) {
  const catalogue = messages().mapCatalogue;
  const text = catalogue.installedView;
  const root = node('section', 'catalogue-installed');
  const head = node('div', 'catalogue-installed__head');
  const heading = node('h2');
  const summary = node('p', 'catalogue-installed__summary');
  // The store keeps the player's maps it cannot read, the shell their folders too, and opens where
  // they lie on request; the editor's library saves a kept record's files.
  const kept = node('div', 'catalogue-installed__kept');
  const keptLine = node('p', 'catalogue-installed__summary');
  const reveal = node('button', 'main-menu__ghost', text.showUnreadable);
  reveal.type = 'button';
  reveal.addEventListener(
    'click',
    () =>
      void desktopMaps()
        ?.showUnreadableCopies()
        .catch(() => undefined),
  );
  kept.append(keptLine, reveal);
  kept.hidden = true;
  head.append(heading, summary, kept);
  const scroll = node('div', 'main-menu__map-scroll catalogue-installed__scroll');
  const list = node('div', 'catalogue-installed__list');
  scroll.append(list);
  root.append(head, scroll);
  return {
    root,
    /** Shows the line about the player's maps kept unread, while there are any: `folders` the shell
     *  keeps unread and `records` the store keeps of maps this build does not read. */
    showUnreadable(folders: number, records: number): void {
      const count = folders + records;
      kept.hidden = count === 0;
      reveal.hidden = folders === 0;
      keptLine.textContent = [
        formatMessage(pluralForm(count, text.unreadable, bcp47Tag()), { count }),
        ...(records > 0 ? [text.unreadableInLibrary] : []),
      ].join(' ');
    },
    paint(groups: readonly InstalledGroup[], selectedId: string | null): void {
      const rows = installedMapRows(groups);
      heading.textContent = formatMessage(catalogue.tabs.installed, { count: rows.length });
      // The editor's maps' bytes are named apart.
      const bytesOf = (counted: readonly InstalledGroup[]): number =>
        counted.reduce((sum, group) => sum + group.bytes, 0);
      const bytes = bytesOf(groups.filter((group) => !authored(group)));
      const editorBytes = bytesOf(groups.filter(authored));
      const updates = groups.filter(
        (group) => group.row?.status === 'updatable' || group.row?.status === 'redownload',
      ).length;
      summary.textContent = [
        formatMessage(text.spaceUsed, { size: formatBytes(bytes, bcp47Tag()) }),
        ...(desktopMaps() === null
          ? [
              formatMessage(catalogue.localImport.webBudget, {
                size: formatBytes(MAX_INSTALLED_MAP_BYTES, bcp47Tag()),
              }),
            ]
          : []),
        ...(editorBytes > 0
          ? [formatMessage(text.editorSpace, { size: formatBytes(editorBytes, bcp47Tag()) })]
          : []),
        ...(updates > 0
          ? [formatMessage(pluralForm(updates, text.updates, bcp47Tag()), { count: updates })]
          : []),
      ].join(' · ');
      if (rows.length === 0) {
        list.replaceChildren(node('p', 'catalogue__empty', text.none));
        return;
      }
      list.replaceChildren(
        ...rows.map(({ group, map }) => {
          const element = groupRow(group, ctx, local, map);
          element.classList.toggle('is-selected', group.entryId === selectedId);
          return element;
        }),
      );
    },
  };
}
