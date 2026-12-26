-- Patients who need reminding who their visitors are.
ALTER TABLE patients
ADD COLUMN memory_impairment BOOLEAN NOT NULL DEFAULT FALSE;

-- A rejected handover stays with the outgoing nurse, who then takes it back.
ALTER TABLE handovers
DROP CONSTRAINT handovers_status_check,
ADD CONSTRAINT handovers_status_check
    CHECK (status IN ('draft', 'confirmed', 'acknowledged', 'rejected')),
ADD COLUMN rejected_by UUID REFERENCES users(id),
ADD COLUMN rejected_at TIMESTAMPTZ,
ADD COLUMN taken_back_at TIMESTAMPTZ,
ADD CONSTRAINT handovers_rejection
    CHECK (
        (status = 'rejected') = (rejected_at IS NOT NULL)
        AND (status = 'rejected') = (rejected_by IS NOT NULL)
        AND (taken_back_at IS NULL OR status = 'rejected')
        AND rejected_by <> outgoing_nurse_id
    );

-- Photos and voice messages of visitors, served only to signed-in staff.
CREATE TABLE media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id),
    uploaded_by UUID NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('photo', 'voice')),
    content_type TEXT NOT NULL,
    bytes BYTEA NOT NULL CHECK (OCTET_LENGTH(bytes) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_media_patient ON media(patient_id, created_at);

ALTER TABLE visitors
ADD COLUMN prompt_language TEXT,
ADD COLUMN voice_ms INTEGER NOT NULL DEFAULT 0
    CHECK (voice_ms BETWEEN 0 AND 120000);

CREATE INDEX idx_audit_time ON audit_logs(created_at DESC, id DESC);
