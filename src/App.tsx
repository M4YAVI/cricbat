import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import Hud, { lockPointer } from "./components/Hud";
import { Challenges, Chase, Home, League, Locker, Quick, ResultScreen, SeriesScreen, SettingsScreen, Toss } from "./components/Menus";
import Stadium from "./components/Stadium";
import { audio } from "./game/audio";
import { engine } from "./game/engine";
import { useGame } from "./game/store";

function Loop() {
  const cam = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame((_, dt) => engine.update(dt, cam));
  return <primitive object={engine.root} />;
}

function useControls() {
  useEffect(() => {
    const live = () => { const s = useGame.getState(); return s.screen === "match" && !s.paused; };
    const move = (e: MouseEvent) => { if (live()) engine.look(e.movementX, e.movementY); };
    const wheel = (e: WheelEvent) => { if (!live()) return; e.preventDefault(); engine.wheel(e.deltaY, e.deltaMode); };
    const down = (e: MouseEvent) => {
      if (!live() || e.button !== 0) return;
      if (!document.pointerLockElement) lockPointer();
      engine.click();
    };
    const pause = () => { const s = useGame.getState(); if (s.screen === "match" && !s.paused) s.set({ paused: true }); };
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "KeyP") {
        const s = useGame.getState();
        if (s.screen !== "match") return;
        if (s.paused) { if (e.code === "KeyP") { s.set({ paused: false }); lockPointer(); } } else { pause(); document.exitPointerLock?.(); }
        return;
      }
      if (!live()) return;
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (!e.repeat) engine.key(e.code, true, e.shiftKey);
    };
    const up = (e: KeyboardEvent) => engine.key(e.code, false, false);
    let was = false;
    const lock = () => { const now = !!document.pointerLockElement; if (was && !now) pause(); was = now; };
    addEventListener("mousemove", move); addEventListener("wheel", wheel, { passive: false }); addEventListener("mousedown", down);
    addEventListener("keydown", key); addEventListener("keyup", up); addEventListener("blur", pause); document.addEventListener("pointerlockchange", lock);
    const off = useGame.subscribe((s, p) => { if (p.screen === "match" && s.screen !== "match" && document.pointerLockElement) { was = false; document.exitPointerLock(); } });
    return () => {
      removeEventListener("mousemove", move); removeEventListener("wheel", wheel); removeEventListener("mousedown", down);
      removeEventListener("keydown", key); removeEventListener("keyup", up); removeEventListener("blur", pause); document.removeEventListener("pointerlockchange", lock); off();
    };
  }, []);
}

const SCREENS = { home: Home, quick: Quick, series: SeriesScreen, league: League, challenges: Challenges, locker: Locker, settings: SettingsScreen, toss: Toss, chase: Chase, result: ResultScreen, match: Hud };

export default function App() {
  const screen = useGame((s) => s.screen), paused = useGame((s) => s.paused);
  const [fonts, setFonts] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useControls();
  useEffect(() => {
    const s = useGame.getState().settings;
    audio.volume(s.volume, s.crowd);
    // jersey names and numbers are painted with this face, so wait for it
    const go = () => { engine.paintBoard(); setFonts(true); };
    Promise.race([Promise.all(["600", "700", "800"].map((w) => document.fonts.load(`${w} 40px 'Saira Extra Condensed'`))), new Promise((r) => setTimeout(r, 1500))]).then(go, go);
  }, []);
  const S = SCREENS[screen];
  return (
    <div ref={stage} id="stage" className="fixed inset-0" style={{ cursor: screen === "match" && !paused ? "none" : undefined }}>
      {fonts && (
        <>
          <Canvas shadows="percentage" dpr={[1, 1.75]} camera={{ fov: 42, near: 0.04, far: 900 }} gl={{ antialias: true, powerPreference: "high-performance", toneMappingExposure: 1.02 }}>
            <Stadium />
            <Loop />
          </Canvas>
          <S />
        </>
      )}
    </div>
  );
}
