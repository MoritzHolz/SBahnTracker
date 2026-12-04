"use client";

/**
 * Analyse: Wird an einem Standort regelmäßig zur selben Uhrzeit abgestellt? Werktags jeden Abend, jeden Donnerstag,
 * oder nur vereinzelt. Zug- und Fahrzeugnummern spielen keine Rolle; gezeigt wird je Woche und Wochentag die Ankunft.
 */
import { useMemo, useState } from "react";
import { addDays, dayKey, fmtDay } from "@/lib/stabling";
import { WEEKDAYS, WEEKDAYS_SHORT, type Stay } from "@/lib/stablingModel";
import { hhmm, matchRegularity, observedDays, periodStart, regularities, weeksBetween, type Regularity } from "@/lib/stablingProfile";
import type { FavoriteTimes } from "@/hooks/useStablingUser";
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
  favs: FavoriteTimes;
}

export function RegularityView({ stays, loaded, now, station, setStation, favs }: Props) {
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
          <ReadingHelp />

          {main.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-[13px] text-muted">
              Noch keine Regelmäßigkeit erkennbar. Dafür braucht es mindestens zwei Wochen mit Abstellungen am selben Wochentag zu ähnlicher Uhrzeit.
            </p>
          ) : (
            <ul className="space-y-2">
              {main.map((r) => (
                <Card key={r.id} r={r} weeks={weeks} seen={seen} now={now} fav={{ favs, station: current.id, stationName: current.name, tol }} />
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
                  <Card key={r.id} r={r} weeks={weeks} seen={seen} now={now} fav={{ favs, station: current.id, stationName: current.name, tol }} />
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

/** Merken einer Uhrzeit: Standort, typische Ankunft und Toleranz */
export interface FavCtx {
  favs: FavoriteTimes;
  station: string;
  stationName: string;
  tol: number;
}

function ReadingHelp() {
  return (
    <details className="rounded-lg border border-line bg-raised text-[12.5px] leading-relaxed text-muted">
      <summary className="cursor-pointer px-3 py-2 font-medium text-fg">So liest du die Analyse</summary>
      <div className="space-y-2 px-3 pb-3">
        <p>
          <b className="text-fg">Jede Karte ist eine Uhrzeit</b>, zu der hier an mehreren Tagen ein Zug abgestellt wurde. Welcher Zug oder welches Fahrzeug, ist egal. Ganz oben steht die typische Ankunft, daneben die früheste und späteste.
        </p>
        <p>
          <b className="text-fg">Der grüne Satz</b> sagt, wie regelmäßig es war:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>„Werktags meistens: an 7 von 10 erfassten Werktagen“ = von den 10 Werktagen mit Scans wurde an 7 zu dieser Zeit abgestellt.</li>
          <li>„Donnerstags in 2 von 2 Wochen“ = an beiden Donnerstagen mit Scans, an anderen Tagen nicht unbedingt.</li>
          <li>Ohne Muster (unten eingeklappt) = mehrere Tage, aber jeder Wochentag nur einmal.</li>
        </ul>
        <p>
          <b className="text-fg">Die Tabelle</b> hat eine Zeile je Woche und eine Spalte je Wochentag. Lies <b className="text-fg">eine Spalte von oben nach unten</b>: Steht zum Beispiel unter „Do“ in jeder Woche etwa 21:00, kommt donnerstags immer um diese Zeit ein Zug. Lies <b className="text-fg">eine Zeile von links nach rechts</b>: Steht dort Mo bis Fr eine ähnliche Zeit, passiert es jeden Werktag.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><span className="rounded px-1 font-semibold text-fg" style={{ background: `${C.recur}26` }}>20:36</span> = an diesem Tag um 20:36 abgestellt, „+1“ = noch ein Zug im selben Zeitraum.</li>
          <li>„–“ = an diesem Tag wurde gescannt, aber nichts zu dieser Zeit erkannt. Das spricht gegen eine Regel.</li>
          <li>Leeres Feld = an diesem Tag gab es keine Scans. Das sagt nichts aus.</li>
          <li>Grün hervorgehobene Wochentage im Kopf = dort kam es in mindestens zwei Wochen vor.</li>
        </ul>
        <p>
          <b className="text-fg">„Weiter meist gegen …“</b> ist die mittlere beobachtete Abfahrt dieser Züge. <b className="text-fg">±15/30/60 min</b> legt fest, wie nah die Ankünfte beieinander liegen müssen, um als dieselbe Uhrzeit zu gelten.
        </p>
        <p>
          Mit <span style={{ color: C.marked }}>☆</span> merkst du dir eine Uhrzeit. Sie steht dann unter „Favoriten“ und wird dort mit den neuesten Daten neu ausgewertet. Alles ist ein Rückblick, keine Vorhersage.
        </p>
      </div>
    </details>
  );
}

export function Card({ r, weeks, seen, now, fav }: { r: Regularity; weeks: string[]; seen: Set<string>; now: number; fav?: FavCtx }) {
  const byDay = new Map(r.hits.map((h) => [h.day, h]));
  const today = dayKey(now);
  const color = r.pattern === "vereinzelt" ? "var(--muted)" : C.recur;
  return (
    <li className="rounded-lg border border-line">
      <div className="border-b border-line bg-raised px-3 py-2">
        <p className="flex items-start gap-2 text-[15px] font-semibold">
          <span className="min-w-0 flex-1">
          Abgestellt gegen <span className="tnum">{hhmm(r.typical)}</span> Uhr
          <span className="tnum ml-2 text-[12.5px] font-normal text-muted">
            {r.from === r.to ? arrText(r.from) : `zwischen ${hhmm(r.from)} und ${arrText(r.to)}`}
          </span>
          </span>
          {fav && <FavButton r={r} {...fav} />}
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

function FavButton({ r, favs, station, stationName, tol }: { r: Regularity } & FavCtx) {
  const hit = favs.find(station, r.typical);
  const label = hit ? `Gemerkte Zeit ${hhmm(r.typical)} Uhr entfernen` : `Zeit ${hhmm(r.typical)} Uhr in ${stationName} merken`;
  return (
    <button
      type="button"
      aria-pressed={!!hit}
      aria-label={label}
      title={label}
      onClick={() => (hit ? void favs.remove(hit.id) : void favs.add({ station_id: station, station_name: stationName, minute: r.typical, tolerance: tol }))}
      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-[12.5px] font-medium compact:h-10"
      style={{ borderColor: hit ? `${C.marked}80` : "var(--line)", color: hit ? C.marked : "var(--muted)" }}
    >
      {hit ? "★ gemerkt" : "☆ merken"}
    </button>
  );
}

/** Favoriten: gemerkte Uhrzeiten, jedes Mal mit den neuesten Daten neu ausgewertet */
export function FavoriteTimesSection({ stays, now, favs }: { stays: Stay[]; now: number; favs: FavoriteTimes }) {
  const from = periodStart(now, DAYS);
  const seen = useMemo(() => observedDays(stays, from, now), [stays, from, now]);
  const weeks = weeksBetween(from, now);
  return (
    <section aria-labelledby="favt-h" className="space-y-2">
      <h2 id="favt-h" className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">Gemerkte Zeiten</h2>
      {favs.error && <p role="alert" className="text-[13px] text-bad">{favs.error}</p>}
      {!favs.loaded ? (
        <p className="text-[13px] text-faint">Wird geladen …</p>
      ) : favs.list.length === 0 ? (
        <p className="rounded-lg border border-line px-4 py-5 text-center text-[13px] text-muted">
          Noch keine Zeit gemerkt. In der „Analyse“ kannst du bei jeder Uhrzeit auf <span style={{ color: C.marked }}>☆ merken</span> tippen.
        </p>
      ) : (
        <ul className="space-y-3">
          {favs.list.map((f) => {
            const r = matchRegularity(regularities(stays, f.station_id, from, now, f.tolerance), f.minute, f.tolerance);
            return (
              <li key={f.id}>
                <div className="mb-1 flex items-center gap-2">
                  <span className="text-[14px] font-semibold">
                    {f.station_name} · gegen <span className="tnum">{hhmm(f.minute)}</span> Uhr
                  </span>
                  <span className="text-[12px] text-faint">±{f.tolerance} min</span>
                  <button
                    type="button"
                    onClick={() => void favs.remove(f.id)}
                    className="ml-auto h-8 rounded-md border border-line px-2 text-[12.5px] text-muted hover:text-fg compact:h-10"
                    aria-label={`Gemerkte Zeit ${f.station_name} ${hhmm(f.minute)} Uhr entfernen`}
                  >
                    Entfernen
                  </button>
                </div>
                {r ? (
                  <ul>
                    <Card r={r} weeks={weeks} seen={seen} now={now} />
                  </ul>
                ) : (
                  <p className="rounded-lg border border-dashed border-line px-4 py-4 text-[13px] text-muted">
                    In den letzten {DAYS} Tagen wurde zu dieser Zeit an höchstens einem Tag abgestellt. Kein Muster mehr erkennbar.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
