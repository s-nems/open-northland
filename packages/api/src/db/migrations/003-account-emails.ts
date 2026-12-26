/**
 * The address an account signs in with and gets a new password through, stored only once its owner confirmed
 * it, those it had before, and the key of a name given up, which stays its former owner's for a while.
 */
export const ACCOUNT_EMAILS = `
CREATE TABLE account_emails (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  -- In lower case; one address leads to one account.
  address TEXT NOT NULL UNIQUE,
  -- As its owner asked for when confirming it.
  language TEXT NOT NULL,
  confirmed_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- An address another took the place of, which leads back to the account for some days.
CREATE TABLE former_emails (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  address TEXT NOT NULL,
  replaced_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, address)
) STRICT, WITHOUT ROWID;
CREATE INDEX former_emails_by_address ON former_emails (address, replaced_at);

-- Null for a name given up before this step.
ALTER TABLE name_history ADD COLUMN name_key TEXT;
CREATE INDEX name_history_by_key ON name_history (name_key, replaced_at);
`;
