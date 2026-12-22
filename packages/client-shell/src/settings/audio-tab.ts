import {
  BUS_PREVIEWS,
  MUSIC_SOURCES,
  type SoundBus,
  UNIT_RESPONSE_MODES,
  VOLUME_CHANNELS,
  VOLUME_MAX,
  type VolumeChannel,
} from '@open-northland/audio';
import { SOUND_QUALITIES } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { settingRow, settingsHeading, sliderControl } from './controls.js';
import type { SettingsPageStore } from './page.js';
import { choiceSegments, markSlider, switchRow } from './rows.js';

const VOLUME_MIN = 0;
const VOLUME_STEP = 1;

/** The button that plays a bus's clip. A bus without one keeps an invisible button, so every slider ends
 *  at the same place. */
function previewButton(
  channel: VolumeChannel,
  label: string,
  preview: (bus: SoundBus) => void,
): HTMLButtonElement {
  const text = messages().mainMenu.settings;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'main-menu__ghost main-menu__settings-test';
  button.textContent = text.volumeTest;
  if (channel === 'master' || BUS_PREVIEWS[channel] === undefined) {
    button.classList.add('is-placeholder');
    button.tabIndex = -1;
    button.setAttribute('aria-hidden', 'true');
    return button;
  }
  button.setAttribute('aria-label', `${text.volumeTest}: ${label}`);
  button.dataset.settingsFocus = `${channel}-test`;
  button.addEventListener('click', () => preview(channel));
  return button;
}

export function audioSettingsRows(store: SettingsPageStore): HTMLElement[] {
  const text = messages().mainMenu.settings;
  const settings = store.current();
  const volumeRow = (channel: VolumeChannel): HTMLDivElement => {
    const label = text.volumes[channel];
    const control = sliderControl(label, {
      min: VOLUME_MIN,
      max: VOLUME_MAX,
      step: VOLUME_STEP,
      value: settings.volumes[channel],
      format: (position) => `${position}%`,
      onCommit: (position) => {
        // Patch from the live settings, so a second slider moved in one render keeps the first.
        void store.update({ volumes: { ...store.current().volumes, [channel]: position } });
      },
      live: true,
    });
    markSlider(control, `${channel}-volume`);
    const tip = channel === 'master' || channel === 'music' ? undefined : text.volumeTips[channel];
    if (store.previewBus !== undefined) control.append(previewButton(channel, label, store.previewBus));
    return settingRow(label, control, tip === undefined ? undefined : { tip });
  };
  const musicRow = (): HTMLDivElement =>
    settingRow(
      text.musicSource,
      choiceSegments(
        store,
        'musicSource',
        MUSIC_SOURCES.map((source) => ({ id: source, label: text.musicSources[source] })),
        'music-source',
      ),
      { tip: text.musicSourceTip },
    );
  return [
    switchRow(store, 'soundEnabled', { label: text.soundEnabled, focus: 'sound-enabled' }),
    switchRow(store, 'soundInBackground', {
      label: text.soundInBackground,
      focus: 'sound-in-background',
      tip: text.soundInBackgroundTip,
    }),
    switchRow(store, 'monoSound', { label: text.monoSound, focus: 'mono-sound', tip: text.monoSoundTip }),
    switchRow(store, 'jinglesEnabled', {
      label: text.jinglesEnabled,
      focus: 'jingles',
      tip: text.jinglesEnabledTip,
    }),
    settingRow(
      text.unitResponses,
      choiceSegments(
        store,
        'unitResponses',
        UNIT_RESPONSE_MODES.map((mode) => ({ id: mode, label: text.unitResponseModes[mode] })),
        'unit-responses',
      ),
      { tip: text.unitResponsesTip },
    ),
    ...(store.inGame === true ? [musicRow()] : []),
    settingRow(
      text.soundQuality,
      choiceSegments(
        store,
        'soundQuality',
        SOUND_QUALITIES.map((id) => ({ id, label: text.soundQualities[id] })),
        'sound-quality',
      ),
      {
        // The engine fetches its banks once, so a game already running keeps the ones it started with.
        tip:
          store.bootOwnedChangesDeferred === true
            ? `${text.soundQualityTip} ${text.nextGameTip}`
            : text.soundQualityTip,
      },
    ),
    settingsHeading(text.volumeHeading),
    ...VOLUME_CHANNELS.map(volumeRow),
  ];
}
