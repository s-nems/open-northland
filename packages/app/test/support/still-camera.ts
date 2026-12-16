import type { CameraGestures } from '../../src/hud/camera-gestures.js';

/** Camera gestures that take nothing, for a modal or controller whose test moves no map. */
export const STILL_CAMERA: CameraGestures = { key: () => false, press: () => {}, wheel: () => {} };
