"use client";

/**
 * Standorte: Was stand an einem Abstellort Nacht für Nacht, tagsüber, am Samstag, am Sonntag und übers
 * Wochenende, jeweils mit Abstellzeit und Weiterfahrt. Grundlage sind die letzten 7, 14 oder 30 Tage.
 */
import { useMemo, useState } from "react";
import type { Marks } from "@/hooks/useStablingUser";
import { addDays, dayStart, fmtDay } from "@/lib/stabling";
import { fmtTime } from "@/lib/time";
import { trainKey, weekdayOf, WEEKDAYS, WEEKDAYS_SHORT, type Stay } from "@/lib/stablingModel";
import { periodStart, periodWindow, RANGES, stationPeriods, WEEKEND_GROUPS, type Period, type PeriodKind, type PeriodTrain, type RangeDays } from "@/lib/stablingProfile";
import { LineBadge } from "@/components/ui/Badges";
import { blockBackground, durationText, endText, startText, type LineStyleFn } from "./shared";
import { TrainOutline } from "./TrainOutline";

export const PERIOD_TABS: [PeriodKind, string][] = [
  ["naechte", "Nächte Mo–Fr"],
  ["tag", "Tagsüber"],
  ["samstag", "Samstag"],
  ["sonntag", "Sonntag"],
  ["wochenende", "Wochenende"],
];
const PERIOD_HINT: Record<PeriodKind, string> = {
  naechte: "Jede Nacht von 18:00 bis 08:00 Uhr am nächsten Morgen: welche Züge dort standen, wann sie abgestellt wurden und wann sie wieder losfuhren.",
  tag: "Nur was tagsüber abgestellt wurde: zwischen 06:00 und 18:00 Uhr angekommen und vor 22:00 Uhr wieder weg, z. B. die Tagesabstellung an der Schwabstraße.",
  samstag: "Alle Züge, die am Samstag abgestellt wurden. Die Nacht von Freitag auf Samstag zählt noch zum Freitag (Betriebstag).",
  sonntag: "Alle Züge, die am Sonntag abgestellt wurden. Die Nacht von Samstag auf Sonntag zählt noch zum Samstag (Betriebstag).",
  wochenende: "Am Samstag oder Sonntag abgestellt und über Nacht geblieben, getrennt danach, wann sie weiterfuhren.",
};

const short = (day: string) => `${WEEKDAYS_SHORT[weekdayOf(day) - 1]} ${fmtDay(`${day}T12:00:00Z`).slice(3)}`;
const date = (day: string) => fmtDay(`${day}T12:00:00Z`).slice(3);
function periodTitle(kind: PeriodKind, day: string): string {
  if (kind === "naechte") return `${short(day)} → ${short(addDays(day, 1))}`;
  if (kind === "tag") return `${WEEKDAYS[weekdayOf(day) - 1]} ${date(day)}`;
  if (kind === "samstag") return `Samstag ${date(day)}`;
  if (kind === "sonntag") return `Sonntag ${date(day)}`;
  return `Sa ${date(day)} → Mo ${date(addDays(day, 2))}`;
}

/** Standorte mit Zahl der Züge (je Zug einmal) in den geladenen Tagen, häufigste zuerst */
export function stationList(stays: Stay[]): { id: string; name: string; n: number }[] {
  const m = new Map<string, { id: string; name: string; trains: Set<string> }>();
  for (const s of stays) {
    const x = m.get(s.station) ?? { id: s.station, name: s.stationName, trains: new Set<string>() };
    x.trains.add(trainKey(s));
    m.set(s.station, x);
  }
  return [...m.values()].map((x) => ({ id: x.id, name: x.name, n: x.trains.size })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "de"));
}

/** Standort-Auswahl als Knöpfe, häufigste zuerst (auch in der Analyse) */
export function StationPicker({ list, loaded, station, setStation }: { list: { id: string; name: string; n: number }[]; loaded: boolean; station: string | null; setStation: (id: string) => void }) {
  return (
    <section aria-labelledby="orte-h">
      <h2 id="orte-h" className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">Standort wählen</h2>
      {!loaded ? (
        <p className="mt-2 text-[13px] text-faint">Abstellungen werden geladen …</p>
      ) : list.length === 0 ? (
        <p className="mt-2 text-[13px] text-muted">In den letzten 30 Tagen wurde keine Abstellung erkannt.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {list.map((x) => (
            <button
              key={x.id}
              aria-pressed={x.id === station}
              onClick={() => setStation(x.id)}
              className={`rounded-md border px-2.5 py-1.5 text-[13px] compact:py-2 ${x.id === station ? "border-white/40 bg-white/[0.1] font-medium text-fg" : "border-line text-muted hover:text-fg"}`}
            >
              {x.name}
              <span className="tnum ml-1.5 text-[11.5px] text-faint" title="Züge in den letzten 30 Tagen">{x.n}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

interface Props {
  stays: Stay[];
  loaded: boolean;
  now: number;
  marks: Marks;
  lineStyle: LineStyleFn;
  station: string | null;
  setStation: (id: string) => void;
  kind: PeriodKind;
  setKind: (k: PeriodKind) => void;
  range: RangeDays;
  setRange: (d: RangeDays) => void;
}

export function StationView(p: Props) {
  const { stays, loaded, station, setStation, kind, setKind, range, setRange } = p;
  const list = useMemo(() => stationList(stays), [stays]);
  const current = list.find((x) => x.id === station) ?? null;
  const seg = (on: boolean) => `rounded-md px-3 py-2 text-[13px] compact:py-2.5 ${on ? "bg-white/[0.1] font-medium text-fg" : "text-muted hover:text-fg"}`;

  return (
    <div className="space-y-4">
      <StationPicker list={list} loaded={loaded} station={station} setStation={setStation} />

      {current && (
        <section aria-labelledby="zeit-h" className="space-y-2">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <h2 id="zeit-h" className="text-[18px] font-semibold tracking-tight">{current.name}</h2>
            <div role="group" aria-label="Zeitraum" className="flex gap-1 rounded-lg border border-line p-1 sm:ml-auto">
              {RANGES.map((d) => (
                <button key={d} aria-pressed={range === d} onClick={() => setRange(d)} className={`${seg(range === d)} tnum max-sm:flex-1`}>
                  {d} Tage
                </button>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Was anzeigen" className="scroll-thin flex gap-1 overflow-x-auto rounded-lg border border-line p-1">
            {PERIOD_TABS.map(([k, l]) => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={`${seg(kind === k)} shrink-0 whitespace-nowrap max-sm:flex-1`}>
                {l}
              </button>
            ))}
          </div>
          <Periods {...p} station={current.id} />
        </section>
      )}
    </div>
  );
}

function Periods({ stays, now, marks, lineStyle, station, kind, range }: Props & { station: string }) {
  /** nur ein Wochentag (Nächte: Abend, Tagsüber: Tag), 0 = alle */
  const [wd, setWd] = useState(0);
  const [hideShort, setHideShort] = useState(false);
  const here = useMemo(() => stays.filter((s) => s.station === station), [stays, station]);
  const from = periodStart(now, range);
  const all = useMemo(() => stationPeriods(here, kind, from, now), [here, kind, from, now]);
  const isShort = (x: Stay) => (x.endKind === "exact" || x.endKind === "upper") && x.end! - x.start < 2 * 3_600_000;
  const pick = kind === "naechte" ? [1, 2, 3, 4, 5] : kind === "tag" ? [1, 2, 3, 4, 5, 6, 7] : [];
  const day = pick.includes(wd) ? wd : 0;
  const drop = (ts: PeriodTrain[]) => (hideShort ? ts.filter((t) => !t.stays.every(isShort)) : ts);
  const periods = (day ? all.filter((x) => weekdayOf(x.day) === day) : all).map((pd) => ({
    ...pd,
    trains: drop(pd.trains),
    groups: pd.groups?.map((g) => ({ ...g, trains: drop(g.trains) })),
  }));

  return (
    <>
      {pick.length > 0 && (
        <div role="group" aria-label="Wochentag" className="scroll-thin flex gap-1 overflow-x-auto">
          {[0, ...pick].map((d) => (
            <button key={d} aria-pressed={day === d} onClick={() => setWd(d)} className={`shrink-0 rounded-md border px-2.5 py-1.5 text-[12.5px] ${day === d ? "border-white/40 bg-white/[0.08] text-fg" : "border-line text-muted hover:text-fg"}`}>
              {d === 0 ? (kind === "naechte" ? "alle Nächte" : "alle Tage") : kind === "naechte" ? `${WEEKDAYS_SHORT[d - 1]} → ${WEEKDAYS_SHORT[d % 7]}` : WEEKDAYS_SHORT[d - 1]}
            </button>
          ))}
        </div>
      )}
      <p className="text-[12.5px] text-muted">{PERIOD_HINT[kind]}</p>
      {kind !== "tag" && (
        <label className="inline-flex items-center gap-2 text-[12.5px] text-muted">
          <input type="checkbox" checked={hideShort} onChange={(e) => setHideShort(e.target.checked)} className="h-4 w-4 accent-[#c4a7ff]" />
          kurze Aufenthalte unter 2 Stunden ausblenden
        </label>
      )}

      {periods.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[13px] text-muted">Im gewählten Zeitraum liegt noch kein solcher Tag.</p>
      ) : (
        <ul className="space-y-2">
          {periods.map((pd) => (
            <li key={pd.day} className="rounded-lg border border-line">
              <div className="flex items-baseline justify-between gap-2 border-b border-line bg-raised px-3 py-2">
                <span className="tnum text-[14px] font-semibold">{periodTitle(kind, pd.day)}</span>
                <span className="text-[12.5px] text-muted">{pd.trains.length === 0 ? "kein Zug erkannt" : `${pd.trains.length} ${pd.trains.length === 1 ? "Zug" : "Züge"}`}</span>
              </div>
              {pd.groups ? (
                pd.groups
                  .filter((g) => g.trains.length > 0)
                  .map((g) => {
                    const meta = WEEKEND_GROUPS.find((x) => x.id === g.id)!;
                    return (
                      <div key={g.id} className="border-b border-line last:border-b-0">
                        <p className="px-3 pt-2 text-[12.5px] font-medium" style={{ color: g.id === "unklar" ? "var(--muted)" : "var(--fg)" }}>
                          {meta.label}
                          <span className="tnum ml-1.5 font-normal text-faint">{g.trains.length}</span>
                          {meta.hint && <span className="block text-[11.5px] font-normal text-faint">{meta.hint}</span>}
                        </p>
                        <TrainList trains={g.trains} pd={pd} kind={kind} now={now} marks={marks} lineStyle={lineStyle} />
                      </div>
                    );
                  })
              ) : (
                pd.trains.length > 0 && <TrainList trains={pd.trains} pd={pd} kind={kind} now={now} marks={marks} lineStyle={lineStyle} />
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-faint">
        Im Umriss steht an jedem Ende die Nummer dieses Zugkopfs. Welcher Kopf in Fahrtrichtung vorne war, ist nicht bekannt. Doppelzüge stehen als ein Zug da.
        „spätestens“: Die Abfahrt wurde nicht gelesen, der Zug wurde aber zu dieser Zeit woanders wieder gesehen. „kein Zug erkannt“ heißt nicht sicher leer: Ohne Scans entsteht kein Eintrag.
        Ein Klick auf ein Fahrzeug markiert es als Favorit.
      </p>
    </>
  );
}

function TrainList({ trains, pd, kind, now, marks, lineStyle }: { trains: PeriodTrain[]; pd: Period; kind: PeriodKind; now: number; marks: Marks; lineStyle: LineStyleFn }) {
  return (
    <ul className="divide-y divide-[var(--line)]">
      {trains.map((t) => {
        const same = t.stays.every((x) => x.start === t.stays[0].start && x.end === t.stays[0].end && x.endKind === t.stays[0].endKind);
        const rows = same ? [t.stays] : t.stays.map((x) => [x]);
        const ls = lineStyle(t.line);
        return (
          <li key={t.key} className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
              <span className="tnum font-semibold">{t.train ? `Zug ${t.train}` : "Zug ?"}</span>
              <LineBadge id={t.line} {...ls} size="sm" />
              {t.stays.length > 1 && <span className="text-[11.5px] text-faint">{same ? (t.stays.length === 2 ? "Doppelzug" : "Dreifachzug") : `${t.stays.length} Teile, getrennt abgeholt`}</span>}
            </div>
            {rows.map((group) => {
              const x = group[0];
              return (
                <div key={x.key}>
                <div className="mt-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                  <TrainOutline vehicles={group.flatMap((g) => g.vehicles)} marks={marks} color={ls.color} />
                  <div className="tnum flex min-w-0 flex-1 items-baseline justify-between gap-3 text-[13.5px] max-sm:w-full">
                    <span>
                      <span className="text-faint">abgestellt </span>
                      <b>{startText(x)}</b>
                      <span className="text-faint"> · {x.endKind === "exact" ? "losgefahren " : ""}</span>
                      <b>{endText(x, now)}</b>
                    </span>
                    <span className="shrink-0 text-[13px] font-medium">{durationText(x, now)}</span>
                  </div>
                </div>
                <Trace s={x} />
                </div>
              );
            })}
            <WindowBar pd={pd} kind={kind} stays={t.stays} now={now} />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Woher wir das Ende kennen: bei „spätestens“ wann der Zug dort zuletzt gesehen wurde (Ankunft) und wo er wieder
 * auftauchte, bei beobachteter Abfahrt die Fahrt, mit der er weiterfuhr.
 */
function Trace({ s }: { s: Stay }) {
  const e = s.entry;
  const next = (line?: string | null, nr?: string | null, dest?: string | null) =>
    [line, nr ? `Zug ${nr}` : null].filter(Boolean).join(" ") + (dest ? ` nach ${dest}` : "");
  if (s.endKind === "upper" && e.seen_again_at) {
    const run = next(e.next_line_id, e.next_train_number, e.next_destination);
    return (
      <p className="tnum mt-1 rounded-md bg-white/[0.035] px-2 py-1.5 text-[12.5px] leading-relaxed text-muted">
        
        <span className="text-faint">zuletzt gesehen </span>
        <b className="font-medium text-fg">{startText(s)}</b> in {s.stationName}
        {e.arr_platform ? ` (Gleis ${e.arr_platform})` : ""}, bei der Ankunft
        <br />
        <span className="text-faint">wieder aufgetaucht </span>
        <b className="font-medium text-fg">{fmtDay(Date.parse(e.seen_again_at))} {fmtTime(e.seen_again_at)}</b>
        {e.seen_again_station ? <> in <b className="font-medium text-fg">{e.seen_again_station}</b></> : ""}
        {run ? ` als ${run}` : ""}
        {e.seen_again_station && e.seen_again_station !== s.stationName && <span className="block text-[11.5px] text-faint">Wann und wie er dorthin kam, wurde nicht gelesen.</span>}
      </p>
    );
  }
  if (s.endKind === "exact" && (e.dep_train_number || e.dep_destination)) {
    return (
      <p className="tnum mt-1 text-[12px] text-faint">
        weiter als {next(e.dep_line_id, e.dep_train_number, e.dep_destination)}
        {e.dep_platform ? ` (Gleis ${e.dep_platform})` : ""}
      </p>
    );
  }
  if (s.endKind === "unknown") return <p className="mt-1 text-[12px] text-faint">Abfahrt nicht gelesen und danach nicht wieder gesehen.</p>;
  return null;
}

/** schmaler Balken über das Fenster: wann der Zug in diesem Zeitraum dort stand */
function WindowBar({ pd, kind, stays, now }: { pd: Period; kind: PeriodKind; stays: Stay[]; now: number }) {
  const [a, b] = periodWindow(kind, pd.day);
  const pct = (t: number) => `${((Math.min(Math.max(t, a), b) - a) / (b - a)) * 100}%`;
  const ticks: number[] = [];
  for (let t = dayStart(pd.day); t <= b; t += 6 * 3_600_000) if (t >= a) ticks.push(t);
  return (
    <div aria-hidden className="relative mt-2 h-2 rounded-full bg-white/[0.05]">
      {ticks.map((t) => (
        <span key={t} className="absolute inset-y-0 border-l border-line" style={{ left: pct(t) }} />
      ))}
      {stays.map((s) => {
        const end = s.end ?? (s.endKind === "ongoing" ? now : s.start);
        return <span key={s.key} className="absolute inset-y-0 rounded-full" style={{ left: pct(s.start), width: `max(4px, calc(${pct(end)} - ${pct(s.start)}))`, background: blockBackground(s) }} />;
      })}
    </div>
  );
}
