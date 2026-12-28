import { campaignFileOf } from '@open-northland/content/local-import/campaign-file';
import type { LocalImportProgress, PreparedLocalImport } from '@open-northland/content/local-import/convert';
import { pickDesktopMap } from '@open-northland/content/local-import/desktop';
import { watchFileDrops } from '@open-northland/content/local-import/drop';
import type { LocalMapInput } from '@open-northland/content/local-import/input';
import {
  installLocalMap,
  type LocalInstallOptions,
  reconvertLocalMap,
} from '@open-northland/content/local-import/install';
import { importFailureOf, localImportMessage } from '@open-northland/content/local-import/message';
import { originalInput } from '@open-northland/content/local-import/original-input';
import { localFilePicker } from '@open-northland/content/local-import/picker';
import { loadMapConversionView } from '@open-northland/content/local-import/view';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import { formatMessage, messages } from '@open-northland/i18n';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import { node } from '../dom.js';
import { menuHudScale } from '../hud-scale.js';
import { importMenu } from './import-menu.js';
import { isImportedMainMap } from './model.js';

export interface LocalImportControlsOptions {
  readonly store: InstalledMapStore;
  readonly target: HTMLElement;
  readonly changed: (entryId: string) => Promise<void>;
  /** Told that a campaign came in, with any maps its file brought. */
  readonly campaignLoaded: () => Promise<void>;
  readonly manage: () => void;
  readonly enabled?: () => boolean;
  readonly onBusyChange?: (busy: boolean) => void;
}

/** A refusal already worded for the player. */
class RefusedFile extends Error {}

/**
 * „Load from file” and „Load folder” of the catalogue and the room's map list, and a drop on them.
 * Nothing asks the format: a campaign's file goes in with its maps, an original-format map is converted
 * and kept with its source, and an input that holds none is read as a map in the map format, as the
 * editor's own buttons read it.
 */
export function localImportControls(options: LocalImportControlsOptions) {
  const text = messages().mapCatalogue.localImport;
  const root = node('section', 'catalogue-import');
  const actions = node('div', 'catalogue-import__actions');
  root.hidden = true;
  const file = node('button', 'main-menu__ghost', text.file);
  const folder = node('button', 'main-menu__ghost', text.folder);
  const menu = importMenu(file, folder);
  const cancel = node('button', 'main-menu__ghost', text.cancel);
  const manage = node('button', 'main-menu__ghost', text.manage);
  for (const button of [file, folder, cancel, manage]) button.type = 'button';
  for (const button of [file, folder]) button.setAttribute('aria-description', text.hint);
  const status = node('p', 'catalogue-import__status');
  status.setAttribute('role', 'status');
  const progress = node('progress', 'catalogue-import__progress');
  progress.setAttribute('aria-label', text.converting.replace('{done} / {total}', ''));
  let active: AbortController | null = null;
  let disposed = false;
  let saving = false;
  const scope = new AbortController();
  const failure = (error: unknown): void => {
    root.hidden = false;
    const result =
      error instanceof RefusedFile ? { text: error.message, full: false } : localImportMessage(error);
    status.textContent = result.text;
    status.classList.add('is-error');
    manage.hidden = !result.full;
  };
  const paintBusy = (): void => {
    menu.button.disabled = file.disabled = folder.disabled = active !== null;
    cancel.hidden = progress.hidden = active === null;
    cancel.disabled = saving;
    options.onBusyChange?.(active !== null);
  };
  const onProgress = (update: LocalImportProgress): void => {
    if (disposed) return;
    if (update.phase === 'converting') {
      status.textContent = formatMessage(text.converting, {
        done: update.conversion.index + 1,
        total: update.conversion.total,
      });
      progress.max = update.conversion.total;
      progress.value = update.conversion.index;
    } else {
      status.textContent = update.phase === 'reading' ? text.reading : text.unpacking;
      progress.removeAttribute('value');
    }
  };
  const converted = async (prepared: PreparedLocalImport): Promise<void> => {
    if (disposed) return;
    status.textContent = formatMessage(prepared.skipped.length > 0 ? text.partial : text.success, {
      count: prepared.maps.filter((map) => isImportedMainMap(map.record.index)).length,
      skipped: prepared.skipped.length,
    });
    await options.changed(prepared.source.record.entryId);
  };
  /** Reads `picked` as a map in the map format, `noMap` being why it converts to none. */
  const loadOwn = async (
    picked: LocalMapInput,
    noMap: unknown,
    settings: LocalInstallOptions & { readonly signal: AbortSignal; readonly onSaving: () => void },
  ): Promise<void> => {
    const { loadOwnMapFromMenu } = await import('@open-northland/editor-ui/map-file/menu-import');
    const result = await loadOwnMapFromMenu(picked, {
      scale: menuHudScale,
      signal: settings.signal,
      saving: settings.onSaving,
      ended: () => disposed,
    });
    if (disposed) return;
    switch (result.kind) {
      case 'held':
        status.textContent = result.text;
        await options.changed(result.mapId);
        return;
      case 'cancelled':
        status.textContent = text.cancelled;
        return;
      case 'noMap':
        throw noMap;
      case 'refused':
        throw new RefusedFile(result.reason);
    }
  };
  const loadCampaign = async (
    campaign: Blob,
    settings: { readonly signal: AbortSignal; readonly onSaving: () => void },
  ): Promise<void> => {
    const { loadCampaignFromMenu } = await import('@open-northland/editor-ui/map-file/menu-import');
    const result = await loadCampaignFromMenu(campaign, {
      scale: menuHudScale,
      signal: settings.signal,
      saving: settings.onSaving,
      ended: () => disposed,
    });
    if (disposed) return;
    if (result.kind === 'refused') throw new RefusedFile(result.reason);
    status.textContent = result.kind === 'cancelled' ? text.cancelled : result.text;
    if (result.kind === 'loaded') await options.campaignLoaded();
  };
  const run = async (
    source: LocalMapInput | ((signal: AbortSignal) => Promise<LocalMapInput>) | string,
  ): Promise<void> => {
    if (active !== null || disposed || options.enabled?.() === false) return;
    const controller = new AbortController();
    menu.close(true);
    active = controller;
    root.hidden = false;
    saving = false;
    manage.hidden = true;
    status.classList.remove('is-error');
    status.textContent = text.reading;
    progress.removeAttribute('value');
    paintBusy();
    try {
      // A drop's entries are read before the first await, while the browser still lends them.
      const [view, input] = await Promise.all([
        loadMapConversionView(),
        typeof source === 'function' ? source(controller.signal) : source,
      ]);
      const settings = {
        store: options.store,
        view,
        signal: controller.signal,
        onProgress,
        onSaving: () => {
          saving = true;
          status.textContent = text.saving;
          paintBusy();
        },
      };
      if (typeof input === 'string') {
        await converted(await reconvertLocalMap(input, settings));
        return;
      }
      const campaign = await campaignFileOf(input);
      controller.signal.throwIfAborted();
      if (campaign !== null) {
        await loadCampaign(campaign, settings);
        return;
      }
      const original = await originalInput(input);
      let prepared: PreparedLocalImport;
      try {
        prepared = await installLocalMap(original.input, settings);
      } catch (error) {
        if (original.lone || importFailureOf(error) !== 'no-map') throw error;
        await loadOwn(input, error, settings);
        return;
      }
      await converted(prepared);
    } catch (error) {
      if (disposed) return;
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError'))
        status.textContent = text.cancelled;
      else failure(error);
    } finally {
      active = null;
      if (!disposed) paintBusy();
    }
  };
  const receive = (input: LocalMapInput): void => {
    void run(input);
  };
  const fileInput = localFilePicker(false, receive, failure);
  const folderInput = localFilePicker(true, receive, failure);
  file.addEventListener('click', () => {
    menu.close(true);
    if (desktopMaps() === null) fileInput.click();
    else void run((signal) => pickDesktopMap('archive', signal));
  });
  folder.addEventListener('click', () => {
    menu.close(true);
    if (desktopMaps() === null) folderInput.click();
    else void run((signal) => pickDesktopMap('folder', signal));
  });
  cancel.addEventListener('click', () => active?.abort());
  manage.addEventListener('click', options.manage);
  manage.hidden = true;
  paintBusy();
  actions.append(cancel, manage);
  root.append(actions, status, progress, fileInput, folderInput);
  const showDrop = (over: boolean): void => {
    options.target.classList.toggle('is-file-drop', over);
    menu.drop.classList.toggle('is-active', over);
  };
  watchFileDrops(options.target, {
    enabled: () => options.enabled?.() !== false,
    busy: () => active !== null,
    hovering: showDrop,
    // Start enumeration during the event; cancellation also stops a directory walk.
    receive: (read) => void run(read),
    signal: scope.signal,
  });
  return {
    root,
    pickers: menu.root,
    closeMenu: () => menu.close(),
    rebuild: (entryId: string) => void run(entryId),
    dispose: () => {
      disposed = true;
      menu.dispose();
      active?.abort();
      scope.abort();
      showDrop(false);
    },
  };
}
