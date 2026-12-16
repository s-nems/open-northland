/** The camera's gestures for a modal over the map to hand on, since the canvas beneath it is inert. They
 *  skip the HUD pointer guard: the modal's backdrop, not a HUD control, is under the pointer. */
export interface CameraGestures {
  /** Holds a pan key as the page would and answers true; any other key is left to the modal. */
  key(event: KeyboardEvent): boolean;
  /** A middle-button press starts a drag scroll. */
  press(event: MouseEvent): void;
  wheel(event: WheelEvent): void;
}
