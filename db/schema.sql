-- Production schema for a hosted PostgreSQL database (Supabase, Cloud SQL, Neon, ...).
-- Stores de-identified screening results for the admin dashboard only.
-- No names, no national IDs, no free-text identifiers, no raw spirometry values.

CREATE TABLE IF NOT EXISTS screenings (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at               timestamptz NOT NULL DEFAULT now(),
  age                      smallint    NOT NULL CHECK (age BETWEEN 18 AND 90),
  gender                   smallint    NOT NULL CHECK (gender IN (1, 2)),   -- 1 male, 2 female
  smoking_status           text        NOT NULL CHECK (smoking_status IN ('Yes', 'No')),
  fev1_z                   real        NOT NULL,
  fvc_z                    real        NOT NULL,
  fev1fvc_z                real        NOT NULL,
  fef2575_z                real        NOT NULL,
  probability_obstruction  real        NOT NULL CHECK (probability_obstruction BETWEEN 0 AND 1),
  prediction               text        NOT NULL CHECK (prediction IN ('Yes', 'No')),
  risk_category            text        NOT NULL CHECK (risk_category IN ('Low', 'Moderate', 'High')),
  model_version            text        NOT NULL DEFAULT 'stack_v1.0'
);

CREATE INDEX IF NOT EXISTS screenings_created_at_idx ON screenings (created_at DESC);

-- Row Level Security: the browser must never talk to this table directly.
-- Only the backend (server-side service role / connection string) may read or write.
ALTER TABLE screenings ENABLE ROW LEVEL SECURITY;
-- Intentionally NO policies: with RLS on and no policy, anon/public clients get nothing.
