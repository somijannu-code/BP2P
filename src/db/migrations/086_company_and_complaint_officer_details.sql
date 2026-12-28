-- Phase 100 (additive): company details and the complaint officer can be entered by staff, with a second person's approval
-- (staff_change_requests, migration 078). Both start empty: nothing is published until real details are entered and approved.
INSERT INTO platform_system_config (config_key, config_value, category, description, is_editable, requires_dual_control)
VALUES
  ('company_details', '{}'::jsonb, 'OPERATIONS', 'Registered name, CIN, address and support contacts shown on public pages.', TRUE, TRUE),
  ('complaint_officer', '{}'::jsonb, 'OPERATIONS', 'Grievance Redressal Officer shown on public pages and in key fact statements.', TRUE, TRUE)
ON CONFLICT (config_key) DO NOTHING;

ALTER TABLE grievance_governance_config ADD COLUMN IF NOT EXISTS appointed_on DATE NULL;
