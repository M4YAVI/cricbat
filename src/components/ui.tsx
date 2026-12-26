import { useMemo, type ReactNode } from "react";
import type { Team } from "../data/teams";
import { audio } from "../game/audio";
import type { Shot } from "../game/match";
import { useGame, type Screen } from "../game/store";
import { kitSwatch } from "../game/textures";
import { cn } from "../utils/cn";

export function Btn({ children, onClick, kind = "main", className, disabled }: { children: ReactNode; onClick?: () => void; kind?: "main" | "ghost" | "danger"; className?: string; disabled?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={() => { audio.unlock(); audio.click(); onClick?.(); }}
      className={cn(
        "min-h-11 rounded-[4px] px-5 py-2 font-display text-2xl leading-none font-bold transition-transform active:translate-y-px disabled:opacity-40",
        kind === "main" && "bg-brass text-[#1b1a10] hover:bg-[#ffc94d]",
        kind === "ghost" && "border border-rule bg-board text-chalk hover:bg-slot",
        kind === "danger" && "bg-cherry text-chalk hover:bg-[#cc2a37]",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pick<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label}>
      <div className="mb-1.5 text-sm text-dust">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={String(o.v)} aria-pressed={o.v === value} onClick={() => { audio.unlock(); audio.click(); onChange(o.v); }}
            className={cn("min-h-10 min-w-12 rounded-[4px] px-3 font-display text-xl font-bold whitespace-nowrap", o.v === value ? "bg-chalk text-board" : "bg-slot text-chalk hover:bg-rule")}>
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Left-hand board that every menu screen lives on */
export function Board({ title, sub, back, children, foot, wide }: { title: string; sub?: string; back?: Screen; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const go = useGame((s) => s.go);
  return (
    <section className={cn("rise absolute inset-x-0 bottom-0 flex max-h-[72dvh] flex-col bg-board/95 md:inset-y-0 md:right-auto md:max-h-none", wide ? "md:w-[min(760px,64vw)]" : "md:w-[min(560px,54vw)]")}>
      <header className="flex items-start gap-4 border-b-2 border-rule px-5 pt-5 pb-3 md:px-8 md:pt-7">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-5xl leading-[0.9] font-extrabold text-balance md:text-6xl">{title}</h1>
          {sub && <p className="mt-2 text-dust">{sub}</p>}
        </div>
        {back && <Btn kind="ghost" onClick={() => go(back)}>Back</Btn>}
      </header>
      <div key={title} className="scroll min-h-0 flex-1 px-5 py-5 md:px-8">{children}</div>
      {foot && <footer className="flex flex-wrap items-center gap-3 border-t-2 border-rule px-5 py-4 md:px-8">{foot}</footer>}
    </section>
  );
}

const cache = new Map<string, string>();
export function Shirt({ team, size = 64 }: { team: Team; size?: number }) {
  const src = useMemo(() => { if (!cache.has(team.id)) cache.set(team.id, kitSwatch(team.kit, team.players[2].num)); return cache.get(team.id)!; }, [team]);
  return <img src={src} width={size} height={size} alt="" draggable={false} />;
}

export function TeamGrid({ teams, value, onPick, block }: { teams: Team[]; value: string; onPick: (id: string) => void; block?: string }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5">
      {teams.map((t) => (
        <button key={t.id} disabled={t.id === block} aria-pressed={t.id === value} aria-label={t.name} onClick={() => { audio.unlock(); audio.click(); onPick(t.id); }}
          className={cn("flex flex-col items-center rounded-[4px] px-1 pt-1.5 pb-2 disabled:opacity-25", t.id === value ? "bg-chalk text-board" : "bg-slot hover:bg-rule")}>
          <Shirt team={t} size={58} />
          <span className="font-display text-lg leading-none font-bold">{t.short}</span>
        </button>
      ))}
    </div>
  );
}

export function Slot({ children, className }: { children: ReactNode; className?: string }) {
  return <span key={String(children)} className={cn("slot flip", className)}>{children}</span>;
}

export const runColor = (r: string) => (r === "W" ? "bg-cherry text-chalk" : r === "6" ? "bg-brass text-[#1b1a10]" : r === "4" ? "bg-chalk text-board" : "bg-slot text-chalk");

export function WagonWheel({ shots, size = 200 }: { shots: Shot[]; size?: number }) {
  const col = (s: Shot) => (s.out ? "#e5404c" : s.runs === 6 ? "#f2b632" : s.runs === 4 ? "#f3f0e4" : "#7fa88a");
  return (
    <svg width={size} height={size} viewBox="-80 -80 160 160" role="img" aria-label="Wagon wheel of every shot">
      <circle r="76" fill="#1c3a2a" stroke="#f3f0e4" strokeWidth="1.5" />
      <circle r="27.4" fill="none" stroke="#35543f" strokeDasharray="3 3" />
      <rect x="-1.6" y="-10" width="3.2" height="20" fill="#d8c08c" />
      {shots.filter((s) => s.runs || s.out).map((s, i) => { const x = s.x, y = s.z + 10.06, k = Math.min(1, 75 / Math.max(1, Math.hypot(x, y))); return <line key={i} x1="0" y1="9" x2={x * k} y2={y * k} stroke={col(s)} strokeWidth={s.runs >= 4 ? 1.5 : 0.9} />; })}
    </svg>
  );
}
