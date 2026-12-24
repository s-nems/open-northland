/**
 * Accounts and how people sign in to them. Times are epoch milliseconds. A deleted account keeps only
 * its id, which its matches still name. An account has at most one password and at most one login per
 * outside provider.
 */
export const ACCOUNTS = `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT,
  -- The name as compared: names that look alike share one key.
  name_key TEXT UNIQUE,
  -- Null until the first rename.
  renamed_at INTEGER,
  role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  password_hash TEXT,
  -- SHA-256 of the one-time recovery code.
  recovery_hash BLOB,
  -- The version of the terms the player accepted.
  terms INTEGER,
  created_at INTEGER,
  deleted_at INTEGER,
  CHECK (
    CASE WHEN deleted_at IS NULL
      THEN name IS NOT NULL AND name_key IS NOT NULL AND terms IS NOT NULL AND created_at IS NOT NULL
      ELSE coalesce(name, name_key, renamed_at, password_hash, recovery_hash, terms, created_at) IS NULL
    END
  )
) STRICT, WITHOUT ROWID;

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
  transport TEXT NOT NULL CHECK (transport IN ('cookie', 'token')),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_by_account ON sessions (account_id, last_seen_at);
CREATE INDEX sessions_by_last_seen ON sessions (last_seen_at);

CREATE TABLE name_history (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  name TEXT NOT NULL,
  -- When the account gave the name up.
  replaced_at INTEGER NOT NULL
) STRICT;
CREATE INDEX name_history_by_account ON name_history (account_id);
`;
