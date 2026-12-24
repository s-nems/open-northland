/**
 * What players tell the operator about somebody they met in a ranked match, one word from each player for
 * each match. Deleting the account that wrote one takes its text along.
 */
export const MATCH_REPORTS = `
CREATE TABLE match_reports (
  match_id TEXT NOT NULL REFERENCES matches (id),
  -- Who reports.
  account_id TEXT NOT NULL REFERENCES accounts (id),
  -- Who is reported, one of the match's players.
  player_id TEXT NOT NULL REFERENCES accounts (id),
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (match_id, account_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX match_reports_by_time ON match_reports (at);
CREATE INDEX match_reports_by_player ON match_reports (player_id);

CREATE TRIGGER match_reports_of_deleted AFTER UPDATE OF deleted_at ON accounts
WHEN NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE match_reports SET note = '' WHERE account_id = NEW.id;
END;
`;
