import { useEffect, useRef } from "react";
import { teamById } from "../data/teams";
import { engine } from "../game/engine";
import { maxWkts, oversText } from "../game/match";
import { useGame } from "../game/store";
import { cn } from "../utils/cn";
import { Btn, PitchMap, runColor, Slot, WagonWheel } from "./ui";
import { SettingsForm } from "./Menus";

const QCOL: Record<string, string> = { perfect: "#f2b632", good: "#8fe0a2", ok: "#f3f0e4", edge: "#ff8a5c", miss: "#e5404c" };
const QTXT: Record<string, string> = { perfect: "Middled it", good: "Good timing", ok: "A bit off", edge: "Edged", miss: "Missed" };

function Radar() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { engine.radar = ref.current; return () => { engine.radar = null; }; }, []);
  const aim = useGame((s) => s.hud.aim);
  const foot = useGame((s) => s.hud.foot);
  const fieldPlan = useGame((s) => s.hud.fieldPlan);
  return (
    <div className="flex flex-col items-center">
      <canvas ref={ref} width={300} height={300} className="size-[118px] md:size-[150px]" />
      <div className="-mt-1 flex items-center gap-2 rounded-[3px] bg-board px-2.5 py-0.5 font-display text-lg leading-tight font-bold">
        <span>Aim: {aim}</span>
        <span className="text-xs font-sans font-normal text-dust">· {foot}</span>
      </div>
      <div className="mt-1 rounded-[3px] bg-board/85 px-2.5 py-0.5 text-xs font-semibold text-brass">
        Field: {fieldPlan}
      </div>
    </div>
  );
}

/** Where on the blade it hit: out of the middle, high on the splice, off the edge */
function BladeMap({ u, v, q }: { u: number; v: number; q: string }) {
  const x = 20 + u * 13, y = 62 - v * 24;
  return (
    <svg viewBox="0 0 40 104" className="h-[84px] shrink-0" role="img" aria-label={`Contact point on the bat: ${QTXT[q]}`}>
      <rect x="17" y="0" width="6" height="24" rx="2" fill="#2a2f33" />
      <path d="M16 22 H24 Q33 25 33 32 V96 Q33 102 26 102 H14 Q7 102 7 96 V32 Q7 25 16 22Z" fill="#e2c38f" />
      <ellipse cx="20" cy="62" rx="8" ry="16" fill="#f2b632" opacity="0.45" />
      <circle cx={x} cy={y} r="5.5" fill={q === "miss" ? "none" : "#b3202c"} stroke={q === "miss" ? "#e5404c" : "#fff"} strokeWidth="1.6" strokeDasharray={q === "miss" ? "2.5 2" : undefined} />
    </svg>
  );
}

function Timing() {
  const t = useGame((s) => s.hud.timing);
  if (!t) return null;
  return (
    <div key={t.id} className="rise flex w-[300px] items-center gap-3 rounded-[4px] bg-board/95 px-3 pt-2 pb-2.5 text-center">
      <BladeMap u={t.u} v={t.h} q={t.q} />
      <div className="min-w-0 flex-1">
      <div className="font-display text-2xl leading-none font-bold" style={{ color: QCOL[t.q] }}>{QTXT[t.q]}</div>
      <div className="mt-0.5 text-sm leading-tight text-dust">{t.name}{t.exit > 0 && <span className="text-chalk"> · {t.exit} km/h off the bat</span>}</div>
      <div className="relative mt-2 h-2.5 overflow-hidden rounded-[2px]" style={{ background: "linear-gradient(90deg,#b3202c 0 12%,#c8703c 12% 26%,#5f8a6a 26% 39%,#f2b632 39% 61%,#5f8a6a 61% 74%,#c8703c 74% 88%,#b3202c 88%)" }}>
        <i className="absolute inset-y-0 w-1 bg-white shadow-[0_0_0_1.5px_#10231a]" style={{ left: `calc(${50 + (t.v / 1.2) * 48}% - 2px)` }} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-dust"><span>Early</span><span>Late</span></div>
      </div>
    </div>
  );
}

function Drs() {
  const d = useGame((s) => s.hud.drs);
  if (!d) return null;
  const rows = [["Pitching", d.pitch], ["Impact", d.impact], ["Wickets", d.hit]];
  const bad = (v: string) => v === "Outside leg" || v === "Missing" || (v === "Outside off" && d.impact === v);
  return (
    <div className="absolute top-1/2 left-6 w-64 -translate-y-1/2 md:left-12">
      <h2 className="mb-1.5 rounded-[4px] bg-board px-4 py-1.5 font-display text-4xl font-extrabold">Decision review</h2>
      {rows.map(([k, v], i) => (
        <div key={k} className="mb-1.5 flex h-14 overflow-hidden rounded-[4px] bg-board">
          <div className="grid w-24 place-items-center font-display text-xl font-bold">{k}</div>
          {d.step > i && <div className="rise grid flex-1 place-items-center font-display text-2xl font-bold" style={{ background: v.startsWith("Umpire") ? "#d98a1c" : bad(v) ? "#2f7fd0" : "#b3202c" }}>{v}</div>}
        </div>
      ))}
      {d.verdict && <div className="call-in mt-3 rounded-[4px] bg-chalk py-2 text-center font-display text-5xl font-extrabold text-board">{d.verdict}</div>}
    </div>
  );
}

function ScoreStrip() {
  const m = useGame((s) => s.match)!;
  const hud = useGame((s) => s.hud);
  const bowlMode = m.cfg.kind === "bowl_nets";
  const u = teamById(bowlMode ? m.cfg.opp : m.cfg.user), o = teamById(bowlMode ? m.cfg.user : m.cfg.opp);
  const a = m.bat[m.striker], b = m.bat[m.non], bw = m.bowl[m.bowler];
  const ballsLeft = m.cfg.overs * 6 - m.balls;
  const crrNum = m.balls ? (m.score / m.balls) * 6 : 0;
  const crr = crrNum.toFixed(1);
  const rrr = m.target !== null && ballsLeft > 0 ? ((Math.max(0, m.target - m.score) / ballsLeft) * 6).toFixed(1) : null;
  const proj = m.target === null && m.balls >= 6 && m.cfg.kind !== "nets" && !bowlMode ? Math.round(crrNum * m.cfg.overs) : null;
  const pp = m.balls < Math.max(1, Math.round(m.cfg.overs * 0.3)) * 6 && m.cfg.kind !== "nets" && !bowlMode;
  const nets = m.cfg.kind === "nets" || bowlMode;
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center px-2 pb-2 md:px-5 md:pb-4">
      <div className="w-full max-w-[1080px]">
        <div className="flex items-end justify-between gap-3">
          <p className="mb-1.5 max-w-[66%] rounded-[3px] bg-board/90 px-3 py-1 text-[15px] empty:hidden" aria-live="polite">{hud.line}</p>
          <div className="mb-1.5 flex items-center gap-2">
            {m.partnership.b > 0 && (
              <div className="hidden rounded-[3px] bg-board/90 px-2.5 py-1 text-xs text-dust sm:block">
                P&apos;ship <span className="font-display text-base font-bold text-chalk">{m.partnership.r}</span> ({m.partnership.b})
              </div>
            )}
            {!bowlMode && (
              <div className="flex items-center gap-2 rounded-[3px] bg-board/90 px-3 py-1.5" title="Middle the ball to fill this">
                <span className="font-display text-lg leading-none font-bold">{hud.zone > 0 ? `In the zone: ${hud.zone}` : "Form"}</span>
                <div className="h-2.5 w-24 overflow-hidden rounded-[2px] bg-slot"><div className={cn("h-full bg-brass transition-[width] duration-300", hud.zone > 0 && "burn bg-[#ff7a2b]")} style={{ width: `${hud.zone > 0 ? (hud.zone / 6) * 100 : hud.heat}%` }} /></div>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-stretch overflow-hidden rounded-[5px] bg-board shadow-[0_6px_24px_rgba(0,0,0,0.45)]">
          <div className="flex items-center gap-2 px-3 py-2 md:px-4" style={{ background: u.kit.base, color: u.kit.text }}>
            <span className="font-display text-3xl leading-none font-extrabold md:text-4xl">{u.short}</span>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-2">
            <Slot className="h-12 min-w-16 px-2 text-4xl md:h-14 md:min-w-20 md:text-5xl">{m.score}</Slot>
            {(!nets || bowlMode) && <Slot className="h-12 w-8 text-3xl md:h-14 md:w-10 md:text-4xl">{m.wkts}</Slot>}
            <div className="ml-1 leading-tight">
              <div className="font-display text-xl font-bold tabular-nums">{oversText(m.balls)}{!nets && <span className="text-dust"> / {m.cfg.overs}</span>}</div>
              <div className="text-xs whitespace-nowrap text-dust">
                {pp ? `Powerplay · ${crr}` : proj !== null ? `CRR ${crr} · Proj ${proj}` : `CRR ${crr}`}
              </div>
            </div>
          </div>
          <div className="hidden min-w-0 flex-1 flex-col justify-center border-l-2 border-rule px-4 sm:flex">
            {[a, b].map((p, i) => (
              <div key={p.idx} className={cn("flex justify-between gap-3 font-display text-xl leading-[1.25]", i ? "font-semibold text-dust" : "font-bold")}>
                <span className="truncate">{p.name}{i === 0 && <i className="ml-1.5 inline-block size-2 -translate-y-0.5 rounded-full bg-brass" />}</span>
                <span className="tabular-nums">{p.runs} <span className="text-base text-dust">({p.balls})</span></span>
              </div>
            ))}
          </div>
          {m.target !== null && (
            <div className="flex flex-col justify-center border-l-2 border-rule px-4 whitespace-nowrap">
              <div className="font-display text-2xl leading-none font-bold text-brass">{Math.max(0, m.target - m.score)} off {ballsLeft}</div>
              <div className="mt-1 text-xs text-dust">Target {m.target}{rrr ? ` · RRR ${rrr}` : ""}</div>
            </div>
          )}
          <div className="hidden flex-col justify-center gap-1 border-l-2 border-rule px-4 md:flex">
            <div className="flex justify-between gap-4 font-display text-lg leading-none font-bold"><span className="whitespace-nowrap"><span style={{ color: "#b9c4b4" }}>{o.short}</span> {bw.name}</span><span className="tabular-nums">{bw.wkts}-{bw.runs}</span></div>
            <div className="flex min-h-6 gap-1">
              {m.over.slice(-9).map((r, i) => <span key={i} className={cn("grid h-6 min-w-6 place-items-center rounded-[3px] px-1 font-display text-base leading-none font-bold", runColor(r))}>{r}</span>)}
              {m.over.length === 0 && <span className="text-sm text-dust">{bw.type === "off" ? "Off spin" : bw.type === "leg" ? "Leg spin" : bw.type === "fast" ? "Fast" : "Medium pace"}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BowlPanel() {
  const b = useGame((s) => s.hud.bowlHud);
  if (!b) return null;
  const styles: { id: "fast" | "off" | "leg"; label: string }[] = [
    { id: "fast", label: "Fast" },
    { id: "off", label: "Off spin" },
    { id: "leg", label: "Leg spin" },
  ];
  return (
    <div className="pointer-events-auto absolute right-3 bottom-[152px] flex w-[285px] flex-col gap-2 rounded-[5px] bg-board/95 p-3 shadow-[0_6px_20px_rgba(0,0,0,0.45)] md:right-6">
      <div className="flex items-center justify-between">
        <span className="font-display text-xl leading-none font-bold text-brass">Bowling controls</span>
        <span className="rounded-[3px] bg-slot px-2 py-0.5 text-xs font-semibold text-chalk">{b.lengthLabel}</span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {styles.map((st) => (
          <button
            key={st.id}
            onClick={() => engine.setBowlStyle(st.id)}
            className={cn("rounded-[3px] py-1 font-display text-base font-bold", b.style === st.id ? "bg-brass text-[#1b1a10]" : "bg-slot text-chalk hover:bg-rule")}
          >
            {st.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        {b.variations.map((v, idx) => (
          <button
            key={v}
            onClick={() => engine.setBowlVariation(v)}
            className={cn("rounded-[3px] px-2 py-0.5 text-xs font-semibold", b.variation === v ? "bg-chalk text-board" : "bg-slot text-dust hover:bg-rule")}
          >
            {idx + 1}. {v}
          </button>
        ))}
      </div>
      <div className="mt-1">
        <div className="mb-1 flex justify-between text-xs text-dust">
          <span>{b.phase === "aim" ? "Move mouse to aim · Click to lock" : b.phase === "meter" ? "Click in GREEN to release" : "Delivery in flight"}</span>
          <span>B = style</span>
        </div>
        <div className="relative h-3.5 overflow-hidden rounded-[3px]" style={{ background: "linear-gradient(90deg,#35543f 0 58%,#4ade80 58% 84%,#f2b632 84% 91%,#ef4444 91% 100%)" }}>
          <i className="absolute inset-y-0 w-1.5 bg-white shadow-[0_0_0_1.5px_#10231a]" style={{ left: `calc(${b.meter * 100}% - 3px)` }} />
        </div>
      </div>
    </div>
  );
}

function LiveScorecard() {
  const m = useGame((s) => s.match)!;
  const open = useGame((s) => s.hud.scorecard);
  if (!open) return null;
  const bowlMode = m.cfg.kind === "bowl_nets";
  const batTeam = teamById(bowlMode ? m.cfg.opp : m.cfg.user);
  const bowlTeam = teamById(bowlMode ? m.cfg.user : m.cfg.opp);
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 grid place-items-center bg-[#07100c]/80 p-3">
      <div className="flex max-h-[88dvh] w-[min(860px,96vw)] flex-col rounded-[6px] bg-board shadow-2xl">
        <div className="flex items-center justify-between border-b-2 border-rule px-5 py-3">
          <div>
            <h2 className="font-display text-4xl leading-none font-extrabold">{batTeam.name} {m.score}/{m.wkts} ({oversText(m.balls)} ov)</h2>
            <p className="mt-1 text-xs text-dust">Extras {m.extras} · Partnership {m.partnership.r} ({m.partnership.b}) · Press Tab to close</p>
          </div>
          <Btn kind="ghost" onClick={() => engine.toggleScorecard(false)}>Close</Btn>
        </div>
        <div className="scroll grid min-h-0 flex-1 gap-6 px-5 py-4 md:grid-cols-[1fr_auto]">
          <div>
            <h3 className="mb-1.5 font-display text-2xl font-bold">Batting</h3>
            <table className="w-full border-collapse text-right text-sm tabular-nums">
              <thead><tr className="text-xs text-dust"><th className="pb-1 text-left font-normal">Batter</th><th className="w-10 font-normal">R</th><th className="w-10 font-normal">B</th><th className="w-8 font-normal">4s</th><th className="w-8 font-normal">6s</th><th className="w-12 font-normal">SR</th></tr></thead>
              <tbody>
                {m.bat.filter((b) => b.in || b.how).map((b) => (
                  <tr key={b.idx} className="border-t border-rule">
                    <td className="py-1 text-left"><span className="font-display text-lg font-bold">{b.name}</span> <span className="text-xs text-dust">{b.how ?? "not out"}</span></td>
                    <td className="font-display text-lg font-bold">{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? Math.round((b.runs / b.balls) * 100) : 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="mt-4 mb-1.5 font-display text-2xl font-bold">{bowlTeam.name} bowling</h3>
            <table className="w-full border-collapse text-right text-sm tabular-nums">
              <thead><tr className="text-xs text-dust"><th className="pb-1 text-left font-normal">Bowler</th><th className="w-12 font-normal">O</th><th className="w-10 font-normal">R</th><th className="w-10 font-normal">W</th><th className="w-12 font-normal">Econ</th></tr></thead>
              <tbody>
                {m.bowl.filter((b) => b.balls || b.runs).map((b) => (
                  <tr key={b.idx} className="border-t border-rule">
                    <td className="py-1 text-left font-display text-lg font-bold">{b.name}</td>
                    <td>{oversText(b.balls)}</td><td>{b.runs}</td><td className="font-display text-lg font-bold text-brass">{b.wkts}</td>
                    <td>{b.balls ? ((b.runs / b.balls) * 6).toFixed(1) : "0.0"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-start justify-center gap-5 md:flex-col">
            <div>
              <div className="mb-1 font-display text-xl font-bold">Wagon wheel</div>
              <WagonWheel shots={m.shots} size={172} />
            </div>
            <div>
              <div className="mb-1 font-display text-xl font-bold">Pitch map</div>
              <PitchMap pitches={m.pitches} width={128} height={192} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Hud() {
  const m = useGame((s) => s.match);
  const hud = useGame((s) => s.hud);
  const paused = useGame((s) => s.paused);
  if (!m) return null;
  const drs = hud.phase === "drs";
  const fresh = m.balls - m.startBalls < 2 && m.extras === 0 && (hud.phase === "pre" || hud.phase === "runup");
  const c = hud.call;
  return (
    <div className="pointer-events-none absolute inset-0">
      {!drs && (
        <>
          <svg className="absolute inset-x-0 top-0 h-[5vh] w-full" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
            <path d="M0 0H100V9C78 2 22 2 0 9Z" fill="#0a120e" />
          </svg>
          <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5 md:top-6 md:left-6">
            <Radar />
            {hud.speed && (
              <div className="rise flex items-center gap-2.5 rounded-[4px] bg-board/95 p-1.5 pr-3">
                <Slot className="h-9 px-2 text-2xl">{hud.speed.kph}</Slot>
                <div className="leading-tight">
                  <div className="text-xs text-dust">km/h{hud.speed.move ? ` · ${hud.speed.move}` : ""}{hud.speed.length ? ` · ${hud.speed.length}` : ""}</div>
                  <div className="font-display text-xl leading-none font-bold">{hud.speed.name}</div>
                </div>
              </div>
            )}
            {hud.ducking && <div className="rounded-[4px] bg-slot px-3 py-1 font-display text-xl leading-none font-bold text-brass">Ducking</div>}
            {m.freeHit && <div className="rounded-[4px] bg-brass px-3 py-1 font-display text-2xl leading-none font-extrabold text-[#1b1a10]">Free hit</div>}
            {hud.running > 0 && <div className="rounded-[4px] bg-chalk px-3 py-1 font-display text-2xl leading-none font-bold text-board">Running {hud.running}. Click or Space for one more</div>}
          </div>
          {!hud.bowlHud && <i className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-white/80 shadow-[0_0_0_1.5px_rgba(0,0,0,0.4)]" />}
          <div className="absolute top-3 right-3 md:top-6 md:right-6"><Timing /></div>
        </>
      )}
      {c && !drs && (
        <div key={c.id} className="call-in absolute top-[11%] left-1/2 -translate-x-1/2 text-center">
          <div className={cn("inline-block rounded-[5px] px-7 pt-1 pb-2 font-display leading-[0.85] font-extrabold whitespace-nowrap",
            c.tone === "six" ? "bg-brass text-[clamp(64px,10vw,132px)] text-[#1b1a10]" : c.tone === "four" ? "bg-chalk text-[clamp(60px,9vw,120px)] text-board" : c.tone === "out" ? "bg-cherry text-[clamp(60px,9vw,120px)] text-chalk" : "bg-board text-[clamp(40px,6vw,72px)] text-chalk")}>{c.title}</div>
          {c.sub && <div className="mx-auto mt-1.5 w-fit rounded-[3px] bg-board px-4 py-1 font-display text-2xl font-bold">{c.sub}</div>}
        </div>
      )}
      {hud.review > 0 && (
        <div className="absolute top-[52%] left-1/2 w-[330px] max-w-[92vw] -translate-x-1/2 rounded-[5px] bg-board p-4 text-center">
          <div className="font-display text-3xl font-bold">Review it? {Math.ceil(hud.review)}s</div>
          <p className="mt-1 text-dust">{m.reviews} review{m.reviews === 1 ? "" : "s"} left</p>
          <div className="mt-3 flex justify-center gap-6 font-display text-xl font-bold"><span><Key>R</Key> Review</span><span><Key>N</Key> Walk off</span></div>
        </div>
      )}
      <Drs />
      {hud.overCard && (
        <div className="call-in absolute top-[26%] left-1/2 w-[340px] max-w-[92vw] -translate-x-1/2 rounded-[5px] bg-board p-5 text-center">
          <div className="font-display text-4xl font-extrabold">End of over {hud.overCard.over}</div>
          <div className="my-3 flex justify-center gap-1">{m.over.map((r, i) => <span key={i} className={cn("grid h-9 min-w-9 place-items-center rounded-[3px] px-1 font-display text-2xl font-bold", runColor(r))}>{r}</span>)}</div>
          <p>{hud.overCard.runs} runs from it. {hud.overCard.bowler} {hud.overCard.fig}</p>
        </div>
      )}
      {hud.newBat && <div className="rise absolute bottom-[150px] left-1/2 -translate-x-1/2 rounded-[4px] bg-chalk px-5 py-2 text-center font-display text-2xl font-bold text-board">{hud.newBat}</div>}
      {fresh && !c && !hud.bowlHud && (
        <div className="absolute bottom-[148px] left-3 w-max max-w-[65vw] rounded-[5px] bg-board/92 px-4 py-3 md:left-6">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
            <dt><Key>Mouse</Key></dt><dd>Aim the shot. The arrow on the turf shows where</dd>
            <dt><Key>Left click</Key></dt><dd>Swing, along the ground. Hold Shift for soft hands</dd>
            <dt><Key>Right click</Key></dt><dd>Swing, in the air</dd>
            <dt><Key>E</Key> <Key>Ctrl</Key></dt><dd>Block / Duck under bouncers</dd>
            <dt><Key>V</Key> <Key>Tab</Key></dt><dd>Switch camera (Helmet / Broadcast) · Live scorecard</dd>
            <dt><Key>W A S D</Key></dt><dd>Move your own feet (optional)</dd>
          </dl>
        </div>
      )}
      <BowlPanel />
      <LiveScorecard />
      <ScoreStrip />
      {paused && <Pause />}
    </div>
  );
}
const Key = ({ children }: { children: string }) => <kbd className="mr-1 inline-block rounded-[3px] bg-chalk px-2 font-display text-lg leading-snug font-bold text-board">{children}</kbd>;

export function lockPointer() {
  const el = document.getElementById("stage") as (HTMLElement & { requestPointerLock?: () => Promise<void> | void }) | null;
  try { const r = el?.requestPointerLock?.(); if (r && "catch" in r) r.catch(() => {}); } catch { /* plain mouse aiming works seamlessly as fallback */ }
}

function Pause() {
  const m = useGame((s) => s.match)!;
  const set = useGame((s) => s.set), leave = useGame((s) => s.leave);
  return (
    <div className="pointer-events-auto absolute inset-0 grid place-items-center bg-[#07100c]/75 p-3">
      <div className="flex max-h-[92dvh] w-[min(560px,96vw)] flex-col rounded-[6px] bg-board">
        <div className="border-b-2 border-rule px-6 py-4">
          <h2 className="font-display text-5xl leading-none font-extrabold">Drinks break</h2>
          <p className="mt-1.5 text-dust">{m.cfg.label}. {m.score}/{m.wkts} after {oversText(m.balls)}, {m.cfg.kind === "nets" ? "no pressure" : `${maxWkts(m) - m.wkts} wickets in hand`}.</p>
        </div>
        <div className="scroll min-h-0 flex-1 px-6 py-5"><SettingsForm /></div>
        <div className="flex flex-wrap gap-3 border-t-2 border-rule px-6 py-4">
          <Btn onClick={() => { set({ paused: false }); lockPointer(); }}>Resume</Btn>
          {m.cfg.kind === "nets" || m.cfg.kind === "bowl_nets" ? <Btn kind="ghost" onClick={leave}>Leave the nets</Btn> : <Btn kind="danger" onClick={leave}>Abandon match</Btn>}
        </div>
      </div>
    </div>
  );
}
