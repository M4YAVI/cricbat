import * as THREE from "three";
import { sculptedLimb } from "./humanoid";
import { fabricBumpTexture, leatherBumpTexture } from "./textures";

const L_UPPER = 0.305;
const L_FORE = 0.285;
const MAX_REACH = L_UPPER + L_FORE - 0.005;
const MIN_REACH = Math.abs(L_UPPER - L_FORE) + 0.03;

const DOWN = new THREE.Vector3(0, -1, 0);
const _toT = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _uDir = new THREE.Vector3();
const _fDir = new THREE.Vector3();
const _sEff = new THREE.Vector3();

// Shared anatomical geometries for first-person viewmodel arms (never stretched!)
const FP_GEO = {
  upper: sculptedLimb(
    [[0, 0.056], [0.16, 0.062], [0.46, 0.057], [0.78, 0.047], [0.95, 0.043], [1, 0.039]],
    L_UPPER,
    20,
  ),
  sleeve: sculptedLimb(
    [[0, 0.067], [0.15, 0.07], [0.55, 0.064], [0.92, 0.06], [1, 0.057]],
    0.19,
    20,
  ),
  sleeveTrim: new THREE.CylinderGeometry(0.059, 0.059, 0.016, 20).translate(0, -0.185, 0),
  elbowCap: new THREE.SphereGeometry(0.041, 14, 12),
  fore: sculptedLimb(
    [[0, 0.042], [0.18, 0.046], [0.46, 0.041], [0.78, 0.033], [0.95, 0.03], [1, 0.028]],
    L_FORE,
    20,
  ),
  armGuard: new THREE.CylinderGeometry(0.048, 0.043, 0.135, 16, 1, true, -Math.PI * 0.6, Math.PI * 1.2).translate(0, -0.135, 0),
  wristBand: new THREE.CylinderGeometry(0.034, 0.032, 0.044, 16).translate(0, -L_FORE + 0.032, 0),
};

export interface GloveRig {
  group: THREE.Group;
  /** Wrist socket points in bat local coordinates (top = left hand, bot = right hand for RHB) */
  wristTop: THREE.Vector3;
  wristBot: THREE.Vector3;
}

/**
 * Build realistic articulated pro cricket batting gloves gripping the bat handle.
 * Bat local coordinates: handle axis along Y (+Y knob, -Y blade), flat face along -Z.
 * Top hand (left hand for RHB) grips at y = +0.070 with wrist entering from (-X, +Z).
 * Bottom hand (right hand for RHB) grips at y = -0.024 with wrist entering from (+X, +Z).
 */
export function buildBattingGloves(trimColor: string, baseColor: string): GloveRig {
  const group = new THREE.Group();
  const leaBump = leatherBumpTexture();
  const fabBump = fabricBumpTexture();

  const whiteLeather = new THREE.MeshPhysicalMaterial({
    color: "#f4f2ea",
    roughness: 0.56,
    metalness: 0.02,
    bumpMap: leaBump,
    bumpScale: 0.0035,
    clearcoat: 0.1,
    clearcoatRoughness: 0.45,
  });
  const palmLeather = new THREE.MeshStandardMaterial({
    color: "#e6e1d3",
    roughness: 0.72,
    bumpMap: leaBump,
    bumpScale: 0.004,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    roughness: 0.58,
    bumpMap: leaBump,
    bumpScale: 0.003,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.82,
    bumpMap: fabBump,
    bumpScale: 0.004,
  });
  const darkMesh = new THREE.MeshStandardMaterial({
    color: "#22262b",
    roughness: 0.85,
  });

  const makeSingleGlove = (side: -1 | 1, handleY: number): THREE.Vector3 => {
    // side = -1 for top (left) hand entering from -X; side = +1 for bottom (right) hand entering from +X
    const hand = new THREE.Group();
    hand.position.set(0, handleY, 0);

    // 1. Leather palm wrap snugly gripping the bat handle
    const palmWrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0245, 0.025, 0.084, 16, 1, false, side < 0 ? Math.PI * 0.2 : -Math.PI * 0.8, Math.PI * 1.15),
      palmLeather,
    );
    hand.add(palmWrap);

    // 2. Sculpted back-of-hand padded dorsal shield (pro split-block batting glove)
    const backHand = new THREE.Group();
    backHand.position.set(side * 0.032, 0.002, 0.018);
    backHand.rotation.set(0.08 * -side, side * 0.65, side * 0.14);

    // Main padded dorsal block (two ergonomic split panels)
    const padUpper = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.044, 0.052), whiteLeather);
    padUpper.position.set(side * 0.004, 0.016, 0.004);
    const padLower = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.038, 0.05), whiteLeather);
    padLower.position.set(side * 0.004, -0.022, 0.004);
    // Accent trim rib between upper and lower dorsal panels
    const padRib = new THREE.Mesh(new THREE.BoxGeometry(0.0255, 0.01, 0.053), trimMat);
    padRib.position.set(side * 0.005, -0.004, 0.004);
    // Knuckle bar across front edge of back-of-hand
    const knuckleBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.068, 6, 12), whiteLeather);
    knuckleBar.position.set(side * 0.004, 0, -0.022);
    backHand.add(padUpper, padLower, padRib, knuckleBar);
    hand.add(backHand);

    // 3. Four articulated curved fingers wrapping tightly around the handle (-Z face to opposite side)
    // Index is closest to the knob on bottom hand, closest to blade on top hand (anatomical cricket V-grip)
    const fingerSpecs = [
      { yOff: 0.029, len: 0.94, accent: false },
      { yOff: 0.010, len: 1.02, accent: true },
      { yOff: -0.009, len: 0.98, accent: false },
      { yOff: -0.028, len: 0.84, accent: true },
    ];
    const rGrip = 0.0235;
    for (const fs of fingerSpecs) {
      const fy = fs.yOff * (side < 0 ? -1 : 1);
      // 3 angled phalanges curling smoothly around the cylindrical handle from side -> front (-Z) -> opposite side
      const segments: { ang: number; rad: number; segLen: number; mat: THREE.Material }[] = [
        { ang: side * 0.72, rad: 0.0095, segLen: 0.019 * fs.len, mat: whiteLeather },
        { ang: side * 0.12, rad: 0.009, segLen: 0.018 * fs.len, mat: fs.accent ? trimMat : whiteLeather },
        { ang: -side * 0.56, rad: 0.0082, segLen: 0.015 * fs.len, mat: palmLeather },
      ];
      for (const seg of segments) {
        // Angle 0 is at -Z (front of handle); +ang swings toward +X, -ang toward -X
        const cx = Math.sin(seg.ang) * rGrip;
        const cz = -Math.cos(seg.ang) * rGrip;
        const phal = new THREE.Mesh(new THREE.CapsuleGeometry(seg.rad, seg.segLen, 5, 10), seg.mat);
        phal.position.set(cx, fy, cz);
        // Tangent to handle circle in XZ plane
        phal.rotation.set(0, -seg.ang, Math.PI / 2);
        hand.add(phal);
      }
      // Subtle ventilated gusset dark seam between knuckles
      const seam = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.0225, 0.003, 12), darkMesh);
      seam.position.y = fy - 0.0095;
      hand.add(seam);
    }

    // 4. Opposable 2-segment padded thumb locking down the opposite/front-side of the grip
    const thumbBase = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.022, 5, 10), whiteLeather);
    thumbBase.position.set(side * 0.026, side < 0 ? -0.026 : 0.026, 0.014);
    thumbBase.rotation.set(side < 0 ? 0.5 : -0.5, 0, side * 0.65);
    const thumbTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0092, 0.02, 5, 10), trimMat);
    thumbTip.position.set(side * 0.012, side < 0 ? -0.044 : 0.044, -0.008);
    thumbTip.rotation.set(side < 0 ? 0.35 : -0.35, 0, side * 0.3);
    hand.add(thumbBase, thumbTip);

    // 5. Elastic contoured wrist cuff & velcro strap connecting cleanly to the forearm wrist
    const wristOffset = new THREE.Vector3(side * 0.056, side < 0 ? 0.014 : -0.012, 0.044);
    const cuffDir = wristOffset.clone().normalize();
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.034, 0.046, 16), cuffMat);
    cuff.position.copy(wristOffset).multiplyScalar(0.84);
    cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cuffDir);

    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0345, 0.014, 16), trimMat);
    strap.position.copy(wristOffset).multiplyScalar(0.92);
    strap.quaternion.copy(cuff.quaternion);
    hand.add(cuff, strap);

    group.add(hand);
    // Return exact wrist socket in bat local space (slightly inside cuff so there is never a gap)
    return new THREE.Vector3(wristOffset.x, handleY + wristOffset.y, wristOffset.z);
  };

  const wristTop = makeSingleGlove(-1, 0.07);
  const wristBot = makeSingleGlove(1, -0.024);
  return { group, wristTop, wristBot };
}

interface ArmMeshes {
  upperGroup: THREE.Group;
  elbowCap: THREE.Mesh;
  foreGroup: THREE.Group;
}

/**
 * First-person anatomical 2-bone IK arms.
 * Fixed human bone lengths (L_UPPER, L_FORE) prevent rubbery stretching ("Luffy arms").
 */
export class FirstPersonArms {
  group = new THREE.Group();
  private skinMat: THREE.MeshPhysicalMaterial;
  private sleeveMat: THREE.MeshPhysicalMaterial;
  private trimMat: THREE.MeshStandardMaterial;
  private padMat: THREE.MeshPhysicalMaterial;
  private bandMat: THREE.MeshStandardMaterial;
  private leftArm: ArmMeshes;
  private rightArm: ArmMeshes;

  constructor() {
    const fabBump = fabricBumpTexture();
    const leaBump = leatherBumpTexture();

    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: "#a06a45",
      roughness: 0.48,
      metalness: 0.02,
      clearcoat: 0.06,
      clearcoatRoughness: 0.45,
      sheen: 0.18,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color("#ffb899"),
    });
    this.sleeveMat = new THREE.MeshPhysicalMaterial({
      color: "#1f7fd6",
      roughness: 0.84,
      bumpMap: fabBump,
      bumpScale: 0.004,
      sheen: 0.45,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color("#ffffff"),
    });
    this.trimMat = new THREE.MeshStandardMaterial({ color: "#ff8a1f", roughness: 0.55 });
    this.padMat = new THREE.MeshPhysicalMaterial({
      color: "#f6f4ec",
      roughness: 0.52,
      bumpMap: leaBump,
      bumpScale: 0.0035,
      clearcoat: 0.12,
    });
    this.bandMat = new THREE.MeshStandardMaterial({ color: "#f6f4ec", roughness: 0.78 });

    this.leftArm = this.makeArm(true);
    this.rightArm = this.makeArm(false);
  }

  private makeArm(isFrontArm: boolean): ArmMeshes {
    const upperGroup = new THREE.Group();
    upperGroup.add(
      new THREE.Mesh(FP_GEO.upper, this.skinMat),
      new THREE.Mesh(FP_GEO.sleeve, this.sleeveMat),
      new THREE.Mesh(FP_GEO.sleeveTrim, this.trimMat),
    );

    const elbowCap = new THREE.Mesh(FP_GEO.elbowCap, this.skinMat);

    const foreGroup = new THREE.Group();
    foreGroup.add(
      new THREE.Mesh(FP_GEO.fore, this.skinMat),
      new THREE.Mesh(FP_GEO.wristBand, isFrontArm ? this.trimMat : this.bandMat),
    );
    if (isFrontArm) {
      foreGroup.add(new THREE.Mesh(FP_GEO.armGuard, this.padMat));
    }

    this.group.add(upperGroup, elbowCap, foreGroup);
    return { upperGroup, elbowCap, foreGroup };
  }

  setKit(sleeveColor: string, trimColor: string) {
    this.sleeveMat.color.set(sleeveColor);
    this.trimMat.color.set(trimColor);
  }

  setSkin(skinColor: string) {
    this.skinMat.color.set(skinColor);
  }

  /**
   * Solve 2-bone analytical IK for both arms in batter view space.
   * Uses fixed human bone lengths with natural shoulder protraction if a reach approaches full extension.
   */
  update(wristTopView: THREE.Vector3, wristBotView: THREE.Vector3) {
    // Side-on cricket batting shoulder anchors relative to camera eye (0,0,0):
    // Left (front/top) shoulder sits forward-left; right (back/bottom) shoulder sits further back-right.
    const sLeft = new THREE.Vector3(-0.17, -0.22, -0.1);
    const poleLeft = new THREE.Vector3(-0.46, -0.34, -0.26);

    const sRight = new THREE.Vector3(0.22, -0.24, 0.04);
    const poleRight = new THREE.Vector3(0.56, -0.38, -0.06);

    this.solveOne(this.leftArm, sLeft, wristTopView, poleLeft);
    this.solveOne(this.rightArm, sRight, wristBotView, poleRight);
  }

  private solveOne(arm: ArmMeshes, shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3) {
    _sEff.copy(shoulder);
    _toT.subVectors(target, _sEff);
    let dist = _toT.length();
    if (dist < 1e-4) dist = 1e-4;
    _dir.copy(_toT).divideScalar(dist);

    // Natural shoulder protraction: if wrist extends past full arm length, slide shoulder forward
    // rather than stretching the arm bones!
    if (dist > MAX_REACH) {
      _sEff.addScaledVector(_dir, dist - MAX_REACH);
      dist = MAX_REACH;
    } else if (dist < MIN_REACH) {
      dist = MIN_REACH;
    }

    _pole.subVectors(pole, _sEff);
    _pole.addScaledVector(_dir, -_pole.dot(_dir));
    if (_pole.lengthSq() < 1e-5) _pole.set(0, -1, 0);
    _pole.normalize();

    const cosA = Math.max(-1, Math.min(1, (L_UPPER * L_UPPER + dist * dist - L_FORE * L_FORE) / (2 * L_UPPER * dist)));
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    _elbow.copy(_sEff).addScaledVector(_dir, L_UPPER * cosA).addScaledVector(_pole, L_UPPER * sinA);

    // Position and orient upper arm (fixed length L_UPPER)
    _uDir.subVectors(_elbow, _sEff).normalize();
    arm.upperGroup.position.copy(_sEff);
    arm.upperGroup.quaternion.setFromUnitVectors(DOWN, _uDir);

    // Seamless elbow joint sphere
    arm.elbowCap.position.copy(_elbow);

    // Position and orient forearm (fixed length L_FORE)
    _fDir.subVectors(target, _elbow).normalize();
    arm.foreGroup.position.copy(_elbow);
    arm.foreGroup.quaternion.setFromUnitVectors(DOWN, _fDir);
  }
}
