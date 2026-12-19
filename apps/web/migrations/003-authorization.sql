BEGIN;

CREATE TABLE IF NOT EXISTS repository_access (
  workspace TEXT NOT NULL REFERENCES workspaces(id), repository_id BIGINT NOT NULL CHECK(repository_id > 0),
  installation BIGINT NOT NULL CHECK(installation > 0), repository TEXT NOT NULL, default_branch TEXT NOT NULL,
  synced_at BIGINT NOT NULL, revoked_at BIGINT, PRIMARY KEY(workspace,repository_id));
CREATE INDEX IF NOT EXISTS access_installation ON repository_access(installation,workspace,revoked_at);
CREATE TABLE IF NOT EXISTS incident_history (
  workspace TEXT NOT NULL, incident TEXT NOT NULL, command TEXT NOT NULL, observed BIGINT NOT NULL,
  disposition TEXT NOT NULL, PRIMARY KEY(workspace,incident,command),
  FOREIGN KEY(workspace,incident) REFERENCES incidents(workspace,id),
  FOREIGN KEY(workspace,command) REFERENCES commands(workspace,id));
CREATE INDEX IF NOT EXISTS history_command ON incident_history(workspace,command);
CREATE TABLE IF NOT EXISTS candidate_reviews (
  workspace TEXT NOT NULL, incident TEXT NOT NULL, command TEXT NOT NULL, attempt TEXT NOT NULL,
  scope_digest TEXT NOT NULL, revision TEXT NOT NULL, evidence TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK(verdict IN ('pending','rejected','local_only','verified')),
  approved_by TEXT, approved_until BIGINT, cancelled_at BIGINT,
  CHECK((approved_by IS NULL AND approved_until IS NULL) OR
        (approved_by IS NOT NULL AND approved_until IS NOT NULL AND verdict='verified')),
  PRIMARY KEY(workspace,attempt), FOREIGN KEY(workspace,incident,command)
    REFERENCES incident_history(workspace,incident,command));
INSERT INTO schema_migrations(version) VALUES (3) ON CONFLICT(version) DO NOTHING;
COMMIT;
