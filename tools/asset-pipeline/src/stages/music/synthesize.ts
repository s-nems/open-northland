/**
 * Offline synthesis of an interpreted event stream through spessasynth_core using the game's own
 * DLS banks. Each band instrument becomes one MIDI channel (a bank's 17th instance opens another
 * processor); notes falling in regions the download validation rejects stay silent.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type DlsInstrumentRejects,
  type DlsKeyRange,
  decodeRejectedRegions,
} from '@open-northland/formats/audio/dls';
import {
  type BasicPreset,
  type BasicSoundBank,
  type MIDIController,
  SoundBankLoader,
  SpessaSynthProcessor,
} from 'spessasynth_core';
import { reportNote } from '../../report.js';
import type { SegmentEvents } from './events.js';

export interface DlsBank {
  readonly file: string;
  readonly bank: BasicSoundBank;
  readonly rejected: readonly DlsInstrumentRejects[];
}

/** Every collection under `dir`, keyed by its lowercased file name (how bands reference it). */
export async function loadDlsBanks(dir: string): Promise<Map<string, DlsBank>> {
  const banks = new Map<string, DlsBank>();
  for (const file of await dlsFileNames(dir)) {
    const bytes = await readFile(join(dir, file));
    // The loader takes ownership of an ArrayBuffer, so it gets its own copy of the read.
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    banks.set(file.toLowerCase(), {
      file,
      bank: SoundBankLoader.fromArrayBuffer(buffer),
      rejected: decodeRejectedRegions(bytes),
    });
  }
  return banks;
}

export async function dlsFileNames(dir: string): Promise<string[]> {
  return (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.dls'))
    .map((entry) => entry.name)
    .sort();
}

/** Maximum processor block; shorter blocks keep events on their authored sample frame. */
const SYNTH_QUANTUM = 128;
const MIDI_CHANNELS_PER_PROCESSOR = 16;
const CC_BANK_MSB = 0;
const CC_VOLUME = 7;
const CC_PAN = 10;
const CC_BANK_LSB = 32;
const CC_REVERB_SEND = 91;
const MIDI_MAX = 127;
const PAN_CENTER = 63;
const PITCH_WHEEL_MAX = 16383;

interface ChannelSlot {
  readonly synth: SpessaSynthProcessor;
  readonly channel: number;
  readonly rejected: readonly DlsKeyRange[];
  /** Semitones added to every key this instrument plays, so region rejection sees the sounding key. */
  readonly transpose: number;
}

/**
 * The collection's preset for a band instrument. Approximation: bands routinely author bank numbers
 * the collection's own `insh` disagrees with, so an exact miss falls back on the program number and
 * then on the only preset present. Across the owned corpus the program fallback resolves every miss
 * and the last rung is never reached; it would substitute an unrelated instrument on a bank holding
 * several.
 */
function matchPreset(dls: DlsBank, bankLo: number, bankHi: number, patch: number): BasicPreset | undefined {
  const presets = dls.bank.presets;
  const exact = presets.find((p) => p.program === patch && p.bankMSB === bankHi && p.bankLSB === bankLo);
  if (exact !== undefined) return exact;
  const byProgram = presets.find((p) => p.program === patch);
  if (byProgram !== undefined) return byProgram;
  const only = presets[0];
  if (only !== undefined) {
    reportNote(`music: ${dls.file} has no preset for program ${patch}; using "${only.name}"`);
  }
  return only;
}

function clampMidi(value: number): number {
  return Math.max(0, Math.min(MIDI_MAX, Math.round(value)));
}

/** Renders the dump into stereo float channels of exactly `frames` frames at `sampleRate`. */
export async function synthesizeEvents(
  segment: SegmentEvents,
  banks: ReadonlyMap<string, DlsBank>,
  sampleRate: number,
  frames: number,
): Promise<Float32Array[]> {
  const processors: SpessaSynthProcessor[] = [];
  const usedChannels = new Map<SpessaSynthProcessor, number>();
  const perBank = new Map<string, SpessaSynthProcessor[]>();
  const slots = new Map<number, ChannelSlot>();

  for (const inst of segment.instances) {
    const key = inst.dls.toLowerCase();
    const dls = banks.get(key);
    if (dls === undefined) throw new Error(`no DLS collection file "${inst.dls}"`);
    let pool = perBank.get(key);
    if (pool === undefined) {
      pool = [];
      perBank.set(key, pool);
    }
    let synth = pool.find((p) => (usedChannels.get(p) ?? 0) < MIDI_CHANNELS_PER_PROCESSOR);
    if (synth === undefined) {
      synth = new SpessaSynthProcessor(sampleRate, {
        effectsEnabled: false,
        eventsEnabled: false,
        maxBufferSize: SYNTH_QUANTUM,
      });
      synth.soundBankManager.addSoundBank(dls.bank, 'main');
      await synth.ready;
      pool.push(synth);
      processors.push(synth);
    }
    const channel = usedChannels.get(synth) ?? 0;
    usedChannels.set(synth, channel + 1);

    const preset = matchPreset(dls, inst.bankLo, inst.bankHi, inst.patch);
    if (preset === undefined) throw new Error(`no presets in ${dls.file}`);
    const midiChannel = synth.midiChannels[channel];
    if (midiChannel === undefined) throw new Error(`no MIDI channel ${channel}`);
    midiChannel.setDrums(preset.isGMGSDrum);
    // Bank select and program keep channel state coherent; pinning the preset then overrides the
    // GS bank heuristics, which can pick another candidate for exotic bank pairs.
    synth.controllerChange(channel, CC_BANK_MSB, preset.bankMSB);
    synth.controllerChange(channel, CC_BANK_LSB, preset.bankLSB);
    synth.programChange(channel, preset.program);
    midiChannel.preset = preset;
    // Recover the authored band bytes: volume arrives squared, pan as (bPan - 63) / 64.
    synth.controllerChange(channel, CC_VOLUME, clampMidi(Math.sqrt(inst.vol) * MIDI_MAX));
    synth.controllerChange(channel, CC_PAN, clampMidi(inst.pan * (PAN_CENTER + 1) + PAN_CENTER));
    synth.controllerChange(channel, CC_REVERB_SEND, 0);
    // Bands routinely author bank numbers the collection's own `insh` disagrees with, so this falls
    // back on the program alone the way preset matching does; an exact-only match would drop the
    // guard for the very instruments it was written for.
    const rejects =
      dls.rejected.find(
        (r) => r.bankLo === inst.bankLo && r.bankHi === inst.bankHi && r.patch === inst.patch,
      ) ?? dls.rejected.find((r) => r.patch === inst.patch);
    slots.set(inst.id, { synth, channel, rejected: rejects?.ranges ?? [], transpose: inst.transpose });
  }

  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const quantumL = new Float32Array(SYNTH_QUANTUM);
  const quantumR = new Float32Array(SYNTH_QUANTUM);
  let next = 0;
  let frame = 0;
  while (frame < frames) {
    while (next < segment.events.length) {
      const ev = segment.events[next];
      if (ev === undefined || Math.round(ev.t) > frame) break;
      next++;
      const slot = slots.get(ev.id);
      if (slot === undefined) continue;
      const { synth, channel, rejected, transpose } = slot;
      switch (ev.e) {
        case 'on':
        case 'off': {
          const note = clampMidi(ev.note + transpose);
          if (rejected.some((r) => note >= r.lo && note <= r.hi)) break;
          if (ev.e === 'on') synth.noteOn(channel, note, clampMidi(ev.vel));
          else synth.noteOff(channel, note);
          break;
        }
        case 'cc':
          // MIDIController enumerates every 0-127 value, which clampMidi proves.
          synth.controllerChange(channel, clampMidi(ev.cc) as MIDIController, clampMidi(ev.val * MIDI_MAX));
          break;
        case 'pb':
          synth.pitchWheel(channel, Math.max(0, Math.min(PITCH_WHEEL_MAX, Math.round(ev.val))));
          break;
      }
    }
    const nextEventFrame = Math.round(segment.events[next]?.t ?? frames);
    const count = Math.min(SYNTH_QUANTUM, frames - frame, Math.max(1, nextEventFrame - frame));
    for (const synth of processors) {
      quantumL.fill(0);
      quantumR.fill(0);
      synth.process(quantumL, quantumR, 0, count);
      for (let i = 0; i < count; i++) {
        left[frame + i] = (left[frame + i] ?? 0) + (quantumL[i] ?? 0);
        right[frame + i] = (right[frame + i] ?? 0) + (quantumR[i] ?? 0);
      }
    }
    frame += count;
  }
  return [left, right];
}
