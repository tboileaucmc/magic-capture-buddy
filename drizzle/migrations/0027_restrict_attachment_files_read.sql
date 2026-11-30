DROP POLICY IF EXISTS "Team reads attachment files" ON public.mission_attachment_files;
CREATE POLICY "Team reads planning attachment files" ON public.mission_attachment_files FOR SELECT TO authenticated
USING (
  public.can_edit(auth.uid()) OR public.is_support_editor(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.planning_state s,
      jsonb_array_elements(s.data->'assignments') a,
      jsonb_array_elements(coalesce(a->'attachments','[]'::jsonb)) f
    WHERE s.id = 'main' AND f->>'fileId' = mission_attachment_files.id::text
  )
);