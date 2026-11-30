CREATE TABLE IF NOT EXISTS aktive_accounts (
  owner text PRIMARY KEY,
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
