/**
 * Accounts and how people sign in to them. Times are epoch milliseconds. A deleted account keeps only
 * its id, which its matches still name. An account has at most one password and at most one login per
 * outside provider. A column of `accounts` added later that says something of the player needs a CHECK of its
 * own, as in `CHECK (bio IS NULL OR deleted_at IS NULL)`, or a deletion may leave it behind.
 */
export const ACCOUNTS = `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT,
  -- The name as compared: names that look alike share one key.
  name_key TEXT UNIQUE,
  -- Null until the first rename.
  renamed_at INTEGER,
  password_hash TEXT,
  -- The version of the terms the player accepted.
  terms INTEGER,
  created_at INTEGER,
  deleted_at INTEGER,
  CHECK (
    CASE WHEN deleted_at IS NULL
      THEN name IS NOT NULL AND name_key IS NOT NULL AND terms IS NOT NULL AND created_at IS NOT NULL
      ELSE coalesce(name, name_key, renamed_at, password_hash, terms, created_at) IS NULL
    END
  )
) STRICT, WITHOUT ROWID;

-- The address an account signs in with and gets a new password through, stored only once its owner
-- confirmed it.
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

CREATE TABLE outside_logins (
  provider TEXT NOT NULL,
  -- The provider's own id of the person, never an e-mail address.
  subject TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject),
  UNIQUE (account_id, provider)
) STRICT, WITHOUT ROWID;

CREATE TABLE sessions (
  -- What the player's list of sessions names; the token itself is never stored.
  id TEXT PRIMARY KEY,
  token_hash BLOB NOT NULL UNIQUE,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  -- 'cookie' or 'token'. No CHECK lists such words, since SQLite could not take one more without a new table.
  transport TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_by_account ON sessions (account_id, last_seen_at);
CREATE INDEX sessions_by_last_seen ON sessions (last_seen_at);

-- A name given up, which stays its former owner's for a while.
CREATE TABLE name_history (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  replaced_at INTEGER NOT NULL
) STRICT;
CREATE INDEX name_history_by_account ON name_history (account_id);
CREATE INDEX name_history_by_key ON name_history (name_key, replaced_at);
`;
