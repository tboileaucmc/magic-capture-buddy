import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDescription, buildHtmlDescription, buildICS, googlePayload, invitationDescription, normalizeTeamsUrl, safeMissionLink } from "./calendar-export";
import type { Assignment } from "./planning-types";

const teamsUrl = "https://teams.microsoft.com/l/meetup-join/mission?context=test";
const mission: Assignment = {
  id: "teams-test", technicianIds: ["tech"], dateISO: "2026-10-29", half: "AM",
  categoryId: "chantier", title: "AFF test", address: "", startTime: "08:00", endTime: "12:00", teamsUrl,
};

it("uses the public Waze launch page in every invitation format", () => {
  const a = { ...mission, address: "12 rue de Paris, Lyon" };
  const url = "https://planning.cinemeccanica-france.fr/waze?address=12%20rue%20de%20Paris%2C%20Lyon";
  assert.ok(buildDescription(a).includes(url));
  assert.ok(buildHtmlDescription(a).includes(`href="${url}"`));
  assert.ok(buildICS(a, []).includes(url));
  assert.ok(invitationDescription(googlePayload(a, []).details).includes(url));
  assert.ok(!buildDescription({ ...a, toConfirm: true }).includes(url));
});

describe("Liens de réunion Teams", () => {
  it("demande la création automatique uniquement quand Teams est coché", () => {
    assert.equal(googlePayload({ ...mission, teamsMeeting: true }, []).meet, true);
    assert.equal(googlePayload({ ...mission, teamsMeeting: true }, []).teamsMeeting, true);
    assert.equal(googlePayload(mission, []).meet, false);
    assert.equal(googlePayload(mission, []).teamsMeeting, false);
  });
  it("diffère la création Teams tant que la mission reste à confirmer", () => {
    const payload = googlePayload({ ...mission, teamsMeeting: true, toConfirm: true }, []);
    assert.equal(payload.meet, false);
    assert.equal(payload.teamsMeeting, false);
  });
  it("réutilise le lien Teams généré et le masque avant confirmation", () => {
    const { teamsUrl: _manualUrl, ...withoutManualLink } = mission;
    const generated = { ...withoutManualLink, teamsMeeting: true, meetUrl: teamsUrl };
    assert.ok(buildHtmlDescription(generated).includes(`href="${teamsUrl}"`));
    assert.ok(buildDescription(generated).includes(teamsUrl));
    assert.ok(!buildHtmlDescription({ ...generated, toConfirm: true }).includes(teamsUrl));
    assert.ok(!buildDescription({ ...generated, toConfirm: true }).includes(teamsUrl));
  });
  it("accepte les liens HTTPS Microsoft Teams et refuse les autres destinations", () => {
    assert.equal(normalizeTeamsUrl(` ${teamsUrl} `), teamsUrl);
    assert.equal(normalizeTeamsUrl("https://teams.live.com/meet/123"), "https://teams.live.com/meet/123");
    assert.equal(normalizeTeamsUrl("https://teams.cloud.microsoft/meet/123"), "https://teams.cloud.microsoft/meet/123");
    for (const url of ["javascript:alert(1)", "http://teams.microsoft.com/meet", "https://teams.microsoft.com.evil.example/meet", "https://user:pass@teams.microsoft.com/meet", "not a url"]) {
      assert.equal(normalizeTeamsUrl(url), undefined);
    }
  });
  it("inclut le lien dans les invitations et les exports de mission confirmée", () => {
    assert.ok(buildDescription(mission).includes(teamsUrl));
    assert.ok(buildICS(mission, []).includes(teamsUrl));
    assert.ok(buildHtmlDescription(mission).includes(`href="${teamsUrl}"`));
    assert.ok(invitationDescription(googlePayload(mission, []).details).includes(teamsUrl));
  });
  it("masque le lien Teams dans tous les exports lorsque la mission est à confirmer", () => {
    const provisional = { ...mission, toConfirm: true };
    assert.ok(!buildDescription(provisional).includes(teamsUrl));
    assert.ok(!buildICS(provisional, []).includes(teamsUrl));
    assert.ok(!buildHtmlDescription(provisional).includes(teamsUrl));
    assert.ok(!invitationDescription(googlePayload(provisional, []).details).includes(teamsUrl));
  });
});
it("télétravail visible dans la notification", () => {
  const a = { id: "r", technicianIds: [], dateISO: "2026-11-02", half: "AM", categoryId: "n", title: "SUPPORT", address: "", startTime: "08:00", endTime: "17:00", remote: true } as never;
  assert.match(googlePayload(a, []).title, /Télétravail/);
  assert.match(buildHtmlDescription(a), /Télétravail/);
});

it("transmet les prénoms et noms aux invités sans changer leurs adresses", () => {
  const techs = [
    { id: "eric", name: "GERNIGON Eric", email: "eric@example.com" },
    { id: "victor", name: "CUNHA Victor", email: "victor@example.com" },
    { id: "invalid", name: "Sans email", email: "" },
  ];
  assert.deepEqual(googlePayload(mission, techs).attendees, [
    { email: "eric@example.com", displayName: "Eric GERNIGON" },
    { email: "victor@example.com", displayName: "Victor CUNHA" },
  ]);
});

describe("lien utile des invitations", () => {
  it("n'accepte que des destinations https sans identifiants", () => {
    assert.equal(safeMissionLink("https://exemple.fr/doc"), "https://exemple.fr/doc");
    for (const bad of ["http://exemple.fr", "javascript:alert(1)", "data:text/html,x", "www.exemple.fr", "https://user:pw@exemple.fr"]) assert.equal(safeMissionLink(bad), undefined);
  });
  it("affiche le site de destination et retire les liens non sûrs", () => {
    assert.ok(buildHtmlDescription({ ...mission, link: "https://exemple.fr/doc" }).includes('<a href="https://exemple.fr/doc">Lien utile</a> (exemple.fr)'));
    assert.ok(!buildHtmlDescription({ ...mission, link: "javascript:alert(1)" }).includes("Lien utile"));
  });
  it("échappe le texte saisi dans l'invitation rendue côté serveur", () => {
    const html = invitationDescription({ title: '<img src=x onerror=1>', address: '"><a href="https://mal.fr">x</a>', notes: "<script>1</script>", toConfirm: false, remote: false }, [{ name: "<b>f</b>.pdf" }]);
    assert.ok(!/<img|<script|<a href="https:\/\/mal\.fr"|<b>f/.test(html));
    assert.equal(Object.hasOwn(googlePayload(mission, []), "description"), false);
  });
});
