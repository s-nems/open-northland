import type { TextId } from './ids.js';
import type { ScriptDocument } from './script.js';

/** A text a module names, and the path of its field under `modules`. */
export interface ModuleText {
  readonly path: readonly (string | number)[];
  readonly id: TextId;
}

/** Every text the modules name: their notices' lines and their heroes' names. */
export function moduleTexts(modules: ScriptDocument['modules']): ModuleText[] {
  const { siege, gearSchedule, heroes } = modules;
  const notice = (
    path: readonly (string | number)[],
    value: { readonly title: TextId; readonly detail?: TextId | undefined } | undefined,
  ): ModuleText[] =>
    value === undefined
      ? []
      : [
          { path: [...path, 'title'], id: value.title },
          ...(value.detail === undefined ? [] : [{ path: [...path, 'detail'], id: value.detail }]),
        ];
  return [
    ...notice(['siege', 'attacks', 'notice'], siege?.attacks.notice),
    ...(siege?.attacks.launches ?? []).flatMap((launch, at) =>
      notice(['siege', 'attacks', 'launches', at, 'notice'], launch.notice),
    ),
    ...notice(['siege', 'landings', 'notice'], siege?.landings?.notice),
    ...(gearSchedule?.steps ?? []).flatMap((step, at) =>
      notice(['gearSchedule', 'steps', at, 'notice'], step.notice),
    ),
    ...(heroes?.placed ?? []).flatMap((hero, at) =>
      hero.name === undefined ? [] : [{ path: ['heroes', 'placed', at, 'name'], id: hero.name }],
    ),
  ];
}
