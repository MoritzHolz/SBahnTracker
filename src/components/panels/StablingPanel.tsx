"use client";

/**
 * Abstellungen: zwei Ansichten auf dieselben Daten der letzten 30 Tage.
 * „Standorte“ zeigt je Abstellort Nacht für Nacht, tagsüber, Samstag, Sonntag und Wochenende,
 * „Analyse“ regelmäßige Abstellzeiten, „Favoriten“ die markierten Fahrzeuge.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MarkedView } from "@/components/stabling/MarkedView";
import { FavoriteTimesSection, RegularityView } from "@/components/stabling/RegularityView";
import { C, type LineStyleFn } from "@/components/stabling/shared";
import { PERIOD_TABS, stationList, StationView } from "@/components/stabling/StationView";
import { DataBadge } from "@/components/ui/Badges";
import { useNow } from "@/hooks/useLiveData";
import { useScannerStatus } from "@/hooks/useScanner";
import { useFavoriteTimes, useMarks } from "@/hooks/useStablingUser";
import { fetchLines, lineColor, lineTextColor, type Line } from "@/lib/api";
import { fetchStablingRecent, type StablingEntry } from "@/lib/stabling";
import { toStays } from "@/lib/stablingModel";
import { RANGES, type PeriodKind, type RangeDays } from "@/lib/stablingProfile";
import { fmtRelative, fmtTime } from "@/lib/time";
import { AppNav } from "./StatusBar";

const REFRESH_MS = 5 * 60_000;

type Tab = "standorte" | "analyse" | "favoriten";
const TABS: [Tab, string][] = [
  ["standorte", "Standorte"],
  ["analyse", "Analyse"],
  ["favoriten", "Favoriten"],
];

/** Ansicht, Standort, Zeitraum und Tage in der Adresse (Neuladen, Teilen, Zurück-Taste) */
function readUrl() {
  if (typeof window === "undefined") return {};
  const q = new URLSearchParams(window.location.search);
  const a = q.get("ansicht");
  const tab = TABS.find(([k]) => k === a)?.[0];
  const t = Number(q.get("tage"));
  const range = (RANGES as readonly number[]).includes(t) ? (t as RangeDays) : undefined;
  const z = q.get("zeit");
  const kind = PERIOD_TABS.some(([k]) => k === z) ? (z as PeriodKind) : undefined;
  return { tab, station: q.get("ort") ?? undefined, range, kind };
}

export function StablingPanel() {
  const now = useNow(30_000);
  const [init] = useState(readUrl);
  const [tab, setTab] = useState<Tab>(init.tab ?? "standorte");
  const [station, setStation] = useState<string | null>(init.station ?? null);
  const [kind, setKind] = useState<PeriodKind>(init.kind ?? "naechte");
  const [range, setRange] = useState<RangeDays>(init.range ?? 14);
  const [recent, setRecent] = useState<{ entries: StablingEntry[]; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Map<string, Line>>(() => new Map());
  const { status: scanner } = useScannerStatus(60_000);
  const marks = useMarks();
  const favs = useFavoriteTimes();

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchStablingRecent(Date.now()).then(
        (r) => {
          if (!alive) return;
          setRecent({ entries: r.entries, at: Date.now() });
          setError(null);
        },
        (e: Error) => alive && setError(e.message),
      );
    const refresh = () => document.visibilityState !== "hidden" && void load();
    void load();
    const id = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    fetchLines().then((l) => setLines(new Map(l.map((x) => [x.id, x]))), () => {});
  }, []);

  const stays = useMemo(() => toStays(recent?.entries ?? []), [recent]);
  // ohne Auswahl den Standort mit den meisten Zügen zeigen
  const shown = station ?? stationList(stays)[0]?.id ?? null;

  useEffect(() => {
    const q = new URLSearchParams();
    q.set("ansicht", tab);
    if (station && tab !== "favoriten") q.set("ort", station);
    if (tab === "standorte") {
      q.set("zeit", kind);
      q.set("tage", String(range));
    }
    window.history.replaceState(null, "", `${window.location.pathname}?${q}`);
  }, [tab, station, kind, range]);

  const lineStyle: LineStyleFn = useCallback((id) => ({ color: lineColor(lines, id), textColor: lineTextColor(lines, id) }), [lines]);

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <header className="sticky top-0 z-20 border-b border-line bg-[var(--panel)] backdrop-blur-md">
        <div className="page-x mx-auto max-w-6xl py-3 compact:py-1.5 compact:pt-[calc(0.375rem+env(safe-area-inset-top))]">
          <AppNav active="abstellungen" />
        </div>
      </header>

      <div className="page-x page-b mx-auto max-w-6xl pt-6 compact:pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight">Abstellungen</h1>
          <DataBadge state="vermutung" label="Aus Scans erkannt" />
          <span className="text-[12px] text-faint" title="Wann der Scanner zuletzt erfolgreich gelesen hat und wann diese Seite die Daten geholt hat">
            Stand: {scanner?.last_success_at ? <>letzter Scan {fmtRelative(scanner.last_success_at, now)}</> : "letzter Scan unbekannt"}
            {recent && <> · geladen {fmtTime(recent.at)}</>}
          </span>
        </div>

        <div role="tablist" aria-label="Ansicht" className="mt-4 flex gap-0.5 rounded-md border border-line p-0.5 sm:inline-flex">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`h-9 shrink-0 whitespace-nowrap rounded px-4 text-[13.5px] compact:h-10 max-sm:flex-1 ${tab === key ? "bg-white/[0.09] font-medium text-fg" : "text-muted hover:text-fg"}`}
            >
              {label}
              {key === "favoriten" && marks.ids.size + favs.list.length > 0 && <span className="tnum ml-1 text-[11px]" style={{ color: C.marked }}>★{marks.ids.size + favs.list.length}</span>}
            </button>
          ))}
        </div>

        {error && <p role="alert" className="mt-4 text-[13px] text-bad">Abstellungen nicht abrufbar: {error}</p>}
        {marks.error && <p role="alert" className="mt-4 text-[13px] text-bad">{marks.error}</p>}

        <div className="mt-4" role="tabpanel">
          {tab === "standorte" ? (
            <StationView
              stays={stays}
              loaded={recent != null}
              now={now}
              marks={marks}
              lineStyle={lineStyle}
              station={shown}
              setStation={setStation}
              kind={kind}
              setKind={setKind}
              range={range}
              setRange={setRange}
            />
          ) : tab === "analyse" ? (
            <RegularityView stays={stays} loaded={recent != null} now={now} station={shown} setStation={setStation} favs={favs} />
          ) : (
            <div className="space-y-6">
              <FavoriteTimesSection stays={stays} now={now} favs={favs} />
              <section aria-labelledby="favv-h" className="space-y-2">
                <h2 id="favv-h" className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">Markierte Fahrzeuge</h2>
                <MarkedView marks={marks} allStays={stays} now={now} />
              </section>
            </div>
          )}
        </div>

        <section className="mt-6 rounded-lg border border-line bg-raised p-5 text-[12px] leading-relaxed text-muted max-sm:p-4">
          <h2 className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">So entstehen die Abstellungen</h2>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Ein Eintrag entsteht, wenn ein gelesener Zug 45 min nach der Ankunft in keiner gelesenen Abfahrt auftaucht. An der Schwabstraße gilt das nach 15 min und nur für Abfahrten vom Gegengleis.</li>
            <li>Zeiten stammen aus Fahrplan und Echtzeit. Abgestellt heißt: Ende der letzten Fahrt. Wurde die nächste Fahrt an einem anderen Bahnhof gelesen, bleibt die Abfahrt unbekannt und es steht „spätestens“ da.</li>
            <li>Nächte, Samstag und Sonntag zählen nach Betriebstag: Fahrten nach Mitternacht gehören noch zum Vortag.</li>
            <li>Analyse: Ankünfte am selben Standort zu ähnlicher Uhrzeit an mehreren Tagen, egal welcher Zug. „Werktags“ heißt an mindestens 60 % der erfassten Werktage, verteilt auf mindestens vier Wochentage. Tage ohne Scans zählen nicht mit.</li>
            <li>Im Umriss stehen beide Zugköpfe einer Einheit (z. B. 430 059 und 430 559). Welcher vorne war, wird nicht gelesen.</li>
            <li>Nicht enthalten: Züge, die nach 48 h (Schwabstraße 60 min) automatisch nach Plochingen verschoben wurden. Ohne Scans entsteht kein Eintrag. Lücken in der Nacht schließt der Zeitplan im <Link href="/scanner" className="text-fg underline decoration-white/30 underline-offset-2">Scanner</Link>.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
