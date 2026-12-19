-- Dedicated Dawnproof database only. Run as migration owner after creating the login role.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO dawnproof_app;
GRANT SELECT ON schema_migrations TO dawnproof_app;
GRANT SELECT, INSERT, DELETE ON sessions TO dawnproof_app;
GRANT SELECT, INSERT, UPDATE ON identities, workspaces, runners, commands, incidents TO dawnproof_app;
GRANT SELECT, INSERT ON reports, delivery_receipts TO dawnproof_app;
GRANT SELECT, INSERT, UPDATE ON repository_access TO dawnproof_app;
GRANT INSERT ON incident_history TO dawnproof_app;
-- No candidate_reviews grants: a web session is not an independent verifier or publication authority.
GRANT INSERT ON audit_events TO dawnproof_app;
COMMIT;
