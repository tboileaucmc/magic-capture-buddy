import { Fragment, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2, Calendar as CalIcon, Mail, MapPin, Link as LinkIcon, Paperclip, ChevronLeft, ChevronRight, ChevronDown, Shield, Tags, History, Star, CheckCircle2, Sun, Moon, Pencil, Video, Repeat, Copy, FileText, Users, Clock, Home, Hourglass, Maximize2 } from "lucide-react";
import { copyMission, duplicateWeek } from "@/lib/planning-duplicate";
import { missionHours, endHalfAfterTimeChange, startHalfFromTime } from "@/lib/planning-hours";
import { PLANNING_GROUPS, filterPlanningTechnicians, technicianSection, type PlanningGroup, type TechnicianGroup } from "@/lib/planning-regions";
import { deleteMissionDays, missionDates, persistDeletedMissionDays, splitMissionDays } from "@/lib/planning-week-edit";
import { planningValuesEqual } from "@/lib/planning-delta";
import { MissionDaysDialog } from "@/components/MissionDaysDialog";
import { MissionSearch } from "@/components/MissionSearch";
import { openWaze } from "@/lib/waze";
import { toast } from "sonner";
import { BroadcastDialog } from "@/components/BroadcastDialog";
import { UsersDialog } from "@/components/UsersDialog";
import { useRole } from "@/lib/use-role";
import { SupportHistoryDialog } from "@/components/SupportHistoryDialog";
import { PlanningUsageDialog } from "@/components/PlanningUsageDialog";
import { PlanningAnomaliesDialog } from "@/components/PlanningAnomaliesDialog";
import { WeekNumberInput } from "@/components/WeekNumberInput";
import { TechnicianProfileDialog } from "@/components/TechnicianProfileDialog";
import { supportTechnicianIds, isSupportOnly } from "@/lib/planning-support";
import { CinemaAddressSuggestions } from "@/components/CinemaAddressSuggestions";
import { PlanningDateInput } from "@/components/PlanningDateInput";
import { frenchHolidayName, planningDayKind } from "@/lib/planning-day";
import { isLeaveCategory, leaveTitle, leaveTypeFromMission, type LeaveType } from "@/lib/planning-leave";
import { ATTACHMENT_ACCEPT, ATTACHMENT_LIMIT_MESSAGE, MAX_MISSION_ATTACHMENT_BYTES, assertAttachmentTotal, attachmentTotalSize, attachmentMimeType } from "@/lib/planning-attachments";
import { MissionAttachments } from "@/components/MissionAttachments";
import { supabase } from "@/integrations/supabase/client";
import logoAsset from "@/assets/logo-cmc.png.asset.json";

import { usePlanning } from "@/lib/planning-store";
import { acceptedCalendarResult, CalendarForbiddenError, missionNeedsCalendar, saveCalendarMission } from "@/lib/planning-calendar-status";
import type { Assignment, HalfDay } from "@/lib/planning-types";
import { assignmentOccursOn, nextWeeklyDate, meetingOccurrence } from "@/lib/planning-recurrence";
import { storeAttachmentFiles } from "@/lib/attachment-files";
import { googlePayload, mailtoUrl, normalizeTeamsUrl, safeMissionLink } from "@/lib/calendar-export";
import { sendMissionToCalendar, cancelMissionInCalendar } from "@/lib/google-calendar.functions";
import type { Technician as Tech } from "@/lib/planning-types";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const HALVES: HalfDay[] = ["AM", "PM"];
const DAY_NAMES = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function startOfWeek(d: Date): Date {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

function fmtISO(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayClass(d: Date): string | undefined {
  const kind = planningDayKind(d);
  return kind === "weekday" ? undefined : `planning-${kind}`;
}

function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

type ViewMode = "1w" | "2w" | "1m";
const VIEW_DAYS: Record<ViewMode, number> = { "1w": 7, "2w": 14, "1m": 28 };
const VIEW_STEP: Record<ViewMode, number> = { "1w": 7, "2w": 14, "1m": 28 };

export function PlanningView({ light, onToggleTheme }: { light: boolean; onToggleTheme: () => void }) {
  const { data, hydrated, upsertAssignment, deleteAssignment, addTechnician, updateTechnician, removeTechnician, addCategory, removeCategory, updateCategoryColor, addAssignments, replaceAssignmentDays } = usePlanning();
  const { role, canEdit, isSupportEditor, isAdmin } = useRole();
  const supportIds = useMemo(() => supportTechnicianIds(data.technicians), [data.technicians]);
  const canEditTech = (id: string) => canEdit || (isSupportEditor && supportIds.has(id));
  const canEditMission = (a: Assignment) => canEdit || (isSupportEditor && isSupportOnly(a.technicianIds, supportIds));
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [viewMode, setViewMode] = useState<ViewMode>("1w");
  const [groupFilter, setGroupFilter] = useState<PlanningGroup>("all");
  const visibleTechnicians = useMemo(() => filterPlanningTechnicians(data.technicians, groupFilter), [data.technicians, groupFilter]);
  const [editing, setEditing] = useState<{
    technicianId: string;
    dateISO: string;
    half: HalfDay;
    existing?: Assignment;
    isCopy?: boolean;
    dayEdit?: { original: Assignment; dates: string[] };
  } | null>(null);
  const [techDialog, setTechDialog] = useState(false);
  const [recurringEdit, setRecurringEdit] = useState<{ technicianId: string; dateISO: string; half: HalfDay; existing: Assignment } | null>(null);
  const [daysEdit, setDaysEdit] = useState<{ technicianId: string; dateISO: string; half: HalfDay; existing: Assignment } | null>(null);
  const [editingTech, setEditingTech] = useState<Tech | null>(null);
  const [catDialog, setCatDialog] = useState(false);
  const [adminDialog, setAdminDialog] = useState<"broadcast" | "users" | "history" | "usage" | "anomalies" | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [dupTarget, setDupTarget] = useState("");
  const [dupTechs, setDupTechs] = useState<Set<string>>(new Set());
  const dupCandidates = data.technicians.filter((t) => canEditTech(t.id));
  const openDuplicate = () => {
    const next = new Date(weekStart); next.setDate(next.getDate() + 7);
    setDupTarget(fmtISO(next));
    setDupTechs(new Set(dupCandidates.map((t) => t.id)));
    setDupOpen(true);
  };
  const runDuplicate = async () => {
    const [y, m, d] = dupTarget.split("-").map(Number);
    const target = y ? new Date(y, m - 1, d) : null;
    if (!target || isNaN(target.getTime())) { toast.error("Date invalide"); return; }
    if (dupTechs.size === 0) { toast.error("Choisissez au moins un technicien"); return; }
    const targetMonday = startOfWeek(target);
    if (fmtISO(targetMonday) === fmtISO(weekStart)) { toast.error("Choisissez une autre semaine"); return; }
    const copies = duplicateWeek(data.assignments, fmtISO(weekStart), fmtISO(targetMonday), canEditMission, uid, dupTechs);
    if (copies.length === 0) { toast.info("Aucune mission à dupliquer pour ces techniciens"); return; }
    try { await addAssignments(copies); } catch { return; }
    setDupOpen(false);
    setWeekStart(targetMonday);
    toast.success(`${copies.length} mission(s) dupliquée(s) — invitations non envoyées`);
  };
  const cancelMission = useServerFn(cancelMissionInCalendar);
  const sendSplitMission = useServerFn(sendMissionToCalendar);

  const dayCount = VIEW_DAYS[viewMode];

  const days = useMemo(() => {
    const out: Date[] = [];
    const cursor = new Date(weekStart);
    while (out.length < dayCount) {
      out.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    return out;
  }, [weekStart, dayCount]);

  const stepDays = VIEW_STEP[viewMode];

  const findAssignments = (techId: string, dateISO: string, half: HalfDay) =>
    data.assignments.filter((a) => {
      if (!a.technicianIds.includes(techId)) return false;
      return assignmentOccursOn(a, dateISO, half);
    });

  const categoryById = (id: string) => data.categories.find((c) => c.id === id);

  if (!hydrated) {
    return (
      <div className="planning-surface flex h-dvh flex-col items-center justify-center gap-5 bg-background p-6" aria-busy="true">
        <img src={logoAsset.url} alt="Cinemeccanica France" width={1010} height={320} className="h-auto w-[220px] max-w-full object-contain" />
        <p role="status" className="text-sm text-muted-foreground">Chargement du planning…</p>
      </div>
    );
  }

  return (
    <div className="planning-surface h-dvh min-w-0 overflow-hidden bg-background p-2 sm:p-4 md:p-6">
      <div className="flex h-full min-h-0 min-w-0 w-full flex-col">
        <header className="planning-header mb-3 grid min-w-0 shrink-0 gap-3 sm:mb-4">
          <div className="grid min-w-0 items-center gap-2 sm:flex sm:gap-5">
            <img src={logoAsset.url} alt="Cinemeccanica France" width={1010} height={320} className="h-auto w-[160px] max-w-full shrink-0 object-contain sm:w-[220px]" />
            <div className="min-w-0">
            <h1 className="text-xl font-bold sm:text-2xl">Planning Techniciens</h1>
            <p className="text-sm text-muted-foreground">
              Du {days[0]?.toLocaleDateString("fr-FR", { day: "2-digit", month: "long" })}
              {" au "}
              {days[days.length - 1]?.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" })}
            </p>
            </div>
          </div>
          <div className="planning-toolbar grid min-w-0 gap-2 lg:flex lg:items-center lg:gap-1.5 lg:overflow-x-auto lg:pb-1 lg:[&>button]:shrink-0 lg:[&>button]:px-2">
            {isAdmin && <MissionSearch assignments={data.assignments} technicians={data.technicians} categories={data.categories}
              role={role} light={light} onSelect={(mission) => {
                const technicianId = mission.technicianIds[0];
                if (!technicianId) { toast.error("Cette mission n’a pas de technicien assigné"); return; }
                setGroupFilter("all");
                setWeekStart(startOfWeek(new Date(`${mission.dateISO}T12:00:00`)));
                setEditing({ technicianId, dateISO: mission.dateISO, half: mission.half, existing: mission });
              }} />}
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center lg:contents">
            <Select value={groupFilter} onValueChange={(value) => {
              if (value in PLANNING_GROUPS) setGroupFilter(value as PlanningGroup);
            }}>
              <SelectTrigger className="min-w-0 w-full sm:w-[190px] lg:w-[160px] lg:shrink-0" aria-label="Filtrer par région ou support">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={light ? "cmc-theme-light" : "cmc-theme"}>
                {Object.entries(PLANNING_GROUPS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)}>
              <SelectTrigger className="min-w-0 w-full sm:w-[160px] lg:w-[120px] lg:shrink-0" aria-label="Période affichée">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1w">1 semaine</SelectItem>
                <SelectItem value="2w">2 semaines</SelectItem>
                <SelectItem value="1m">1 mois</SelectItem>
              </SelectContent>
            </Select>
            </div>
            <div className="planning-navigation grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-wrap lg:contents">
            <Button variant="outline" size="icon" className="shrink-0" aria-label="Période précédente" onClick={() => {
              const d = new Date(weekStart); d.setDate(d.getDate() - stepDays); setWeekStart(d);
            }}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" className="min-w-0 sm:order-0" onClick={() => setWeekStart(startOfWeek(new Date()))}>
              Aujourd'hui
            </Button>
            <div className="col-span-3 row-start-2 flex min-w-0 items-center gap-2 sm:contents">
            <WeekNumberInput weekStart={weekStart} onSelect={(d) => setWeekStart(startOfWeek(d))} />
            <PlanningDateInput
              value={fmtISO(weekStart)}
              onSelect={(date) => setWeekStart(startOfWeek(date))}
            />
            </div>
            <Button variant="outline" size="icon" className="col-start-3 row-start-1 shrink-0" aria-label="Période suivante" onClick={() => {
              const d = new Date(weekStart); d.setDate(d.getDate() + stepDays); setWeekStart(d);
            }}>
              <ChevronRight />
            </Button>
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-wrap lg:contents">
            {(canEdit || isSupportEditor) && (
              <Button
                variant="secondary"
                title="Copier les missions de la semaine affichée vers une autre semaine"
                className="min-w-0"
                onClick={openDuplicate}
              >
                <Copy /> Dupliquer la semaine
              </Button>
            )}
            <Dialog open={dupOpen} onOpenChange={setDupOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Dupliquer la semaine</DialogTitle>
                  <DialogDescription>
                    Missions de la semaine du {weekStart.toLocaleDateString("fr-FR")}. Les invitations ne sont pas envoyées.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="dup-target">Vers la semaine du</Label>
                    <Input id="dup-target" type="date" value={dupTarget} onChange={(e) => setDupTarget(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Techniciens</Label>
                      <div className="flex gap-1">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setDupTechs(new Set(dupCandidates.map((t) => t.id)))}>Tous</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setDupTechs(new Set())}>Aucun</Button>
                      </div>
                    </div>
                    <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto rounded-md border p-3">
                      {dupCandidates.map((t) => (
                        <label key={t.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={dupTechs.has(t.id)}
                            onCheckedChange={(v) => setDupTechs((s) => { const n = new Set(s); if (v) n.add(t.id); else n.delete(t.id); return n; })}
                          />
                          {t.name}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setDupOpen(false)}>Annuler</Button>
                  <Button onClick={runDuplicate}><Copy /> Dupliquer</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            {(canEdit || isAdmin) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary"><Shield /> Administrateur <ChevronDown /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className={`w-56 ${light ? "cmc-theme-light" : "cmc-theme"}`}>
                  {canEdit && <>
                    <DropdownMenuItem onSelect={() => setTechDialog(true)}><Users /> Techniciens</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCatDialog(true)}><Tags /> Catégories</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAdminDialog("broadcast")}><Mail /> Envoyer le planning</DropdownMenuItem>
                  </>}
                  {isAdmin && <>
                    <DropdownMenuItem onSelect={() => setAdminDialog("users")}><Users /> Utilisateurs</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAdminDialog("history")}><History /> Historique support</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAdminDialog("usage")}><FileText /> Données et missions</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAdminDialog("anomalies")}><FileText /> Changements inhabituels</DropdownMenuItem>
                    <DropdownMenuItem asChild><Link to="/invitations" search={{ page: 0, status: "all" }}><Mail /> Invitations envoyées</Link></DropdownMenuItem>
                  </>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canEdit && <BroadcastDialog canManage={isAdmin} open={adminDialog === "broadcast"} onOpenChange={(open) => setAdminDialog(open ? "broadcast" : null)} />}
            {isAdmin && <UsersDialog open={adminDialog === "users"} onOpenChange={(open) => setAdminDialog(open ? "users" : null)} />}
            {isAdmin && <SupportHistoryDialog open={adminDialog === "history"} onOpenChange={(open) => setAdminDialog(open ? "history" : null)} />}
            {isAdmin && <PlanningUsageDialog light={light} open={adminDialog === "usage"} onOpenChange={(open) => setAdminDialog(open ? "usage" : null)} />}
            {isAdmin && <PlanningAnomaliesDialog light={light} open={adminDialog === "anomalies"} onOpenChange={(open) => setAdminDialog(open ? "anomalies" : null)} />}
            {isSupportEditor && (
              <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">Admin support</span>
            )}
            {role === "viewer" && (
              <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">Lecture seule</span>
            )}
            <Button
              variant="outline"
              size="icon"
              className="planning-landscape-button shrink-0 lg:hidden"
              title="Vue paysage / plein écran"
              aria-label="Vue paysage / plein écran"
              onClick={async (event) => {
                if (document.fullscreenElement) {
                  await document.exitFullscreen().catch(() => undefined);
                  return;
                }
                const surface = event.currentTarget.closest<HTMLElement>(".cmc-theme, .cmc-theme-light");
                try {
                  if (!surface?.requestFullscreen) throw new Error("Fullscreen unavailable");
                  await surface.requestFullscreen();
                  const orientation = screen.orientation as ScreenOrientation & { lock?: (orientation: string) => Promise<void> };
                  if (!orientation.lock) throw new Error("Orientation unavailable");
                  await orientation.lock("landscape");
                } catch {
                  toast.info("Tournez votre téléphone en paysage et activez la rotation automatique si nécessaire.");
                }
              }}
            >
              <Maximize2 />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={onToggleTheme}
              title={light ? "Passer en mode foncé" : "Passer en mode clair"}
              aria-label={light ? "Passer en mode foncé" : "Passer en mode clair"}
            >
              {light ? <Moon /> : <Sun />}
            </Button>
            <Button variant="ghost" onClick={async () => { await supabase.auth.signOut(); window.location.replace("/auth"); }}>
              Déconnexion
            </Button>
            </div>
          </div>
        </header>

        <div className="planning-legend mb-3 flex shrink-0 gap-2 overflow-x-auto pb-1 sm:mb-4 sm:flex-wrap">
          {data.categories.map((c) => (
            <span key={c.id} className="group inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-xs">
              {canEdit ? (
                <label className="relative size-4 cursor-pointer rounded-full ring-offset-1 hover:ring-2 hover:ring-primary" style={{ backgroundColor: c.color }} title="Changer la couleur">
                  <input
                    type="color"
                    value={c.color}
                    onChange={(e) => { void updateCategoryColor(c.id, e.target.value).catch(() => undefined); }}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                    aria-label={`Couleur de ${c.label}`}
                  />
                </label>
              ) : (
                <span className="size-3 rounded-full" style={{ backgroundColor: c.color }} />
              )}
              {c.label}
              {canEdit && <button
                type="button"
                className="ml-1 text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-destructive"
                onClick={() => {
                  if (confirm(`Supprimer la catégorie "${c.label}" ? Les missions associées seront supprimées.`)) void removeCategory(c.id).catch(() => undefined);
                }}
                aria-label="Supprimer la catégorie"
              >
                ✕
              </button>}
            </span>
          ))}
        </div>

        <div className="planning-grid min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain rounded-lg border bg-card" role="region" aria-label="Calendrier des techniciens" tabIndex={0}>
          <table className="w-full border-collapse text-sm" data-view={viewMode}>
            <thead className="sticky top-0 z-20">
              <tr className="bg-muted/50">
                <th className="sticky left-0 z-30 min-w-[160px] border-b border-r bg-muted/50 p-2 text-left">
                  Technicien
                </th>
                {days.map((d, i) => (
                  <th
                    key={i}
                    colSpan={2}
                    className={cn("border-b border-r p-2 text-center", dayClass(d))}
                    title={frenchHolidayName(d)}
                  >
                    <div className="font-semibold">
                      {DAY_NAMES[(d.getDay() + 6) % 7]}{frenchHolidayName(d) && " · Férié"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}
                    </div>
                  </th>
                ))}
              </tr>
              <tr className="bg-muted/30">
                <th className="sticky left-0 z-30 border-b border-r bg-muted/30 p-1" />
                {days.flatMap((d, i) => [
                  <th key={`${i}-am`} className={cn("border-b border-r p-1 text-xs font-normal text-muted-foreground", dayClass(d))}>Matin</th>,
                  <th key={`${i}-pm`} className={cn("border-b border-r p-1 text-xs font-normal text-muted-foreground", dayClass(d))}>Après-midi</th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {visibleTechnicians.length === 0 && (
                <tr>
                  <td colSpan={1 + dayCount * 2} className="p-6 text-center text-muted-foreground">
                    {data.technicians.length === 0 ? 'Aucun technicien. Cliquez sur "Technicien" pour en ajouter.' : "Aucun technicien dans cette équipe."}
                  </td>
                </tr>
              )}
              {visibleTechnicians.map((t) => {
                const section = technicianSection(t.name);
                const normalizedName = t.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
                const isBureauStart = /\bBOILEAU\b/.test(normalizedName) && /\bTHOMAS\b/.test(normalizedName);
                const sectionLabel = isBureauStart ? "BUREAU" : section ? (section === "support" ? "Support" : PLANNING_GROUPS[section].toUpperCase()) : null;
                return (
                <Fragment key={t.id}>
                {sectionLabel && (
                  <tr aria-hidden="true">
                    <td colSpan={1 + dayCount * 2} className="border-b bg-muted p-1.5">
                      <div className="sticky left-1.5 w-fit text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">{sectionLabel}</div>
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="sticky left-0 z-10 border-b border-r bg-card p-2">
                    <div className="planning-technician grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:justify-between">
                      <div className="min-w-0 break-words">
                        <TechnicianProfileDialog technicianId={t.id} name={t.name} light={light} readOnly={!isAdmin} assignments={data.assignments} categories={data.categories} />
                        {canEdit && <div className="hidden text-xs text-muted-foreground sm:block">{t.email}</div>}
                      </div>
                      {canEdit && (
                        <div className="flex shrink-0 flex-col sm:flex-row">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setEditingTech(t)}
                            aria-label={`Modifier ${t.name}`}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (confirm(`Supprimer ${t.name} ?`)) void removeTechnician(t.id).catch(() => undefined);
                            }}
                            aria-label={`Supprimer ${t.name}`}
                          >
                            <Trash2 className="text-destructive" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </td>
                  {days.map((d) => {
                    const dateISO = fmtISO(d);
                    const amList = findAssignments(t.id, dateISO, "AM");
                    const pmList = findAssignments(t.id, dateISO, "PM");
                    const merged = amList.length > 0 && amList.length === pmList.length && amList.every((a, i) => a.id === pmList[i].id);
                    return (merged ? (["AM"] as HalfDay[]) : HALVES).map((h) => {
                      const list = h === "AM" ? amList : pmList;
                      const single = list.length === 1 ? list[0] : null;
                      const singleCat = single ? categoryById(single.categoryId) : null;
                      return (
                        <td
                          key={`${dateISO}-${h}`}
                          colSpan={merged ? 2 : undefined}
                          className={cn(
                            "planning-slot h-[70px] cursor-pointer border-b border-r p-1 align-top transition hover:bg-accent/40",
                            dayCount > 7 ? "min-w-16" : "min-w-[72px]",
                            dayClass(d),
                          )}
                          style={{ backgroundColor: singleCat?.color ? `${singleCat.color}22` : undefined }}
                          onClick={() => canEditTech(t.id) && setEditing({ technicianId: t.id, dateISO, half: h })}
                        >
                          {list.length > 0 ? (
                            <div className="planning-mission-stack flex min-h-[61px] flex-col gap-1">
                              {list.map((a) => {
                                const cat = categoryById(a.categoryId);
                                const isFirst = (a.recurrence === "weekly" || a.dateISO === dateISO) && (merged || a.half === h);
                                return (
                                  <div
                                    key={a.id}
                                    className="planning-mission flex min-h-[56px] min-w-0 flex-col rounded-sm border border-border/40 p-0.5"
                                    style={{ backgroundColor: cat?.color ? `${cat.color}22` : undefined }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!canEditMission(a)) return;
                                      const selected = { technicianId: t.id, dateISO, half: h, existing: a };
                                      if (a.recurrence || a.seriesId) setRecurringEdit(selected);
                                      else if (missionDates(a).length > 1) setDaysEdit(selected);
                                      else setEditing(selected);
                                    }}
                                  >
                                    <div className="mb-0.5 flex items-center gap-1">
                                      {a.recurrence && <Repeat className="size-3 shrink-0 text-primary" aria-label="Chaque semaine" />}
                                      <span
                                        className="inline-block w-fit rounded px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                        style={{ backgroundColor: cat?.color }}
                                      >
                                        {cat?.label}
                                      </span>
                                      {a.calendarPending ? (
                                        <Hourglass className="size-3.5 shrink-0 text-primary" aria-label="Invitation en attente" ><title>L’agenda a refusé l’envoi (403) · à revalider</title></Hourglass>
                                      ) : a.remote ? (
                                        <Home className="size-3.5 shrink-0 text-primary" strokeWidth={2.5} aria-label="Télétravail" />
                                      ) : a.toConfirm ? (
                                        <Star
                                          className="size-3 shrink-0 fill-amber-400 text-amber-500"
                                          aria-label="A confirmer"
                                        />
                                      ) : (
                                        <CheckCircle2
                                          className="size-3.5 shrink-0 text-emerald-600"
                                          strokeWidth={2.5}
                                          aria-label="Confirmé"
                                        />
                                      )}
                                    </div>
                                    <div className={cn("text-xs font-medium", list.length > 1 ? "line-clamp-1" : "line-clamp-2")}>{a.title}</div>
                                    {a.remote && <div className="text-[10px] font-semibold text-primary">Télétravail</div>}
                                    <div className="text-[10px] text-muted-foreground">
                                      {isFirst ? `${a.startTime}–${a.endTime}` : "…"}
                                      {isFirst && a.endDateISO && a.endDateISO !== a.dateISO && " →"}
                                    </div>
                                  </div>
                                );
                              })}
                              {canEditTech(t.id) && (
                                <div className="flex items-center justify-center text-muted-foreground/40">
                                  <Plus className="size-3" />
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="planning-empty-slot flex min-h-[61px] items-center justify-center text-muted-foreground/40">
                              <Plus className="size-4" />
                            </div>
                          )}
                        </td>
                      );
                    });
                  })}
                </tr>
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="mt-3 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Star className="size-3 fill-amber-400 text-amber-500" />
            mission à confirmer
          </span>
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="size-3.5 text-emerald-600" strokeWidth={2.5} />
            RDV confirmé
          </span>
        </p>
      </div>

      <Dialog open={!!recurringEdit} onOpenChange={(open) => !open && setRecurringEdit(null)}>
        <DialogContent className={light ? "cmc-theme-light" : "cmc-theme"}>
          <DialogHeader>
            <DialogTitle>Modifier la réunion récurrente</DialogTitle>
            <DialogDescription>{recurringEdit?.existing.title} · {recurringEdit?.dateISO && new Date(`${recurringEdit.dateISO}T12:00:00`).toLocaleDateString("fr-FR")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Button variant="outline" onClick={() => {
              if (!recurringEdit) return;
              setEditing({ ...recurringEdit, existing: recurringEdit.existing.recurrence ? meetingOccurrence(recurringEdit.existing, recurringEdit.dateISO) : recurringEdit.existing });
              setRecurringEdit(null);
            }}><CalIcon /> Cette réunion uniquement</Button>
            <Button onClick={() => {
              if (!recurringEdit) return;
              const series = recurringEdit.existing.seriesId ? data.assignments.find((a) => a.id === recurringEdit.existing.seriesId) : recurringEdit.existing;
              if (!series || !canEditMission(series)) return;
              setEditing({ ...recurringEdit, existing: series });
              setRecurringEdit(null);
            }}><Repeat /> Toute la série</Button>
          </div>
        </DialogContent>
      </Dialog>

      {daysEdit && <MissionDaysDialog
        light={light} mission={daysEdit.existing} dateISO={daysEdit.dateISO}
        technicianName={data.technicians.find((t) => t.id === daysEdit.technicianId)?.name ?? ""}
        onClose={() => setDaysEdit(null)}
        onEntire={() => { setEditing(daysEdit); setDaysEdit(null); }}
        onDays={(dates) => {
          const date = [...dates].sort()[0];
          if (!date) return;
          const original = daysEdit.existing;
          setEditing({ ...daysEdit, dateISO: date, dayEdit: { original, dates }, existing: {
            ...original, technicianIds: [daysEdit.technicianId], dateISO: date, endDateISO: date,
            half: date === original.dateISO ? original.half : "AM",
            endHalf: date === (original.endDateISO ?? original.dateISO) ? original.endHalf ?? original.half : "PM",
          } });
          setDaysEdit(null);
        }}
      />}

      {editing && (
        <AssignmentDialog
          key={editing.existing?.id ?? "new"}
          light={light}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          allTechnicians={canEdit ? data.technicians : data.technicians.filter((t) => supportIds.has(t.id))}
          initialTechnicianId={editing.technicianId}
          categories={data.categories}
          dateISO={editing.dateISO}
          half={editing.half}
          existing={editing.existing}
          isCopy={editing.isCopy}
          onCopy={(draft) => {
            if (!canEditMission(draft)) return;
            const copy = copyMission(draft, uid);
            const technicianId = copy.technicianIds[0];
            if (!technicianId) return;
            setEditing({ technicianId, dateISO: copy.dateISO, half: copy.half, existing: copy, isCopy: true });
          }}
          dayEditDates={editing.dayEdit?.dates}
          onDeleteDays={editing.dayEdit ? async () => {
            const context = editing.dayEdit;
            if (!context || !canEditMission(context.original)) throw new Error("Suppression non autorisée");
            const current = data.assignments.find((a) => a.id === context.original.id);
            if (!planningValuesEqual(current, context.original)) throw new Error("Cette mission a changé : rouvrez-la");
            const replacements = deleteMissionDays(context.original, editing.technicianId, context.dates, uid);
            await persistDeletedMissionDays(context.original, replacements, {
              update: async (mission) => {
                if (!missionNeedsCalendar(mission, data.categories)) return;
                const result = acceptedCalendarResult(await sendSplitMission({ data: googlePayload(mission, data.technicians.filter((t) => mission.technicianIds.includes(t.id))) }));
                mission.calendarPending = undefined;
                if (result.meetUrl) mission.meetUrl = result.meetUrl;
              },
              cancel: async (mission) => { await cancelMission({ data: { id: mission.id } }); },
              replace: replaceAssignmentDays,
            });
            setEditing(null);
            toast.success("Journées supprimées pour le technicien sélectionné");
          } : undefined}
          onSaveDays={editing.dayEdit ? async (edited) => {
            const context = editing.dayEdit;
            if (!context || !canEditMission(context.original)) throw new Error("Modification non autorisée");
            const current = data.assignments.find((a) => a.id === context.original.id);
            if (!planningValuesEqual(current, context.original)) throw new Error("Cette mission a changé : rouvrez-la");
            const replacements = splitMissionDays(context.original, editing.technicianId, context.dates, edited, uid);
            try {
              for (const mission of replacements) {
                if (!missionNeedsCalendar(mission, data.categories)) {
                  mission.calendarPending = undefined;
                  continue;
                }
                const result = acceptedCalendarResult(await sendSplitMission({ data: googlePayload(mission, data.technicians.filter((t) => mission.technicianIds.includes(t.id))) }));
                mission.calendarPending = undefined;
                if (result.meetUrl) mission.meetUrl = result.meetUrl;
              }
            } catch (error) {
              if (error instanceof CalendarForbiddenError) {
                const pending = { ...context.original, calendarPending: true };
                await upsertAssignment(pending);
                context.original = pending;
              }
              throw error;
            }
            await replaceAssignmentDays(context.original, replacements);
            setEditing(null);
          } : undefined}
          onSave={async (a, close = true) => {
            await upsertAssignment(a);
            if (close) setEditing(null);
          }}
          onDelete={async (target) => {
            await cancelMission({ data: { id: target.id, occurrence: googlePayload(target, []).occurrence } });
            await deleteAssignment(target);
            setEditing(null);
            toast.success("Mission supprimée et annulation envoyée aux techniciens");
          }}
        />
      )}

      <AddTechnicianDialog
        open={techDialog}
        onOpenChange={setTechDialog}
        onAdd={async (name, email, group) => {
          await addTechnician({ id: uid(), name, email }, group);
          setGroupFilter("all");
          setTechDialog(false);
          toast.success("Technicien ajouté");
        }}
      />

      {editingTech && (
        <EditTechnicianDialog
          key={editingTech.id}
          open
          technician={editingTech}
          onOpenChange={(o) => !o && setEditingTech(null)}
          onSave={async (name: string, email: string) => {
            try { await updateTechnician({ ...editingTech, name, email }); } catch { return; }
            setEditingTech(null);
            toast.success("Technicien mis à jour");
          }}
        />
      )}

      <AddCategoryDialog
        open={catDialog}
        onOpenChange={setCatDialog}
        onAdd={async (label, color) => {
          try { await addCategory({ id: uid(), label, color }); } catch { return; }
          setCatDialog(false);
          toast.success("Catégorie ajoutée");
        }}
      />
    </div>
  );
}

function AssignmentDialog({
  light,
  open,
  onOpenChange,
  allTechnicians,
  initialTechnicianId,
  categories,
  dateISO,
  half,
  existing,
  isCopy,
  onCopy,
  onSave,
  onDelete,
  dayEditDates,
  onSaveDays,
  onDeleteDays,
}: {
  light: boolean;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  allTechnicians: ReturnType<typeof usePlanning>["data"]["technicians"];
  initialTechnicianId: string;
  categories: ReturnType<typeof usePlanning>["data"]["categories"];
  dateISO: string;
  half: HalfDay;
  existing?: Assignment;
  isCopy?: boolean;
  onCopy: (draft: Assignment) => void;
  onSave: (a: Assignment, close?: boolean) => Promise<void>;
  onDelete: (target: Assignment) => Promise<void>;
  dayEditDates?: string[];
  onSaveDays?: (a: Assignment) => Promise<void>;
  onDeleteDays?: () => Promise<void>;
}) {
  const defaultStart = half === "AM" ? "08:00" : "13:30";
  const defaultEnd = half === "AM" ? "12:00" : "17:30";

  const [technicianIds, setTechnicianIds] = useState<string[]>(
    existing?.technicianIds ?? [initialTechnicianId],
  );
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? categories[0]?.id ?? "");
  const isNoc = categories.find((c) => c.id === categoryId)?.label.trim().toUpperCase() === "NOC";
  const categoryLabel = categories.find((c) => c.id === categoryId)?.label;
  const isLeave = isLeaveCategory(categoryLabel);
  const titlePrefill = (label?: string) =>
    label === "Affaires" ? "AFF " : label === "Maintenance" ? "Maintenance " : label?.trim().toUpperCase() === "NOC" ? "SUPPORT" : "";
  const initialCategory = categories.find((c) => c.id === (existing?.categoryId ?? categories[0]?.id));
  const initialPrefill = existing?.title ? "" : titlePrefill(initialCategory?.label);
  const [title, setTitle] = useState(existing?.title ?? initialPrefill);
  const [lastPrefill, setLastPrefill] = useState(initialPrefill);
  const [leaveType, setLeaveType] = useState<LeaveType | "">(existing ? leaveTypeFromMission(existing) : "");
  const [addressSuggestionsActive, setAddressSuggestionsActive] = useState(false);
  const [address, setAddress] = useState(existing?.address ?? "");
  const [startTime, setStartTime] = useState(existing?.startTime ?? defaultStart);
  const [endTime, setEndTime] = useState(existing?.endTime ?? defaultEnd);
  const [endDateISO, setEndDateISO] = useState(existing?.endDateISO ?? existing?.dateISO ?? dateISO);
  const [endHalf, setEndHalf] = useState<HalfDay>(existing?.endHalf ?? existing?.half ?? half);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [link, setLink] = useState(existing?.link ?? "");
  const [teamsUrl, setTeamsUrl] = useState(existing?.teamsUrl ?? "");
  const [teamsMeeting, setTeamsMeeting] = useState(Boolean(existing?.teamsMeeting || existing?.teamsUrl));
  const googleMeet = existing?.googleMeet ?? false;
  const [weekly, setWeekly] = useState(existing?.recurrence === "weekly");
  const [repeatDay, setRepeatDay] = useState(String(new Date(`${existing?.dateISO ?? dateISO}T00:00:00Z`).getUTCDay()));
  const [toConfirm, setToConfirm] = useState(existing?.toConfirm ?? false);
  const [remote, setRemote] = useState(existing?.remote ?? false);
  const [fullDay, setFullDay] = useState(!!existing && existing.half === "AM" && existing.endHalf === "PM" && (existing.endDateISO ?? existing.dateISO) === existing.dateISO);
  const [fullWeek, setFullWeek] = useState(() => {
    if (!existing || existing.half !== "AM" || existing.endHalf !== "PM" || !existing.endDateISO) return false;
    const d = new Date(`${existing.dateISO}T00:00:00Z`);
    return d.getUTCDay() === 1 && existing.endDateISO === shiftISO(existing.dateISO, 4);
  });
  const [attachments, setAttachments] = useState(existing?.attachments ?? []);
  const [readingFiles, setReadingFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [calendarPending, setCalendarPending] = useState(existing?.calendarPending ?? false);
  const [missionId] = useState(existing?.id ?? uid());
  const sendCalendar = useServerFn(sendMissionToCalendar);

  const persist = async (input: Assignment, message: string) => {
    let a = input;
    try {
      setSaving(true);
      const stored = await storeAttachmentFiles(a.attachments);
      a = { ...a, attachments: stored };
      if (stored) setAttachments(stored);
    } catch (error) {
      setSaving(false);
      toast.error(`Modification non enregistrée ; aucun envoi effectué : ${error instanceof Error ? error.message : error}`);
      return;
    }
    if (onSaveDays) {
      setSaving(true);
      try {
        await onSaveDays(a);
        toast.success(missionNeedsCalendar(a, categories) ? "Journées modifiées et invitations mises à jour" : "Journées Trajet enregistrées sans envoi d’agenda");
      } catch (error) {
        toast.error(`Planning conservé ; certaines invitations ont pu être mises à jour. Réessayez : ${error instanceof Error ? error.message : error}`);
      } finally { setSaving(false); }
      return;
    }
    setSaving(true);
    const outcome = { saved: false, sent: false };
    try {
      await saveCalendarMission(a, onSave, () => sendCalendar({ data: googlePayload(a, selectedTechs) }), () => onOpenChange(false), outcome, categories);
      toast.success(outcome.sent ? message : "Trajet enregistré dans le planning, sans envoi d’agenda");
    } catch (error) {
      if (error instanceof CalendarForbiddenError) setCalendarPending(true);
      const detail = error instanceof Error ? error.message : String(error);
      toast.error(outcome.sent
        ? `Invitation envoyée, mais modification non enregistrée : ${detail}`
        : outcome.saved ? `Planning enregistré, mais envoi agenda impossible : ${detail}`
        : `Modification non enregistrée ; aucun envoi effectué : ${detail}`);
    } finally { setSaving(false); }
  };

  const [anchorISO, setAnchorISO] = useState(existing?.dateISO ?? dateISO);
  const isFullWeek = fullWeek && !weekly;
  const weekMondayISO = shiftISO(anchorISO, -((new Date(`${anchorISO}T00:00:00Z`).getUTCDay() + 6) % 7));
  const startISO = weekly ? nextWeeklyDate(anchorISO, Number(repeatDay)) : isFullWeek ? weekMondayISO : anchorISO;
  const isFullDay = (fullDay || isFullWeek) && !weekly;
  const { startTime: missionStartTime, endTime: missionEndTime, onCallFullDay } = missionHours({
    categoryId, categoryLabel: categories.find((c) => c.id === categoryId)?.label,
    fullDay, fullWeek, weekly, startTime, endTime,
  });
  const startHalfVal: HalfDay = weekly || existing?.seriesId ? (startTime < "12:00" ? "AM" : "PM") : isFullDay ? "AM" : startHalfFromTime(startTime, existing?.half ?? half);
  const missionEndISO = weekly ? startISO : isFullWeek ? shiftISO(weekMondayISO, 4) : isFullDay ? startISO : endDateISO;
  const missionEndHalf: HalfDay = weekly || existing?.seriesId ? (endTime <= "12:00" ? "AM" : "PM") : isFullDay ? "PM" : endHalfAfterTimeChange(endTime, endHalf);
  const validateWeekly = () => {
    if ((weekly || existing?.seriesId) && (!startTime || !endTime || endTime <= startTime || missionEndISO !== startISO)) {
      toast.error("La fin de la réunion doit être après son début, le même jour");
      return false;
    }
    return true;
  };
  const selectedTechs = allTechnicians.filter((t) => technicianIds.includes(t.id));
  const toggleTech = (id: string) =>
    setTechnicianIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const handleFiles = async (files: FileList | null) => {
    if (!files || readingFiles) return;
    setReadingFiles(true);
    try {
    const accepted = Array.from(files).flatMap((file) => {
      const type = attachmentMimeType(file);
      if (!type) {
        toast.error(`${file.name} : format non accepté ou taille supérieure à 35 Mo`);
        return [];
      }
      return [{ file, type }];
    });
    if (attachmentTotalSize(attachments) + accepted.reduce((total, entry) => total + entry.file.size, 0) > MAX_MISSION_ATTACHMENT_BYTES) {
      throw new Error(ATTACHMENT_LIMIT_MESSAGE);
    }
    const arr = await Promise.all(
      accepted
        .map(
          ({ file: f, type }) =>
            new Promise<{ name: string; type: string; dataUrl: string }>((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve({ name: f.name, type, dataUrl: r.result as string });
              r.onerror = () => reject(new Error(`Lecture impossible : ${f.name}`));
              r.onabort = () => reject(new Error(`Lecture interrompue : ${f.name}`));
              r.readAsDataURL(f);
            }),
        ),
    );
    assertAttachmentTotal([...attachments, ...arr]);
    setAttachments((prev) => [...prev, ...arr]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Lecture des pièces jointes impossible");
    } finally {
      setReadingFiles(false);
    }
  };

  const save = () => {
    if (readingFiles) return;
    try { assertAttachmentTotal(attachments); } catch (error) {
      toast.error(error instanceof Error ? error.message : ATTACHMENT_LIMIT_MESSAGE);
      return;
    }
    if (!validateWeekly()) return;
    if (teamsUrl.trim() && !normalizeTeamsUrl(teamsUrl)) {
      toast.error("Saisissez un lien de réunion Microsoft Teams valide (https://…)");
      return;
    }
    if (link.trim() && !safeMissionLink(link)) {
      toast.error("Lien utile invalide : utilisez une adresse commençant par https://");
      return;
    }
    const missionTitle = isLeave ? (leaveType ? leaveTitle(leaveType) : "") : title.trim();
    if (!missionTitle) {
      toast.error(isLeave ? "Cochez CP, RTT ou Congés exceptionnels pour enregistrer le congé" : "Le titre est obligatoire");
      return;
    }
    if (technicianIds.length === 0) {
      toast.error("Sélectionnez au moins un technicien");
      return;
    }
    const a: Assignment = {
      id: missionId,
      calendarPending: calendarPending || undefined,
      seriesId: existing?.seriesId,
      originalDateISO: existing?.originalDateISO,
      originalStartTime: existing?.originalStartTime,
      excludedDates: weekly ? existing?.excludedDates : undefined,
      technicianIds,
      dateISO: startISO,
      half: startHalfVal,
      endDateISO: missionEndISO !== startISO || missionEndHalf !== startHalfVal ? missionEndISO : undefined,
      endHalf: missionEndISO !== startISO || missionEndHalf !== startHalfVal ? missionEndHalf : undefined,
      recurrence: weekly ? "weekly" : undefined,
      categoryId,
      title: missionTitle,
      address: address.trim(),
      startTime: missionStartTime,
      endTime: missionEndTime,
      notes: notes.trim() || undefined,
      link: link.trim() || undefined,
      teamsUrl: normalizeTeamsUrl(teamsUrl),
      teamsMeeting: (teamsMeeting && !normalizeTeamsUrl(teamsUrl)) || undefined,
      googleMeet: googleMeet || undefined,
      meetUrl: existing?.meetUrl,
      toConfirm: toConfirm || undefined,
      remote: isNoc && remote ? true : undefined,
      leaveType: isLeave ? leaveType || undefined : undefined,
      confirmed: toConfirm ? undefined : true,
      sequence: existing && !isCopy ? (existing.sequence ?? 0) + 1 : 0,
      attachments,
    };
    void persist(a, "Ordre de mission envoyé dans l'agenda des techniciens");
  };

  const currentAssignment: Assignment = {
    id: existing?.id ?? "preview",
    seriesId: existing?.seriesId,
    originalDateISO: existing?.originalDateISO,
    originalStartTime: existing?.originalStartTime,
    excludedDates: weekly ? existing?.excludedDates : undefined,
    technicianIds,
    dateISO: startISO,
    half: startHalfVal,
    endDateISO: missionEndISO,
    endHalf: missionEndHalf,
    recurrence: weekly ? "weekly" : undefined,
    categoryId,
    title: isLeave ? (leaveType ? leaveTitle(leaveType) : "Congé") : title || "Mission",
    address,
    startTime: missionStartTime,
    endTime: missionEndTime,
    notes,
    link,
    teamsUrl: normalizeTeamsUrl(teamsUrl),
    teamsMeeting: (teamsMeeting && !normalizeTeamsUrl(teamsUrl)) || undefined,
    meetUrl: existing?.meetUrl,
    googleMeet,
    toConfirm,
    remote: isNoc && remote ? true : undefined,
    leaveType: isLeave ? leaveType || undefined : undefined,
    attachments,
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!deleting && !saving && !readingFiles) onOpenChange(o); }}>
      <DialogContent className={cn("mission-sheet flex max-h-[92dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-lg p-0 sm:max-w-3xl", light ? "cmc-theme-light" : "cmc-theme")}>
        <DialogHeader className="shrink-0 border-b px-6 py-5 pr-12 text-left">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase text-primary"><FileText className="size-4" /> Ordre de mission</div>
          <DialogTitle className="leading-snug">
            {isCopy ? "Copie de la mission" : dayEditDates ? "Modifier les journées sélectionnées" : existing?.seriesId ? "Modifier cette réunion uniquement" : existing?.recurrence ? "Modifier la série hebdomadaire" : existing ? "Modifier la mission" : "Nouvelle mission"}
          </DialogTitle>
          <DialogDescription>
            {dayEditDates ? dayEditDates.map((date) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "short" })).join(" · ") : new Date(dateISO).toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "long" })}
            {" • "}{half === "AM" ? "Matin" : "Après-midi"}
          </DialogDescription>
        </DialogHeader>
        {calendarPending && <div role="status" className="flex items-center gap-2 border-b px-6 py-3 text-sm text-primary"><Hourglass className="size-4 shrink-0" />Invitation en attente (403)</div>}
        <MissionAttachments attachments={attachments} disabled={saving || deleting || readingFiles} onRemove={(index) => setAttachments((previous) => previous.filter((_, i) => i !== index))} />
        <Tabs defaultValue="mission" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="grid h-auto shrink-0 grid-cols-2 rounded-none border-b bg-background p-2">
            <TabsTrigger value="mission" className="gap-2 whitespace-normal px-1 py-2 data-[state=active]:text-primary"><Users className="hidden size-4 sm:block" />Mission et période</TabsTrigger>
            <TabsTrigger value="visio" className="gap-2 whitespace-normal px-1 py-2 data-[state=active]:text-primary"><Video className="hidden size-4 sm:block" />Visio et documents</TabsTrigger>
          </TabsList>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-5">
            <TabsContent value="mission" className="mt-0 grid gap-5">
              <label className="flex items-start gap-3 border-b pb-4 text-sm">
                <Checkbox checked={toConfirm} onCheckedChange={(v) => setToConfirm(v === true)} className="mt-0.5" />
                <span className="space-y-1"><strong>À confirmer</strong><span className="block text-xs text-muted-foreground">Invitation sans adresse ni détails jusqu’à confirmation.</span></span>
              </label>
          {isLeave ? (
            <div className="grid gap-2">
              <Label>Congé</Label>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={leaveType === "CP"} onCheckedChange={(v) => setLeaveType(v === true ? "CP" : "")} />
                  CP
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={leaveType === "RTT"} onCheckedChange={(v) => setLeaveType(v === true ? "RTT" : "")} />
                  RTT
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={leaveType === "EXCEPTIONNEL"} onCheckedChange={(v) => setLeaveType(v === true ? "EXCEPTIONNEL" : "")} />
                  Congés exceptionnels
                </label>
              </div>
              <p className="text-xs text-muted-foreground">Cochez CP, RTT ou Congés exceptionnels : c’est ce qui s’affichera dans le planning et dans l’invitation.</p>
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="mission-title">Intitulé / Affaire</Label>
              <Input id="mission-title" value={title} onChange={(e) => { setTitle(e.target.value); setAddressSuggestionsActive(true); }} maxLength={120} placeholder="Ex : Cinéma Pathé Beaugrenelle Paris" />
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor="mission-address" className="flex items-center gap-1"><MapPin className="size-3.5" /> Adresse / Lieu</Label>
            <Input id="mission-address" value={address} onChange={(e) => { setAddress(e.target.value); setAddressSuggestionsActive(false); }} maxLength={250} placeholder="12 rue de la Paix, 75002 Paris" />
            <CinemaAddressSuggestions title={title} active={addressSuggestionsActive} onSelect={(value) => { setAddress(value); setAddressSuggestionsActive(false); }} />
          </div>

          <div className="grid gap-2">
            <Label>Catégorie</Label>

            <Select
              value={categoryId}
              onValueChange={(v) => {
                setCategoryId(v);
                const cat = categories.find((c) => c.id === v);
                const prefill = titlePrefill(cat?.label);
                if (prefill === "SUPPORT" || (prefill && (!title.trim() || title === lastPrefill))) {
                  setTitle(prefill);
                  setLastPrefill(prefill);
                }
              }}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="inline-flex items-center gap-2">
                      <span className="size-3 rounded-full" style={{ backgroundColor: c.color }} />
                      {c.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isNoc && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={remote} onCheckedChange={(v) => setRemote(v === true)} />
                <Home className="size-4 text-primary" /> Télétravail
              </label>
            )}
          </div>

          <div className="grid gap-2">
            <Label>Techniciens assignés</Label>
            <div className="flex flex-wrap gap-2">
              {allTechnicians.length === 0 && (
                <span className="text-xs text-muted-foreground">Aucun technicien disponible.</span>
              )}
              {allTechnicians.filter((t) => !dayEditDates || technicianIds.includes(t.id)).map((t) => {
                const checked = technicianIds.includes(t.id);
                return (
                  <Button
                    type="button"
                    disabled={!!dayEditDates}
                    key={t.id}
                    onClick={() => toggleTech(t.id)}
                    variant={checked ? "default" : "outline"}
                    size="sm"
                    aria-pressed={checked}
                    className="h-auto min-h-8 whitespace-normal text-xs"
                  >
                    {checked ? "✓ " : ""}{t.name}
                  </Button>
                );
              })}
            </div>
          </div>

          {address && (
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <Button variant="outline" size="sm" asChild><a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer"><MapPin /> OpenStreetMap</a></Button>
              <Button variant="outline" size="sm" onClick={() => openWaze(address)}><MapPin /> Waze</Button>
            </div>
          )}
          <div className="grid gap-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs uppercase text-muted-foreground">Période de la mission</Label>
              {!weekly && (
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox checked={fullDay && !fullWeek} onCheckedChange={(v) => { setFullDay(v === true); if (v === true) { setFullWeek(false); setEndTime("18:00"); } }} />
                  Journée entière
                </label>
              )}
              {!weekly && !dayEditDates && (
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox checked={fullWeek} onCheckedChange={(v) => { setFullWeek(v === true); if (v === true) { setFullDay(false); setEndTime("18:00"); } }} />
                  Semaine entière (lun.–ven.)
                </label>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_1fr_auto]">
              <div className="grid gap-1">
                <Label className="text-xs">Du</Label>
                <Input type="date" value={startISO} disabled={weekly || !!dayEditDates} onChange={(e) => { const v = e.target.value; if (!v) return; const delta = Math.round((Date.parse(`${v}T00:00:00Z`) - Date.parse(`${anchorISO}T00:00:00Z`)) / 86400000); setAnchorISO(v); setEndDateISO((d) => { const n = shiftISO(d, delta); return n < v ? v : n; }); }} />
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">&nbsp;</Label>
                <div className="rounded border bg-muted px-2 py-1.5 text-xs">
                  {startHalfVal === "AM" ? "Matin" : "Après-midi"}
                </div>
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">Au</Label>
                <Input
                  type="date"
                  value={missionEndISO}
                  disabled={weekly || isFullDay || !!dayEditDates}
                  min={startISO}
                  onChange={(e) => setEndDateISO(e.target.value || startISO)}
                />
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">&nbsp;</Label>
                <Select value={missionEndHalf} disabled={weekly || isFullDay} onValueChange={(v) => setEndHalf(v as HalfDay)}>
                  <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AM">Matin</SelectItem>
                    <SelectItem value="PM">Après-midi</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="mission-start">Début</Label>
              <Input id="mission-start" type="time" value={missionStartTime} disabled={onCallFullDay} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mission-end">Fin</Label>
              <Input id="mission-end" type="time" value={missionEndTime} disabled={isFullDay} onChange={(e) => { const value = e.target.value; setEndTime(value); setEndHalf((current) => endHalfAfterTimeChange(value, current)); }} />
            </div>
          </div>

          {!existing?.seriesId && !dayEditDates && <div className="grid gap-3 border-t pt-4">
            <div className="mt-2 flex items-center justify-between gap-3">
              <Label htmlFor="mission-weekly" className="flex items-center gap-2"><Repeat className="size-4" /> Répéter chaque semaine</Label>
              <Switch id="mission-weekly" checked={weekly} onCheckedChange={setWeekly} />
            </div>
            {weekly && (
              <div className="grid gap-3 border-l-2 border-primary pl-3">
                <div className="grid gap-2">
                  <Label htmlFor="mission-repeat-day">Jour de la réunion</Label>
                  <Select value={repeatDay} onValueChange={setRepeatDay}>
                    <SelectTrigger id="mission-repeat-day"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"].map((day, index) => <SelectItem key={day} value={String(index)}>{day}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <span className="text-sm text-muted-foreground">Chaque { ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][Number(repeatDay)] } à {startTime.replace(":", "h")} (heure de Paris) · Sans date de fin</span>
              </div>
            )}
          </div>}


            </TabsContent>
            <TabsContent value="visio" className="mt-0 grid gap-5">
          <div className="grid gap-2">
            <div className="mb-2 flex items-center gap-2">
              <Checkbox id="mission-teams-auto" checked={teamsMeeting} disabled={saving || deleting} onCheckedChange={(checked) => setTeamsMeeting(checked === true)} />
              <Label htmlFor="mission-teams-auto" className="flex items-center gap-1"><Video className="size-3.5" /> Teams</Label>
            </div>
            {teamsMeeting && <>
            <Label htmlFor="mission-teams" className="flex items-center gap-1">Lien de la réunion Teams (optionnel)</Label>
            <p className="text-xs text-muted-foreground">Collez ici votre lien Teams ; laissé vide, la réunion sera créée automatiquement.</p>
            <Input id="mission-teams" type="url" value={teamsUrl} onChange={(e) => setTeamsUrl(e.target.value)} maxLength={4000} placeholder="https://teams.microsoft.com/l/meetup-join/…" />
            </>}
            {teamsMeeting && normalizeTeamsUrl(teamsUrl) && (
              <Button variant="outline" className="w-fit" asChild>
                <a href={normalizeTeamsUrl(teamsUrl)} target="_blank" rel="noopener noreferrer"><Video /> Rejoindre la réunion Teams</a>
              </Button>
            )}
            {existing?.meetUrl && safeMissionLink(existing.meetUrl) && (
                <Button variant="outline" className="w-fit" asChild>
                  <a href={safeMissionLink(existing.meetUrl)} target="_blank" rel="noopener noreferrer"><Video /> {normalizeTeamsUrl(existing.meetUrl) ? "Rejoindre la réunion Teams" : "Rejoindre la visioconférence"}</a>
                </Button>
            )}
          </div>
          <div className="grid gap-2 border-t pt-5">
            <Label htmlFor="mission-files" className="flex items-center gap-1"><Paperclip className="size-3.5" /> Pièces jointes (JPEG, PNG, PDF, EML, MSG — 35 Mo cumulés max)</Label>
            <span className="text-xs text-muted-foreground">{(attachmentTotalSize(attachments) / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} / 35 Mo</span>
            <Input id="mission-files" type="file" accept={ATTACHMENT_ACCEPT} multiple disabled={readingFiles || saving || deleting} onChange={(e) => { void handleFiles(e.target.files); e.target.value = ""; }} />
            {readingFiles && <span role="status" className="text-xs text-muted-foreground">Lecture des pièces jointes…</span>}
          </div>

          <div className="grid gap-2">
            <Label className="flex items-center gap-1"><LinkIcon className="size-3.5" /> Lien (optionnel)</Label>
            <Input value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} placeholder="https://…" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="mission-notes">Notes / Consignes</Label>
            <Textarea id="mission-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={6} />
          </div>

            </TabsContent>
          </div>
        </Tabs>

        <DialogFooter className="shrink-0 flex-wrap gap-3 border-t bg-background px-6 py-4 sm:justify-between sm:space-x-0">
          <div className="flex flex-wrap gap-2">
            {existing && !isCopy && (
              <Button variant="destructive" disabled={deleting || saving || readingFiles} onClick={async () => {
                if (!confirm(dayEditDates ? `Supprimer ${dayEditDates.length} journée(s) pour ${allTechnicians.find((t) => t.id === initialTechnicianId)?.name ?? "le technicien sélectionné"} uniquement ? Les autres jours et techniciens sont conservés.` : existing.seriesId ? "Supprimer cette réunion uniquement et annuler son invitation ? Les autres semaines sont conservées." : existing.recurrence ? "Supprimer toute la série hebdomadaire et annuler ses invitations pour tous les techniciens assignés ?" : "Supprimer cette mission et annuler son invitation pour tous les techniciens assignés ?")) return;
                setDeleting(true);
                try {
                  if (dayEditDates) {
                    if (!onDeleteDays) throw new Error("Suppression des journées indisponible");
                    await onDeleteDays();
                  } else await onDelete(existing);
                } catch (error) {
                  toast.error(`Mission conservée : ${error instanceof Error ? error.message : "annulation impossible"}`);
                } finally {
                  setDeleting(false);
                }
              }}>
                <Trash2 /> {deleting ? "Annulation…" : dayEditDates ? "Supprimer les jours sélectionnés" : existing.seriesId ? "Supprimer cette réunion" : "Supprimer"}
              </Button>
            )}
            {existing && !isCopy && <Button variant="outline" disabled={deleting || saving || readingFiles} onClick={() => onCopy(currentAssignment)}><Copy /> Copier</Button>}
            {(existing?.toConfirm || toConfirm) && (
              <Button
                disabled={deleting || saving || readingFiles}
                onClick={() => {
                  if (!validateWeekly()) return;
                  if (teamsUrl.trim() && !normalizeTeamsUrl(teamsUrl)) {
                    toast.error("Saisissez un lien de réunion Microsoft Teams valide (https://…)");
                    return;
                  }
                  if (!title.trim()) {
                    toast.error("Le titre est obligatoire");
                    return;
                  }
                  const confirmed: Assignment = {
                    ...currentAssignment,
                    id: missionId,
                    calendarPending: calendarPending || undefined,
                    title: title.trim(),
                    toConfirm: undefined,
                    confirmed: true,
                    sequence: (existing?.sequence ?? 0) + 1,
                  };
                  setToConfirm(false);
                  void persist(confirmed, "RDV confirmé : détails envoyés dans l'agenda des techniciens");
                }}
              >
                Confirmer le RDV
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <a href={mailtoUrl(currentAssignment, selectedTechs)}>
                <Mail /> Email
              </a>
            </Button>
            <Button onClick={save} disabled={deleting || saving || readingFiles}>{saving ? "Enregistrement…" : calendarPending ? "Revalider" : "Valider"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddTechnicianDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAdd: (name: string, email: string, group: TechnicianGroup) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [group, setGroup] = useState<TechnicianGroup | "">("");
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter un technicien</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label>Nom</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div className="grid gap-2">
            <Label>Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="technician-group">Groupe</Label>
            <Select value={group} onValueChange={(value) => {
              if (value === "bureau" || value === "west" || value === "east" || value === "paris" || value === "support") setGroup(value);
            }} disabled={saving}>
              <SelectTrigger id="technician-group"><SelectValue placeholder="Choisir un groupe" /></SelectTrigger>
              <SelectContent>
                {(["bureau", "west", "east", "paris", "support"] as const).map((key) => <SelectItem key={key} value={key}>{PLANNING_GROUPS[key]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={saving} onClick={async () => {
            if (!name.trim() || !email.trim()) { toast.error("Nom et email requis"); return; }
            if (!group) { toast.error("Choisissez un groupe pour le technicien"); return; }
            setSaving(true);
            try {
              await onAdd(name.trim(), email.trim(), group);
              setName(""); setEmail(""); setGroup("");
            } catch {
              // The planning store reports the error; keep the draft available for retry.
            } finally { setSaving(false); }
          }}>{saving ? "Ajout…" : "Ajouter"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditTechnicianDialog({
  open,
  onOpenChange,
  technician,
  onSave,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  technician: Tech;
  onSave: (name: string, email: string) => void;
}) {
  const [name, setName] = useState(technician.name);
  const [email, setEmail] = useState(technician.email);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Modifier le technicien</DialogTitle>
          <DialogDescription>
            Le nom et l'adresse e-mail sont utilisés pour l'envoi des ordres de mission.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label>Nom / Prénom</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div className="grid gap-2">
            <Label>Adresse e-mail</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => {
            if (!name.trim() || !email.trim()) { toast.error("Nom et e-mail requis"); return; }
            onSave(name.trim(), email.trim());
          }}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PRESET_COLORS = [
  "#3b82f6", "#10b981", "#ef4444", "#f59e0b", "#8b5cf6",
  "#ec4899", "#06b6d4", "#84cc16", "#f97316", "#6366f1",
  "#14b8a6", "#a855f7",
];

function AddCategoryDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAdd: (label: string, color: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState(PRESET_COLORS[0]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter une catégorie</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label>Intitulé</Label>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Ex: Réunion" />
          </div>
          <div className="grid gap-2">
            <Label>Couleur</Label>
            <div className="flex flex-wrap items-center gap-2">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`size-7 rounded-full border-2 transition ${color === c ? "border-foreground scale-110" : "border-transparent"}`}
                  style={{ backgroundColor: c }}
                  aria-label={`Choisir ${c}`}
                />
              ))}
              <Input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-14 cursor-pointer p-1"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              Aperçu :
              <span className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1">
                <span className="size-3 rounded-full" style={{ backgroundColor: color }} />
                {label || "Nouvelle catégorie"}
              </span>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button
            onClick={() => {
              if (!label.trim()) { toast.error("Intitulé requis"); return; }
              onAdd(label.trim(), color);
              setLabel(""); setColor(PRESET_COLORS[0]);
            }}
          >
            Ajouter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function shiftISO(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
