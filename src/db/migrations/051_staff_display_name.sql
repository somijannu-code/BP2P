-- =============================================================================
-- Migration 051: Staff display names (Phase 65P, finding F65-25)
-- Staff screens show who requested / approved an action by name instead of a user number.
-- Only staff accounts may carry a display name (customers' names live in their KYC records, not here).
-- Names are short, trimmed, free of control characters and cannot look like an email address.
-- =============================================================================

ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS display_name VARCHAR(80);

ALTER TABLE auth_users DROP CONSTRAINT IF EXISTS chk_auth_users_display_name;
ALTER TABLE auth_users ADD CONSTRAINT chk_auth_users_display_name CHECK (
    display_name IS NULL OR (
        role NOT IN ('BORROWER', 'LENDER')
        AND char_length(display_name) BETWEEN 2 AND 80
        AND display_name = btrim(display_name)
        AND display_name !~ '[@<>[:cntrl:]]'
    )
);
