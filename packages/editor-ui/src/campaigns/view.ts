import { loadShippedCampaigns, type ShippedCampaigns } from '@open-northland/content/campaign/shipped';
import {
  type CampaignShelf,
  type CampaignStore,
  campaignStore,
} from '@open-northland/content/campaign/store';
import { localizedMapText } from '@open-northland/content/map/strings';
import { MAP_TEXT_LANGUAGES, type MapTextLanguage } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { countText, currentLocale, formatMessage, mapTextLanguage } from '@open-northland/i18n';
import type { CampaignDocument } from '@open-northland/map-format';
import { button, element, isDisabled, setDisabled, setHidden, write } from '@open-northland/ui/parts/dom';
import { type EditorDialog, openEditorDialog } from '../controls/dialog.js';
import { keyboardBackToOpener } from '../controls/keyboard-back.js';
import { noteLine } from '../controls/note.js';
import { createToasts } from '../controls/toast.js';
import { type EditorMessages, joinSentences } from '../i18n/index.js';
import type { LibraryClient } from '../library/client.js';
import { deliverMapFile, fittedFileName } from '../map-file/deliver.js';
import { saveStamp } from '../save/open.js';
import { shownMapText } from '../shell/map-text.js';
import { createUploadConverter, type UploadConverter } from '../uploads/convert.js';
import { newCampaign } from './draft.js';
import { createCampaignForm } from './edit.js';
import { exportCampaign, importCampaign } from './files.js';
import { type CampaignMap, campaignMaps } from './maps.js';
import { type CampaignSaver, createCampaignSaver } from './saver.js';
import './campaigns.css';

/** Design px, editor design values. */
const CAMPAIGNS_WIDTH = 1040;
const QUESTION_WIDTH = 460;
const CAMPAIGN_FILE = '{name}.zip';
const NAME_JOINER = ', ';

export interface CampaignsDeps {
  readonly words: EditorMessages;
  readonly scale: () => number;
  readonly worker: Pick<LibraryClient, 'importZip' | 'exportZip'>;
  readonly copyStamp: () => CopyStamp | null;
  /** The id of the map open in the editor; null where none is. */
  readonly openMapId: () => string | null;
  readonly closed: () => void;
  readonly store?: CampaignStore | null;
  readonly uploads?: () => UploadConverter;
}

/** „Kampanie”: the author's campaigns, each opened, written to a file or deleted, a new one and one read
 *  from a file; an open campaign takes the window until the author goes back to the list. */
export function openCampaigns(deps: CampaignsDeps): { close(): void } {
  const { words } = deps;
  const own = words.campaigns;
  const language: MapTextLanguage = mapTextLanguage(currentLocale());
  const store = deps.store === undefined ? campaignStore() : deps.store;
  const uploads = (deps.uploads ?? createUploadConverter)();
  let saver: CampaignSaver | null = null;
  let form: ReturnType<typeof createCampaignForm> | null = null;
  let ended = false;

  const dialog: EditorDialog = openEditorDialog({
    title: own.title,
    width: CAMPAIGNS_WIDTH,
    scale: deps.scale(),
    closed: () => {
      ended = true;
      if (saver === null) window.removeEventListener('beforeunload', holdPage);
      else void keepUnsaved(saver);
      form?.dispose();
      uploads.dispose();
      toasts.dispose();
      deps.closed();
    },
  });
  dialog.element.classList.add('editor-campaigns');
  /** The page asks before it goes while the campaign holds a change the store does not. */
  function holdPage(event: BeforeUnloadEvent): void {
    if (saver?.unsaved !== true) return;
    void saver.settled();
    event.preventDefault();
  }
  window.addEventListener('beforeunload', holdPage);
  /** Writes what the closed window left unsaved. A write the store refuses is tried again until the author
   *  lets the changes go; over another window's campaign none can go in, so the author is only told. */
  async function keepUnsaved(closing: CampaignSaver): Promise<void> {
    while (!(await closing.settled())) {
      const refusal = closing.refusal ?? 'failed';
      if (refusal === 'changed') {
        tell(own.unsaved.title, own.failure.changed);
        break;
      }
      if (await ask(own.unsaved, own.failure[refusal], true)) break;
    }
    window.removeEventListener('beforeunload', holdPage);
  }
  const toasts = createToasts(dialog.window);
  const say = (text: string): void => {
    if (!ended) toasts.show(text);
  };
  const nameOf = (campaign: CampaignDocument): string =>
    shownMapText(localizedMapText(knownText(campaign.title), language) ?? own.unnamed);

  /** Asks a question over the window; false for every way out but its primary button. */
  const ask = (
    question: { readonly title: string; readonly cancel: string; readonly confirm: string },
    text: string,
    danger: boolean,
  ): Promise<boolean> =>
    new Promise((resolve) => {
      const back = keyboardBackToOpener();
      const asked = openEditorDialog({
        title: question.title,
        width: QUESTION_WIDTH,
        scale: deps.scale(),
        closed: () => {
          back();
          // The primary button closes the dialog before it runs: its answer comes first.
          queueMicrotask(() => resolve(false));
        },
        actions: {
          cancel: question.cancel,
          primary: { label: question.confirm, run: () => resolve(true) },
          startOn: 'cancel',
          ...(danger ? { danger: true } : {}),
        },
      });
      asked.body.append(noteLine(text));
    });

  const tell = (title: string, text: string): void => {
    const back = keyboardBackToOpener();
    openEditorDialog({ title, width: QUESTION_WIDTH, scale: deps.scale(), closed: back }).body.append(
      noteLine(text),
    );
  };

  const press = (label: string, primary: boolean, run: () => void): HTMLButtonElement => {
    const control = button(primary ? 'on-button on-button--primary' : 'on-button');
    write(control, label);
    control.addEventListener('click', run);
    return control;
  };

  async function edit(campaign: CampaignDocument, held: boolean): Promise<void> {
    if (store === null) return;
    const [maps, shipped] = await Promise.all([
      campaignMaps(language).catch((): ReadonlyMap<string, CampaignMap> => new Map()),
      loadShippedCampaigns(),
    ]);
    if (ended) return;
    const opened = createCampaignSaver({
      store,
      campaign,
      held,
      stamp: () => saveStamp(),
      wrote: (outcome) => {
        if (outcome === 'stored') return;
        say(own.failure[outcome]);
        // Another window's campaign is newer than this form: the list reads it again.
        if (outcome === 'changed' && saver === opened) void showList();
      },
    });
    saver = opened;
    form = createCampaignForm({
      words,
      scale: deps.scale,
      saver: opened,
      store,
      maps,
      shipped,
      uploads,
      language,
      say,
    });
    const head = element('div', 'editor-campaigns__head');
    const back = press(own.back, false, () => void leave());
    head.append(
      back,
      press(own.save, false, () => void writeFile(campaign.header.campaign)),
    );
    dialog.body.replaceChildren(head, form.element);
    back.focus();
  }
  /** Back to the list once the open campaign is saved. */
  async function leave(): Promise<void> {
    if ((await saver?.settled()) === false) return;
    await showList();
  }

  async function create(): Promise<void> {
    const shipped: ShippedCampaigns = await loadShippedCampaigns();
    const [first] = shipped.campaigns;
    if (first === undefined || ended) return;
    await edit(
      newCampaign({
        id: crypto.randomUUID(),
        made: saveStamp(),
        language,
        title: own.unnamed,
        picture: { kind: 'game', campaign: first.id },
      }),
      false,
    );
  }

  async function writeFile(id: string): Promise<void> {
    if (store === null || (await saver?.settled()) === false) return;
    const maps = await campaignMaps(language).catch((): ReadonlyMap<string, CampaignMap> => new Map());
    const nameOfMap = (map: string): string => maps.get(map)?.name ?? map;
    try {
      const written = await exportCampaign(id, {
        store,
        worker: deps.worker,
        own: (map) => maps.get(map)?.own === true,
        ships: (map) => maps.get(map)?.ships === true,
      });
      if (written === null) return say(own.failure.export);
      if (written === 'tooLarge') return say(own.failure.tooLarge);
      const held = (await store.list()).campaigns.find(({ header }) => header.campaign === id);
      const file = fittedFileName(held === undefined ? '' : nameOf(held), own.unnamed, (stem) =>
        formatMessage(CAMPAIGN_FILE, { name: stem }),
      );
      const delivered = await deliverMapFile(written.zip, file);
      if (delivered.kind === 'failed') say(own.failure.export);
      else if (delivered.kind === 'saved')
        say(
          joinSentences(words.shell, [
            formatMessage(own.saved, { file: delivered.name }),
            written.without.length === 0
              ? ''
              : formatMessage(own.savedWithout, { names: written.without.map(nameOfMap).join(NAME_JOINER) }),
          ]),
        );
    } catch {
      say(own.failure.export);
    }
  }

  async function read(file: File): Promise<void> {
    if (store === null) return;
    const outcome = await importCampaign(file, {
      store,
      worker: deps.worker,
      copyStamp: deps.copyStamp,
      openMapId: deps.openMapId,
      replaceCampaign: (held) =>
        ask(own.replace, formatMessage(own.replace.text, { name: nameOf(held) }), true),
      replaceMaps: (held) =>
        ask(
          own.replaceMaps,
          formatMessage(own.replaceMaps.text, {
            names: held
              .map(({ title, mapId }) => shownMapText(localizedMapText(title, language) ?? mapId))
              .join(NAME_JOINER),
          }),
          false,
        ),
    }).catch(() => ({ kind: 'refused', why: 'failed' }) as const);
    if (ended || outcome.kind === 'cancelled') return;
    if (outcome.kind === 'refused') return say(own.failure[outcome.why]);
    const { campaign, failed, openKept } = outcome;
    const nameOfMap = (map: string): string => {
      const mission = campaign.missions.find((each) => each.map === map);
      return shownMapText(localizedMapText(knownText(mission?.title ?? {}), language) ?? map);
    };
    await showList();
    say(
      joinSentences(words.shell, [
        formatMessage(own.loaded, { name: nameOf(campaign) }),
        failed.length === 0
          ? ''
          : formatMessage(own.mapsFailed, { names: failed.map(nameOfMap).join(NAME_JOINER) }),
        openKept === null ? '' : own.openKept,
      ]),
    );
  }

  async function remove(id: string, name: string): Promise<void> {
    if (store === null || !(await ask(own.remove, formatMessage(own.remove.text, { name }), true))) return;
    if (!(await store.remove(id))) say(own.failure.failed);
    await showList();
  }

  const card = (id: string, name: string, line: string, open: (() => void) | null): HTMLElement => {
    const item = element('li', 'editor-campaigns__card');
    item.dataset.campaignId = id;
    const text = element('div', 'editor-campaigns__cardtext');
    const title = element('b', 'editor-maptext');
    write(title, name);
    const facts = element('span', '');
    write(facts, line);
    text.append(title, facts);
    item.append(
      text,
      ...(open === null ? [] : [press(own.edit, true, open)]),
      press(own.save, false, () => void writeFile(id)),
      press(own.remove.confirm, false, () => void remove(id, name)),
    );
    return item;
  };

  async function showList(): Promise<void> {
    form?.dispose();
    form = null;
    saver = null;
    let shelf: CampaignShelf | null = null;
    try {
      shelf = (await store?.list()) ?? null;
    } catch {
      shelf = null;
    }
    if (ended) return;
    const actions = element('div', 'editor-campaigns__head');
    const input = element('input', '');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.hidden = true;
    const start = press(own.create, true, () => void create());
    const load = press(own.load, false, () => {
      if (!isDisabled(load)) input.click();
    });
    input.addEventListener('change', () => {
      const [file] = input.files ?? [];
      input.value = '';
      if (file === undefined) return;
      setDisabled(load, true);
      void read(file).finally(() => setDisabled(load, false));
    });
    setHidden(actions, shelf === null);
    actions.append(start, load, input);
    const list = element('ul', 'editor-campaigns__list');
    if (shelf === null) list.append(noteLine(own.unavailable));
    else {
      const named = shelf.campaigns
        .map((campaign) => ({ campaign, name: nameOf(campaign) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      list.append(
        ...named.map(({ campaign, name }) =>
          card(
            campaign.header.campaign,
            name,
            countText(own.missions, campaign.missions.length),
            () => void edit(campaign, true),
          ),
        ),
        ...shelf.unread.map((id) => card(id, own.unnamed, own.unread, null)),
      );
      if (list.childElementCount === 0) list.append(noteLine(own.none));
    }
    dialog.body.replaceChildren(actions, list);
    if (shelf !== null) start.focus();
  }

  void showList();
  return dialog;
}

/** The languages of `text` the game knows. */
function knownText(text: { readonly [code: string]: string | undefined }) {
  return Object.fromEntries(
    MAP_TEXT_LANGUAGES.flatMap((language) =>
      text[language] === undefined ? [] : [[language, text[language]]],
    ),
  );
}
