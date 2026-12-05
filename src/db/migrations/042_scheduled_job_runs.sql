-- =============================================================================
-- Migration 042: Scheduled job runs (Phase 64)
-- One claimed run per job and business date, safe across replicas and hosts
-- (works through connection poolers: no session-level advisory locks). Every
-- attempt is recorded for operational and regulatory audit.
-- =============================================================================

CREATE TABLE IF NOT EXISTS scheduled_job_runs (
    id BIGSERIAL PRIMARY KEY,
    job_name VARCHAR(64) NOT NULL,
    business_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED')),
    attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt >= 1),
    host VARCHAR(128),
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP WITH TIME ZONE,
    result_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    CONSTRAINT uq_scheduled_job_runs_job_date UNIQUE (job_name, business_date)
);

CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_status ON scheduled_job_runs (job_name, status, business_date DESC);
