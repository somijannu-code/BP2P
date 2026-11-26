-- =============================================================================
-- Migration 037: Phase 21 Admin, Operations & Compliance Portal Foundation
-- Adds granular operational RBAC roles, append-only operational notes,
-- compliance task register, system configuration registry, and audit indexes.
-- Forward-only migration; preserves Migrations 001-036 immutable checksums.
-- =============================================================================

-- 1. Expand auth_users role check constraint cleanly for Phase 21 institutional staff matrix
ALTER TABLE auth_users DROP CONSTRAINT IF EXISTS auth_users_role_check;
ALTER TABLE auth_users ADD CONSTRAINT auth_users_role_check CHECK (
    role IN (
        'BORROWER',
        'LENDER',
        'OPERATIONS',
        'OPERATIONS_MAKER',
        'OPERATIONS_CHECKER',
        'KYC_OFFICER',
        'UNDERWRITER',
        'FINANCE_OPERATOR',
        'COLLECTIONS',
        'ADMIN',
        'COMPLIANCE',
        'GRO',
        'AUDITOR'
    )
);

-- 2. Audit log search performance indexes (table remains protected by trg_audit_events_immutability)
CREATE INDEX IF NOT EXISTS idx_audit_events_entity
    ON audit_events(target_entity_type, target_entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at
    ON audit_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_audit_events_created
    ON auth_audit_events(created_at DESC);

-- 3. Immutable internal operational notes (append-only via trigger)
CREATE TABLE IF NOT EXISTS admin_operational_notes (
    id BIGSERIAL PRIMARY KEY,
    entity_type VARCHAR(40) NOT NULL CHECK (
        entity_type IN (
            'BORROWER',
            'LENDER',
            'KYC_CASE',
            'LOAN_REQUEST',
            'AGREEMENT',
            'GRIEVANCE',
            'COMPLIANCE_TASK'
        )
    ),
    entity_id VARCHAR(100) NOT NULL,
    author_auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    author_role VARCHAR(32) NOT NULL,
    visibility VARCHAR(32) NOT NULL DEFAULT 'INTERNAL_STAFF' CHECK (visibility IN ('INTERNAL_STAFF', 'COMPLIANCE_RESTRICTED')),
    note_text TEXT NOT NULL CHECK (char_length(trim(note_text)) > 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_admin_notes_entity
    ON admin_operational_notes(entity_type, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_admin_operational_notes_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_OPERATIONAL_NOTE: UPDATE and DELETE are prohibited on admin_operational_notes.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_notes_immutability ON admin_operational_notes;
CREATE TRIGGER trg_admin_notes_immutability
BEFORE UPDATE OR DELETE ON admin_operational_notes
FOR EACH ROW
EXECUTE FUNCTION prevent_admin_operational_notes_mutation();

-- 4. Compliance Task Register (distinguishing alerts from formally approved tasks)
CREATE TABLE IF NOT EXISTS compliance_task_register (
    id BIGSERIAL PRIMARY KEY,
    task_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL,
    regulatory_reference VARCHAR(128),
    owner_auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    assigned_role VARCHAR(32) NOT NULL DEFAULT 'COMPLIANCE',
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN' CHECK (
        status IN ('OPEN', 'IN_PROGRESS', 'PENDING_APPROVAL', 'COMPLETED', 'BLOCKED')
    ),
    due_date DATE NOT NULL,
    evidence_uri TEXT,
    evidence_summary TEXT,
    is_system_alert BOOLEAN NOT NULL DEFAULT FALSE,
    formal_approval_status VARCHAR(40) NOT NULL DEFAULT 'PENDING_COMPLIANCE_APPROVAL' CHECK (
        formal_approval_status IN (
            'PENDING_COMPLIANCE_APPROVAL',
            'FORMALLY_APPROVED',
            'NOT_APPLICABLE_SYSTEM_ALERT',
            'PRODUCTION_BLOCKED'
        )
    ),
    approved_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    approved_at TIMESTAMP WITH TIME ZONE,
    created_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_compliance_tasks_status
    ON compliance_task_register(status, due_date ASC);

-- 5. Non-secret Sandbox System Configuration Registry
CREATE TABLE IF NOT EXISTS platform_system_config (
    config_key VARCHAR(100) PRIMARY KEY,
    config_value JSONB NOT NULL,
    category VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    is_editable BOOLEAN NOT NULL DEFAULT FALSE,
    requires_dual_control BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO platform_system_config (config_key, config_value, category, description, is_editable, requires_dual_control)
VALUES
  (
    'rbi_p2p_exposure_caps',
    '{"lenderUncertifiedCapPaise": "100000000", "lenderCertifiedCapPaise": "500000000", "singleBorrowerCapPaise": "5000000", "borrowerAggregateCapPaise": "100000000", "maxTenureMonths": 36, "approvalStatus": "PENDING_FORMAL_LEGAL_AND_RBI_COR_APPROVAL"}'::jsonb,
    'REGULATORY_BOUNDARY',
    'Canonical RBI Master Direction NBFC-P2P Directions 2025 limits (Paras 26, 27, 28, 29). Read-only until formal Compliance sign-off and CoR issuance.',
    FALSE,
    TRUE
  ),
  (
    'operating_model',
    '{"mode": "MODEL_A_MANUAL_MARKETPLACE", "autoInvestPermitted": false, "capitalPoolingPermitted": false, "balanceSheetGuarantee": false}'::jsonb,
    'GOVERNANCE',
    'Strict Model A operating boundary prohibiting auto-matching, capital pooling, or assured returns.',
    FALSE,
    TRUE
  ),
  (
    'sandbox_maintenance_banner',
    '{"enabled": true, "message": "PRE-REGISTRATION SANDBOX ENVIRONMENT — NO LIVE ESCROW OR KYC MONEY MOVEMENT"}'::jsonb,
    'OPERATIONS',
    'Controls display of sandbox disclosure banner text in staff consoles.',
    TRUE,
    TRUE
  )
ON CONFLICT (config_key) DO NOTHING;

INSERT INTO compliance_task_register (
    title, category, regulatory_reference, assigned_role, status, due_date,
    evidence_summary, is_system_alert, formal_approval_status
)
VALUES
  (
    'RBI NBFC-P2P Certificate of Registration (CoR) Production Blocker',
    'REGULATORY_LICENSING',
    'RBI NBFC-P2P Master Directions 2025',
    'COMPLIANCE',
    'BLOCKED',
    CURRENT_DATE + INTERVAL '90 days',
    'Pre-registration sandbox active. Formal RBI CoR required prior to onboarding live public participants.',
    FALSE,
    'PRODUCTION_BLOCKED'
  ),
  (
    'Sponsor Escrow Bank Trustee Integration & T+1 Settlement Gate',
    'ESCROW_SETTLEMENT',
    'RBI NBFC-P2P Directions Para 35-38',
    'FINANCE_OPERATOR',
    'BLOCKED',
    CURRENT_DATE + INTERVAL '60 days',
    'Live bank nodal/escrow APIs NOT_INTEGRATED. Only simulated servicing entries execute in sandbox.',
    FALSE,
    'PRODUCTION_BLOCKED'
  ),
  (
    'Formal Board Appointment of Principal Grievance Redressal Officer (GRO)',
    'GRIEVANCE_GOVERNANCE',
    'RBI NBFC-P2P Directions Para 51 & 53',
    'GRO',
    'OPEN',
    CURRENT_DATE + INTERVAL '30 days',
    'grievance_governance_config remains PENDING_BOARD_APPOINTMENT prior to live customer launch.',
    TRUE,
    'NOT_APPLICABLE_SYSTEM_ALERT'
  )
ON CONFLICT DO NOTHING;
