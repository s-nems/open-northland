/**
 * What the server found when it ran a match again from its recording, one row for each match it tried or an
 * operator asked for. Notes name players by seat, so they say nothing of a deleted account.
 */
export const MATCH_RERUNS = `
CREATE TABLE match_reruns (
  match_id TEXT PRIMARY KEY REFERENCES matches (id),
  -- An operator's request nobody has taken up yet.
  asked_at INTEGER,
  -- Set while it runs, so that a server that dies with it does not start it over and over.
  began_at INTEGER,
  -- The last run that came to an end, and what came of it.
  ran_at INTEGER,
  result TEXT,
  note TEXT NOT NULL DEFAULT '',
  -- When to try again what failed for a reason outside the match; null does not.
  retry_at INTEGER,
  CHECK ((ran_at IS NULL) = (result IS NULL))
) STRICT, WITHOUT ROWID;

-- The words of players whose accounts were deleted up to this moment are out of the recording.
ALTER TABLE matches ADD COLUMN recording_forgot_to INTEGER NOT NULL DEFAULT 0;
`;
