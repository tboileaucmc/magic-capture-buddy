CREATE FUNCTION public.planning_session_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
  session_created timestamptz;
  session_end timestamptz;
  deadline timestamptz;
  account_role text;
  duration interval;
BEGIN
  IF caller IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'remaining', 0, 'role', 'viewer');
  END IF;
  SELECT s.created_at, s.not_after INTO session_created, session_end
  FROM auth.sessions s
  WHERE s.user_id = caller AND s.id::text = auth.jwt()->>'session_id';
  IF session_created IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'remaining', 0, 'role', 'viewer');
  END IF;
  SELECT CASE
    WHEN bool_or(r.role::text = 'admin') THEN 'admin'
    WHEN bool_or(r.role::text = 'editor') THEN 'editor'
    WHEN bool_or(r.role::text = 'support_editor') THEN 'support_editor'
    ELSE 'viewer' END INTO account_role
  FROM public.user_roles r WHERE r.user_id = caller;
  duration := CASE account_role WHEN 'viewer' THEN interval '1 hour'
    WHEN 'admin' THEN interval '8 hours' WHEN 'support_editor' THEN interval '8 hours' ELSE NULL END;
  deadline := CASE WHEN duration IS NULL THEN session_end
    WHEN session_end IS NULL THEN session_created + duration
    ELSE least(session_created + duration, session_end) END;
  RETURN jsonb_build_object(
    'role', account_role,
    'allowed', session_created <= statement_timestamp() AND (deadline IS NULL OR statement_timestamp() < deadline),
    'remaining', CASE WHEN deadline IS NULL THEN NULL ELSE greatest(0, floor(extract(epoch FROM (deadline - statement_timestamp())) * 1000)) END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.planning_session_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.planning_session_status() TO authenticated, service_role;
CREATE FUNCTION public.planning_session_active()
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT coalesce((public.planning_session_status()->>'allowed')::boolean, false) $$;
REVOKE ALL ON FUNCTION public.planning_session_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.planning_session_active() TO authenticated, service_role;
CREATE POLICY "Valid session required for planning" ON public.planning_state
AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT public.planning_session_active()))
WITH CHECK ((SELECT public.planning_session_active()));
CREATE POLICY "Valid session required for mission files" ON public.mission_attachment_files
AS RESTRICTIVE FOR ALL TO authenticated
USING ((SELECT public.planning_session_active()))
WITH CHECK ((SELECT public.planning_session_active()));