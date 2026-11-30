CREATE OR REPLACE FUNCTION public.is_support_editor(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT _user_id IS NOT NULL AND _user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role::text = 'support_editor')
$function$;
REVOKE EXECUTE ON FUNCTION public.is_support_editor(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_support_editor(uuid) TO authenticated;