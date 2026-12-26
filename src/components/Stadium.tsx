import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { teamById, venueById, type Venue } from "../data/teams";
import { engine, uniforms } from "../game/engine";
import { CENTRE_Z, PITCH, RING } from "../game/physics";
import { useGame } from "../game/store";
import { adTexture, grainTexture, outfieldTexture, pitchTexture, discTexture } from "../game/textures";

const SKY = {
  day: { top: "#2f78c4", mid: "#8dc2ea", low: "#e2eef2", sun: "#fff3da", sunI: 3.1, hemi: 1.35, amb: "#cfe4ff", gnd: "#6f8f4c", fog: "#cfe2ea" },
  dusk: { top: "#25366e", mid: "#c26e6a", low: "#ffc27a", sun: "#ffc48a", sunI: 2.5, hemi: 1.25, amb: "#d7c4e8", gnd: "#6a7a48", fog: "#c99a8a" },
  night: { top: "#050a18", mid: "#0d1a34", low: "#24365a", sun: "#f1f6ff", sunI: 2.7, hemi: 1.05, amb: "#b9cdf2", gnd: "#4e6a40", fog: "#121e38" },
  overcast: { top: "#7d8f9e", mid: "#b1bec7", low: "#dfe4e4", sun: "#f4f3ec", sunI: 1.7, hemi: 1.9, amb: "#dde6ec", gnd: "#6b8558", fog: "#c9d2d6" },
};

function Sky({ v }: { v: Venue }) {
  const s = SKY[v.time];
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { a: { value: new THREE.Color(s.top) }, b: { value: new THREE.Color(s.mid) }, c: { value: new THREE.Color(s.low) }, cl: { value: v.time === "night" ? 0 : v.time === "overcast" ? 0.9 : 0.55 }, st: { value: v.time === "night" ? 1 : 0 } },
    vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `varying vec3 d; uniform vec3 a,b,c; uniform float cl,st;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float s=0.,w=.5;for(int i=0;i<5;i++){s+=w*n(p);p*=2.1;w*=.5;}return s;}
      void main(){ float y=max(normalize(d).y,0.); vec3 k=mix(c,b,smoothstep(0.,.28,y)); k=mix(k,a,smoothstep(.2,.8,y));
        vec2 q=d.xz/(y+.12); float f=smoothstep(.5,.85,fb(q*1.1+3.)); k=mix(k,mix(c,vec3(1.),.45),f*cl*smoothstep(.02,.25,y));
        if(st>.5){vec2 g=floor(d.xz/(y+.3)*170.); k+=step(.9975,h(g))*smoothstep(.15,.5,y)*.7;}
        gl_FragColor=vec4(k,1.);
#include <colorspace_fragment>
}`,
  }), [s, v.time]);
  return <mesh material={mat} position={[0, -6, CENTRE_Z]}><sphereGeometry args={[430, 32, 20]} /></mesh>;
}

/** Walk `s` metres round the 30-yard circle: two semicircles joined by straights */
function ringPoint(s: number): [number, number] {
  const half = Math.PI * RING;
  if (s < half) { const a = s / RING; return [Math.cos(a) * RING, Math.sin(a) * RING]; }
  s -= half;
  if (s < PITCH) return [-RING, -s];
  s -= PITCH;
  if (s < half) { const a = s / RING; return [-Math.cos(a) * RING, -PITCH - Math.sin(a) * RING]; }
  return [RING, -PITCH + (s - half)];
}

const ROWS = 15;
function tierProfile(r0: number, y0: number, rows: number, dr: number, dy: number) {
  const p: THREE.Vector2[] = [new THREE.Vector2(r0, 0), new THREE.Vector2(r0, y0)];
  for (let i = 0; i < rows; i++) { p.push(new THREE.Vector2(r0 + (i + 1) * dr, y0 + i * dy)); p.push(new THREE.Vector2(r0 + (i + 1) * dr, y0 + (i + 1) * dy)); }
  return p;
}

function Crowd({ v, colors }: { v: Venue; colors: string[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const seats = useMemo(() => {
    const out: [number, number, number, number][] = [];
    const add = (r0: number, y0: number, rows: number, dr: number, dy: number, gap: number) => {
      for (let i = 0; i < rows; i++) {
        const r = r0 + (i + 0.55) * dr, n = Math.floor((Math.PI * 2 * r) / gap);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          if ((a * 14) / Math.PI % 1 < 0.045) continue; // aisles
          if (Math.random() < 0.13) continue;
          out.push([Math.sin(a) * r, y0 + i * dy, Math.cos(a) * r + CENTRE_Z, a]);
        }
      }
    };
    const R = v.radius + 7;
    add(R, 1.7, ROWS, 1.05, 0.62, 1.02);
    if (v.tiers === 2) add(R + ROWS * 1.05 + 1, 15.5, 11, 1.1, 0.85, 1.25);
    return out;
  }, [v]);
  const geo = useMemo(() => {
    const body = new THREE.BoxGeometry(0.5, 0.72, 0.34).translate(0, 0.42, 0), head = new THREE.IcosahedronGeometry(0.17, 0).translate(0, 0.96, 0);
    const b = body.toNonIndexed(), pos: number[] = [], nor: number[] = [], hd: number[] = [];
    for (const [g, h] of [[b, 0], [head, 1]] as const) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) hd.push(h); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("aHead", new THREE.Float32BufferAttribute(hd, 1));
    return g;
  }, []);
  const mat = useMemo(() => {
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = uniforms.uTime; s.uniforms.uExcite = uniforms.uExcite;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aHead; uniform float uTime,uExcite; varying float vH; varying float vS;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          float sd = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898,78.233)))*43758.5453);
          float ang = atan(instanceMatrix[3].x, instanceMatrix[3].z);
          float wave = smoothstep(.75,1.,sin(ang*2. - uTime*2.4))*.35;
          float jump = abs(sin(uTime*(5.+sd*4.)+sd*20.));
          transformed.y += (jump*(.12+uExcite*.75)*step(1.-min(1.,uExcite*1.25+.12),sd) + wave*uExcite);
          transformed.x += sin(uTime*2.+sd*9.)*.03; vH=aHead; vS=sd;`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH; varying float vS;")
        .replace("#include <color_fragment>", "#include <color_fragment>\n if(vH>.5) diffuseColor.rgb = mix(vec3(.2,.1,.06),vec3(.72,.45,.3),vS);");
    };
    return m;
  }, []);
  useEffect(() => {
    const m = ref.current!, o = new THREE.Object3D(), c = new THREE.Color();
    seats.forEach(([x, y, z, a], i) => { o.position.set(x, y, z); o.rotation.y = a + Math.PI; o.scale.setScalar(0.9 + Math.random() * 0.25); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    const rest = ["#e8e4d8", "#d8d2c2", "#39424c", "#9fb3c0", "#7a3b36", "#c9a86a"];
    seats.forEach((_, i) => { const r = Math.random(); c.set(r < 0.42 ? colors[0] : r < 0.6 ? colors[1] : r < 0.7 ? colors[2] : rest[i % rest.length]); c.multiplyScalar(0.7 + Math.random() * 0.45); m.setColorAt(i, c); });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [seats, colors]);
  return <instancedMesh key={seats.length} ref={ref} args={[geo, mat, seats.length]} frustumCulled={false} />;
}

function Backdrop({ v }: { v: Venue }) {
  const items = useMemo(() => {
    let s = v.id.length * 97 + v.radius;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    if (v.back === "city") return Array.from({ length: 70 }, (_, i) => { const a = (i / 70) * 6.283 + r() * 0.06, d = 190 + r() * 110; return { x: Math.sin(a) * d, z: Math.cos(a) * d, w: 11 + r() * 15, h: 26 + r() * r() * 95, a }; });
    return Array.from({ length: 110 }, (_, i) => { const a = (i / 110) * 6.283 + r() * 0.05, d = 125 + r() * 60; return { x: Math.sin(a) * d, z: Math.cos(a) * d, w: 5 + r() * 6, h: 14 + r() * 14, a }; });
  }, [v]);
  const ref = useRef<THREE.InstancedMesh>(null), trunk = useRef<THREE.InstancedMesh>(null);
  const night = v.time === "night" || v.time === "dusk";
  const win = useMemo(() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, 64, 128);
    for (let y = 4; y < 124; y += 8) for (let x = 4; x < 60; x += 8) if (Math.random() < 0.42) { g.fillStyle = Math.random() < 0.7 ? "#ffd998" : "#bcd4ff"; g.fillRect(x, y, 4, 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }, []);
  useEffect(() => {
    const o = new THREE.Object3D();
    items.forEach((b, i) => {
      if (v.back === "city") { o.position.set(b.x, b.h / 2 - 2, b.z); o.scale.set(b.w, b.h, b.w); }
      else if (v.back === "palms") { o.position.set(b.x, b.h + 3, b.z); o.scale.set(b.w * 0.75, 1.6, b.w * 0.75); }
      else { o.position.set(b.x, b.h * 0.62, b.z); o.scale.set(b.w, b.h * 0.5, b.w); }
      o.rotation.y = b.a; o.updateMatrix(); ref.current!.setMatrixAt(i, o.matrix);
      if (trunk.current) { o.position.set(b.x, b.h / 2, b.z); o.scale.set(0.5, b.h, 0.5); o.updateMatrix(); trunk.current.setMatrixAt(i, o.matrix); }
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (trunk.current) trunk.current.instanceMatrix.needsUpdate = true;
  }, [items, v.back]);
  const mountain = useMemo(() => {
    if (v.back !== "mountain") return null;
    const g = new THREE.PlaneGeometry(520, 105, 90, 18), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / 260, k = p.getY(i) / 105 + 0.5;
      const flat = Math.min(1, Math.max(0, (1 - Math.abs(x)) * 2.5)) * 0.88 + Math.sin(x * 23) * 0.025 + (Math.abs(x + 0.62) < 0.1 ? 0.12 : 0);
      p.setY(i, k * 105 * flat); p.setZ(i, -k * 42 + Math.sin(x * 70 + k * 5) * 5 * (1 - k * 0.4));
    }
    const n = g.toNonIndexed(); n.computeVertexNormals(); return n;
  }, [v.back]);
  return (
    <group position={[0, 0, CENTRE_Z]}>
      <instancedMesh key={v.id} ref={ref} args={[undefined, undefined, items.length]} frustumCulled={false}>
        {v.back === "city" ? <boxGeometry /> : v.back === "palms" ? <coneGeometry args={[1, 1.4, 7]} /> : <icosahedronGeometry args={[1, 1]} />}
        {v.back === "city" ? <meshLambertMaterial color={night ? "#1b2538" : "#9fb0bd"} emissive="#ffffff" emissiveMap={win} emissiveIntensity={night ? 0.8 : 0} /> : <meshLambertMaterial color={night ? "#1d3a26" : "#3f6b38"} flatShading />}
      </instancedMesh>
      {v.back !== "city" && <instancedMesh key={v.id + "t"} ref={trunk} args={[undefined, undefined, items.length]} frustumCulled={false}><cylinderGeometry args={[0.7, 1, 1, 6]} /><meshLambertMaterial color="#5b4632" /></instancedMesh>}
      {mountain && <mesh geometry={mountain} position={[0, -4, -290]}><meshLambertMaterial color="#7f8794" flatShading /></mesh>}
    </group>
  );
}

export default function Stadium() {
  const vid = useGame((s) => s.heroVenue), tid = useGame((s) => s.heroTeam), shadows = useGame((s) => s.settings.shadows);
  const v = venueById(vid), sky = SKY[v.time], kit = teamById(tid).kit, night = v.time === "night" || v.time === "dusk";
  const colors = useMemo(() => [kit.base, kit.alt, kit.trim], [kit]);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => { scene.fog = new THREE.Fog(sky.fog, 150, 520); }, [scene, sky.fog]);

  // Procedural Stadium PBR Environment Map via PMREMGenerator for realistic reflections on helmets, skin, fabric, and ball
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uTop: { value: new THREE.Color(sky.top) },
        uMid: { value: new THREE.Color(sky.mid) },
        uGnd: { value: new THREE.Color(sky.gnd) },
      },
      vertexShader: "varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `varying vec3 vP; uniform vec3 uTop,uMid,uGnd;
        void main(){
          float y = vP.y;
          vec3 col = y > 0.0 ? mix(uMid, uTop, smoothstep(0.0, 0.75, y)) : mix(uMid * 0.7, uGnd * 0.65, smoothstep(0.0, -0.5, y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));
    // Bright studio/floodlight specular bounce cards so helmets, grilles, and skin catch realistic highlights
    const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(sky.sun).multiplyScalar(night ? 4.2 : 3.2) });
    const cardGeo = new THREE.PlaneGeometry(5.5, 3.2);
    const lightPositions: [number, number, number][] = [
      [-9, 11, 7],
      [9, 11, 7],
      [-9, 11, -9],
      [9, 11, -9],
    ];
    for (const [lx, ly, lz] of lightPositions) {
      const m = new THREE.Mesh(cardGeo, lightMat);
      m.position.set(lx, ly, lz);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    }
    const rt = pmrem.fromScene(envScene, 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = night ? 0.75 : 0.68;
    domeGeo.dispose();
    domeMat.dispose();
    cardGeo.dispose();
    lightMat.dispose();
    pmrem.dispose();
    return () => {
      rt.dispose();
      scene.environment = null;
    };
  }, [gl, scene, sky.top, sky.mid, sky.gnd, sky.sun, night]);
  const grass = useMemo(() => outfieldTexture(v), [v]), pitch = useMemo(() => pitchTexture(v), [v]), ads = useMemo(() => adTexture(), []);
  const grain = useMemo(() => { const t = grainTexture("#b4b4b4", "#505050", 5200); t.repeat.set(90, 90); return t; }, []);
  const glow = useMemo(() => discTexture("rgba(255,255,255,1)"), []);
  useEffect(() => () => grass.dispose(), [grass]);
  useEffect(() => () => pitch.dispose(), [pitch]);
  const R = v.radius, S = R + 7;
  const t1 = useMemo(() => new THREE.LatheGeometry(tierProfile(S, 1.7, ROWS, 1.05, 0.62), 72), [S]);
  const t2 = useMemo(() => new THREE.LatheGeometry(tierProfile(S + ROWS * 1.05 + 1, 15.5, 11, 1.1, 0.85), 72), [S]);
  const rEnd = S + ROWS * 1.05 + (v.tiers === 2 ? 14 : 1.5), roofY = v.tiers === 2 ? 30 : 17;
  const roof = useMemo(() => new THREE.LatheGeometry([new THREE.Vector2(rEnd - (v.tiers === 2 ? 13 : 9), roofY - 0.6), new THREE.Vector2(rEnd - (v.tiers === 2 ? 13 : 9), roofY), new THREE.Vector2(rEnd + 2, roofY + 2.4), new THREE.Vector2(rEnd + 2, roofY - 5)], 72), [rEnd, roofY, v.tiers]);
  const facade = useMemo(() => new THREE.CylinderGeometry(rEnd + 1.8, rEnd + 1.8, roofY - 1, 72, 1, true), [rEnd, roofY]);
  const sun = useRef<THREE.DirectionalLight>(null);
  useEffect(() => { const s = sun.current!; s.target.position.set(0, 0, -7); s.target.updateMatrixWorld(); }, []);
  useFrame((_, dt) => { ads.offset.x += dt * 0.004; });
  const towers = [0.7, 2.44, 3.84, 5.58].map((a) => [Math.sin(a) * (rEnd + 5), Math.cos(a) * (rEnd + 5) + CENTRE_Z, a] as const);
  return (
    <>
      <Sky v={v} />
      <hemisphereLight args={[sky.amb, sky.gnd, sky.hemi]} />
      <directionalLight ref={sun} position={v.time === "dusk" ? [-34, 22, 12] : v.time === "night" ? [22, 42, 16] : [-24, 40, 18]} intensity={sky.sunI} color={sky.sun} castShadow={shadows} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0006} shadow-normalBias={0.02}>
        <orthographicCamera attach="shadow-camera" args={[-19, 19, 19, -19, 1, 110]} />
      </directionalLight>
      <directionalLight position={[30, 34, -60]} intensity={night ? 0.9 : 0.25} color={sky.amb} />
      {/* ground */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, CENTRE_Z]} receiveShadow><circleGeometry args={[S + 1, 80]} /><meshStandardMaterial map={grass} bumpMap={grain} bumpScale={1.4} roughness={1} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.6, CENTRE_Z]}><circleGeometry args={[430, 48]} /><meshLambertMaterial color={night ? "#1c2a22" : "#6f8a58"} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, -10.06]} receiveShadow><planeGeometry args={[4, 24]} /><meshStandardMaterial map={pitch} roughness={0.95} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} /></mesh>
      {/* 30-yard circle */}
      {useMemo(() => Array.from({ length: 58 }, (_, i) => { const [x, z] = ringPoint((i / 58) * (2 * Math.PI * RING + 2 * PITCH)); return <mesh key={i} position={[x, 0.015, z]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.16, 10]} /><meshBasicMaterial color="#f4f2e6" /></mesh>; }), [])}
      {/* rope */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.1, CENTRE_Z]}><torusGeometry args={[R, 0.13, 8, 140]} /><meshLambertMaterial color={kit.trim} emissive={kit.trim} emissiveIntensity={0.25} /></mesh>
      {/* boards */}
      <mesh position={[0, 0.55, CENTRE_Z]} scale={[-1, 1, 1]}><cylinderGeometry args={[R + 3.6, R + 3.6, 1.1, 90, 1, true]} /><meshBasicMaterial map={ads} side={THREE.DoubleSide} color={night ? "#ffffff" : "#dcdcd6"} toneMapped={false} /></mesh>
      {/* stands */}
      <group position={[0, 0, CENTRE_Z]}>
        <mesh geometry={t1}><meshLambertMaterial color={v.seat} side={THREE.DoubleSide} /></mesh>
        {v.tiers === 2 && <mesh geometry={t2}><meshLambertMaterial color={v.seat} side={THREE.DoubleSide} /></mesh>}
        {v.tiers === 2 && <mesh position={[0, 14.7, 0]}><cylinderGeometry args={[S + ROWS * 1.05 + 0.9, S + ROWS * 1.05 + 0.9, 1.5, 80, 1, true]} /><meshBasicMaterial color={kit.base} side={THREE.DoubleSide} /></mesh>}
        <mesh geometry={roof}><meshLambertMaterial color={v.roof} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={facade} position={[0, (roofY - 1) / 2, 0]}><meshLambertMaterial color="#59636b" side={THREE.DoubleSide} /></mesh>
        {Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * 6.283 + 0.11, r = rEnd - 1; return <mesh key={i} position={[Math.sin(a) * r, roofY / 2, Math.cos(a) * r]}><cylinderGeometry args={[0.22, 0.22, roofY, 6]} /><meshLambertMaterial color={v.roof} /></mesh>; })}
      </group>
      <Crowd v={v} colors={colors} />
      {/* sight screens */}
      {[-1, 1].map((d) => (
        <group key={d} position={[0, 0, CENTRE_Z + d * (R + 4.6)]} rotation-y={d > 0 ? Math.PI : 0}>
          <mesh position={[0, 4.4, 0]}><boxGeometry args={[17, 8.8, 0.4]} /><meshLambertMaterial color="#24382e" /></mesh>
          <mesh position={[0, 8.95, 0]}><boxGeometry args={[17.4, 0.3, 0.7]} /><meshLambertMaterial color="#e9e6da" /></mesh>
        </group>
      ))}
      {/* big screens */}
      {[-0.42, 0.42, Math.PI].map((a) => (
        <group key={a} position={[Math.sin(a) * -(rEnd - 9), roofY + 5.6, Math.cos(a) * -(rEnd - 9) + CENTRE_Z]} rotation-y={a}>
          <mesh position={[0, 0, -0.5]}><boxGeometry args={[23.4, 10.2, 0.8]} /><meshLambertMaterial color="#14181b" /></mesh>
          <mesh><planeGeometry args={[22.4, 9.3]} /><meshBasicMaterial map={engine.boardTex} toneMapped={false} fog={false} /></mesh>
          {[-8, 8].map((x) => <mesh key={x} position={[x, -7.5, -0.6]}><boxGeometry args={[0.6, 7, 0.6]} /><meshLambertMaterial color="#59636b" /></mesh>)}
        </group>
      ))}
      {/* floodlights */}
      {towers.map(([x, z, a]) => (
        <group key={a} position={[x, 0, z]} rotation-y={a + Math.PI}>
          <mesh position={[0, 24, 0]}><cylinderGeometry args={[0.6, 1.2, 48, 8]} /><meshLambertMaterial color="#aab3b8" /></mesh>
          <mesh position={[0, 50, 0]} rotation-x={0.35}><boxGeometry args={[13, 8, 0.8]} /><meshLambertMaterial color="#2a3136" /></mesh>
          {Array.from({ length: 20 }, (_, i) => <mesh key={i} position={[(i % 5) * 2.4 - 4.8, 47.4 + Math.floor(i / 5) * 1.8, 0.6 + (3 - Math.floor(i / 5)) * 0.35]} rotation-x={0.35}><circleGeometry args={[0.75, 12]} /><meshBasicMaterial color={night ? "#ffffff" : "#c9d2d6"} toneMapped={false} /></mesh>)}
          {night && <sprite position={[0, 50, 2]} scale={[42, 34, 1]}><spriteMaterial map={glow} color="#cfe0ff" transparent opacity={0.42} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} /></sprite>}
        </group>
      ))}
      <Backdrop v={v} />
    </>
  );
}
