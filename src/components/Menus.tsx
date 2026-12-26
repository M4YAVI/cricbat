import { useEffect, useState } from "react";
import { batById, BATS, COMPS, TEAMS, teamById, teamsIn, VENUES, venueById, type CompId } from "../data/teams";
import { audio } from "../game/audio";
import { CHALLENGES, newTournament, nrr, oversText, REALISM, sortRows, userFixture, type MatchConfig } from "../game/match";
import { unlocked, useGame, type Settings } from "../game/store";
import { cn } from "../utils/cn";
import { Board, Btn, Pick, PitchMap, Shirt, Slot, TeamGrid, WagonWheel, runColor } from "./ui";
import { lockPointer } from "./Hud";

const OVERS = [{ v: 2, l: "2 overs" }, { v: 5, l: "5 overs" }, { v: 10, l: "10 overs" }, { v: 20, l: "20 overs" }];
const any = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function Difficulty() {
  return (
    <div className="rounded-[4px] bg-slot px-3.5 py-2.5 text-sm">
      <div className="font-display text-xl leading-none font-bold text-brass">{REALISM.name}</div>
      <p className="mt-1 text-dust">{REALISM.note}</p>
    </div>
  );
}

export function Home() {
  const go = useGame((s) => s.go), open = useGame((s) => s.open), set = useGame((s) => s.set);
  const hero = useGame((s) => s.heroTeam), c = useGame((s) => s.career), t = useGame((s) => s.tournament), ser = useGame((s) => s.series), done = useGame((s) => s.done);
  const team = teamById(hero);
  const cycle = (d: number) => { const i = TEAMS.findIndex((x) => x.id === hero); set({ heroTeam: TEAMS[(i + d + TEAMS.length) % TEAMS.length].id }); audio.unlock(); audio.click(); };
  const rows: [string, string, () => void, string?][] = [
    ["Quick match", "Any two teams, 2 to 20 overs", () => go("quick")],
    ["World Cup and leagues", t && t.stage !== "done" ? `${COMPS.find((x) => x.id === t.comp)!.name} in progress` : "World Cup, India, Australia, England", () => go("league")],
    ["International series", ser && ser.results.length < ser.length ? `${teamById(ser.user).short} v ${teamById(ser.opp).short} in progress` : "Best of three or five", () => go("series")],
    ["Finisher challenges", "Famous chases, impossible equations", () => go("challenges"), `${done.length}/${CHALLENGES.length}`],
    ["Batting nets", "Endless balls, nobody gets out for good", () => { open({ user: hero, opp: hero === "aus" ? "ind" : "aus", overs: 999, venue: useGame.getState().heroVenue, kind: "nets", label: "Batting nets" }); lockPointer(); }],
    ["Bowling nets", "Pick swing or spin, aim line and length, bowl to AI", () => { open({ user: hero, opp: hero === "aus" ? "ind" : "aus", overs: 999, venue: useGame.getState().heroVenue, kind: "bowl_nets", label: "Bowling nets" }); }],
    ["Bats and career", `${c.runs} runs, ${c.sixes} sixes`, () => go("locker")],
    ["Settings", "Difficulty, mouse, sound", () => go("settings")],
  ];
  return (
    <>
      <section className="rise absolute inset-x-0 bottom-0 flex max-h-[70dvh] flex-col bg-board/95 md:inset-y-0 md:right-auto md:max-h-none md:w-[min(500px,50vw)]">
        <div className="px-5 pt-5 pb-4 md:px-8 md:pt-[4vh]">
          <h1 className="font-display text-7xl leading-[0.8] font-extrabold md:text-[clamp(84px,11vh,124px)]">Middle It</h1>
          <p className="mt-3 max-w-[38ch] text-dust">Realistic first-person cricket. Watch the seam, read the field, and time every shot.</p>
        </div>
        <nav className="scroll min-h-0 flex-1 border-t-2 border-rule">
          {rows.map(([a, b, f, n], i) => (
            <button key={a} onClick={() => { audio.unlock(); audio.click(); f(); }} className={cn("group flex w-full items-center gap-4 border-b border-rule px-5 text-left md:px-8", i === 0 ? "bg-brass py-2.5 text-[#1b1a10] hover:bg-[#ffc94d]" : "py-[clamp(4px,0.95vh,14px)] hover:bg-slot")}>
              <span className="min-w-0 flex-1">
                <span className={cn("block font-display leading-none font-bold", i === 0 ? "text-4xl" : "text-[28px]")}>{a}</span>
                <span className={cn("mt-0.5 block text-sm leading-snug", i === 0 ? "text-[#4a3c0c]" : "text-dust")}>{b}</span>
              </span>
              {n && <Slot className="h-9 px-2 text-xl">{n}</Slot>}
            </button>
          ))}
        </nav>
      </section>
      <div className="absolute top-4 right-4 flex items-center gap-2 md:top-auto md:right-8 md:bottom-8">
        <Btn kind="ghost" onClick={() => cycle(-1)} className="px-4"><span aria-label="Previous kit">‹</span></Btn>
        <div className="min-w-44 rounded-[4px] bg-board px-4 py-1.5 text-center"><div className="font-display text-2xl leading-none font-bold">{team.name}</div><div className="text-xs text-dust">{team.players[2].name}, {team.players[2].num}</div></div>
        <Btn kind="ghost" onClick={() => cycle(1)} className="px-4"><span aria-label="Next kit">›</span></Btn>
      </div>
    </>
  );
}

const TABS: { v: CompId; l: string }[] = [{ v: "intl", l: "International" }, { v: "dpl", l: "India" }, { v: "sbl", l: "Australia" }, { v: "alb", l: "England" }];
export function Quick() {
  const { last, open, set } = useGame.getState();
  const [user, setUser] = useState(last.user), [opp, setOpp] = useState(last.opp), [overs, setOvers] = useState(last.overs);
  const [comp, setComp] = useState<CompId>(teamById(last.user).comp), [side, setSide] = useState<"user" | "opp">("user");
  const venue = useGame((s) => s.heroVenue);
  const v = venueById(venue);
  useEffect(() => { set({ heroTeam: side === "user" ? user : opp }); }, [user, opp, side, set]);
  const pick = (id: string) => (side === "user" ? (setUser(id), id === opp && setOpp(any(teamsIn(comp).filter((t) => t.id !== id)).id)) : setOpp(id));
  const tab = (c: CompId) => { setComp(c); const ts = teamsIn(c); setUser(ts[0].id); setOpp(ts[1].id); set({ heroVenue: COMPS.find((x) => x.id === c)!.venues[0] }); };
  const U = teamById(user), O = teamById(opp);
  return (
    <Board title="Quick match" back="home" foot={<><Btn className="flex-1 py-3 text-3xl" onClick={() => { set({ last: { user, opp, overs } }); open({ user, opp, overs, venue, kind: "quick", label: `${U.short} v ${O.short}, ${overs} overs` }); }}>Go to the toss</Btn></>}>
      <div className="grid grid-cols-2 gap-2">
        {([["user", "You bat for", U], ["opp", "Against", O]] as const).map(([k, l, t]) => (
          <button key={k} aria-pressed={side === k} onClick={() => { setSide(k); audio.click(); }} className={cn("flex items-center gap-3 rounded-[4px] p-2 text-left", side === k ? "bg-chalk text-board" : "bg-slot hover:bg-rule")}>
            <Shirt team={t} size={56} /><span className="min-w-0"><span className="block text-xs opacity-75">{l}</span><span className="block font-display text-2xl leading-none font-bold">{t.name}</span></span>
          </button>
        ))}
      </div>
      <div className="mt-5 space-y-5">
        <Pick label="Competition" value={comp} options={TABS} onChange={tab} />
        <TeamGrid teams={teamsIn(comp)} value={side === "user" ? user : opp} block={side === "opp" ? user : undefined} onPick={pick} />
        <Pick label="Length" value={overs} options={OVERS} onChange={setOvers} />
        <Difficulty />
        <div>
          <Pick label="Ground" value={venue} options={VENUES.map((x) => ({ v: x.id, l: x.city }))} onChange={(id) => set({ heroVenue: id })} />
          <p className="mt-1.5 text-sm text-dust">{v.name}. {v.note}. {v.radius} m boundary.</p>
        </div>
      </div>
    </Board>
  );
}

export function SeriesScreen() {
  const s = useGame((x) => x.series), { set, open } = useGame.getState();
  const [user, setUser] = useState("ind"), [opp, setOpp] = useState("aus"), [len, setLen] = useState(3), [overs, setOvers] = useState(5), [side, setSide] = useState<"user" | "opp">("user");
  useEffect(() => { set({ heroTeam: s?.user ?? (side === "user" ? user : opp) }); }, [user, opp, side, s, set]);
  if (s) {
    const w = s.results.filter((r) => r === "w").length, l = s.results.filter((r) => r === "l").length, need = Math.floor(s.length / 2) + 1;
    const over = w >= need || l >= need || s.results.length >= s.length;
    const n = s.results.length, U = teamById(s.user), O = teamById(s.opp), v = venueById(s.venues[n % s.venues.length]);
    return (
      <Board title={`${U.short} v ${O.short}`} sub={over ? (w > l ? `${U.name} take the series.` : l > w ? `${O.name} take the series.` : "Series drawn.") : `Match ${n + 1} of ${s.length}, at ${v.name}, ${v.city}. ${v.note}.`} back="home"
        foot={over ? <Btn onClick={() => set({ series: null })}>Start a new series</Btn> : <><Btn onClick={() => open({ user: s.user, opp: s.opp, overs: s.overs, venue: v.id, kind: "series", label: `Match ${n + 1}, ${U.short} v ${O.short}` })}>Play match {n + 1}</Btn><Btn kind="ghost" onClick={() => set({ series: null })}>Scrap series</Btn></>}>
        <div className="flex items-center justify-center gap-5 py-4"><Shirt team={U} size={110} /><Slot className="h-24 w-16 text-7xl">{w}</Slot><Slot className="h-24 w-16 text-7xl">{l}</Slot><Shirt team={O} size={110} /></div>
        <ol className="mt-4">{Array.from({ length: s.length }, (_, i) => <li key={i} className="flex justify-between border-b border-rule py-2.5 font-display text-xl font-bold"><span>Match {i + 1}, {venueById(s.venues[i]).city}</span><span className={s.results[i] === "w" ? "text-brass" : "text-dust"}>{s.results[i] === "w" ? `${U.short} won` : s.results[i] === "l" ? `${O.short} won` : s.results[i] === "t" ? "Tied" : "To play"}</span></li>)}</ol>
        <div className="mt-5"><Difficulty /></div>
      </Board>
    );
  }
  const ts = teamsIn("intl");
  return (
    <Board title="International series" sub="Same two sides, a new ground each match." back="home" foot={<Btn className="flex-1" onClick={() => { const vs = [...VENUES].sort(() => Math.random() - 0.5).slice(0, len).map((v) => v.id); set({ series: { user, opp, length: len, overs, results: [], venues: vs }, heroVenue: vs[0] }); }}>Start series</Btn>}>
      <div className="space-y-5">
        <Pick label="Choosing" value={side} options={[{ v: "user" as const, l: `You: ${teamById(user).name}` }, { v: "opp" as const, l: `Opponent: ${teamById(opp).name}` }]} onChange={setSide} />
        <TeamGrid teams={ts} value={side === "user" ? user : opp} block={side === "opp" ? user : opp} onPick={side === "user" ? setUser : setOpp} />
        <Pick label="Series length" value={len} options={[{ v: 3, l: "3 matches" }, { v: 5, l: "5 matches" }]} onChange={setLen} />
        <Pick label="Overs each" value={overs} options={OVERS} onChange={setOvers} />
        <Difficulty />
      </div>
    </Board>
  );
}

export function League() {
  const t = useGame((x) => x.tournament), { set, open } = useGame.getState();
  const [comp, setComp] = useState<CompId>("dpl"), [user, setUser] = useState("mum"), [overs, setOvers] = useState(5);
  useEffect(() => { set({ heroTeam: t?.user ?? user }); }, [t, user, set]);
  if (t) {
    const C = COMPS.find((c) => c.id === t.comp)!, U = teamById(t.user), f = userFixture(t);
    const opp = f ? teamById(f.a === t.user ? f.b : f.a) : null;
    const stage = t.stage === "semi" ? "Semi-final" : t.stage === "final" ? "Final" : `Round ${t.round + 1}`;
    const venue = venueById(C.venues[(t.round + (t.stage === "final" ? 1 : 0)) % C.venues.length]);
    const knocked = [...t.semis, ...(t.final ? [t.final] : [])];
    return (
      <Board wide title={C.name} back="home"
        sub={t.stage === "done" ? (t.champion === t.user ? `${U.name} are champions!` : `${teamById(t.champion!).name} lift the trophy.${t.out ? " Your run ended early." : ""}`) : `${stage}: ${U.name} v ${opp?.name}, at ${venue.name}, ${venue.city}.`}
        foot={t.stage === "done" ? <Btn onClick={() => set({ tournament: null })}>Play another season</Btn> : <><Btn onClick={() => open({ user: t.user, opp: opp!.id, overs: t.overs, venue: venue.id, kind: "league", label: `${C.name}, ${stage.toLowerCase()}` })}>Play {stage.toLowerCase()}</Btn><Btn kind="ghost" onClick={() => set({ tournament: null })}>Quit season</Btn></>}>
        {knocked.length > 0 && <div className="mb-6 space-y-1.5">{knocked.map((k, i) => { const nm = i < 2 ? `Semi-final ${i + 1}` : "Final"; return <div key={i} className="flex flex-wrap items-center gap-x-3 rounded-[4px] bg-slot px-4 py-2 font-display text-xl font-bold"><span className="w-28 text-dust">{nm}</span><span className={k.done?.win === k.a ? "text-brass" : ""}>{teamById(k.a).name} {k.done?.as}</span><span className="text-dust">v</span><span className={k.done?.win === k.b ? "text-brass" : ""}>{teamById(k.b).name} {k.done?.bs}</span></div>; })}</div>}
        {t.groups.map((g, gi) => (
          <table key={gi} className="mb-6 w-full border-collapse text-right tabular-nums">
            <thead><tr className="text-sm text-dust"><th className="pb-1.5 text-left font-normal">{t.groups.length > 1 ? `Group ${"AB"[gi]}` : "Table"}</th>{["P", "W", "L", "T", "NRR", "Pts"].map((h) => <th key={h} className="w-11 pb-1.5 font-normal">{h}</th>)}</tr></thead>
            <tbody>{sortRows(t, g).map((r, i) => { const T = teamById(r.id), q = i < (t.groups.length > 1 ? 2 : 4); return (
              <tr key={r.id} className={cn("border-t border-rule font-display text-xl font-bold", r.id === t.user && "bg-chalk text-board")}>
                <td className="flex items-center gap-2 py-1 pl-2 text-left"><i className="h-6 w-1.5" style={{ background: q ? "#f2b632" : "transparent" }} /><Shirt team={T} size={32} />{T.name}</td>
                {[r.p, r.w, r.l, r.t].map((x, k) => <td key={k}>{x}</td>)}<td className="w-16">{nrr(r) >= 0 ? "+" : ""}{nrr(r).toFixed(2)}</td><td className="pr-2">{r.pts}</td>
              </tr>); })}</tbody>
          </table>
        ))}
        {t.round > 0 && <><h2 className="mb-2 font-display text-2xl font-bold">Last round</h2>{t.rounds[Math.min(t.round, t.rounds.length) - 1].map((x, i) => x.done && <p key={i} className="border-t border-rule py-1.5 text-dust"><b className={x.done.win === x.a ? "text-chalk" : "font-normal"}>{teamById(x.a).name} {x.done.as}</b> v <b className={x.done.win === x.b ? "text-chalk" : "font-normal"}>{teamById(x.b).name} {x.done.bs}</b></p>)}</>}
        <div className="mt-5"><Difficulty /></div>
      </Board>
    );
  }
  const C = COMPS.find((c) => c.id === comp)!;
  return (
    <Board title="World Cup and leagues" back="home" foot={<Btn className="flex-1" onClick={() => set({ tournament: newTournament(comp, user, overs), heroVenue: C.venues[0] })}>Start {C.name}</Btn>}>
      <div className="space-y-1.5">
        {COMPS.map((c) => (
          <button key={c.id} aria-pressed={c.id === comp} onClick={() => { audio.unlock(); audio.click(); setComp(c.id); setUser(teamsIn(c.id)[0].id); set({ heroVenue: c.venues[0] }); }} className={cn("block w-full rounded-[4px] px-4 py-2.5 text-left", c.id === comp ? "bg-chalk text-board" : "bg-slot hover:bg-rule")}>
            <span className="font-display text-2xl leading-none font-bold">{c.name}</span> <span className="text-sm opacity-75">{c.tag}</span>
            <span className="block text-sm opacity-80">{c.blurb}</span>
          </button>
        ))}
      </div>
      <div className="mt-5 space-y-5">
        <div><div className="mb-1.5 text-sm text-dust">Your team: {teamById(user).name}</div><TeamGrid teams={teamsIn(comp)} value={user} onPick={setUser} /></div>
        <Pick label="Overs each" value={overs} options={OVERS} onChange={setOvers} />
        <Difficulty />
      </div>
    </Board>
  );
}

export function Challenges() {
  const done = useGame((s) => s.done), { open, set } = useGame.getState();
  return (
    <Board title="Finisher challenges" sub="Walk in with the game on the line." back="home">
      <ul className="space-y-1.5">
        {CHALLENGES.map((c) => { const need = c.start.target - c.start.score, b = c.overs * 6 - c.start.balls; return (
          <li key={c.id}>
            <button onMouseEnter={() => set({ heroTeam: c.user })} onClick={() => { audio.unlock(); audio.click(); open({ user: c.user, opp: c.opp, overs: c.overs, venue: c.venue, kind: "challenge", label: c.title, start: c.start, challengeId: c.id }); lockPointer(); }} className="flex w-full items-center gap-4 rounded-[4px] bg-slot p-3 text-left hover:bg-rule">
              <Slot className="h-14 min-w-14 px-1 text-4xl">{need}</Slot>
              <span className="min-w-0 flex-1"><span className="block font-display text-2xl leading-none font-bold">{c.title}</span><span className="mt-1 block text-sm text-dust">{c.story}</span><span className="block text-sm text-dust">{teamById(c.user).name} v {teamById(c.opp).name}, {need} off {b} balls</span></span>
              {done.includes(c.id) && <span className="rounded-[3px] bg-brass px-2 py-0.5 font-display text-lg font-bold text-[#1b1a10]">Done</span>}
            </button>
          </li>); })}
      </ul>
      <div className="mt-5"><Difficulty /></div>
    </Board>
  );
}

export function Locker() {
  const c = useGame((s) => s.career), bat = useGame((s) => s.bat), set = useGame((s) => s.set);
  const open = unlocked(c);
  const sr = c.balls ? ((c.runs / c.balls) * 100).toFixed(1) : "0";
  const stats: [string, string | number][] = [["Matches", c.matches], ["Wins", c.wins], ["Runs", c.runs], ["Strike rate", sr], ["Best score", c.best], ["Fifties", c.fifties], ["Hundreds", c.hundreds], ["Fours", c.fours], ["Sixes", c.sixes], ["Longest six", c.longest ? `${c.longest} m` : "0"], ["Middled", c.perfects], ["Trophies", c.titles.length]];
  return (
    <Board title="Bats and career" back="home">
      <ul className="space-y-1.5">
        {BATS.map((b) => { const ok = open.includes(b.id); const have = c[b.need.stat]; return (
          <li key={b.id}><button disabled={!ok} aria-pressed={bat === b.id} onClick={() => { audio.unlock(); audio.click(); set({ bat: b.id }); }} className={cn("flex w-full items-center gap-4 rounded-[4px] p-3 text-left", bat === b.id ? "bg-chalk text-board" : "bg-slot", ok ? bat !== b.id && "hover:bg-rule" : "opacity-60")}>
            <svg width="26" height="64" viewBox="0 0 26 64" aria-hidden><rect x="10" y="0" width="6" height="20" rx="2" fill={b.grip} /><path d="M4 22q0-4 5-4h8q5 0 5 4v38q0 4-4 4H8q-4 0-4-4z" fill={b.wood} /><path d="M4 26l18-4v18l-18 5z" fill={b.sticker} /><path d="M4 47l18-5v2l-18 5z" fill={b.accent} /></svg>
            <span className="flex-1"><span className="block font-display text-2xl leading-none font-bold">{b.name}</span><span className="mt-1 block text-sm opacity-80">{b.line}</span><span className="block text-sm opacity-80">Power {Math.round(b.power * 100)}, sweet spot {Math.round(b.sweet * 100)}</span></span>
            {!ok && <span className="text-right text-sm">Needs {b.need.n} {b.need.stat}<br />{have} so far</span>}
            {bat === b.id && <span className="font-display text-xl font-bold">In use</span>}
          </button></li>); })}
      </ul>
      <dl className="mt-6 grid grid-cols-2 gap-x-6 sm:grid-cols-3">{stats.map(([k, v]) => <div key={k} className="flex items-center justify-between border-t border-rule py-2"><dt className="text-dust">{k}</dt><dd className="font-display text-2xl font-bold tabular-nums">{v}</dd></div>)}</dl>
    </Board>
  );
}

export function SettingsForm() {
  const s = useGame((x) => x.settings), set = useGame((x) => x.setSettings);
  const Range = ({ k, l, min, max, step }: { k: keyof Settings; l: string; min: number; max: number; step: number }) => (
    <label className="flex items-center justify-between gap-4 text-base"><span>{l}</span><input type="range" min={min} max={max} step={step} value={s[k] as number} onChange={(e) => set({ [k]: Number(e.target.value) })} className="w-44" /></label>
  );
  const Check = ({ k, l, d }: { k: keyof Settings; l: string; d: string }) => (
    <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={s[k] as boolean} onChange={(e) => set({ [k]: e.target.checked })} className="mt-1 size-5 shrink-0 accent-[#f2b632]" /><span>{l}<span className="block text-sm text-dust">{d}</span></span></label>
  );
  return (
    <div className="space-y-5">
      <Difficulty />
      <Pick label="Batting camera (V key in match)" value={s.camMode} options={[{ v: "first" as const, l: "Helmet cam" }, { v: "broadcast" as const, l: "Broadcast 3rd-person" }]} onChange={(camMode) => set({ camMode })} />
      {Range({ k: "sens", l: "Mouse aim sensitivity", min: 0.3, max: 2.5, step: 0.05 })}
      {Range({ k: "pace", l: "Ball speed (right end is true pace)", min: 0.6, max: 1, step: 0.05 })}
      {Range({ k: "fov", l: "Field of view", min: 55, max: 85, step: 1 })}
      {Range({ k: "volume", l: "Volume", min: 0, max: 1, step: 0.05 })}
      {Range({ k: "crowd", l: "Crowd noise", min: 0, max: 1, step: 0.05 })}
      {Check({ k: "softAim", l: "Keep my eyes on the bowler while I aim", d: "Turn off to look directly where you want to hit" })}
      {Check({ k: "aimArrow", l: "Show aim arrow on the turf", d: "The direction a perfectly timed shot will go" })}
      {Check({ k: "footAssist", l: "Automatic footwork", d: "Gets you in line with the ball. W A S D always overrides it" })}
      {Check({ k: "pitchMarker", l: "Show pitch bounce marker", d: "Shows where the ball will pitch so you can judge length and line" })}
      {Check({ k: "invertScroll", l: "Flip scroll direction", d: "Scroll down plays lofted shots, scroll up plays along the ground" })}
      {Check({ k: "autoRun", l: "Partner calls the safe runs", d: "Turn off to run every single yourself by clicking" })}
      {Check({ k: "lookAssist", l: "Follow the ball after I hit it", d: "Your mouse always takes over when you move it" })}
      {Check({ k: "voice", l: "Spoken commentary", d: "Uses your browser's voice" })}
      {Check({ k: "shadows", l: "Shadows", d: "Turn off if the game runs slowly" })}
    </div>
  );
}
export const SettingsScreen = () => <Board title="Settings" back="home"><SettingsForm /></Board>;

export function Toss() {
  const cfg = useGame((s) => s.setup) as MatchConfig, begin = useGame((s) => s.begin), leaveTo = useGame((s) => s.go);
  const U = teamById(cfg.user), O = teamById(cfg.opp), v = venueById(cfg.venue);
  const [res, setRes] = useState<null | { side: string; won: boolean; oppBats: boolean }>(null), [flying, setFlying] = useState(false);
  const flip = (call: string) => { const side = Math.random() < 0.5 ? "Heads" : "Tails"; setFlying(true); audio.unlock(); audio.tick(); setTimeout(() => { setFlying(false); audio.gloves(); setRes({ side, won: side === call, oppBats: Math.random() < 0.5 }); }, 1100); };
  const go = (first: boolean) => { begin(first); lockPointer(); };
  return (
    <Board title={`${U.short} v ${O.short}`} sub={`${cfg.label}. ${v.name}, ${v.city}. ${v.note}.`}
      foot={<Btn kind="ghost" onClick={() => leaveTo(cfg.kind === "league" ? "league" : cfg.kind === "series" ? "series" : "quick")}>Back</Btn>}>
      <div className="flex items-center justify-center gap-6 py-2"><Shirt team={U} size={120} /><Shirt team={O} size={120} /></div>
      <div className="flex min-h-64 flex-col items-center justify-center gap-5 text-center">
        <div className={cn("grid size-28 place-items-center rounded-full border-4 border-[#c98a12] bg-brass font-display text-3xl font-extrabold text-[#5a3c00]", flying && "coin")}>{flying ? "" : res ? res.side : "Toss"}</div>
        {!res && <><p>Call it in the air.</p><div className="flex gap-3"><Btn disabled={flying} onClick={() => flip("Heads")}>Heads</Btn><Btn disabled={flying} onClick={() => flip("Tails")}>Tails</Btn></div></>}
        {res?.won && <><p>You won the toss. What will it be?</p><div className="flex flex-wrap justify-center gap-3"><Btn onClick={() => go(true)}>Bat first</Btn><Btn onClick={() => go(false)}>Chase</Btn></div></>}
        {res && !res.won && <><p>{O.name} won it and {res.oppBats ? "will bat first. You are chasing." : "put you in to bat."}</p><Btn onClick={() => go(!res.oppBats)}>{res.oppBats ? "See their total, then chase" : "Walk out to bat"}</Btn></>}
      </div>
    </Board>
  );
}

export function Chase() {
  const m = useGame((s) => s.match)!, finish = useGame((s) => s.finish);
  const o = m.oppInnings!, O = teamById(m.cfg.opp), [i, setI] = useState(0);
  const total = o.events.length, end = i >= total;
  useEffect(() => { if (end) return; const e = i ? o.events[i - 1] : null; const id = setTimeout(() => setI(i + 1), e?.w ? 520 : e && e.r >= 4 ? 260 : Math.max(35, 5200 / total)); if (e?.w) audio.stumps(); else if (e && e.r >= 4) audio.bat(0.4, true); return () => clearTimeout(id); }, [i, end, o, total]);
  useEffect(() => { useGame.getState().set({ heroTeam: m.cfg.opp }); return () => useGame.getState().set({ heroTeam: m.cfg.user }); }, [m.cfg]);
  const seen = o.events.slice(0, i), score = seen.reduce((a, b) => a + b.r, 0), w = seen.filter((e) => e.w).length, need = m.score + 1 - score;
  return (
    <Board title={`${O.name} chase ${m.score + 1}`} sub={`You made ${m.score}/${m.wkts}. Your bowlers are on.`} foot={end ? <Btn className="flex-1" onClick={() => finish(o)}>See the result</Btn> : <Btn kind="ghost" onClick={() => setI(total)}>Skip to the end</Btn>}>
      <div className="flex items-center justify-center gap-2 py-6"><span className="slot h-28 min-w-32 px-3 text-8xl">{score}</span><span className="slot h-28 w-20 text-7xl">{w}</span></div>
      <p className="text-center font-display text-3xl font-bold">{need <= 0 ? "They got there." : end ? `${need - 1 === 0 ? "Scores level!" : `Fell ${need - 1} short.`}` : `${need} needed off ${m.cfg.overs * 6 - i}`}</p>
      <div className="mt-6 flex flex-wrap gap-1">{seen.slice(-42).map((e, k) => <span key={k} className={cn("grid size-8 place-items-center rounded-[3px] font-display text-lg font-bold", runColor(e.w ? "W" : String(e.r)))}>{e.w ? "W" : e.r}</span>)}</div>
    </Board>
  );
}

export function ResultScreen() {
  const m = useGame((s) => s.match)!, r = useGame((s) => s.result)!, { leave, open, set } = useGame.getState();
  const cfg = m.cfg, U = teamById(cfg.user);
  useEffect(() => { if (r.won) { audio.cheer(1); audio.horn(); } else audio.groan(); }, [r]);
  const tied = r.won === null && cfg.kind !== "super" && cfg.kind !== "challenge" && !(cfg.kind === "league" && useGame.getState().tournament?.stage === "group");
  const superOver = () => { open({ ...cfg, kind: "super", parent: cfg.kind as "quick", overs: 1, maxWkts: 2, label: "Super over", start: undefined }); lockPointer(); };
  const again = () => { if (cfg.kind === "challenge") { open(cfg); lockPointer(); } else open(cfg); };
  const max = Math.max(6, ...m.overRuns);
  const how = (b: (typeof m.bat)[0]) => b.how ?? (b.in ? "not out" : "");
  return (
    <Board wide title={r.title} sub={r.detail}
      foot={tied ? <Btn onClick={superOver}>Play the super over</Btn> : <><Btn onClick={() => leave()}>Continue</Btn>{(cfg.kind === "quick" || cfg.kind === "challenge") && <Btn kind="ghost" onClick={again}>{cfg.kind === "challenge" && !r.won ? "Try again" : "Play again"}</Btn>}</>}>
      {r.unlocked.map((b) => <button key={b} onClick={() => { set({ bat: b }); audio.click(); }} className="mb-3 block w-full rounded-[4px] bg-brass px-4 py-3 text-left font-display text-2xl font-bold text-[#1b1a10]">New bat unlocked: {batById(b).name}. Click to use it.</button>)}
      <h2 className="mb-1 font-display text-3xl font-bold">{U.name} {m.score}/{m.wkts} <span className="text-dust">({oversText(m.balls)} ov)</span></h2>
      <table className="w-full border-collapse text-right tabular-nums">
        <thead><tr className="text-sm text-dust"><th className="text-left font-normal">Batter</th>{["R", "B", "4s", "6s", "SR"].map((h) => <th key={h} className="w-11 font-normal">{h}</th>)}</tr></thead>
        <tbody>{m.bat.filter((b) => (b.in || b.how) && b.how !== "out earlier").map((b) => <tr key={b.idx} className="border-t border-rule"><td className="py-1 text-left"><span className="font-display text-xl font-bold">{b.name}</span> <span className="text-sm text-dust">{how(b)}</span></td><td className="font-display text-xl font-bold">{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? Math.round((b.runs / b.balls) * 100) : 0}</td></tr>)}</tbody>
      </table>
      <p className="mt-1.5 text-sm text-dust">Extras {m.extras}. Played in {REALISM.name}.</p>
      <div className="mt-6 flex flex-wrap items-start gap-8">
        <div><h3 className="mb-2 font-display text-2xl font-bold">Wagon wheel</h3><WagonWheel shots={m.shots} /></div>
        <div><h3 className="mb-2 font-display text-2xl font-bold">Pitch map</h3><PitchMap pitches={m.pitches} /></div>
        <div className="min-w-52 flex-1"><h3 className="mb-2 font-display text-2xl font-bold">Runs per over</h3>
          <div className="flex h-44 items-end gap-1 border-b-2 border-rule">{m.overRuns.map((x, i) => <div key={i} className="flex max-w-14 flex-1 flex-col items-center justify-end" style={{ height: "100%" }}><span className="font-display text-base font-bold">{x}</span><div className="w-full bg-brass" style={{ height: `${(x / max) * 82}%` }} /></div>)}</div>
        </div>
      </div>
      <h3 className="mt-6 mb-1 font-display text-2xl font-bold">{teamById(cfg.opp).name} bowling</h3>
      {m.bowl.filter((b) => b.balls || b.runs).map((b) => <div key={b.idx} className="flex justify-between border-t border-rule py-1"><span className="font-display text-xl font-bold">{b.name}</span><span className="tabular-nums">{b.wkts} for {b.runs} ({oversText(b.balls)})</span></div>)}
      {m.oppInnings && <><h3 className="mt-6 mb-1 font-display text-2xl font-bold">{teamById(cfg.opp).name} {m.oppInnings.score}/{m.oppInnings.wkts}</h3>{m.oppInnings.top.map((b) => <div key={b.name} className="flex justify-between border-t border-rule py-1"><span className="font-display text-xl font-bold">{b.name}</span><span className="tabular-nums">{b.r} ({b.b})</span></div>)}</>}
    </Board>
  );
}
