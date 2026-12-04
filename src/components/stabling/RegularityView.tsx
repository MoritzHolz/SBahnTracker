"use client";

/**
 * Analyse: Wird an einem Standort regelmäßig zur selben Uhrzeit abgestellt? Werktags jeden Abend, jeden Donnerstag,
 * oder nur vereinzelt. Zug- und Fahrzeugnummern spielen keine Rolle; gezeigt wird je Woche und Wochentag die Ankunft.
 */
import { useMemo, useState } from "react";
import { addDays, dayKey, fmtDay } from "@/lib/stabling";
import { WEEKDAYS, WEEKDAYS_SHORT, type Stay } from "@/lib/stablingModel";
import { hhmm, observedDays, periodStart, regularities, weeksBetween, type Regularity } from "@/lib/stablingProfile";
import { C } from "./shared";
import { stationList, StationPicker } from "./StationView";

const TOLS = [15, 30, 60] as const;
const DAYS = 30;

const date = (d: string) => fmtDay(`${d}T12:00:00Z`).slice(3);
const arrText = (m: number) => `${hhmm(m)}${m >= 1440 ? " (nach Mitternacht)" : ""}`;
const depText = (m: number) => `${hhmm(m)} Uhr${m >= 2880 ? " (übernächster Tag)" : m >= 1440 ? " am nächsten Morgen" : ""}`;

function sentence(r: Regularity): string {
  if (r.pattern === "werktags") {
    const w = r.byWd.slice(0, 5);
    return `Werktags meistens: an ${w.reduce((n, x) => n + x.hits, 0)} von ${w.reduce((n, x) => n + x.of, 0)} erfassten Werktagen (Mo–Fr).`;
  }
  if (r.pattern === "wochentage")
    return r.wds
      .map((wd) => {
        const x = r.byWd[wd - 1];
        return `${WEEKDAYS[wd - 1]}s in ${x.hits} von ${x.of} Wochen`;
      })
      .join(", ") + ".";
  return `An ${r.hits.length} Tagen, aber nie zweimal am selben Wochentag.`;
}

interface Props {
  stays: Stay[];
  loaded: boolean;
  now: number;
  station: string | null;
  setStation: (id: string) => void;
}

export function RegularityView({ stays, loaded, now, station, setStation }: Props) {
  const [tol, setTol] = useState<(typeof TOLS)[number]>(30);
  const list = useMemo(() => stationList(stays), [stays]);
  const current = list.find((x) => x.id === station) ?? null;
  const from = periodStart(now, DAYS);
  const regs = useMemo(() => (current ? regularities(stays, current.id, from, now, tol) : []), [stays, current, from, now, tol]);
  const seen = useMemo(() => observedDays(stays, from, now), [stays, from, now]);
  const weeks = weeksBetween(from, now);
  const main = regs.filter((r) => r.pattern !== "vereinzelt");
  const rest = regs.filter((r) => r.pattern === "vereinzelt");
  const seg = (on: boolean) => `rounded-md px-3 py-2 text-[13px] compact:py-2.5 ${on ? "bg-white/[0.1] font-medium text-fg" : "text-muted hover:text-fg"}`;

  return (
    <div className="space-y-4">
      <StationPicker list={list} loaded={loaded} station={station} setStation={setStation} />
      {current && (
        <section aria-labelledby="reg-h" className="space-y-2">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
            <h2 id="reg-h" className="text-[18px] font-semibold tracking-tight">Regelmäßig in {current.name}?</h2>
            <div role="group" aria-label="Wie ähnlich die Uhrzeit sein muss" className="flex items-center gap-1 rounded-lg border border-line p-1 sm:ml-auto">
              <span className="px-2 text-[12px] text-faint">Uhrzeit</span>
              {TOLS.map((t) => (
                <button key={t} aria-pressed={tol === t} onClick={() => setTol(t)} className={`${seg(tol === t)} tnum whitespace-nowrap max-sm:flex-1`}>
                  ±{t} min
                </button>
              ))}
            </div>
          </div>
          <p className="text-[12.5px] text-muted">
            Zu welcher Uhrzeit hier an mehreren Tagen abgestellt wurde, egal welcher Zug. Die Tabelle zeigt je Woche und Wochentag die Ankunft. So siehst du, ob es werktags jeden Abend passiert oder zum Beispiel jeden Donnerstag. Ausgewertet: letzte {DAYS} Tage.
          </p>

          {main.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[13px] text-muted">
              Noch keine Regelmäßigkeit erkennbar. Dafür braucht es mindestens zwei Wochen mit Abstellungen am selben Wochentag zu ähnlicher Uhrzeit.
            </p>
          ) : (
            <ul className="space-y-2">
              {main.map((r) => (
                <Card key={r.id} r={r} weeks={weeks} seen={seen} now={now} />
              ))}
            </ul>
          )}
          {rest.length > 0 && (
            <details className="rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 text-[13px] text-muted">
                Ohne Muster: {rest.length} {rest.length === 1 ? "Uhrzeit" : "Uhrzeiten"} an mehreren Tagen, aber an verschiedenen Wochentagen
              </summary>
              <ul className="space-y-2 p-2">
                {rest.map((r) => (
                  <Card key={r.id} r={r} weeks={weeks} seen={seen} now={now} />
                ))}
              </ul>
            </details>
          )}
          <p className="text-[12px] text-faint">
            In der Tabelle: Uhrzeit = an diesem Tag zu dieser Zeit abgestellt (+1 = noch ein Zug). „–“ = an diesem Tag wurde gescannt, aber nichts zu dieser Zeit erkannt. Leer = an diesem Tag gab es keine Scans, also keine Aussage. Nach Mitternacht zählt noch zum Vortag (Betriebstag). Das ist ein Rückblick, keine Vorhersage.
          </p>
        </section>
      )}
    </div>
  );
}

function Card({ r, weeks, seen, now }: { r: Regularity; weeks: string[]; seen: Set<string>; now: number }) {
  const byDay = new Map(r.hits.map((h) => [h.day, h]));
  const today = dayKey(now);
  const color = r.pattern === "vereinzelt" ? "var(--muted)" : C.recur;
  return (
    <li className="rounded-lg border border-line">
      <div className="border-b border-line bg-raised px-3 py-2">
        <p className="text-[15px] font-semibold">
          Abgestellt gegen <span className="tnum">{hhmm(r.typical)}</span> Uhr
          <span className="tnum ml-2 text-[12.5px] font-normal text-muted">
            {r.from === r.to ? arrText(r.from) : `zwischen ${hhmm(r.from)} und ${arrText(r.to)}`}
          </span>
        </p>
        <p className="mt-0.5 text-[13px]" style={{ color }}>{sentence(r)}</p>
        {r.depart != null && (
          <p className="tnum text-[12.5px] text-muted">
            Weiter meist gegen {depText(r.depart)} <span className="text-faint">(aus {r.departSeen} beobachteten Abfahrten)</span>
          </p>
        )}
      </div>
      <div className="overflow-x-auto px-2 py-2">
        <table className="tnum w-full min-w-[320px] table-fixed border-separate border-spacing-0.5 text-center text-[12px]">
          <thead>
            <tr>
              <th className="w-11 text-left text-[10.5px] font-medium text-faint">Woche ab</th>
              {WEEKDAYS_SHORT.map((d, i) => (
                <th key={d} className="font-medium" style={{ color: r.wds.includes(i + 1) ? color : "var(--faint)" }}>
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w}>
                <td className="text-left text-[11px] text-faint">{date(w)}</td>
                {WEEKDAYS_SHORT.map((_, i) => {
                  const d = addDays(w, i);
                  const h = byDay.get(d);
                  if (h)
                    return (
                      <td key={d} className="rounded py-1 font-semibold" style={{ background: `${C.recur}26`, color: "var(--fg)" }} title={`${WEEKDAYS[i]} ${date(d)}: ${h.train ? `Zug ${h.train}, ` : ""}abgestellt ${hhmm(h.m)}`}>
                        {hhmm(h.m)}
                        {h.more > 0 && <span className="text-[10px] font-normal text-muted"> +{h.more}</span>}
                      </td>
                    );
                  if (d > today) return <td key={d} />;
                  return (
                    <td key={d} className={`rounded py-1 ${seen.has(d) ? "bg-white/[0.04] text-faint" : ""}`} title={seen.has(d) ? `${WEEKDAYS[i]} ${date(d)}: gescannt, nichts zu dieser Zeit` : `${WEEKDAYS[i]} ${date(d)}: keine Scans`}>
                      {seen.has(d) ? "–" : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </li>
  );
}
