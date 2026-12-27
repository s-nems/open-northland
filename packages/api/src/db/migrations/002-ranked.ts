/**
 * Ranked play: seasons, their matches and the table made of them, what players and re-runs say about a match,
 * and the operator's log. Times are epoch milliseconds. Players are named by account id alone, so a deleted
 * account keeps nothing here that says who it was. `standings` and the ratings, places and weight of a match
 * hold what the settled matches of a season add up to and are written anew from them.
 */
export const RANKED = `
CREATE TABLE seasons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  -- A season lasts until the next one starts.
  starts_at INTEGER NOT NULL UNIQUE,
  -- Whether the server has told of the start, so that one while it was down is told of once.
  announced INTEGER NOT NULL DEFAULT 0 CHECK (announced IN (0, 1))
) STRICT;

CREATE TABLE matches (
  -- Chosen by the relay that played it.
  id TEXT PRIMARY KEY,
  -- The season the match started in.
  season_id INTEGER NOT NULL REFERENCES seasons (id),
  -- One of RANKED_MATCH_STATES.
  state TEXT NOT NULL,
  relay TEXT NOT NULL,
  map TEXT NOT NULL,
  speed REAL NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  -- In review these are what the relay saw, which counts for nothing yet.
  winner_id TEXT REFERENCES accounts (id),
  ending TEXT,
  tick INTEGER,
  weight REAL,
  recording_sha256 TEXT,
  recording_bytes INTEGER,
  -- The words of players whose accounts were deleted up to this moment are out of the recording.
  recording_forgot_to INTEGER NOT NULL DEFAULT 0,
  CHECK ((state = 'running') = (ended_at IS NULL)),
  CHECK (state <> 'settled' OR winner_id IS NOT NULL)
) STRICT;
-- The public lists, of all matches and of a season.
CREATE INDEX matches_by_start ON matches (started_at DESC, id);
CREATE INDEX matches_by_season ON matches (season_id, started_at DESC, id);
-- The few that run or wait for a check, looked for every half a minute.
CREATE INDEX matches_by_state ON matches (state, season_id);

CREATE TABLE match_players (
  match_id TEXT NOT NULL REFERENCES matches (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  seat INTEGER NOT NULL,
  nation INTEGER NOT NULL,
  -- Null unless the match is settled; place_before also before a player's first match.
  rating_before REAL,
  rating_after REAL,
  -- What of the change is the bonus for one of the season's first games.
  bonus INTEGER,
  place_before INTEGER,
  place_after INTEGER,
  PRIMARY KEY (match_id, account_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX match_players_by_account ON match_players (account_id);

-- What players tell the operator about somebody they met in a match, one word from each player for each
-- match. Deleting the account that wrote one takes its text along.
CREATE TABLE match_reports (
  match_id TEXT NOT NULL REFERENCES matches (id),
  reporter_id TEXT NOT NULL REFERENCES accounts (id),
  -- One of the match's players.
  reported_id TEXT NOT NULL REFERENCES accounts (id),
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  reported_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, reporter_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX match_reports_by_time ON match_reports (reported_at);

-- A step that makes the table of accounts anew has to make this anew too: it goes with the old one.
CREATE TRIGGER match_reports_of_deleted AFTER UPDATE OF deleted_at ON accounts
WHEN NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE match_reports SET note = '' WHERE reporter_id = NEW.id;
END;

-- What the server found when it ran a match again from its recording, one row for each match it tried or an
-- operator asked for. Notes name players by seat, so they say nothing of a deleted account.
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
  banned_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE operator_log (
  id INTEGER PRIMARY KEY,
  logged_at INTEGER NOT NULL,
  operator TEXT NOT NULL,
  action TEXT NOT NULL,
  -- The account, match or season it was about, by id.
  subject TEXT NOT NULL,
  detail TEXT NOT NULL,
  reason TEXT NOT NULL
) STRICT;
`;
