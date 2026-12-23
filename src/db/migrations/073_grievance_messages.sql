-- =============================================================================
-- Migration 073: Grievance reply thread messages (additive only)
-- Stores append-only conversation replies between the customer and grievance
-- officers on a grievance_tickets row without overwriting ticket.description.
-- =============================================================================

CREATE TABLE IF NOT EXISTS grievance_messages (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES grievance_tickets(id) ON DELETE RESTRICT,
    sender_auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    sender_role VARCHAR(32) NOT NULL,
    sender_kind VARCHAR(16) NOT NULL CHECK (sender_kind IN ('CUSTOMER', 'STAFF')),
    message_text TEXT NOT NULL CHECK (char_length(trim(message_text)) >= 1),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_grievance_messages_ticket ON grievance_messages(ticket_id, created_at ASC, id ASC);
