ALTER TABLE public.technician_profiles
  ADD COLUMN IF NOT EXISTS cp_days numeric(5,1),
  ADD COLUMN IF NOT EXISTS rtt_days numeric(5,1),
  ADD COLUMN IF NOT EXISTS cp_since date,
  ADD COLUMN IF NOT EXISTS rtt_since date;
COMMENT ON COLUMN public.technician_profiles.cp_days IS 'CP balance entered by an admin; leaves planned from cp_since are deducted in the app. Admin-only like other confidential fields.';
COMMENT ON COLUMN public.technician_profiles.rtt_days IS 'RTT balance entered by an admin; leaves planned from rtt_since are deducted in the app. Admin-only.';