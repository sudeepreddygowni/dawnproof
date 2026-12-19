BEGIN;

CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires BIGINT NOT NULL, payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runners (id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
  pairing TEXT UNIQUE, credential TEXT UNIQUE, expires BIGINT NOT NULL, seen BIGINT, details TEXT NOT NULL,
  UNIQUE(workspace,id));
CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, runner TEXT NOT NULL,
  request TEXT NOT NULL, fingerprint TEXT NOT NULL, created BIGINT NOT NULL, lease TEXT, until_ms BIGINT,
  payload TEXT NOT NULL, UNIQUE(workspace,request), UNIQUE(workspace,id),
  FOREIGN KEY(workspace,runner) REFERENCES runners(workspace,id));
CREATE TABLE IF NOT EXISTS reports (workspace TEXT NOT NULL, command TEXT NOT NULL, body TEXT NOT NULL,
  PRIMARY KEY(workspace,command), FOREIGN KEY(workspace,command) REFERENCES commands(workspace,id));
CREATE TABLE IF NOT EXISTS incidents (workspace TEXT NOT NULL REFERENCES workspaces(id), id TEXT NOT NULL,
  body TEXT NOT NULL, PRIMARY KEY(workspace,id));
COMMIT;
