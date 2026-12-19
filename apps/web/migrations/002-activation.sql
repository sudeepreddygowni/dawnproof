BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS identities (owner TEXT PRIMARY KEY, login TEXT NOT NULL, signed_in BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
  occurred BIGINT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS delivery_receipts (
  workspace TEXT NOT NULL, command TEXT NOT NULL, fingerprint TEXT NOT NULL,
  PRIMARY KEY(workspace,command), FOREIGN KEY(workspace,command) REFERENCES reports(workspace,command));
CREATE INDEX IF NOT EXISTS audit_workspace_time ON audit_events(workspace,occurred,id);
CREATE INDEX IF NOT EXISTS commands_history ON commands(workspace,created DESC,id);
CREATE INDEX IF NOT EXISTS commands_runner ON commands(workspace,runner);
CREATE INDEX IF NOT EXISTS runners_expiry ON runners(workspace,expires);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner);
INSERT INTO schema_migrations(version) VALUES (1),(2) ON CONFLICT(version) DO NOTHING;
COMMIT;
