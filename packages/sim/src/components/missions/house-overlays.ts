import { defineComponent } from '../../ecs/world.js';

/** The slots a script switched on a house; a missing slot is off. */
export const HouseLandscapeOverlays = defineComponent<{
  slots: Map<number, boolean>;
}>('HouseLandscapeOverlays', 'economy');
