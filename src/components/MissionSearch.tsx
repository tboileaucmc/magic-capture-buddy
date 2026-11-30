import { useId, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { indexPlanningMissions, searchPlanningMissions } from "@/lib/planning-search";
import type { Assignment, Category, Technician } from "@/lib/planning-types";
import type { Role } from "@/lib/use-role";
import { cn } from "@/lib/utils";

function displayDate(date: string): string {
  return date.split("-").reverse().join("/");
}

export function MissionSearch({ assignments, technicians, categories, role, light, onSelect }: {
  assignments: Assignment[]; technicians: Technician[]; categories: Category[];
  role: Role | null; light: boolean; onSelect: (mission: Assignment) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const index = useMemo(() => indexPlanningMissions(assignments, technicians, categories), [assignments, technicians, categories]);
  const matches = useMemo(() => searchPlanningMissions(index, query, role), [index, query, role]);
  const results = matches.slice(0, 50);
  const expanded = open && query.trim().length > 0;
  const select = (mission: Assignment) => {
    setOpen(false);
    input.current?.blur();
    onSelect(mission);
  };
  if (role !== "admin") return null;

  return (
    <Popover open={expanded} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span className="relative block min-w-0 w-full lg:w-56 lg:shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={input} role="combobox" aria-label="Rechercher un ordre de mission" aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined} aria-autocomplete="list"
            aria-activedescendant={expanded && results[active] ? `${listId}-${active}` : undefined}
            placeholder="Rechercher une mission…" value={query} className="pl-9 pr-9"
            onFocus={() => setOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault(); setOpen(true);
                const next = results.length ? (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length : 0;
                setActive(next);
                document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
              }
              if (event.key === "Enter" && results[active]) { event.preventDefault(); select(results[active].mission); }
            }} />
          {query && <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1/2 size-7 -translate-y-1/2"
            aria-label="Effacer la recherche" onClick={() => { setQuery(""); setOpen(false); input.current?.focus(); }}><X className="size-4" /></Button>}
        </span>
      </PopoverAnchor>
      <PopoverContent align="start" className={cn("w-[min(30rem,calc(100vw-2rem))] p-0", light ? "cmc-theme-light" : "cmc-theme")}
        onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => { if (event.target === input.current) event.preventDefault(); }}>
        <p className="border-b px-3 py-2 text-xs text-muted-foreground" role="status">
          {matches.length === 0 ? "Aucune mission trouvée" : `${matches.length} mission${matches.length > 1 ? "s" : ""} trouvée${matches.length > 1 ? "s" : ""}${matches.length > 50 ? " · 50 affichées" : ""}`}
        </p>
        <div id={listId} role="listbox" aria-label="Missions planifiées" className="max-h-72 overflow-y-auto p-1">
          {results.map((entry, position) => <Button key={entry.mission.id} id={`${listId}-${position}`} role="option"
            aria-selected={position === active} variant="ghost" className={cn("h-auto w-full justify-start whitespace-normal px-3 py-2 text-left", position === active && "bg-accent text-accent-foreground")}
            onClick={() => select(entry.mission)} onMouseEnter={() => setActive(position)}>
            <span className="min-w-0 space-y-1">
              <span className="block break-words font-medium">{entry.mission.title || "Sans intitulé"}</span>
              <span className="block break-words text-xs text-muted-foreground">{displayDate(entry.mission.dateISO)} {entry.mission.startTime} → {displayDate(entry.mission.endDateISO ?? entry.mission.dateISO)} {entry.mission.endTime}</span>
              <span className="block break-words text-xs text-muted-foreground">{entry.technicians} · {entry.category}</span>
              {entry.mission.address && <span className="block break-words text-xs text-muted-foreground">{entry.mission.address}</span>}
            </span>
          </Button>)}
        </div>
      </PopoverContent>
    </Popover>
  );
}