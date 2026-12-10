-- Read real session timestamps; temporary role changes are rolled back.
BEGIN;
DO $$
DECLARE
  old_session auth.sessions%ROWTYPE;
  recent_session auth.sessions%ROWTYPE;
  account_role text;
  status jsonb;
  expected_ms numeric;
  visible_rows bigint;
BEGIN
  SELECT * INTO old_session FROM auth.sessions
  WHERE created_at < statement_timestamp() - interval '8 hours'
  ORDER BY created_at LIMIT 1;
  SELECT * INTO recent_session FROM auth.sessions
  WHERE created_at > statement_timestamp() - interval '1 hour'
    AND (not_after IS NULL OR not_after > statement_timestamp())
  ORDER BY created_at DESC LIMIT 1;
  IF old_session.id IS NULL OR recent_session.id IS NULL THEN
    RAISE EXCEPTION 'Tests require an old and recent real session';
  END IF;
  FOREACH account_role IN ARRAY ARRAY['viewer', 'support_editor', 'admin', 'editor'] LOOP
    DELETE FROM public.user_roles WHERE user_id IN (old_session.user_id, recent_session.user_id);
    IF account_role <> 'viewer' THEN
      INSERT INTO public.user_roles(user_id, role)
      SELECT DISTINCT user_id, account_role::public.app_role
      FROM (VALUES(old_session.user_id), (recent_session.user_id)) AS accounts(user_id);
    END IF;
    PERFORM set_config('request.jwt.claim.sub', old_session.user_id::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', old_session.user_id, 'session_id', old_session.id)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    status := public.planning_session_status();
    IF account_role <> 'editor' THEN
      IF (status->>'allowed')::boolean OR (status->>'remaining')::numeric <> 0 THEN
        RAISE EXCEPTION 'Expired % session was accepted', account_role;
      END IF;
      SELECT count(*) INTO visible_rows FROM public.planning_state;
      IF visible_rows <> 0 OR public.read_planning_snapshot() IS NOT NULL OR public.read_planning_version() IS NOT NULL THEN
        RAISE EXCEPTION 'Expired % session can read planning', account_role;
      END IF;
      SELECT count(*) INTO visible_rows FROM public.mission_attachment_files;
      IF visible_rows <> 0 THEN RAISE EXCEPTION 'Expired session can read files'; END IF;
    ELSIF old_session.not_after IS NULL AND NOT (status->>'allowed')::boolean THEN
      RAISE EXCEPTION 'Editor behavior changed';
    END IF;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub', recent_session.user_id::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', recent_session.user_id, 'session_id', recent_session.id)::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    status := public.planning_session_status();
    IF NOT (status->>'allowed')::boolean THEN RAISE EXCEPTION 'Recent % session rejected', account_role; END IF;
    IF account_role <> 'editor' THEN
      expected_ms := floor(extract(epoch FROM (
        least(recent_session.created_at + CASE WHEN account_role = 'viewer' THEN interval '1 hour' ELSE interval '8 hours' END,
          coalesce(recent_session.not_after, 'infinity'::timestamptz)) - statement_timestamp())) * 1000);
      IF (status->>'remaining')::numeric <> expected_ms THEN RAISE EXCEPTION 'Wrong duration for %', account_role; END IF;
    END IF;
    SELECT count(*) INTO visible_rows FROM public.planning_state WHERE id = 'main';
    IF visible_rows <> 1 OR public.read_planning_snapshot() IS NULL THEN RAISE EXCEPTION 'Active session cannot read planning'; END IF;
    -- A forged session identifier, even for the correct user, cannot grant access.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', recent_session.user_id, 'session_id', 'invalid')::text, true);
    IF public.planning_session_active() THEN RAISE EXCEPTION 'Forged session accepted'; END IF;
    EXECUTE 'RESET ROLE';
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}'::text, true);
  IF public.planning_session_active() THEN RAISE EXCEPTION 'Missing session accepted'; END IF;
END $$;
ROLLBACK;