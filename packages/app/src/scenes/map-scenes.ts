import { setDebugFlag } from '@open-northland/platform/debug-flags';

export interface MapSceneDefinition {
  readonly id: string;
  readonly mapId: string;
}

export const MAP_SCENES: readonly MapSceneDefinition[] = [
  { id: 'mission-map', mapId: 'wielkie_sprzatanie_2_0' },
];

export function mapSceneParams(scene: MapSceneDefinition, source: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(source);
  params.delete('scene');
  params.set('map', scene.mapId);
  setDebugFlag(params, 'missions', true);
  return params;
}
