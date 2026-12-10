import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { BROWSER_SESSION_COOKIE, SESSION_POLICY_KEY, readSessionLifetime } from "./session-lifetime";

let ending: Promise<void> | undefined;

// session_id is stable across automatic token renewals; iat is not.
function sessionId(session: Session): string {
  try {
    const payload = session.access_token.split(".")[1];
    if (!payload) throw new Error("Missing payload");
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof claims.session_id === "string") return `${session.user.id}:${claims.session_id}`;
  } catch { /* Older providers may not include session_id. */ }
  return session.user.id;
}

function browserId(): string | null {
  return document.cookie.split("; ").find(value => value.startsWith(`${BROWSER_SESSION_COOKIE}=`))?.split("=")[1] ?? null;
}

export function registerSessionLifetime(session: Session) {
  const id = browserId() ?? crypto.randomUUID();
  // No Expires/Max-Age: shared by tabs but normally discarded when the browser closes.
  document.cookie = `${BROWSER_SESSION_COOKIE}=${id}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  localStorage.setItem(SESSION_POLICY_KEY, JSON.stringify({ sessionId: sessionId(session), startedAt: Date.now(), browserId: id }));
}

export async function checkSessionLifetime(): Promise<{ allowed: boolean; remaining: number | null }> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { allowed: false, remaining: null };
  const session = data.session;
  // The database uses the original authenticated session, never browser timestamps.
  const { data: status, error } = await supabase.rpc("planning_session_status");
  if (error || !status || typeof status !== "object" || Array.isArray(status)) {
    throw new Error("Impossible de vérifier la durée de connexion. Réessayez.");
  }
  const record = readSessionLifetime(localStorage.getItem(SESSION_POLICY_KEY));
  const viewerBrowserEnded = status['role'] === "viewer"
    && (!record || record.sessionId !== sessionId(session) || record.browserId !== browserId());
  if (status['allowed'] !== true || viewerBrowserEnded) {
    if (!ending) ending = supabase.auth.signOut({ scope: "local" }).then(({ error }) => {
      if (error) throw error;
    }).finally(() => { ending = undefined; });
    // Keep the expired marker if logout fails, so reload cannot revive access.
    try { await ending; } catch { /* Access remains blocked by the expired policy. */ }
    return { allowed: false, remaining: 0 };
  }
  return { allowed: true, remaining: typeof status['remaining'] === "number" ? status['remaining'] : null };
}

export function watchSessionLifetime(onExpired: () => void): () => void {
  let stopped = false;
  let checking = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    if (stopped || checking) return;
    checking = true;
    try {
      const result = await checkSessionLifetime();
      if (stopped) return;
      if (!result.allowed) onExpired();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void check(), Math.max(1, Math.min(result.remaining ?? 60_000, 60_000)));
      if (!result.allowed) { clearTimeout(timer); timer = undefined; }
    } catch {
      if (!stopped) timer = setTimeout(() => void check(), 10_000);
    } finally { checking = false; }
  };
  const wake = () => { if (document.visibilityState === "visible") void check(); };
  const storage = (event: StorageEvent) => { if (event.key === SESSION_POLICY_KEY) void check(); };
  // Defer auth callbacks: calling auth APIs inside them can deadlock the auth lock.
  const { data } = supabase.auth.onAuthStateChange(() => { if (timer) clearTimeout(timer); timer = setTimeout(() => void check(), 0); });
  window.addEventListener("focus", wake);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("storage", storage);
  void check();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    data.subscription.unsubscribe();
    window.removeEventListener("focus", wake);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("storage", storage);
  };
}