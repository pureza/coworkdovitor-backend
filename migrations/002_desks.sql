-- Seed the 20 reference desks. Idempotent so the migration is safe to re-run.
INSERT INTO desks (number)
SELECT generate_series(1, 20)
ON CONFLICT (number) DO NOTHING;
