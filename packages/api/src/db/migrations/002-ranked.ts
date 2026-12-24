/**
 * Ranked play: seasons, their matches and the table made of them, and the operator's log. Times are epoch
 * milliseconds. Players are named by account id alone, so a deleted account keeps nothing here that says
 * who it was. `standings` and the ratings, places and weight of a match hold what the settled matches of a
 * season add up to and are written anew from them.
 */
export const RANKED = `
CREATE TABLE seasons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- A season lasts until the next one starts.
  starts_at INTEGER NOT NULL UNIQUE
) STRICT;

CREATE TABLE matches (
  -- Chosen by the relay that played it.
  id TEXT PRIMARY KEY,
  -- The season the match started in.
  season_id INTEGER NOT NULL REFERENCES seasons (id),
  state TEXT NOT NULL CHECK (state IN ('running', 'review', 'settled', 'aborted', 'noResult', 'voided')),
  relay TEXT NOT NULL,
  map TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  -- In review these are what the relay saw, which counts for nothing yet.
  winner_id TEXT REFERENCES accounts (id),
  ending TEXT,
  -- Who left an aborted match.
  left_by TEXT REFERENCES accounts (id),
  tick INTEGER,
  weight REAL,
  recording_sha256 TEXT,
  recording_bytes INTEGER,
  chat_hidden INTEGER NOT NULL DEFAULT 0 CHECK (chat_hidden IN (0, 1)),
  CHECK ((state = 'running') = (ended_at IS NULL)),
  CHECK (state <> 'settled' OR winner_id IS NOT NULL)
) STRICT;
CREATE INDEX matches_by_start ON matches (started_at);
CREATE INDEX matches_by_state ON matches (season_id, state);
CREATE INDEX matches_by_leaver ON matches (left_by) WHERE left_by IS NOT NULL;

CREATE TABLE match_players (
  match_id TEXT NOT NULL REFERENCES matches (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  seat INTEGER NOT NULL,
  nation INTEGER NOT NULL,
  -- Null unless the match is settled; place_before also before a player's first match.
  rating_before REAL,
  rating_after REAL,
  place_before INTEGER,
  place_after INTEGER,
  PRIMARY KEY (match_id, account_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX match_players_by_account ON match_players (account_id);

CREATE TABLE standings (
  season_id INTEGER NOT NULL REFERENCES seasons (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  place INTEGER NOT NULL,
  rating REAL NOT NULL,
  deviation REAL NOT NULL,
  won INTEGER NOT NULL,
  lost INTEGER NOT NULL,
  -- When the last match that moved the rating ended.
  rated_at INTEGER NOT NULL,
  PRIMARY KEY (season_id, account_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX standings_by_place ON standings (season_id, place);
CREATE INDEX standings_by_account ON standings (account_id);

CREATE TABLE ranked_regions (
  season_id INTEGER NOT NULL REFERENCES seasons (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  region TEXT NOT NULL,
  PRIMARY KEY (season_id, account_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE ranked_bans (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  since INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE operator_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  operator TEXT NOT NULL,
  action TEXT NOT NULL,
  -- The account, match or season it was about, by id.
  subject TEXT NOT NULL,
  detail TEXT NOT NULL,
  reason TEXT NOT NULL
) STRICT;
CREATE INDEX operator_log_by_subject ON operator_log (subject);
`;
