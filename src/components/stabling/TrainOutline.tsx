"use client";

/**
 * S-Bahn-Umriss wie in der Wagenreihung: je Einheit ein Fahrzeug mit schrägen Enden und an jedem Ende
 * die Nummer dieses Zugkopfs (z. B. 430 059 und 430 559). Welcher Kopf vorne war, ist nicht bekannt.
 */
import Link from "next/link";
import type { Marks } from "@/hooks/useStablingUser";
import { unitHeads } from "@/lib/trips";
import { C } from "./shared";

const W = 168;
const H = 34;
const NOSE = 13;

/**
 * marks: Klick markiert als Favorit. Ohne marks führt ein Klick ins Fahrtenbuch des Fahrzeugs.
 * Beide Köpfe einer Einheit (z. B. 423 013 und 423 513) ergeben nur einen Umriss.
 */
export function TrainOutline({ vehicles, marks, color }: { vehicles: string[]; marks?: Marks; color: string }) {
  const units: string[] = [];
  const keys = new Set<string>();
  for (const v of vehicles) {
    const k = unitHeads(v)?.[0] ?? v;
    if (keys.has(k)) continue;
    keys.add(k);
    units.push(v);
  }
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {units.map((v) => (
        <Unit key={v} id={v} marks={marks} color={color} />
      ))}
    </div>
  );
}

function Unit({ id, marks, color }: { id: string; marks?: Marks; color: string }) {
  const heads = unitHeads(id);
  const on = marks?.isMarked(id) ?? false;
  const stroke = on ? C.marked : color;
  const label = heads ? `Einheit mit den Zugköpfen ${heads[0]} und ${heads[1]}` : `Fahrzeug ${id}`;
  const cls = "group relative shrink-0 rounded-md hover:bg-white/[0.04]";
  const body = <Shape id={id} heads={heads} on={on} stroke={stroke} star={!!marks} />;
  if (!marks)
    return (
      <Link href={`/fahrzeuge?q=${encodeURIComponent(heads?.[0] ?? id)}`} aria-label={`${label}. Fahrtenbuch öffnen`} title="Fahrtenbuch öffnen" className={cls}>
        {body}
      </Link>
    );
  return (
    <button
      type="button"
      onClick={() => void marks.toggle(id)}
      aria-pressed={on}
      aria-label={`${label}${on ? ", markiert. Markierung entfernen" : ". Markieren"}`}
      title={on ? "Markierung entfernen" : "Als Favorit markieren"}
      className={cls}
    >
      {body}
    </button>
  );
}

function Shape({ id, heads, on, stroke, star }: { id: string; heads: [string, string] | null; on: boolean; stroke: string; star: boolean }) {
  return (
    <>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className="block">
        <path
          d={`M ${NOSE} 1.5 H ${W - NOSE} L ${W - 1.5} ${H - 1.5} H 1.5 Z`}
          fill={`${stroke}1f`}
          stroke={stroke}
          strokeWidth={on ? 2 : 1.25}
          strokeLinejoin="round"
        />
        {heads ? (
          <>
            {/* Wagenübergänge der vier Wagen */}
            {[1, 2, 3].map((i) => (
              <line key={i} x1={(W / 4) * i} x2={(W / 4) * i} y1={H - 7} y2={H - 1.5} stroke={stroke} strokeOpacity={0.45} />
            ))}
            <text x={NOSE + 3} y={H / 2 + 4} fontSize={11.5} fontWeight={600} fill="var(--fg)" className="tnum">
              {heads[0]}
            </text>
            <text x={W - NOSE - 3} y={H / 2 + 4} fontSize={11.5} fontWeight={600} fill="var(--fg)" textAnchor="end" className="tnum">
              {heads[1]}
            </text>
          </>
        ) : (
          <text x={W / 2} y={H / 2 + 4} fontSize={11.5} fontWeight={600} fill="var(--fg)" textAnchor="middle" className="tnum">
            {id}
          </text>
        )}
      </svg>
      {star && (
        <span aria-hidden className="absolute -right-1 -top-1.5 text-[12px] leading-none" style={{ color: on ? C.marked : "var(--faint)" }}>
          {on ? "★" : <span className="opacity-0 group-hover:opacity-100">☆</span>}
        </span>
      )}
    </>
  );
}
