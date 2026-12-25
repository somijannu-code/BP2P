-- Phase 98 (additive): application review tasks can be given to a named person with a date to finish by.
-- assigned_to (migration 004) is free text and was never filled in; it is left as it is.
ALTER TABLE manual_review_tasks ADD COLUMN IF NOT EXISTS assigned_user_id BIGINT NULL REFERENCES auth_users(id) ON DELETE RESTRICT;
ALTER TABLE manual_review_tasks ADD COLUMN IF NOT EXISTS due_on DATE NULL;
CREATE INDEX IF NOT EXISTS idx_manual_review_open_due ON manual_review_tasks (due_on) WHERE resolved_at IS NULL;

-- The KYC risk level without the sanctions factor. Staff who may not see possible matches are shown this one: with the full
-- level, a rise to "medium" would tell them that a match exists.
ALTER TABLE customer_onboarding_applications ADD COLUMN IF NOT EXISTS kyc_risk_level_for_staff VARCHAR(10) NULL CHECK (kyc_risk_level_for_staff IN ('LOW', 'MEDIUM', 'HIGH'));
