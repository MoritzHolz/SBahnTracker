/**
 * Auswertung für Nutzer, die einen Zug oder Standort gezielt besuchen wollen:
 * Suche, Abstellungen der letzten 7/14/30 Tage, typische Uhrzeiten, Dauer, Abweichungen und ein Besuchstipp.
 *
 * Ehrlichkeit: Grundlage sind nur erkannte Abstellungen. Unbekannte Abholzeiten werden nicht geschätzt, sondern
 * bleiben bei Dauer und Anwesenheit außen vor. Ohne Scans entsteht kein Eintrag; „nicht gesehen“ heißt nicht „nicht da“.
 * Ein Besuchstipp ist eine Auswertung der Vergangenheit, keine Vorhersage.
 */
import { addDays, dayKey, dayStart, FIRST_WEEK, weekOf } from "./stabling";
import { trainKey, type Stay, weekdayOf, WEEKDAYS } from "./stablingModel";
import { unitNumber } from "./trips";

const MIN = 60_000;
const DAY = 86_400_000;

export type TargetKind = "fahrzeug" | "ort" | "zug";
export interface Target {
  kind: TargetKind;
  /** Fahrzeugnummer, Station-ID oder Zugnummer */
  id: string;
  label: string;
  /** Abstellungen im geladenen Zeitraum (für die Vorschlagsliste) */
  count?: number;
}

export const RANGES = [7, 14, 30] as const;
export type RangeDays = (typeof RANGES)[number];

const digits = (s: string) => s.replace(/\D/g, "");
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");

export function stayMatches(s: Stay, t: Target): boolean {
  if (t.kind === "fahrzeug") return s.vehicles.includes(t.id);
  if (t.kind === "ort") return s.station === t.id;
  return s.entry.train_number === t.id || s.entry.dep_train_number === t.id;
}

/** Alles, was man suchen kann, mit Häufigkeit (für Vorschläge und Schnellauswahl) */
export function searchables(stays: Stay[]): Target[] {
  const v = new Map<string, number>();
  const st = new Map<string, { name: string; n: number }>();
  const tr = new Map<string, number>();
  for (const s of stays) {
    for (const x of s.vehicles) v.set(x, (v.get(x) ?? 0) + 1);
    st.set(s.station, { name: s.stationName, n: (st.get(s.station)?.n ?? 0) + 1 });
    if (s.entry.train_number) tr.set(s.entry.train_number, (tr.get(s.entry.train_number) ?? 0) + 1);
  }
  return [
    ...[...v].map(([id, count]) => ({ kind: "fahrzeug" as const, id, label: id, count })),
    ...[...st].map(([id, x]) => ({ kind: "ort" as const, id, label: x.name, count: x.n })),
    ...[...tr].map(([id, count]) => ({ kind: "zug" as const, id, label: `Zug ${id}`, count })),
  ];
}

/**
 * Vorschläge zur Eingabe. Fahrzeug: „430101“, „430 101“, „101“ oder Wagennummer („431 601“ → 430 101).
 * Zugnummer: 4–5 Ziffern („7374“, „S3 7374“). Standort: Teil des Namens („herren“).
 */
export function suggest(all: Target[], q: string, limit = 8): Target[] {
  const raw = q.trim();
  if (!raw) return [];
  const d = digits(raw);
  const unit = d.length >= 6 ? unitNumber(raw) : null;
  const text = fold(raw.replace(/^zug\s*/i, ""));
  const scored: [number, Target][] = [];
  for (const t of all) {
    let score = 0;
    if (t.kind === "fahrzeug") {
      const td = digits(t.id);
      if (unit && unit === t.id) score = 100;
      else if (d.length >= 3 && td === d) score = 100;
      else if (d.length >= 3 && (td.endsWith(d) || td.startsWith(d))) score = 60;
      else if (d.length >= 2 && td.includes(d)) score = 30;
    } else if (t.kind === "zug") {
      const m = raw.match(/(\d{4,5})\s*$/);
      if (m && t.id === m[1]) score = 90;
      else if (d.length >= 3 && d.length <= 5 && t.id.startsWith(d)) score = 40;
    } else if (text.length >= 2) {
      const name = fold(t.label);
      if (name === text) score = 95;
      else if (name.startsWith(text)) score = 80;
      else if (name.includes(text)) score = 50;
    }
    if (score) scored.push([score + Math.min(t.count ?? 0, 30) / 10, t]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].label.localeCompare(b[1].label)).slice(0, limit).map(([, t]) => t);
}

// ------------------------------------------------------------------ Uhrzeiten über Mitternacht

export const minuteOfDay = (t: number) => Math.round((t - dayStart(dayKey(t))) / MIN);

/** Abstand zweier Uhrzeiten im Kreis (23:50 und 00:10 liegen 20 min auseinander) */
export const clockDist = (a: number, b: number) => {
  const x = Math.abs(a - b) % 1440;
  return Math.min(x, 1440 - x);
};

export interface ClockSpread {
  /** typische Uhrzeit (Median), Minute des Tages */
  median: number;
  /** mittlere Hälfte der Werte (25–75 %) */
  lo: number;
  hi: number;
  n: number;
}

/** Median und mittlere Hälfte von Uhrzeiten; der Schnitt liegt in der größten Lücke, damit Nachtzeiten zusammenbleiben. */
export function clockSpread(mins: number[]): ClockSpread | null {
  if (!mins.length) return null;
  const s = [...mins].map((m) => ((m % 1440) + 1440) % 1440).sort((a, b) => a - b);
  let cut = 0;
  let gap = s[0] + 1440 - s[s.length - 1];
  for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > gap) [gap, cut] = [s[i] - s[i - 1], i];
  const r = [...s.slice(cut), ...s.slice(0, cut).map((m) => m + 1440)];
  const q = (p: number) => {
    const x = (r.length - 1) * p;
    const lo = Math.floor(x);
    return Math.round(r[lo] + (r[Math.ceil(x)] - r[lo]) * (x - lo)) % 1440;
  };
  return { median: q(0.5), lo: q(0.25), hi: q(0.75), n: s.length };
}

export const hhmm = (m: number) => `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;

/** „22:10–22:40 Uhr“ bzw. „gegen 22:10 Uhr“, wenn die Spanne klein ist */
export function spreadText(c: ClockSpread): string {
  return clockDist(c.lo, c.hi) < 10 ? `gegen ${hhmm(c.median)} Uhr` : `zwischen ${hhmm(c.lo)} und ${hhmm(c.hi)} Uhr`;
}

// ------------------------------------------------------------------ Profil

/** sichere Dauer: nur mit beobachteter Abholung und bekannter Ankunft */
const knownDuration = (s: Stay) => (s.endKind === "exact" && s.startKind === "exact" ? s.end! - s.start : null);
/** nachweislich anwesend bis (unbekannte Abholung: nur der Ankunftszeitpunkt) */
const certainUntil = (s: Stay, now: number) =>
  s.endKind === "exact" ? s.end! : s.endKind === "ongoing" ? Math.max(s.start, now) : s.start;

export interface WeekdayStat {
  /** 1 = Montag */
  wd: number;
  count: number;
  start: ClockSpread | null;
  avgMs: number | null;
}

export interface Profile {
  target: Target;
  days: RangeDays;
  /** Beginn des ausgewerteten Zeitraums (nie vor Aufzeichnungsbeginn) */
  from: number;
  to: number;
  /** ausgewerteter Zeitraum ist wegen des Aufzeichnungsbeginns kürzer als gewählt */
  clipped: boolean;
  /** Abstellungen im Zeitraum, neueste zuerst */
  stays: Stay[];
  counts: Record<RangeDays, number>;
  start: ClockSpread | null;
  avgMs: number | null;
  medianMs: number | null;
  /** Abstellungen mit beobachteter Abholung (Grundlage der Dauer) */
  durationBasis: number;
  weekdays: WeekdayStat[];
  places: { id: string; name: string; count: number }[];
  vehicles: { id: string; count: number }[];
  /** Abstellungen, die deutlich vom Üblichen abweichen, mit Grund */
  deviations: Map<string, string>;
  /** je Stunde: an wie vielen Tagen stand hier nachweislich ein Zug (nur Standort) */
  hours: number[];
  /** Kalendertage im Zeitraum */
  dayCount: number;
  steht: Stay | null;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function periodStart(now: number, days: number): number {
  return Math.max(dayStart(addDays(dayKey(now), -(days - 1))), dayStart(FIRST_WEEK));
}

export function buildProfile(all: Stay[], target: Target, now: number, days: RangeDays): Profile {
  const mine = all.filter((s) => stayMatches(s, target) && s.start <= now);
  const from = periodStart(now, days);
  const stays = mine.filter((s) => s.start >= from).sort((a, b) => b.start - a.start);
  const counts = Object.fromEntries(RANGES.map((d) => [d, mine.filter((s) => s.start >= periodStart(now, d)).length])) as Record<RangeDays, number>;
  const exactStart = stays.filter((s) => s.startKind === "exact");
  const durs = stays.map(knownDuration).filter((x): x is number => x != null);
  const med = median(durs);

  const weekdays: WeekdayStat[] = WEEKDAYS.map((_, i) => {
    const list = exactStart.filter((s) => weekdayOf(dayKey(s.start)) === i + 1);
    return {
      wd: i + 1,
      count: stays.filter((s) => weekdayOf(dayKey(s.start)) === i + 1).length,
      start: clockSpread(list.map((s) => minuteOfDay(s.start))),
      avgMs: avg(list.map(knownDuration).filter((x): x is number => x != null)),
    };
  });

  const placeMap = new Map<string, { id: string; name: string; count: number }>();
  for (const s of stays) placeMap.set(s.station, { id: s.station, name: s.stationName, count: (placeMap.get(s.station)?.count ?? 0) + 1 });
  const vehMap = new Map<string, number>();
  for (const s of stays) for (const v of s.vehicles) vehMap.set(v, (vehMap.get(v) ?? 0) + 1);

  // Abweichungen: Uhrzeit ≥ 2 h neben dem Üblichen am selben Ort, oder Dauer weniger als halb / mehr als doppelt so lang
  const deviations = new Map<string, string>();
  for (const [station] of placeMap) {
    const here = exactStart.filter((s) => s.station === station);
    const c = clockSpread(here.map((s) => minuteOfDay(s.start)));
    if (!c || here.length < 3) continue;
    for (const s of here) if (clockDist(minuteOfDay(s.start), c.median) >= 120) deviations.set(s.key, `ungewöhnliche Uhrzeit (sonst gegen ${hhmm(c.median)})`);
  }
  if (med != null && durs.length >= 3) {
    for (const s of stays) {
      const d = knownDuration(s);
      if (d == null || deviations.has(s.key)) continue;
      if (d < med * 0.5) deviations.set(s.key, "deutlich kürzer als sonst");
      else if (d > med * 2) deviations.set(s.key, "deutlich länger als sonst");
    }
  }

  const hours = Array.from({ length: 24 }, () => 0);
  if (target.kind === "ort") {
    for (let k = dayKey(from); dayStart(k) <= now; k = addDays(k, 1)) {
      const a = dayStart(k);
      for (let h = 0; h < 24; h++) {
        const [x, y] = [a + h * 3_600_000, a + (h + 1) * 3_600_000];
        if (mine.some((s) => s.start < y && (s.start >= x || certainUntil(s, now) > x))) hours[h]++;
      }
    }
  }

  return {
    target,
    days,
    from,
    to: now,
    clipped: from > dayStart(addDays(dayKey(now), -(days - 1))),
    stays,
    counts,
    start: clockSpread(exactStart.map((s) => minuteOfDay(s.start))),
    avgMs: avg(durs),
    medianMs: med,
    durationBasis: durs.length,
    weekdays,
    places: [...placeMap.values()].sort((a, b) => b.count - a.count),
    vehicles: [...vehMap].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
    deviations,
    hours,
    dayCount: Math.max(1, Math.round((dayStart(addDays(dayKey(now), 1)) - from) / DAY)),
    steht: mine.find((s) => s.endKind === "ongoing") ?? null,
  };
}

// ------------------------------------------------------------------ Besuchstipp

export type Reliability = "zu wenig Daten" | "schwach" | "mittel" | "gut";

export interface VisitTip {
  wd: number;
  stationId: string;
  stationName: string;
  /** Zeitfenster als Minuten ab Mitternacht des Ankunftstags (kann über 24 h hinausgehen) */
  from: number;
  to: number;
  /** an so vielen dieser Wochentage stand er im Fenster nachweislich dort … */
  seen: number;
  /** … von so vielen dieser Wochentage im Zeitraum */
  of: number;
  level: Reliability;
}

const SLOT = 15;

/** Zeitfenster, in dem er am häufigsten nachweislich dort stand, je Wochentag und Ort; der beste Treffer zuerst. */
export function visitTips(p: Profile, now: number): VisitTip[] {
  const groups = new Map<string, Stay[]>();
  for (const s of p.stays) {
    if (s.startKind !== "exact") continue;
    const k = `${weekdayOf(dayKey(s.start))}|${s.station}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const tips: VisitTip[] = [];
  for (const [k, list] of groups) {
    const wd = Number(k.split("|")[0]);
    // 36 h ab Mitternacht des Ankunftstags, damit Nachtabstellungen bis zum Morgen zählen
    const slots = Array.from({ length: (36 * 60) / SLOT }, () => new Set<string>());
    for (const s of list) {
      const day = dayKey(s.start);
      const base = dayStart(day);
      const until = certainUntil(s, now);
      for (let i = 0; i < slots.length; i++) {
        const [a, b] = [base + i * SLOT * MIN, base + (i + 1) * SLOT * MIN];
        if (s.start < b && (until > a || (s.start >= a && s.start < b))) slots[i].add(day);
      }
    }
    const best = Math.max(...slots.map((x) => x.size));
    if (!best) continue;
    const i0 = slots.findIndex((x) => x.size === best);
    let i1 = i0;
    while (i1 + 1 < slots.length && slots[i1 + 1].size === best) i1++;
    // genaue Grenzen statt Viertelstunden: späteste Ankunft und früheste Abholung der beteiligten Tage
    const off = (t: number, day: string) => Math.round((t - dayStart(day)) / MIN);
    const inv = list.filter((s) => slots[i0].has(dayKey(s.start)));
    const from = Math.max(i0 * SLOT, ...inv.map((s) => off(s.start, dayKey(s.start))));
    const to = Math.max(from, Math.min((i1 + 1) * SLOT, ...inv.map((s) => off(certainUntil(s, now), dayKey(s.start)))));
    let of = 0;
    for (let d = dayKey(p.from); dayStart(d) <= now; d = addDays(d, 1)) if (weekdayOf(d) === wd) of++;
    of = Math.max(of, best);
    const ratio = best / of;
    const level: Reliability = best < 2 ? "zu wenig Daten" : best >= 4 && ratio >= 0.6 ? "gut" : best >= 3 && ratio >= 0.5 ? "mittel" : "schwach";
    tips.push({ wd, stationId: list[0].station, stationName: list[0].stationName, from, to, seen: best, of, level });
  }
  const rank = { gut: 3, mittel: 2, schwach: 1, "zu wenig Daten": 0 };
  return tips.sort((a, b) => rank[b.level] - rank[a.level] || b.seen / b.of - a.seen / a.of || b.seen - a.seen || b.to - b.from - (a.to - a.from));
}

/** „Mittwoch 22:15–05:30 Uhr (bis Donnerstag früh)“ */
export function tipWindowText(t: VisitTip): string {
  const next = WEEKDAYS[t.wd % 7];
  if (t.to - t.from < SLOT) return `${WEEKDAYS[t.wd - 1]} gegen ${hhmm(t.from)} Uhr`;
  if (t.from >= 1440) return `Nacht ${WEEKDAYS[t.wd - 1]} → ${next}, ${hhmm(t.from)}–${hhmm(t.to)} Uhr`;
  return `${WEEKDAYS[t.wd - 1]} ${hhmm(t.from)}–${hhmm(t.to)} Uhr${t.to > 1440 ? ` (bis ${next} früh)` : ""}`;
}

export interface TipGroup {
  /** Wochentage (1 = Montag), aufsteigend */
  wds: number[];
  stationId: string;
  stationName: string;
  /** gemeinsames Fenster aller Wochentage (Minuten ab Mitternacht des Ankunftstags) */
  from: number;
  to: number;
  seen: number;
  of: number;
  level: Reliability;
  tips: VisitTip[];
}

const RANK: Record<Reliability, number> = { "zu wenig Daten": 0, schwach: 1, mittel: 2, gut: 3 };

/** Tipps am selben Ort mit sich überschneidenden Fenstern zusammenfassen („Mo–Do 08:15–12:30“) */
export function groupTips(tips: VisitTip[]): TipGroup[] {
  const out: TipGroup[] = [];
  for (const t of tips.filter((x) => x.level !== "zu wenig Daten").sort((a, b) => a.wd - b.wd)) {
    const g = out.find((x) => x.stationId === t.stationId && Math.min(x.to, t.to) - Math.max(x.from, t.from) >= 30);
    if (!g) {
      out.push({ wds: [t.wd], stationId: t.stationId, stationName: t.stationName, from: t.from, to: t.to, seen: t.seen, of: t.of, level: t.level, tips: [t] });
      continue;
    }
    g.wds.push(t.wd);
    g.tips.push(t);
    g.from = Math.max(g.from, t.from);
    g.to = Math.min(g.to, t.to);
    g.seen += t.seen;
    g.of += t.of;
    // die Gruppe ist so verlässlich wie ihr schwächster Tag
    if (RANK[t.level] < RANK[g.level]) g.level = t.level;
  }
  return out.sort((a, b) => RANK[b.level] - RANK[a.level] || b.seen / b.of - a.seen / a.of || b.seen - a.seen);
}

/** „Mo–Do“, „Mo, Mi, Fr“ */
export function weekdayList(wds: number[]): string {
  const S = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  if (wds.length === 1) return WEEKDAYS[wds[0] - 1];
  const run = wds.every((w, i) => !i || w === wds[i - 1] + 1);
  return run && wds.length >= 3 ? `${S[wds[0] - 1]}–${S[wds[wds.length - 1] - 1]}` : wds.map((w) => S[w - 1]).join(", ");
}

export function groupWindowText(g: TipGroup): string {
  const days = weekdayList(g.wds);
  if (g.to - g.from < SLOT) return `${days} gegen ${hhmm(g.from)} Uhr`;
  if (g.from >= 1440) return `${days}, in der Nacht danach ${hhmm(g.from)}–${hhmm(g.to)} Uhr`;
  return `${days} ${hhmm(g.from)}–${hhmm(g.to)} Uhr${g.to > 1440 ? " (bis zum nächsten Morgen)" : ""}`;
}

// ------------------------------------------------------------------ Nacht für Nacht (Standort)

export type PeriodKind = "naechte" | "tag" | "samstag" | "sonntag" | "wochenende";

export interface PeriodTrain {
  /** gleicher Betriebstag und gleiche Zugnummer = ein Zug (Doppelzüge zusammen) */
  key: string;
  train: string | null;
  line: string;
  /** Abstellungen dieses Zuges (je getrennt abgeholter Fahrzeuggruppe eine), nach Ankunft sortiert */
  stays: Stay[];
  start: number;
}

export type WeekendGroup = "sa-mo" | "sa-so" | "so-mo" | "unklar";
export const WEEKEND_GROUPS: { id: WeekendGroup; label: string; hint: string }[] = [
  { id: "sa-mo", label: "Samstag abgestellt · Sonntag dort · Montag weiter", hint: "stand den ganzen Sonntag" },
  { id: "sa-so", label: "Samstag abgestellt · Sonntag weiter", hint: "" },
  { id: "so-mo", label: "Sonntag abgestellt · Montag weiter", hint: "" },
  { id: "unklar", label: "Weiterfahrt nicht genau bekannt", hint: "Abfahrt nicht gelesen, nur „spätestens“ bekannt" },
];

export interface Period {
  /** Abend der Nacht, Tag (tagsüber), Samstag, Sonntag bzw. Samstag des Wochenendes */
  day: string;
  from: number;
  to: number;
  trains: PeriodTrain[];
  /** nur Wochenende: Züge nach Abstell- und Abfahrtstag */
  groups?: { id: WeekendGroup; trains: PeriodTrain[] }[];
}

const H = 3_600_000;

/** Zeitfenster für die Anzeige (Balken): Nacht 18:00 → 08:00 · tagsüber 05:00–22:00 · Samstag/Sonntag bis 08:00 am Folgetag · Wochenende Sa 00:00 → Mo 12:00 */
export function periodWindow(kind: PeriodKind, day: string): [number, number] {
  if (kind === "naechte") return [dayStart(day) + 18 * H, dayStart(addDays(day, 1)) + 8 * H];
  if (kind === "tag") return [dayStart(day) + 5 * H, dayStart(day) + 22 * H];
  if (kind === "samstag" || kind === "sonntag") return [dayStart(day), dayStart(addDays(day, 1)) + 8 * H];
  return [dayStart(day), dayStart(addDays(day, 2)) + 12 * H];
}

const groupTrains = (list: Stay[]): PeriodTrain[] => {
  const trains = new Map<string, PeriodTrain>();
  for (const s of [...list].sort((x, y) => x.start - y.start)) {
    const k = s.entry.train_number ? `${s.entry.service_date}|${s.entry.train_number}` : s.key;
    const t = trains.get(k) ?? { key: k, train: s.entry.train_number || null, line: s.entry.line_id, stays: [], start: s.start };
    t.stays.push(s);
    trains.set(k, t);
  }
  return [...trains.values()].sort((x, y) => x.start - y.start);
};

/** Betriebstag: Fahrten nach Mitternacht gehören zum Vortag (die Nacht Fr → Sa zählt nicht zum Samstag) */
const serviceDay = (s: Stay) => s.entry.service_date || dayKey(s.start);

/**
 * Was stand wann an einem Standort, neueste zuerst.
 * - Nächte (Abende Mo–Fr): wer zwischen 18:00 und 08:00 dort stand.
 * - Tagsüber (jeder Tag): zwischen 06:00 und 18:00 abgestellt und vor 22:00 nachweislich wieder weg.
 * - Samstag / Sonntag: an diesem Betriebstag abgestellt.
 * - Wochenende: am Samstag oder Sonntag abgestellt und über Nacht geblieben, nach Abstell- und Abfahrtstag gruppiert.
 * Unbekannte Abholung zählt nur zum Zeitpunkt der Ankunft, damit ein Zug nicht in spätere Zeiträume rutscht.
 */
export function stationPeriods(stays: Stay[], kind: PeriodKind, from: number, now: number): Period[] {
  const out: Period[] = [];
  const until = (s: Stay) => (s.end != null ? s.end : s.endKind === "ongoing" ? Math.max(s.start, now) : s.start);
  for (let d = dayKey(now); dayStart(addDays(d, 1)) > from; d = addDays(d, -1)) {
    const wd = weekdayOf(d);
    if ((kind === "naechte" && wd > 5) || ((kind === "samstag" || kind === "wochenende") && wd !== 6) || (kind === "sonntag" && wd !== 7)) continue;
    const [a, b] = periodWindow(kind, d);
    if (kind !== "wochenende" && a > now) continue;
    if (kind === "wochenende" && dayStart(d) > now) continue;
    if (kind === "wochenende") {
      const sun = addDays(d, 1);
      const mon = addDays(d, 2);
      const groups = new Map<WeekendGroup, Stay[]>(WEEKEND_GROUPS.map((g) => [g.id, []]));
      for (const s of stays) {
        const sd = serviceDay(s);
        if (sd !== d && sd !== sun) continue;
        const endDay = s.endKind === "exact" ? dayKey(s.end!) : s.endKind === "ongoing" ? null : s.end != null ? dayKey(s.end) : null;
        // am selben Tag wieder weg: kein Wochenend-Aufenthalt (steht unter Samstag bzw. Sonntag)
        if (s.endKind === "exact" && endDay === dayKey(s.start)) continue;
        if (s.endKind === "upper") {
          if (endDay === dayKey(s.start)) continue;
          groups.get("unklar")!.push(s);
        } else if (s.endKind === "exact") {
          const g: WeekendGroup | null = sd === d ? (endDay === mon ? "sa-mo" : endDay === sun ? "sa-so" : null) : endDay === mon ? "so-mo" : null;
          if (g) groups.get(g)!.push(s);
        } else if (s.endKind === "ongoing") {
          groups.get(sd === d ? (now >= dayStart(mon) ? "sa-mo" : "sa-so") : "so-mo")!.push(s);
        }
      }
      const gs = WEEKEND_GROUPS.map((g) => ({ id: g.id, trains: groupTrains(groups.get(g.id)!) }));
      out.push({ day: d, from: a, to: b, trains: gs.flatMap((g) => g.trains), groups: gs });
      continue;
    }
    const hits = stays.filter((s) =>
      kind === "samstag" || kind === "sonntag"
        ? serviceDay(s) === d
        : kind === "tag"
          ? s.start >= dayStart(d) + 6 * H && s.start < dayStart(d) + 18 * H && s.endKind !== "ongoing" && until(s) < dayStart(d) + 22 * H
          : s.start < b && (until(s) > a || (s.start >= a && s.start < b)),
    );
    out.push({ day: d, from: a, to: b, trains: groupTrains(hits) });
  }
  return out;
}

// ------------------------------------------------------------------ Regelmäßigkeit (Analyse)

export interface RegHit {
  /** Betriebstag */
  day: string;
  /** Ankunft in Minuten ab Mitternacht des Betriebstags (nach Mitternacht > 1440) */
  m: number;
  /** weitere Züge im selben Zeitfenster an diesem Tag */
  more: number;
  train: string | null;
  stay: Stay;
}

export interface Regularity {
  id: string;
  /** früheste, typische (Median) und späteste Ankunft im Fenster */
  from: number;
  typical: number;
  to: number;
  /** je Betriebstag ein Treffer, nach Tag sortiert */
  hits: RegHit[];
  /** je Wochentag (1 = Montag): Tage mit Treffer und Tage mit Scans */
  byWd: { wd: number; hits: number; of: number }[];
  /** typische Weiterfahrt (Median der beobachteten Abfahrten), Minuten ab Mitternacht des Betriebstags */
  depart: number | null;
  departSeen: number;
  pattern: "werktags" | "wochentage" | "vereinzelt";
  /** Wochentage mit mindestens zwei Treffern */
  wds: number[];
}

/** Betriebstag: Fahrten nach Mitternacht gehören zum Vortag */
const opDay = (s: Stay) => s.entry.service_date || dayKey(s.start);

/** Tage (Betriebstage), an denen überhaupt etwas erfasst wurde: nur dort kann ein fehlender Treffer etwas bedeuten */
export function observedDays(all: Stay[], from: number, now: number): Set<string> {
  return new Set(all.filter((s) => s.start >= from && s.start <= now).map(opDay));
}

/**
 * Regelmäßige Abstellungen an einem Standort: Ankünfte zu ähnlicher Uhrzeit (Fenster höchstens 2 × Toleranz)
 * an mehreren Tagen. Zug- und Fahrzeugnummer spielen keine Rolle, ein Doppelzug zählt einmal.
 * „werktags“: an mindestens 4 verschiedenen Werktagen und an mindestens 60 % der erfassten Werktage.
 * „wochentage“: an einzelnen Wochentagen in mindestens zwei Wochen (z. B. jeden Donnerstag).
 */
export function regularities(all: Stay[], station: string, from: number, now: number, tolMin: number): Regularity[] {
  const seen = observedDays(all, from, now);
  const first = new Map<string, Stay>();
  for (const s of all) {
    if (s.station !== station || s.startKind !== "exact" || s.start < from || s.start > now) continue;
    const k = trainKey(s);
    const x = first.get(k);
    if (!x || s.start < x.start) first.set(k, s);
  }
  const pts = [...first.values()]
    .map((s) => ({ s, day: opDay(s), m: Math.round((s.start - dayStart(opDay(s))) / MIN) }))
    .sort((a, b) => a.m - b.m || a.s.start - b.s.start);
  const out: Regularity[] = [];
  let cur: typeof pts = [];
  const flush = () => {
    const days = new Map<string, RegHit>();
    for (const p of [...cur].sort((a, b) => a.s.start - b.s.start)) {
      const h = days.get(p.day);
      if (h) h.more++;
      else days.set(p.day, { day: p.day, m: p.m, more: 0, train: p.s.entry.train_number || null, stay: p.s });
    }
    cur = [];
    if (days.size < 2) return;
    const hits = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
    const ms = hits.map((h) => h.m).sort((a, b) => a - b);
    const byWd = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
      wd,
      hits: hits.filter((h) => weekdayOf(h.day) === wd).length,
      of: [...seen].filter((d) => weekdayOf(d) === wd).length,
    }));
    const work = byWd.slice(0, 5);
    const workHits = work.reduce((n, x) => n + x.hits, 0);
    const workOf = work.reduce((n, x) => n + x.of, 0);
    const wds = byWd.filter((x) => x.hits >= 2).map((x) => x.wd);
    const pattern = work.filter((x) => x.hits > 0).length >= 4 && workOf > 0 && workHits / workOf >= 0.6 ? "werktags" : wds.length ? "wochentage" : "vereinzelt";
    const deps = hits
      .map((h) => h.stay)
      .filter((s) => s.endKind === "exact")
      .map((s) => Math.round((s.end! - dayStart(opDay(s))) / MIN))
      .sort((a, b) => a - b);
    out.push({
      id: `${station}@${ms[0]}`,
      from: ms[0],
      typical: ms[Math.floor((ms.length - 1) / 2)],
      to: ms[ms.length - 1],
      hits,
      byWd,
      depart: deps.length ? deps[Math.floor((deps.length - 1) / 2)] : null,
      departSeen: deps.length,
      pattern,
      wds,
    });
  };
  for (const p of pts) {
    if (cur.length && p.m - cur[0].m > 2 * tolMin) flush();
    cur.push(p);
  }
  flush();
  const rank = { werktags: 0, wochentage: 1, vereinzelt: 2 };
  return out.sort((a, b) => rank[a.pattern] - rank[b.pattern] || b.hits.length - a.hits.length || a.typical - b.typical);
}

/** Wochen (Montage) von „from“ bis „now“, neueste zuletzt */
export function weeksBetween(from: number, now: number): string[] {
  const out: string[] = [];
  for (let w = weekOf(dayKey(from)); w <= weekOf(dayKey(now)); w = addDays(w, 7)) out.push(w);
  return out;
}

/** Regelmäßigkeit, die zu einer gemerkten Uhrzeit passt: Fenster (± Toleranz) enthält die Minute, nächste typische Zeit zuerst */
export function matchRegularity(regs: Regularity[], minute: number, tolMin: number): Regularity | null {
  const fit = regs.filter((r) => minute >= r.from - tolMin && minute <= r.to + tolMin);
  return fit.sort((a, b) => Math.abs(a.typical - minute) - Math.abs(b.typical - minute))[0] ?? null;
}
