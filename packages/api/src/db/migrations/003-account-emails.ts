/**
 * The address an account signs in with and gets a new password through, stored only once its owner confirmed
 * it, and the key of a name given up, which stays its former owner's for a while.
 */
export const ACCOUNT_EMAILS = `
CREATE TABLE account_emails (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  -- In lower case; one address leads to one account.
  address TEXT NOT NULL UNIQUE,
  confirmed_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- Null for a name given up before this step.
ALTER TABLE name_history ADD COLUMN name_key TEXT;
CREATE INDEX name_history_by_key ON name_history (name_key, replaced_at);
`;
