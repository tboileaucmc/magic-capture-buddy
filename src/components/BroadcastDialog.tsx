import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Mail, Plus, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { sendPlanningPdf } from "@/lib/send-planning.functions";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";


/** Liste de diffusion (mémorisée sur ce poste) + bouton d'envoi du planning PDF. */
export function BroadcastDialog({ open: controlledOpen, onOpenChange, canManage = false }: { open?: boolean; onOpenChange?: (open: boolean) => void; canManage?: boolean } = {}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  const [emails, setEmails] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    supabase.from("planning_state").select("broadcast_list").eq("id", "main").maybeSingle()
      .then(({ data }) => setEmails(data?.broadcast_list ?? []));
  }, [open]);
  /** Liste partagée en ligne : sert aussi à l'envoi automatique du jeudi. */
  const persist = async (list: string[]) => {
    setEmails(list);
    const { error } = await supabase.from("planning_state").update({ broadcast_list: list }).eq("id", "main");
    if (error) toast.error(`Liste non enregistrée : ${error.message}`);
  };

  const add = () => {
    const e = input.trim().toLowerCase();
    if (!/^[^\s@<>,;"]+@cinemeccanica\.fr$/.test(e)) { toast.error("Seules les adresses @cinemeccanica.fr peuvent recevoir le planning"); return; }
    if (emails.includes(e)) { toast.error("Adresse déjà dans la liste"); return; }
    persist([...emails, e]); setInput("");
  };

  return (
    <>
      {controlledOpen === undefined && <Button variant="secondary" onClick={() => setOpen(true)}><Mail /> Envoyer le planning</Button>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Envoyer le planning</DialogTitle>
            <DialogDescription>Le planning des 2 semaines à venir part en PDF depuis planning.cinemeccanica@gmail.com. Cette liste reçoit aussi l'envoi automatique chaque jeudi à 14h.</DialogDescription>
          </DialogHeader>
          {canManage ? <div className="flex gap-2">
            <Input placeholder="prenom.nom@cinemeccanica.fr" value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
            <Button onClick={add} variant="outline"><Plus /> Ajouter</Button>
          </div> : <p className="text-sm text-muted-foreground">Seuls les super administrateurs peuvent modifier cette liste.</p>}
          <ul className="max-h-60 space-y-1 overflow-auto">
            {emails.length === 0 && <li className="text-sm text-muted-foreground">Aucune adresse pour l'instant.</li>}
            {emails.map((e) => (
              <li key={e} className="flex items-center justify-between rounded border px-2 py-1 text-sm">
                {e}
                {canManage && <button type="button" aria-label={`Retirer ${e}`} className="text-muted-foreground hover:text-destructive"
                  onClick={() => persist(emails.filter((x) => x !== e))}><X className="size-4" /></button>}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button disabled={sending || emails.length === 0} onClick={async () => {
              setSending(true);
              try {
                const r = await sendPlanningPdf();
                toast.success(`Planning envoyé à ${r.count} destinataire${r.count > 1 ? "s" : ""}`);
                setOpen(false);
              } catch (e) {
                toast.error(`Envoi impossible : ${e instanceof Error ? e.message : e}`);
              } finally { setSending(false); }
            }}>
              <Send /> {sending ? "Envoi…" : `Envoyer à ${emails.length} destinataire${emails.length > 1 ? "s" : ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
