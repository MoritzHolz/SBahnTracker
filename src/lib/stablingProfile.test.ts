import { describe, expect, it } from "vitest";
import type { StablingEntry } from "./stabling";
import { toStays } from "./stablingModel";
import { buildProfile, clockSpread, hhmm, searchables, spreadText, suggest, tipWindowText, visitTips, type Target } from "./stablingProfile";

const Z = (iso: string) => `${iso}:00+01:00`;
let n = 0;
const E = (station: string, arr: string, dep: string | null, vehicles: string[], o: Partial<StablingEntry> = {}): StablingEntry => ({
  station_id: station, station_name: station, service_date: arr.slice(0, 10), line_id: "S1", train_number: String(7100 + n++), origin_name: "Herrenberg",
  arrived_at: Z(arr), arr_platform: "2", vehicles, cars: 4, departed_at: dep && Z(dep), dep_platform: null, dep_line_id: null, dep_train_number: null,
  dep_destination: null, seen_again_at: dep && Z(dep), seen_again_station: dep ? station : null, confidence: 0.8, state: dep ? "departed" : "open", ...o,
});
const NOW = Date.parse(Z("2026-12-20T12:00"));
const V: Target = { kind: "fahrzeug", id: "430 101", label: "430 101" };

// Beispiel aus der Aufgabe: Mo–Do vormittags rund 4 h in Plochingen, Fr kurz
const week = [
  E("Plochingen", "2026-12-14T08:15", "2026-12-14T12:30", ["430 101"]),
  E("Plochingen", "2026-12-15T08:05", "2026-12-15T12:45", ["430 101"]),
  E("Plochingen", "2026-12-16T08:20", "2026-12-16T12:15", ["430 101"]),
  E("Plochingen", "2026-12-17T08:10", "2026-12-17T12:40", ["430 101"]),
  E("Plochingen", "2026-12-18T10:30", "2026-12-18T11:15", ["430 101"]),
  E("Backnang", "2026-12-18T22:00", "2026-12-19T05:00", ["430 202"]),
];

describe("Suche", () => {
  const all = searchables(toStays(week));
  it("findet Fahrzeuge in jeder Schreibweise", () => {
    for (const q of ["430 101", "430101", "101", "431 601"]) expect(suggest(all, q)[0]).toMatchObject({ kind: "fahrzeug", id: "430 101" });
  });
  it("findet Standorte über Namensteile und Zugnummern", () => {
    expect(suggest(all, "ploch")[0]).toMatchObject({ kind: "ort", id: "Plochingen" });
    const z = week[0].train_number;
    expect(suggest(all, `S1 ${z}`)[0]).toMatchObject({ kind: "zug", id: z });
  });
});

describe("Uhrzeiten", () => {
  it("Nachtzeiten über Mitternacht bleiben zusammen", () => {
    const c = clockSpread([23 * 60 + 50, 10, 23 * 60 + 40, 20])!;
    expect(hhmm(c.median)).toBe("00:00");
    expect(spreadText(c)).toBe("zwischen 23:48 und 00:13 Uhr");
  });
});

describe("Profil eines Fahrzeugs", () => {
  const p = buildProfile(toStays(week), V, NOW, 7);
  it("zählt, mittelt und zeigt das Typische", () => {
    expect(p.counts).toEqual({ 7: 5, 14: 5, 30: 5 });
    expect(p.stays[0].entry.arrived_at).toContain("2026-12-18T10:30");
    expect(spreadText(p.start!)).toBe("zwischen 08:10 und 08:20 Uhr");
    expect(p.durationBasis).toBe(5);
    expect(p.places).toEqual([{ id: "Plochingen", name: "Plochingen", count: 5 }]);
    expect(p.weekdays.map((w) => w.count)).toEqual([1, 1, 1, 1, 1, 0, 0]);
  });
  it("hebt den Freitag als Abweichung hervor", () => {
    expect([...p.deviations.values()]).toEqual(["ungewöhnliche Uhrzeit (sonst gegen 08:15)"]);
  });
  it("ein Einzelfall ist nur „zu wenig Daten“", () => {
    const tips = visitTips(p, NOW);
    expect(tips.every((t) => t.level === "zu wenig Daten")).toBe(true);
  });
});

describe("Besuchstipp über mehrere Wochen", () => {
  // Mittwoch abends in Herrenberg, 3 der 4 Mittwoche seit Aufzeichnungsbeginn, einmal Abholung unbekannt
  const w = [
    E("Herrenberg", "2026-12-02T22:10", "2026-12-03T05:00", ["423 001"]),
    E("Herrenberg", "2026-12-09T22:20", "2026-12-10T05:10", ["423 001"]),
    E("Herrenberg", "2026-12-16T22:15", null, ["423 001"], { state: "unconfirmed" }),
  ];
  const T: Target = { kind: "fahrzeug", id: "423 001", label: "423 001" };
  it("nennt Wochentag, Ort und Fenster und sagt, wie oft es zutraf", () => {
    const p = buildProfile(toStays(w), T, NOW, 30);
    const [t] = visitTips(p, NOW);
    expect([t.stationName, t.wd, t.seen, t.of, t.level]).toEqual(["Herrenberg", 3, 3, 4, "mittel"]);
    // unbekannte Abholung: nur der Ankunftszeitpunkt zählt, daher nur „gegen“ die späteste Ankunft
    expect(tipWindowText(t)).toBe("Mittwoch gegen 22:20 Uhr");
    expect(p.durationBasis).toBe(2);
  });
  it("ohne den unsicheren Eintrag: gemeinsames Fenster bis zum Morgen", () => {
    const p = buildProfile(toStays(w.slice(0, 2)), T, NOW, 30);
    const [t] = visitTips(p, NOW);
    expect(tipWindowText(t)).toBe("Mittwoch 22:20–05:00 Uhr (bis Donnerstag früh)");
    expect([t.seen, t.of, t.level]).toEqual([2, 4, "schwach"]);
  });
  it("zählt nur ab Aufzeichnungsbeginn", () => {
    const p = buildProfile(toStays(w), T, Date.parse(Z("2026-11-30T12:00")), 30);
    expect(p.clipped).toBe(true);
    expect(new Date(p.from).toISOString()).toBe("2026-11-22T23:00:00.000Z");
  });
});

describe("Profil eines Standorts", () => {
  it("zählt je Stunde die Tage, an denen dort nachweislich ein Zug stand", () => {
    const p = buildProfile(toStays(week), { kind: "ort", id: "Backnang", label: "Backnang" }, NOW, 7);
    expect(p.hours[22]).toBe(1);
    expect(p.hours[3]).toBe(1);
    expect(p.hours[12]).toBe(0);
    expect(p.vehicles).toEqual([{ id: "430 202", count: 1 }]);
  });
});

describe("Besuchstipps zusammenfassen", () => {
  it("Mo–Do vormittags in Plochingen wird ein Tipp", async () => {
    const { groupTips, groupWindowText } = await import("./stablingProfile");
    const list: StablingEntry[] = [];
    for (const w of [0, 7]) for (let d = 0; d < 4; d++) list.push(E("Plochingen", `2026-12-${String(7 + w + d).padStart(2, "0")}T08:1${d}`, `2026-12-${String(7 + w + d).padStart(2, "0")}T12:3${d}`, ["430 101"]));
    const p = buildProfile(toStays(list), V, NOW, 30);
    const g = groupTips(visitTips(p, NOW));
    expect(g).toHaveLength(1);
    expect(groupWindowText(g[0])).toBe("Mo–Do 08:13–12:30 Uhr");
    expect([g[0].seen, g[0].of, g[0].level]).toEqual([8, 16, "schwach"]);
  });
});

describe("Nacht für Nacht an einem Standort", () => {
  const hb = [
    // Do 17.12. → Fr 18.12.: Doppelzug 7177, getrennt abgeholt, und ein zweiter Zug
    E("Herrenberg", "2026-12-17T23:46", "2026-12-18T05:12", ["423 323"], { train_number: "7177", service_date: "2026-12-17" }),
    E("Herrenberg", "2026-12-17T23:46", "2026-12-18T07:40", ["423 344"], { train_number: "7177", service_date: "2026-12-17" }),
    E("Herrenberg", "2026-12-18T00:14", "2026-12-18T04:50", ["430 057"], { train_number: "7179", service_date: "2026-12-17" }),
    // Fr → Sa nach Mitternacht (Betriebstag Freitag): zählt zur Nacht, nicht zum Samstag
    E("Herrenberg", "2026-12-19T01:19", "2026-12-19T05:16", ["430 016"], { train_number: "7179", service_date: "2026-12-18" }),
    // Sa 19.12. mittags kurz: Samstag und tagsüber, aber kein Wochenend-Aufenthalt
    E("Herrenberg", "2026-12-19T11:00", "2026-12-19T13:00", ["430 202"], { train_number: "7150", service_date: "2026-12-19" }),
    // Sa abgestellt, ganzen Sonntag da, Mo weiter
    E("Herrenberg", "2026-12-19T20:10", "2026-12-21T04:30", ["430 101"], { train_number: "7191", service_date: "2026-12-19" }),
    // Sa abgestellt, So weiter
    E("Herrenberg", "2026-12-19T21:00", "2026-12-20T09:00", ["430 102"], { train_number: "7193", service_date: "2026-12-19" }),
    // So abgestellt, Mo weiter
    E("Herrenberg", "2026-12-20T22:00", "2026-12-21T05:00", ["430 103"], { train_number: "7195", service_date: "2026-12-20" }),
    // Sa abgestellt, nur „spätestens Mo“ bekannt
    E("Herrenberg", "2026-12-19T22:00", null, ["430 104"], { train_number: "7197", service_date: "2026-12-19", state: "seen_again", seen_again_at: Z("2026-12-21T07:00") }),
    // Mi tagsüber 09:00–15:00 (Schwabstraße-artig) und eine, die über Nacht blieb
    E("Herrenberg", "2026-12-16T09:00", "2026-12-16T15:00", ["430 105"], { train_number: "7120", service_date: "2026-12-16" }),
    E("Herrenberg", "2026-12-16T16:00", "2026-12-17T05:00", ["430 106"], { train_number: "7122", service_date: "2026-12-16" }),
  ];
  const now = Date.parse(Z("2026-12-21T12:00"));
  const from = Date.parse(Z("2026-12-15T00:00"));
  const P = async (k: "naechte" | "tag" | "samstag" | "sonntag" | "wochenende") => (await import("./stablingProfile")).stationPeriods(toStays(hb), k, from, now);

  it("Nächte: Doppelzug einmal, Nacht nach Betriebstag", async () => {
    const nights = await P("naechte");
    expect(nights.find((n) => n.day === "2026-12-17")!.trains.map((t) => [t.train, t.stays.length])).toEqual([["7177", 2], ["7179", 1]]);
    expect(nights.find((n) => n.day === "2026-12-18")!.trains.map((t) => t.train)).toEqual(["7179"]);
  });
  it("Tagsüber: nur, was tagsüber kam und vor 22 Uhr wieder weg war", async () => {
    const days = await P("tag");
    expect(days.find((d) => d.day === "2026-12-16")!.trains.map((t) => t.train)).toEqual(["7120"]);
    expect(days.find((d) => d.day === "2026-12-19")!.trains.map((t) => t.train)).toEqual(["7150"]);
  });
  it("Samstag und Sonntag nach Betriebstag", async () => {
    expect((await P("samstag"))[0].trains.map((t) => t.train)).toEqual(["7150", "7191", "7193", "7197"]);
    expect((await P("sonntag"))[0].trains.map((t) => t.train)).toEqual(["7195"]);
  });
  it("Wochenende: nach Abstell- und Abfahrtstag gruppiert, Unsicheres extra", async () => {
    const [we] = await P("wochenende");
    expect(we.groups!.map((g) => [g.id, g.trains.map((t) => t.train)])).toEqual([
      ["sa-mo", ["7191"]],
      ["sa-so", ["7193"]],
      ["so-mo", ["7195"]],
      ["unklar", ["7197"]],
    ]);
  });
});

describe("Zugköpfe", () => {
  it("nennt beide Endwagen", async () => {
    const { unitHeads } = await import("./trips");
    expect(unitHeads("430 059")).toEqual(["430 059", "430 559"]);
    expect(unitHeads("423 310")).toEqual(["423 310", "423 810"]);
    expect(unitHeads("abc")).toBeNull();
  });
});

describe("Regelmäßigkeit", () => {
  const D = (d: string, t: string, train: string, extra: Partial<Record<string, unknown>> = {}) =>
    E("Herrenberg", `${d}T${t}`, `${d}T23:30`, [`430 ${train.slice(-3)}`], { train_number: train, service_date: d, ...extra });
  const stays = [
    // Mo–Fr jeden Abend gegen 21 Uhr (eine Woche komplett, nächste Woche Mo–Do)
    ...["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"].map((d, i) => D(d, i % 2 ? "21:05" : "20:55", `71${String(i).padStart(2, "0")}`)),
    // nur donnerstags gegen 15 Uhr
    D("2026-12-10", "15:02", "7300"),
    D("2026-12-17", "14:58", "7301"),
    // einmalig 10 Uhr
    D("2026-12-09", "10:00", "7400"),
    // anderer Standort: zählt nur als Tag mit Scans
    E("Böblingen", "2026-12-18T12:00", null, ["430 999"], { train_number: "7500", service_date: "2026-12-18" }),
  ];
  it("erkennt werktags und einzelne Wochentage", async () => {
    const { regularities } = await import("./stablingProfile");
    const now = Date.parse(Z("2026-12-18T23:00"));
    const r = regularities(toStays(stays), "Herrenberg", Date.parse(Z("2026-12-07T00:00")), now, 30);
    expect(r.map((x) => [x.pattern, x.hits.length, x.wds])).toEqual([
      ["werktags", 9, [1, 2, 3, 4]],
      ["wochentage", 2, [4]],
    ]);
    // Freitag 18.12. hatte Scans (Böblingen), aber keine Abstellung um 21 Uhr
    expect(r[0].byWd[4]).toEqual({ wd: 5, hits: 1, of: 2 });
    expect(r[0].depart).toBe(23 * 60 + 30);
    const { matchRegularity } = await import("./stablingProfile");
    expect(matchRegularity(r, 21 * 60 + 20, 30)?.pattern).toBe("werktags");
    expect(matchRegularity(r, 12 * 60, 30)).toBeNull();
  });
});
