import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), rpc: vi.fn(), signOut: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: mocks.getSession, signOut: mocks.signOut }, rpc: mocks.rpc,
} }));
import { checkSessionLifetime } from "./session-lifetime.browser";
import { SESSION_POLICY_KEY } from "./session-lifetime";

const store = new Map<string, string>();
describe("Server-enforced session deadlines", () => {
  beforeEach(() => {
    vi.clearAllMocks(); store.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null });
    vi.stubGlobal("document", { cookie: "cmc-browser-session=browser" });
    vi.stubGlobal("atob", (value: string) => Buffer.from(value, "base64").toString());
    mocks.getSession.mockResolvedValue({ data: { session: {
      user: { id: "user" }, access_token: `header.${Buffer.from(JSON.stringify({ session_id: "login" })).toString("base64")}.signature`,
    } } });
    mocks.signOut.mockResolvedValue({ error: null });
  });
  it("clearing browser storage cannot renew an expired session", async () => {
    mocks.rpc.mockResolvedValue({ data: { allowed: false, remaining: 0, role: "viewer" }, error: null });
    expect(await checkSessionLifetime()).toEqual({ allowed: false, remaining: 0 });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(store.size).toBe(0);
  });
  it("forging a fresh browser timestamp cannot renew an administrator session", async () => {
    store.set(SESSION_POLICY_KEY, JSON.stringify({ sessionId: "user:login", startedAt: Date.now(), browserId: "browser" }));
    mocks.rpc.mockResolvedValue({ data: { allowed: false, remaining: 0, role: "admin" }, error: null });
    expect(await checkSessionLifetime()).toEqual({ allowed: false, remaining: 0 });
  });
  it("an active viewer without the browser marker must sign in again", async () => {
    mocks.rpc.mockResolvedValue({ data: { allowed: true, remaining: 3_600_000, role: "viewer" }, error: null });
    expect((await checkSessionLifetime()).allowed).toBe(false);
  });
  it("uses the server remainder rather than a manipulated browser timestamp", async () => {
    store.set(SESSION_POLICY_KEY, JSON.stringify({ sessionId: "user:login", startedAt: Date.now() + 99_999_999, browserId: "browser" }));
    mocks.rpc.mockResolvedValue({ data: { allowed: true, remaining: 1234, role: "viewer" }, error: null });
    expect(await checkSessionLifetime()).toEqual({ allowed: true, remaining: 1234 });
  });
  it("does not allow access when the server check fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    await expect(checkSessionLifetime()).rejects.toThrow("Impossible de vérifier");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});