CREATE TABLE public.mission_attachment_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.mission_attachment_files TO authenticated;
GRANT ALL ON public.mission_attachment_files TO service_role;
ALTER TABLE public.mission_attachment_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Team reads attachment files" ON public.mission_attachment_files FOR SELECT TO authenticated USING (true);
CREATE POLICY "Editors add attachment files" ON public.mission_attachment_files FOR INSERT TO authenticated
  WITH CHECK (public.can_edit(auth.uid()) OR public.is_support_editor(auth.uid()));