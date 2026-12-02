import type { TextId } from '../ids.js';
import type { ScriptDocument } from '../script/document.js';

/** A text a module names, and the path of its field under `modules`. */
export interface ModuleText {
  readonly path: readonly (string | number)[];
  readonly id: TextId;
}

/** Every text the modules name: their notices' lines. */
export function moduleTexts(modules: ScriptDocument['modules']): ModuleText[] {
  const { siege, gearSchedule } = modules;
  const notice = (
    path: readonly (string | number)[],
    value: { readonly title: TextId; readonly description?: TextId | undefined } | undefined,
  ): ModuleText[] =>
    value === undefined
      ? []
      : [
          { path: [...path, 'title'], id: value.title },
          ...(value.description === undefined
            ? []
            : [{ path: [...path, 'description'], id: value.description }]),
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
  ];
}
