CREATE OR REPLACE FUNCTION public.enforce_broadcast_list_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _previous text[] := CASE WHEN TG_OP = 'UPDATE' THEN OLD.broadcast_list ELSE '{}'::text[] END;
BEGIN
  IF NEW.broadcast_list IS DISTINCT FROM _previous THEN
    IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
      RAISE EXCEPTION 'Seuls les super administrateurs peuvent modifier la liste de diffusion';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(NEW.broadcast_list) AS e WHERE e !~ '^[^[:space:]@<>,;"]+@cinemeccanica\.fr$') THEN
      RAISE EXCEPTION 'Seules les adresses @cinemeccanica.fr peuvent recevoir le planning';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_broadcast_list_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS planning_broadcast_list_admin ON public.planning_state;
CREATE TRIGGER planning_broadcast_list_admin
  BEFORE INSERT OR UPDATE ON public.planning_state
  FOR EACH ROW EXECUTE FUNCTION public.enforce_broadcast_list_admin();