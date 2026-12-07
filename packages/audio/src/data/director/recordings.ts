import type { Camera } from '@open-northland/render/data';
import type { SimEvent } from '@open-northland/sim';
import { computeSpatialAtNode } from '../spatial.js';
import { heardBy } from './events.js';

/** A map recording a rule plays this frame, placed for the viewer. */
export interface RecordingShot {
  /** The asset id of the recording. */
  readonly asset: string;
  readonly gain: number;
  readonly pan: number;
  /** Placed on the map, so it follows the view's zoom like the world's other sounds. */
  readonly positional: boolean;
}

/** The viewer this frame's recordings are placed for: the local seat (none for a spectator, who hears
 *  every seat's, as he sees every seat's highlights) and the view. */
export interface RecordingListener {
  readonly localPlayer?: number;
  readonly camera: Camera;
  readonly canvasW: number;
  readonly canvasH: number;
}

/**
 * The map recordings this frame's `missionSound` events play for the viewer: those for every seat or
 * for his own, the map's recording at its place in `recordings`. One placed off screen is not heard,
 * as a script's bank sound is not; one without a place sounds alike wherever the view stands.
 */
export function recordingShots(
  events: readonly SimEvent[],
  recordings: readonly string[],
  listener: RecordingListener,
): RecordingShot[] {
  const shots: RecordingShot[] = [];
  for (const event of events) {
    if (event.kind !== 'missionSound' || event.sound.kind !== 'recording') continue;
    if (!heardBy(event.seat, listener.localPlayer)) continue;
    const asset = recordings[event.sound.recording];
    if (asset === undefined) continue;
    if (event.at === null) {
      shots.push({ asset, gain: 1, pan: 0, positional: false });
      continue;
    }
    const { camera, canvasW, canvasH } = listener;
    const spatial = computeSpatialAtNode(event.at.hx, event.at.hy, camera, canvasW, canvasH);
    if (spatial !== null) shots.push({ asset, gain: spatial.gain, pan: spatial.pan, positional: true });
  }
  return shots;
}
