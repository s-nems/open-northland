import {
  decodeOriginalGoal,
  decodeOriginalResult,
  type LoweredMapScript,
  type LoweredRule,
  MapMission,
  MapScript,
  type MapScriptLine,
  type MissionGoal,
  type MissionResult,
} from '@open-northland/data';

/** A rule a test writes: its header, and each line lowered already or as an original script writes it. */
type WrittenRule = Readonly<Record<string, unknown>> & {
  readonly goals?: readonly (MapScriptLine | MissionGoal)[];
  readonly results?: readonly (MapScriptLine | MissionResult)[];
};
/** The rows a test writes of a script, and its rules. */
type Written = Readonly<Record<string, unknown>> & { readonly missions?: readonly WrittenRule[] };

const written = (line: object): line is MapScriptLine => 'values' in line;

/**
 * A script as the world build reads it, of what a test writes: every list it leaves out is empty, and
 * a rule's line written as an original script line is read as the original reads it.
 */
export function loweredScript({ missions = [], ...rows }: Written = {}): LoweredMapScript {
  const rules = missions.map(
    ({ goals = [], results = [], ...header }): LoweredRule => ({
      ...MapMission.parse(header),
      goals: goals.map((line) => (written(line) ? decodeOriginalGoal(line) : line)),
      results: results.map((line) => (written(line) ? decodeOriginalResult(line) : line)),
    }),
  );
  return { ...MapScript.parse(rows), missions: rules };
}
