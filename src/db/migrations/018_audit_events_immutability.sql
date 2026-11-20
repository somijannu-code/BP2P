-- Migration 018: Database-Level Immutability for Audit Events
-- Enforces tamper-proof audit trails by preventing UPDATE and DELETE on audit_events.

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited on audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_immutability ON audit_events;

CREATE TRIGGER trg_audit_events_immutability
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_events_mutation();
