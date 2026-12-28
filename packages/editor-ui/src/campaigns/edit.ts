import { campaignPictureUrl, type ShippedCampaigns } from '@open-northland/content/campaign/shipped';
import type { CampaignStore } from '@open-northland/content/campaign/store';
import { contentUrl } from '@open-northland/content/url';
import {
  type AssetId,
  MAP_TEXT_LANGUAGES,
  MAX_AUTHOR_CHARS,
  type MapTextLanguage,
} from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import {
  assetIdOf,
  type CampaignDocument,
  MAX_CAMPAIGN_MISSIONS,
  MAX_TITLE_CHARS,
  type MapAssetFile,
} from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setChildren,
  setDisabled,
  setHidden,
  setValue,
  write,
} from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { iconButton, REMOVING } from '../controls/icon-button.js';
import { keyboardBackToOpener } from '../controls/keyboard-back.js';
import { noteLine } from '../controls/note.js';
import type { EditorMessages } from '../i18n/index.js';
import { lineGlyph } from '../shell/glyphs.js';
import type { UploadConverter } from '../uploads/convert.js';
import {
  authored,
  missionTitled,
  placed,
  reordered,
  routed,
  titled,
  withLogo,
  withMission,
  withOwnPicture,
  withoutMission,
} from './draft.js';
import type { CampaignMap } from './maps.js';
import { pickCampaignMap } from './picker.js';
import { createPictureMap } from './picture-map.js';
import type { CampaignSaver } from './saver.js';

const PICTURE_ACCEPT = 'image/*';
/** The entry of the picture list that stands for the campaign's own picture. */
const OWN_PICTURE = '';
const EARLIER = lineGlyph('<path d="M12 19V5M6 11l6-6 6 6"/>');
const LATER = lineGlyph('<path d="M12 5v14M6 13l6 6 6-6"/>');

type Mission = CampaignDocument['missions'][number];

export interface CampaignFormDeps {
  readonly words: EditorMessages;
  readonly scale: () => number;
  readonly saver: CampaignSaver;
  readonly store: CampaignStore;
  readonly maps: ReadonlyMap<string, CampaignMap>;
  readonly shipped: ShippedCampaigns;
  readonly uploads: UploadConverter;
  /** The language the form opens at. */
  readonly language: MapTextLanguage;
  /** Tells the author a picture was not taken. */
  readonly say: (text: string) => void;
}

/** The form of the open campaign: its map with the missions as points, its words in one language at a
 *  time, its pictures and its missions in play order. Every change goes to the saver at once. */
export function createCampaignForm(deps: CampaignFormDeps): {
  readonly element: HTMLElement;
  dispose(): void;
} {
  const { words, saver, maps, shipped } = deps;
  const own = words.campaigns;
  let { language } = deps;
  let ended = false;
  /** The campaign's pictures by asset id, each with its object URL. They stay while the form lives: a save
   *  drops from the store the ones the campaign shows no more, and the author may take one back. */
  const files = new Map<AssetId, { readonly file: MapAssetFile; readonly url: string }>();
  const keepFile = (id: AssetId, file: MapAssetFile): string => {
    const url =
      files.get(id)?.url ?? URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
    files.set(id, { file, url });
    return url;
  };
  const change = (next: CampaignDocument, picture?: { id: AssetId; file: MapAssetFile }): void => {
    saver.change(next, picture);
    draw();
  };
  const mapName = (map: string): string => maps.get(map)?.name ?? own.missing;
  const missionName = (mission: Mission): string =>
    mission.title?.[language] ?? mission.title?.[saver.campaign.language] ?? mapName(mission.map);

  const root = element('div', 'editor-campaigns__form');
  const map = createPictureMap(own, {
    moved: (mapId, place) => change(placed(saver.campaign, mapId, place)),
    routed: (mapId, way) => change(routed(saver.campaign, mapId, way)),
  });
  const fields = element('div', 'editor-campaigns__fields');
  root.append(map.element, fields);

  /** Takes what `input` holds at every key, so no words wait for the focus to leave; once it does, `settle`
   *  shows them as the campaign took them. */
  const takesWords = (
    input: HTMLInputElement,
    typed: (text: string) => CampaignDocument,
    settle: () => void,
  ): void => {
    input.addEventListener('input', () => {
      saver.change(typed(input.value));
      map.missions(saver.campaign.missions, missionName);
    });
    input.addEventListener('change', settle);
  };
  const field = (label: string, max: number, typed: (text: string) => CampaignDocument): HTMLInputElement => {
    const holder = element('label', 'editor-campaigns__field');
    const caption = element('span', '');
    write(caption, label);
    const input = quietTextField(element('input', 'editor-textfield'));
    input.type = 'text';
    input.maxLength = max;
    takesWords(input, typed, () => drawWords());
    holder.append(caption, input);
    fields.append(holder);
    return input;
  };
  const names = messages().mainMenu.settings.languageNames;
  const languages = dropdownControl<MapTextLanguage>({
    label: own.language,
    className: 'on-res-select',
    entries: MAP_TEXT_LANGUAGES.map((id) => ({ id, label: names[id] })),
    active: language,
    onPick: (picked) => {
      language = picked;
      draw();
    },
  });
  languages.root.classList.add('on-res-field');
  fields.append(languages.root);
  const title = field(own.name, MAX_TITLE_CHARS, (text) => titled(saver.campaign, language, text));
  const author = field(own.author, MAX_AUTHOR_CHARS, (text) => authored(saver.campaign, text));

  /** A button that takes a picture file and hands its asset to `take`. */
  const upload = (
    label: string,
    take: (asset: CampaignDocument['assets'][number]) => CampaignDocument,
  ): HTMLElement[] => {
    const input = element('input', '');
    input.type = 'file';
    input.accept = PICTURE_ACCEPT;
    input.hidden = true;
    const press = button('on-button');
    write(press, label);
    press.addEventListener('click', () => {
      if (!isDisabled(press)) input.click();
    });
    input.addEventListener('change', () => {
      const [file] = input.files ?? [];
      input.value = '';
      if (file === undefined) return;
      setDisabled(press, true);
      void deps.uploads.convert(file).then((outcome) => {
        if (ended) return;
        setDisabled(press, false);
        if (outcome.kind === 'refused' || outcome.upload.kind !== 'picture') {
          deps.say(own.failure.picture);
          return;
        }
        const { type, bytes, width, height } = outcome.upload;
        const id = assetIdOf(bytes);
        keepFile(id, { type, bytes });
        change(take({ id, type, bytes: bytes.length, width, height }), { id, file: { type, bytes } });
      });
    });
    return [press, input];
  };
  const row = (label: string, ...controls: readonly HTMLElement[]): HTMLElement => {
    const holder = element('div', 'editor-campaigns__row');
    const caption = element('span', 'editor-campaigns__caption');
    write(caption, label);
    holder.append(caption, ...controls);
    fields.append(holder);
    return holder;
  };
  /** The own picture chosen before a game's one took its place, to go back to. */
  let lastOwn: CampaignDocument['assets'][number] | null = null;
  const pictures = dropdownControl<string>({
    label: own.picture,
    className: 'on-res-select',
    entries: [],
    active: OWN_PICTURE,
    onPick: (id) => {
      const { campaign } = saver;
      if (id !== OWN_PICTURE) change({ ...campaign, picture: { kind: 'game', campaign: id } });
      else if (lastOwn !== null) {
        const file = files.get(lastOwn.id)?.file;
        change(withOwnPicture(campaign, lastOwn), file && { id: lastOwn.id, file });
      }
    },
  });
  pictures.root.classList.add('on-res-field');
  row(own.picture, pictures.root, ...upload(own.upload, (asset) => withOwnPicture(saver.campaign, asset)));
  const logoShown = element('img', 'editor-campaigns__logo');
  logoShown.alt = '';
  const logoRemove = button('on-button');
  write(logoRemove, own.logoRemove);
  const logoUpload = upload(own.upload, (asset) => withLogo(saver.campaign, language, asset));
  logoRemove.addEventListener('click', () => {
    change(withLogo(saver.campaign, language, null));
    logoUpload[0]?.focus();
  });
  row(own.logo, logoShown, ...logoUpload, logoRemove);

  const heading = element('h3', 'editor-campaigns__heading');
  write(heading, own.missionsTitle);
  const list = element('ol', 'editor-campaigns__missions');
  const add = button('on-button', GLYPH.plus);
  const addLabel = element('span', '');
  write(addLabel, own.add);
  add.append(addLabel);
  add.addEventListener('click', () => {
    if (isDisabled(add)) return;
    const held = new Set(saver.campaign.missions.map((mission) => mission.map));
    pickCampaignMap({
      words,
      scale: deps.scale(),
      maps: [...maps.values()].filter(({ id }) => !held.has(id)),
      add: (mapId) => change(withMission(saver.campaign, mapId)),
      closed: keyboardBackToOpener(add),
    });
  });
  fields.append(heading, list, add);

  /** The rows by map id, kept as the campaign changes, so a press or the keyboard on one stays. */
  const rows = new Map<string, { readonly item: HTMLElement; draw(mission: Mission, index: number): void }>();
  const missionRow = (mapId: string) => {
    const item = element('li', 'editor-campaigns__mission');
    item.dataset.mapId = mapId;
    const number = element('b', '');
    const input = quietTextField(element('input', 'editor-textfield'));
    input.type = 'text';
    input.maxLength = MAX_TITLE_CHARS;
    input.placeholder = mapName(mapId);
    takesWords(
      input,
      (text) => missionTitled(saver.campaign, mapId, language, text),
      () => drawMissions(),
    );
    const step = (glyph: string, label: string, by: -1 | 1): HTMLButtonElement => {
      const press = iconButton(glyph, label);
      press.dataset.step = String(by);
      press.addEventListener('click', () => {
        if (isDisabled(press)) return;
        change(reordered(saver.campaign, mapId, by));
        press.focus();
      });
      return press;
    };
    const up = step(EARLIER, own.up, -1);
    const down = step(LATER, own.down, 1);
    const drop = iconButton(GLYPH.bin, own.drop, REMOVING);
    drop.addEventListener('click', () => {
      change(withoutMission(saver.campaign, mapId));
      add.focus();
    });
    item.append(number, input, up, down, drop);
    if (!maps.has(mapId)) item.append(noteLine(own.missing));
    return {
      item,
      draw(mission: Mission, index: number): void {
        write(number, String(index + 1));
        input.setAttribute('aria-label', formatMessage(own.missionName, { number: index + 1 }));
        setValue(input, mission.title?.[language] ?? '');
        setDisabled(up, index === 0);
        setDisabled(down, index === saver.campaign.missions.length - 1);
      },
    };
  };
  function drawMissions(): void {
    const { missions } = saver.campaign;
    const items = missions.map((mission, index) => {
      const row = rows.get(mission.map) ?? missionRow(mission.map);
      rows.set(mission.map, row);
      row.draw(mission, index);
      return row.item;
    });
    setChildren(list, items);
    map.missions(missions, missionName);
    setDisabled(add, missions.length >= MAX_CAMPAIGN_MISSIONS);
  }

  /** Shows picture `id` through `show` once it is read, its URL kept while the form lives. */
  const showAsset = (id: AssetId, show: (url: string) => void): void => {
    const kept = files.get(id);
    if (kept !== undefined) {
      show(kept.url);
      return;
    }
    void deps.store.picture(saver.campaign.header.campaign, id).then(
      (file) => {
        if (ended || file === null) return;
        show(keepFile(id, file));
      },
      () => undefined,
    );
  };
  const drawPicture = (campaign: CampaignDocument): void => {
    const { picture } = campaign;
    if (picture.kind === 'own') lastOwn = campaign.assets.find(({ id }) => id === picture.asset) ?? lastOwn;
    pictures.setEntries([
      ...shipped.campaigns.map(({ id, title: text }) => ({
        id,
        label: text[language] ?? text.eng ?? Object.values(text)[0] ?? id,
      })),
      ...(lastOwn === null ? [] : [{ id: OWN_PICTURE, label: own.pictureOwn }]),
    ]);
    pictures.setActive(picture.kind === 'own' ? OWN_PICTURE : picture.campaign);
    const frame = shipped.frame === undefined ? null : contentUrl(shipped.frame);
    if (picture.kind === 'own') {
      showAsset(picture.asset, (url) => map.picture(url, frame));
      return;
    }
    // The game shows the first campaign's picture for one it lacks.
    const shown = shipped.campaigns.find(({ id }) => id === picture.campaign) ?? shipped.campaigns[0];
    map.picture(
      campaignPictureUrl(shown?.background ?? ''),
      shown?.frame === undefined ? null : contentUrl(shown.frame),
    );
  };

  function drawWords(): void {
    const { campaign } = saver;
    setValue(title, campaign.title[language] ?? '');
    title.placeholder = campaign.title[campaign.language] ?? '';
    setValue(author, campaign.author?.name ?? '');
  }
  function draw(): void {
    const { campaign } = saver;
    languages.setActive(language);
    drawWords();
    drawPicture(campaign);
    const logo = campaign.logo?.[language];
    setHidden(logoShown, logo === undefined);
    setHidden(logoRemove, logo === undefined);
    if (logo !== undefined)
      showAsset(logo, (url) => {
        logoShown.src = url;
      });
    drawMissions();
  }
  draw();

  return {
    element: root,
    dispose() {
      ended = true;
      for (const { url } of files.values()) URL.revokeObjectURL(url);
      files.clear();
    },
  };
}
