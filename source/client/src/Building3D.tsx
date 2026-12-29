// 精致 3D 别墅：3 层，花园 + 泳池 + 露台 + 落地窗暖光。
// 每个 AI 部门一间独立办公室（门牌、办公桌、拟人化角色在里面工作），
// 老板办公室在顶层最好位置（带露台），Muse 秘书办公室紧挨老板办公室。
// 房间灯光随任务状态实时变化；点房间可视察。
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { charFor, BOSS_CHAR, GENERIC_CHAR, type CharSpec } from "./characters";

export interface FloorProvider {
  id: number;
  slug: string;
  name: string;
  floor: number;
  color: string;
  mode: "builtin" | "real" | "mock";
  enabled: boolean;
}
export type FloorStatus = "idle" | "pending" | "working" | "done" | "failed";

interface Props {
  providers: FloorProvider[];
  floorStatus: Record<number, FloorStatus>;
  selectedRoom: string | null;
  onSelectRoom: (room: string | null) => void;
  night: boolean;
  autoRotate: boolean;
}

const STATUS_COLOR: Record<FloorStatus, string> = {
  idle: "#8a7a63",
  pending: "#a8a29e",
  working: "#fbbf24",
  done: "#34d399",
  failed: "#f87171",
};

const FH = 3.7; // 每层层高
const W = 32; // 别墅宽
const D = 13; // 别墅深

interface RoomSlot { floor: number; x: number; w: number }
// 部门顺序（按 provider.floor 升序）对应的房间：1F 四间、2F 四间、
// 3F：Copilot 一间、Muse 秘书办公室紧挨老板办公室。
const SLOTS: RoomSlot[] = [
  { floor: 1, x: -12.375, w: 6.25 }, { floor: 1, x: -6.125, w: 6.25 },
  { floor: 1, x: 6.125, w: 6.25 }, { floor: 1, x: 12.375, w: 6.25 },
  { floor: 2, x: -12.375, w: 6.25 }, { floor: 2, x: -6.125, w: 6.25 },
  { floor: 2, x: 6.125, w: 6.25 }, { floor: 2, x: 12.375, w: 6.25 },
  { floor: 3, x: 4.5, w: 6 }, { floor: 3, x: -1.5, w: 6 },
];
const BOSS_SLOT: RoomSlot = { floor: 3, x: -10, w: 11 };

function textTexture(text: string, opts: { fg?: string; bg?: string; font?: number; w?: number; h?: number } = {}) {
  const w = opts.w ?? 512;
  const h = opts.h ?? 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return new THREE.CanvasTexture(canvas);
  if (opts.bg) {
    g.fillStyle = opts.bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = opts.fg ?? "#ffffff";
  g.font = `600 ${opts.font ?? 56}px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface RoomRig {
  providerId: number;
  stripMat: THREE.MeshStandardMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  lightMat: THREE.MeshStandardMaterial;
  screenMat: THREE.MeshStandardMaterial;
  typist: THREE.Group;
  typistPhase: number;
  walker: THREE.Group;
  walkerBaseX: number;
  walkerRange: number;
  walkerPhase: number;
}

export function Building3D({ providers, floorStatus, selectedRoom, onSelectRoom, night, autoRotate }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const stateRef = useRef({ floorStatus, night, selectedRoom, autoRotate });
  stateRef.current = { floorStatus, night, selectedRoom, autoRotate };
  const focusRef = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null);
  const providerKey = providers.map((p) => `${p.id}:${p.name}:${p.floor}:${p.color}`).join("|");

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || providers.length === 0) return;
    let disposed = false;
    let raf = 0;
    try {
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      mount.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.touchAction = "none";

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#101a2e");
      scene.fog = new THREE.Fog("#101a2e", 110, 260);
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

      const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600);
      const aspect0 = (mount.clientWidth || 1) / (mount.clientHeight || 1);
      const distScale = aspect0 < 0.8 ? 1.6 : aspect0 < 1.2 ? 1.28 : 1.05;
      const overviewPos = new THREE.Vector3(31 * distScale, 19 * distScale, 43 * distScale);
      const overviewTarget = new THREE.Vector3(0, 4.2, 2);
      camera.position.copy(overviewPos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(overviewTarget);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.minDistance = 10;
      controls.maxDistance = 140;
      controls.maxPolarAngle = Math.PI * 0.52;
      controls.autoRotateSpeed = 0.65;

      // ---------- 灯光 ----------
      const hemi = new THREE.HemisphereLight("#cfe4ff", "#3a4a35", 0.5);
      scene.add(hemi);
      const sun = new THREE.DirectionalLight("#ffe3b3", 1.4);
      sun.position.set(45, 65, 35);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -50;
      sun.shadow.camera.right = 50;
      sun.shadow.camera.top = 50;
      sun.shadow.camera.bottom = -35;
      sun.shadow.camera.far = 220;
      sun.shadow.bias = -0.0004;
      scene.add(sun);
      const rim = new THREE.DirectionalLight("#7dd3fc", 0.55);
      rim.position.set(-40, 30, -45);
      scene.add(rim);
      const warmGlow = new THREE.PointLight("#ffd9a0", 90, 46, 1.7);
      warmGlow.position.set(0, 6, 12);
      scene.add(warmGlow);

      // ---------- 共享材质 ----------
      const M = {
        stucco: new THREE.MeshStandardMaterial({ color: "#f1e6d2", roughness: 0.9 }),
        stuccoSide: new THREE.MeshStandardMaterial({ color: "#e7d8bd", roughness: 0.9 }),
        stone: new THREE.MeshStandardMaterial({ color: "#a89880", roughness: 0.95 }),
        wood: new THREE.MeshStandardMaterial({ color: "#8a5a3b", roughness: 0.65 }),
        darkWood: new THREE.MeshStandardMaterial({ color: "#4a3421", roughness: 0.55 }),
        roof: new THREE.MeshStandardMaterial({ color: "#54423a", roughness: 0.8 }),
        gold: new THREE.MeshStandardMaterial({ color: "#f5c451", roughness: 0.3, metalness: 0.85 }),
        darkMetal: new THREE.MeshStandardMaterial({ color: "#33302c", roughness: 0.4, metalness: 0.7 }),
        glass: new THREE.MeshPhysicalMaterial({
          color: "#ffe3b3", roughness: 0.06, metalness: 0, transparent: true, opacity: 0.17,
          side: THREE.DoubleSide, depthWrite: false,
        }),
        glassCool: new THREE.MeshPhysicalMaterial({
          color: "#bfe6ff", roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2,
          side: THREE.DoubleSide, depthWrite: false,
        }),
        deskTop: new THREE.MeshStandardMaterial({ color: "#9a7350", roughness: 0.5 }),
        chair: new THREE.MeshStandardMaterial({ color: "#4b4238", roughness: 0.8 }),
        plant: new THREE.MeshStandardMaterial({ color: "#2f9e63", roughness: 0.9 }),
        plantDark: new THREE.MeshStandardMaterial({ color: "#1f7a4a", roughness: 0.95 }),
        trunk: new THREE.MeshStandardMaterial({ color: "#5b4632", roughness: 0.95 }),
        white: new THREE.MeshStandardMaterial({ color: "#f7f3ea", roughness: 0.55 }),
        lawn: new THREE.MeshStandardMaterial({ color: "#2c5c3a", roughness: 1 }),
        deck: new THREE.MeshStandardMaterial({ color: "#a97c50", roughness: 0.8 }),
      };
      const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        return m;
      };
      const cyl = (rTop: number, rBot: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 14) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
        m.position.set(x, y, z);
        return m;
      };

      const world = new THREE.Group();
      scene.add(world);
      const clickTargets: THREE.Object3D[] = [];
      const roomBounds = new Map<string, { x: number; y: number; w: number; h: number }>();
      const gardenLampMats: THREE.MeshStandardMaterial[] = [];
      const trees: THREE.Group[] = [];

      // ---------- 花园地面 ----------
      const ground = new THREE.Mesh(new THREE.CircleGeometry(190, 48), M.lawn);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.06;
      ground.receiveShadow = true;
      world.add(ground);
      const lawnPad = box(74, 0.16, 56, new THREE.MeshStandardMaterial({ color: "#35704a", roughness: 1 }), 0, 0.02, 6);
      lawnPad.receiveShadow = true;
      world.add(lawnPad);
      // 远山与背景树林
      [[-70, -62, 46, 15], [8, -78, 58, 19], [78, -58, 42, 13]].forEach(([x = 0, z = 0, r = 40, h = 14]) => {
        const hill = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14),
          new THREE.MeshStandardMaterial({ color: "#24473a", roughness: 1 }));
        hill.scale.y = h / r;
        hill.position.set(x, 0, z);
        world.add(hill);
      });
      const treeAt = (x: number, z: number, s = 1, parent: THREE.Object3D = world) => {
        const t = new THREE.Group();
        const trunk = cyl(0.11 * s, 0.17 * s, 1.9 * s, M.trunk, 0, 0.95 * s, 0, 7);
        trunk.castShadow = true;
        t.add(trunk);
        for (let i = 0; i < 4; i++) {
          const blob = new THREE.Mesh(new THREE.SphereGeometry((1.25 - i * 0.2) * s, 11, 9),
            i % 2 ? M.plantDark : M.plant);
          blob.position.set((Math.sin(i * 2.4)) * 0.45 * s, (2.3 + i * 0.72) * s, (Math.cos(i * 1.9)) * 0.4 * s);
          blob.castShadow = true;
          t.add(blob);
        }
        t.position.set(x, 0.1, z);
        parent.add(t);
        trees.push(t);
        return t;
      };
      [[-24, -6, 1.5], [-27, 6, 1.25], [24, -7, 1.45], [27, 3, 1.2], [-20, -13, 1.3], [20, -13, 1.35],
       [-33, 16, 1.1], [33, 18, 1.15], [-14, 27, 1], [26, 27, 1.05], [0, -18, 1.5], [-36, -12, 1.4], [36, -14, 1.4],
      ].forEach(([x = 0, z = 0, s = 1]) => treeAt(x, z, s));
      // 树篱
      const hedge = (x: number, z: number, w: number, d: number) => {
        const h = box(w, 0.95, d, M.plantDark, x, 0.55, z);
        h.castShadow = true;
        world.add(h);
        const top = box(w, 0.22, d, M.plant, x, 1.1, z);
        world.add(top);
      };
      hedge(-19.5, 12, 1.1, 22); hedge(21.5, 4, 1.1, 12);
      hedge(-11, 25.5, 16, 1.1); hedge(14, 25.5, 14, 1.1);
      // 石板路：大门 -> 入口
      for (let i = 0; i < 7; i++) {
        const slab = box(3.4, 0.1, 1.7, M.stone, 0, 0.13, 23.5 - i * 2.35);
        slab.receiveShadow = true;
        world.add(slab);
      }
      // 花坛
      const flowerColors = ["#f472b6", "#fbbf24", "#f87171", "#c084fc", "#fda4af"];
      [[-9, 11.5], [-13, 15], [9.5, 10.8], [-6, 20], [18, 23]].forEach(([cx = 0, cz = 0], bed) => {
        world.add(box(4.6, 0.32, 1.7, M.darkWood, cx, 0.22, cz));
        for (let i = 0; i < 14; i++) {
          const f = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7),
            new THREE.MeshStandardMaterial({ color: flowerColors[(bed + i) % flowerColors.length], roughness: 0.8 }));
          f.position.set(cx - 2 + (i % 7) * 0.66, 0.52, cz - 0.42 + Math.floor(i / 7) * 0.84);
          world.add(f);
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 7), M.plant);
          leaf.position.set(f.position.x + 0.18, 0.42, f.position.z + 0.15);
          world.add(leaf);
        }
      });
      // 庭院灯
      const gardenLamp = (x: number, z: number) => {
        world.add(cyl(0.05, 0.07, 1.15, M.darkMetal, x, 0.62, z, 8));
        const lm = new THREE.MeshStandardMaterial({ color: "#fff3d6", emissive: "#ffca7a", emissiveIntensity: 2.2 });
        gardenLampMats.push(lm);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), lm);
        bulb.position.set(x, 1.32, z);
        world.add(bulb);
        world.add(cyl(0.02, 0.3, 0.22, M.darkMetal, x, 1.56, z, 10));
      };
      [[-3.2, 21], [3.2, 21], [-3.2, 14], [3.2, 14], [-16, 9], [18.5, 11], [-10, 24], [12, 24]].forEach(([x = 0, z = 0]) => gardenLamp(x, z));
      // 喷泉（前院左侧）
      const fountain = new THREE.Group();
      fountain.position.set(-11.5, 0.1, 18.5);
      world.add(fountain);
      fountain.add(cyl(2.15, 2.35, 0.55, M.stone, 0, 0.28, 0, 22));
      const fountainWater = cyl(1.9, 1.9, 0.1,
        new THREE.MeshStandardMaterial({ color: "#38bdf8", emissive: "#0284c7", emissiveIntensity: 0.35, transparent: true, opacity: 0.85 }),
        0, 0.52, 0, 22);
      fountain.add(fountainWater);
      fountain.add(cyl(0.16, 0.3, 1.25, M.stone, 0, 0.95, 0, 12));
      fountain.add(cyl(0.85, 0.55, 0.22, M.stone, 0, 1.62, 0, 16));
      const jet = cyl(0.05, 0.16, 1.0,
        new THREE.MeshStandardMaterial({ color: "#bae6fd", transparent: true, opacity: 0.75, emissive: "#38bdf8", emissiveIntensity: 0.4 }),
        0, 2.15, 0, 10);
      fountain.add(jet);

      // ---------- 泳池（前院右侧） ----------
      const poolGroup = new THREE.Group();
      world.add(poolGroup);
      const deck = box(17, 0.22, 11.5, M.deck, 12.5, 0.14, 16.5);
      deck.receiveShadow = true;
      poolGroup.add(deck);
      for (let i = 0; i < 9; i++) poolGroup.add(box(0.07, 0.03, 11.4, M.darkWood, 4.6 + i * 2, 0.26, 16.5));
      poolGroup.add(box(11.6, 0.5, 6.6, M.white, 13.5, 0.32, 16.5));
      const poolWaterMat = new THREE.MeshStandardMaterial({
        color: "#22b8e6", emissive: "#0e7fb8", emissiveIntensity: 0.55,
        transparent: true, opacity: 0.88, roughness: 0.15,
      });
      const poolWater = box(11, 0.18, 6, poolWaterMat, 13.5, 0.56, 16.5);
      poolGroup.add(poolWater);
      // 池边躺椅 + 遮阳伞
      [[7.2, 13.2], [7.2, 15.4]].forEach(([x = 0, z = 0]) => {
        poolGroup.add(box(0.85, 0.16, 2.1, M.white, x, 0.42, z));
        const back = box(0.85, 0.14, 0.95, M.white, x, 0.72, z - 1.15);
        back.rotation.x = -0.7;
        poolGroup.add(back);
        poolGroup.add(box(0.7, 0.06, 1.5, new THREE.MeshStandardMaterial({ color: "#38bdf8", roughness: 0.85 }), x, 0.53, z + 0.15));
      });
      poolGroup.add(cyl(0.045, 0.045, 2.9, M.darkMetal, 6.2, 1.7, 14.3, 8));
      const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.9, 0.65, 10),
        new THREE.MeshStandardMaterial({ color: "#f7ead2", roughness: 0.85 }));
      umbrella.position.set(6.2, 3.25, 14.3);
      umbrella.castShadow = true;
      poolGroup.add(umbrella);
      poolGroup.traverse((o) => { o.userData.room = "lobby"; });
      clickTargets.push(poolGroup);

      // ---------- 人物（拟人化角色） ----------
      const makeFigure = (c: CharSpec) => {
        const g = new THREE.Group();
        const hairMat = new THREE.MeshStandardMaterial({ color: c.hair, roughness: 0.65 });
        const hairAltMat = new THREE.MeshStandardMaterial({ color: c.hairAlt ?? c.hair, roughness: 0.65 });
        const outfitMat = new THREE.MeshStandardMaterial({ color: c.outfit, roughness: 0.75 });
        const innerMat = new THREE.MeshStandardMaterial({ color: c.inner, roughness: 0.8 });
        const accentMat = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.45, metalness: 0.25 });
        const skinMat = new THREE.MeshStandardMaterial({ color: c.skin, roughness: 0.6 });
        const shoeMat = new THREE.MeshStandardMaterial({ color: "#26221f", roughness: 0.5 });
        [-0.13, 0.13].forEach((x) => {
          const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), shoeMat);
          shoe.scale.set(1, 0.55, 1.7);
          shoe.position.set(x, 0.06, 0.05);
          g.add(shoe);
        });
        const legGeo = new THREE.CapsuleGeometry(0.085, 0.42, 3, 8);
        if (c.skirt) {
          [-0.13, 0.13].forEach((x) => {
            const leg = new THREE.Mesh(legGeo, skinMat);
            leg.position.set(x, 0.36, 0);
            g.add(leg);
          });
          const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.44, 0.46, 18, 1, true), outfitMat);
          skirt.position.y = 0.78;
          skirt.castShadow = true;
          g.add(skirt);
          const hem = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.028, 8, 24), accentMat);
          hem.rotation.x = Math.PI / 2;
          hem.position.y = 0.56;
          g.add(hem);
        } else {
          const pantsMat = new THREE.MeshStandardMaterial({ color: "#2c3850", roughness: 0.8 });
          [-0.13, 0.13].forEach((x) => {
            const leg = new THREE.Mesh(legGeo, pantsMat);
            leg.position.set(x, 0.4, 0);
            g.add(leg);
          });
        }
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.235, 0.4, 4, 12), outfitMat);
        torso.scale.set(1.08, 1, 0.85);
        torso.position.y = 1.08;
        torso.castShadow = true;
        g.add(torso);
        g.add(box(0.24, 0.42, 0.05, innerMat, 0, 1.14, 0.185));
        const belt = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.032, 8, 20), accentMat);
        belt.rotation.x = Math.PI / 2;
        belt.scale.set(1.08, 0.85, 1);
        belt.position.y = 0.92;
        g.add(belt);
        const armGeo = new THREE.CapsuleGeometry(0.07, 0.36, 3, 8);
        [-1, 1].forEach((side) => {
          const arm = new THREE.Mesh(armGeo, outfitMat);
          arm.position.set(side * 0.32, 1.08, 0.1);
          arm.rotation.z = side * 0.28;
          arm.rotation.x = -0.75;
          g.add(arm);
          const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), skinMat);
          hand.position.set(side * 0.38, 0.92, 0.3);
          g.add(hand);
        });
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.205, 18, 14), skinMat);
        head.position.y = 1.62;
        head.castShadow = true;
        g.add(head);
        const eyeMat = new THREE.MeshBasicMaterial({ color: "#26221f" });
        [-0.075, 0.075].forEach((x) => {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), eyeMat);
          eye.scale.set(1, 1.5, 0.6);
          eye.position.set(x, 1.63, 0.19);
          g.add(eye);
        });
        const blushMat = new THREE.MeshBasicMaterial({ color: "#fda4af", transparent: true, opacity: 0.8 });
        [-0.13, 0.13].forEach((x) => {
          const blush = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), blushMat);
          blush.scale.set(1.3, 0.7, 0.4);
          blush.position.set(x, 1.55, 0.165);
          g.add(blush);
        });
        const hairCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.225, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
        hairCap.position.set(0, 1.66, -0.015);
        hairCap.rotation.x = -0.18;
        g.add(hairCap);
        const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 10, 0, Math.PI, 0, Math.PI * 0.45), hairMat);
        fringe.position.set(0, 1.68, 0.02);
        fringe.rotation.y = Math.PI / 2;
        g.add(fringe);
        if (c.hairStyle === "twintails") {
          [-1, 1].forEach((side) => {
            const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.52, 4, 10), side < 0 ? hairMat : hairAltMat);
            tail.position.set(side * 0.3, 1.28, -0.04);
            tail.rotation.z = side * 0.22;
            tail.castShadow = true;
            g.add(tail);
            const tie = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), accentMat);
            tie.position.set(side * 0.24, 1.66, 0);
            g.add(tie);
          });
        } else if (c.hairStyle === "long") {
          const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.62, 4, 12), hairMat);
          back.scale.set(1.15, 1, 0.62);
          back.position.set(0, 1.24, -0.17);
          back.castShadow = true;
          g.add(back);
          [-1, 1].forEach((side) => {
            const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 3, 8), side < 0 ? hairMat : hairAltMat);
            strand.position.set(side * 0.21, 1.34, 0.08);
            g.add(strand);
          });
        } else if (c.hairStyle === "ponytail") {
          const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.55, 4, 10), hairMat);
          tail.position.set(0.06, 1.42, -0.26);
          tail.rotation.x = 0.35;
          tail.castShadow = true;
          g.add(tail);
          const tie = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.03, 8, 14), accentMat);
          tie.position.set(0, 1.84, -0.14);
          g.add(tie);
        } else if (c.hairStyle === "bun") {
          const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), hairMat);
          bun.position.set(0, 1.9, -0.05);
          bun.castShadow = true;
          g.add(bun);
        } else if (c.hairStyle === "bob") {
          [-1, 1].forEach((side) => {
            const sideHair = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.3, 3, 10), side < 0 ? hairMat : hairAltMat);
            sideHair.position.set(side * 0.21, 1.44, 0);
            g.add(sideHair);
          });
        }
        if (c.accessory === "bean") {
          const bean = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10),
            new THREE.MeshStandardMaterial({ color: "#fde68a", roughness: 0.4 }));
          bean.scale.set(1.35, 0.95, 0.6);
          bean.position.set(0.19, 1.82, 0.12);
          bean.rotation.z = -0.5;
          g.add(bean);
        } else if (c.accessory === "whale") {
          [-1, 1].forEach((side) => {
            const fin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 10),
              new THREE.MeshStandardMaterial({ color: "#38bdf8", roughness: 0.45 }));
            fin.scale.set(1, 1, 0.32);
            fin.position.set(side * 0.17, 0.72, -0.34);
            fin.rotation.z = side * 1.05;
            fin.rotation.x = -0.5;
            g.add(fin);
          });
          const whaleBody = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10),
            new THREE.MeshStandardMaterial({ color: "#2563eb", roughness: 0.45 }));
          whaleBody.scale.set(1.5, 0.85, 0.8);
          whaleBody.position.set(0.16, 1.86, 0.06);
          g.add(whaleBody);
        } else if (c.accessory === "moon") {
          const moon = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.034, 8, 20, Math.PI * 1.45),
            new THREE.MeshStandardMaterial({ color: "#fde68a", emissive: "#f59e0b", emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.6 }));
          moon.position.set(0.2, 1.8, 0.1);
          moon.rotation.z = 2.2;
          g.add(moon);
          const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.05),
            new THREE.MeshStandardMaterial({ color: "#fde68a", emissive: "#f59e0b", emissiveIntensity: 0.8 }));
          star.scale.y = 1.6;
          star.position.set(-0.2, 1.84, 0.08);
          g.add(star);
        } else if (c.accessory === "cloud") {
          const cloudMat = new THREE.MeshStandardMaterial({ color: "#f5f3ff", roughness: 0.9 });
          [[0.16, 1.84, 0.1, 0.07], [0.24, 1.8, 0.1, 0.055], [0.09, 1.8, 0.1, 0.05]].forEach(([x = 0, y = 0, z = 0, r = 0.05]) => {
            const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), cloudMat);
            puff.position.set(x, y, z);
            g.add(puff);
          });
        } else if (c.accessory === "hairpin") {
          const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8), accentMat);
          stick.position.set(0.05, 1.92, -0.05);
          stick.rotation.z = Math.PI / 2 - 0.25;
          g.add(stick);
          const bead = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8),
            new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.35 }));
          bead.position.set(0.26, 1.97, -0.05);
          g.add(bead);
          const tassel = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.14, 3, 8),
            new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.8 }));
          tassel.position.set(0.26, 1.8, -0.05);
          g.add(tassel);
        } else if (c.accessory === "twinstar") {
          [-1, 1].forEach((side) => {
            const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.075),
              new THREE.MeshStandardMaterial({
                color: side < 0 ? "#facc15" : "#93c5fd",
                emissive: side < 0 ? "#eab308" : "#3b82f6", emissiveIntensity: 0.7, roughness: 0.3,
              }));
            star.scale.y = 1.7;
            star.position.set(side * 0.25, 1.78, 0.08);
            g.add(star);
          });
        } else if (c.accessory === "hexagon") {
          const hex = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 6),
            new THREE.MeshStandardMaterial({ color: "#34d399", emissive: "#059669", emissiveIntensity: 0.5, roughness: 0.35 }));
          hex.rotation.x = Math.PI / 2;
          hex.position.set(0.18, 1.84, 0.1);
          g.add(hex);
          const hexChest = hex.clone();
          hexChest.position.set(0, 1.22, 0.22);
          hexChest.scale.setScalar(0.8);
          g.add(hexChest);
        } else if (c.accessory === "sunglasses") {
          const lensMat = new THREE.MeshStandardMaterial({ color: "#0b0f16", roughness: 0.15, metalness: 0.5 });
          [-0.085, 0.085].forEach((x) => g.add(box(0.13, 0.09, 0.03, lensMat, x, 1.64, 0.2)));
          g.add(box(0.06, 0.025, 0.03, lensMat, 0, 1.66, 0.2));
          const streak = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.4, 3, 8),
            new THREE.MeshStandardMaterial({ color: "#e5e7eb", roughness: 0.6 }));
          streak.position.set(0.2, 1.36, 0.1);
          g.add(streak);
        } else if (c.accessory === "headphones") {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.032, 8, 20, Math.PI),
            new THREE.MeshStandardMaterial({ color: "#ec4899", roughness: 0.5 }));
          band.position.y = 1.66;
          g.add(band);
          [-1, 1].forEach((side) => {
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.07, 14),
              new THREE.MeshStandardMaterial({ color: side < 0 ? "#2563eb" : "#8b5cf6", roughness: 0.45 }));
            cup.rotation.z = Math.PI / 2;
            cup.position.set(side * 0.23, 1.62, 0);
            g.add(cup);
          });
        } else if (c.accessory === "folder") {
          const folder = box(0.34, 0.44, 0.045,
            new THREE.MeshStandardMaterial({ color: "#f5c451", roughness: 0.6 }), 0.16, 1.0, 0.34);
          folder.rotation.z = -0.12;
          folder.rotation.x = -0.15;
          g.add(folder);
          g.add(box(0.14, 0.06, 0.055, accentMat, 0.16, 1.22, 0.35));
          const pin = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), accentMat);
          pin.position.set(0.19, 1.8, 0.12);
          g.add(pin);
        }
        return g;
      };

      const makeDesk = (screenMat: THREE.MeshStandardMaterial, wide = 1.9) => {
        const g = new THREE.Group();
        const top = box(wide, 0.08, 0.9, M.deskTop, 0, 0.76, 0);
        top.castShadow = true;
        g.add(top);
        [[-wide / 2 + 0.1, -0.36], [wide / 2 - 0.1, -0.36], [-wide / 2 + 0.1, 0.36], [wide / 2 - 0.1, 0.36]].forEach(([x = 0, z = 0]) => {
          g.add(box(0.07, 0.74, 0.07, M.darkWood, x, 0.37, z));
        });
        g.add(box(0.09, 0.36, 0.09, M.darkMetal, 0, 0.98, 0.28));
        const monitor = box(1.05, 0.64, 0.06, screenMat, 0, 1.3, 0.3);
        g.add(monitor);
        g.add(box(0.68, 0.03, 0.24, M.chair, 0, 0.82, -0.05));
        const mug = cyl(0.07, 0.06, 0.14, M.white, wide / 2 - 0.32, 0.87, 0.1, 10);
        g.add(mug);
        const chair = new THREE.Group();
        chair.add(box(0.56, 0.08, 0.54, M.chair, 0, 0.48, 0));
        chair.add(box(0.54, 0.66, 0.08, M.chair, 0, 0.9, -0.28));
        chair.add(cyl(0.04, 0.04, 0.46, M.darkMetal, 0, 0.24, 0, 8));
        chair.position.set(0, 0, -0.85);
        g.add(chair);
        return g;
      };

      const glassPane = (w: number, h: number, mat: THREE.Material) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        m.renderOrder = 5;
        return m;
      };
      const plantPot = (x: number, y: number, z: number, s = 1) => {
        const g = new THREE.Group();
        g.add(cyl(0.3 * s, 0.24 * s, 0.46 * s, M.white, 0, 0.23 * s, 0, 11));
        const bush = new THREE.Mesh(new THREE.SphereGeometry(0.5 * s, 11, 9), M.plant);
        bush.position.y = 0.95 * s;
        bush.castShadow = true;
        g.add(bush);
        const bush2 = new THREE.Mesh(new THREE.SphereGeometry(0.34 * s, 10, 8), M.plantDark);
        bush2.position.set(0.28 * s, 1.3 * s, 0.1 * s);
        g.add(bush2);
        g.position.set(x, y, z);
        return g;
      };
      const bookshelf = (w: number) => {
        const g = new THREE.Group();
        g.add(box(w, 2.3, 0.38, M.darkWood, 0, 1.15, 0));
        const bookColors = ["#b91c1c", "#1d4ed8", "#047857", "#b45309", "#6d28d9", "#0f766e", "#be185d"];
        const cols = Math.max(4, Math.floor(w / 0.42));
        for (let r = 0; r < 3; r++) {
          g.add(box(w - 0.15, 0.05, 0.34, M.wood, 0, 0.42 + r * 0.68, 0.03));
          for (let i = 0; i < cols; i++) {
            g.add(box(0.3, 0.52, 0.26,
              new THREE.MeshStandardMaterial({ color: bookColors[(r * cols + i) % bookColors.length], roughness: 0.85 }),
              -w / 2 + 0.35 + i * 0.42, 0.72 + r * 0.68, 0.05));
          }
        }
        return g;
      };

      // ---------- 别墅主体 ----------
      const villa = new THREE.Group();
      world.add(villa);
      // 石基座 + 前露台木平台
      const base = box(W + 1.6, 0.5, D + 1.6, M.stone, 0, 0.25, 0);
      base.castShadow = true;
      base.receiveShadow = true;
      villa.add(base);
      const frontDeck = box(W + 2.4, 0.18, 3.2, M.deck, 0, 0.32, D / 2 + 2.1);
      frontDeck.receiveShadow = true;
      villa.add(frontDeck);
      // 后墙与侧墙（暖色灰泥）
      for (let f = 0; f < 3; f++) {
        const y0 = 0.5 + f * FH;
        const back = box(W, FH, 0.35, M.stuccoSide, 0, y0 + FH / 2, -D / 2);
        back.castShadow = true;
        back.receiveShadow = true;
        villa.add(back);
        [-1, 1].forEach((s) => {
          const side = box(0.35, FH, D, M.stucco, s * W / 2, y0 + FH / 2, 0);
          side.castShadow = true;
          villa.add(side);
          // 侧窗
          const win = glassPane(3.4, 2.1, M.glass);
          win.position.set(s * (W / 2 + 0.19), y0 + FH / 2 + 0.15, 0.8);
          win.rotation.y = s * Math.PI / 2;
          villa.add(win);
          villa.add(box(0.1, 2.3, 0.14, M.darkWood, s * (W / 2 + 0.2), y0 + FH / 2 + 0.15, -0.95));
          villa.add(box(0.1, 2.3, 0.14, M.darkWood, s * (W / 2 + 0.2), y0 + FH / 2 + 0.15, 2.55));
        });
        // 楼板（木边）；顶层楼板只盖房间，露台露天
        const slab = f === 2
          ? box(24.9, 0.34, D + 0.9, M.wood, -4.05, y0 + FH + 0.05, 0)
          : box(W + 0.9, 0.34, D + 0.9, M.wood, 0, y0 + FH + 0.05, 0);
        slab.castShadow = true;
        villa.add(slab);
        villa.add(f === 2
          ? box(24.94, 0.1, 0.08, M.darkWood, -4.05, y0 + FH - 0.08, (D + 0.9) / 2)
          : box(W + 0.94, 0.1, 0.08, M.darkWood, 0, y0 + FH - 0.08, (D + 0.9) / 2));
      }
      // 屋顶：主屋平顶 + 木檐口 + 女儿墙
      const roofY = 0.5 + 3 * FH + 0.22;
      const roofSlab = box(24.5, 0.42, D + 1.7, M.roof, -4.25, roofY + 0.2, 0);
      roofSlab.castShadow = true;
      villa.add(roofSlab);
      villa.add(box(24.5, 0.16, D + 1.75, M.wood, -4.25, roofY - 0.05, 0));
      villa.add(box(24.5, 0.55, 0.25, M.stucco, -4.25, roofY + 0.62, (D + 1.7) / 2 - 0.12));
      // 屋顶小花园
      villa.add(plantPot(-13, roofY + 0.42, 4.6, 0.9));
      villa.add(plantPot(-6, roofY + 0.42, 4.9, 0.75));
      villa.add(box(3.2, 0.5, 1.1, M.darkWood, -10, roofY + 0.66, -3.8));
      const roofSign = new THREE.Mesh(
        new THREE.PlaneGeometry(8.6, 1.25),
        new THREE.MeshBasicMaterial({ map: textTexture("AI 别 墅", { fg: "#f5c451", font: 80, w: 1024, h: 150 }), transparent: true, side: THREE.DoubleSide }),
      );
      roofSign.position.set(-4.25, roofY + 1.55, (D + 1.7) / 2 - 0.1);
      villa.add(roofSign);
      villa.add(box(0.12, 1.3, 0.12, M.darkMetal, -7.6, roofY + 0.85, (D + 1.7) / 2 - 0.1));
      villa.add(box(0.12, 1.3, 0.12, M.darkMetal, -0.9, roofY + 0.85, (D + 1.7) / 2 - 0.1));

      // 隔墙（房间之间）
      const partition = (x: number, floor: number) => {
        const y0 = 0.5 + (floor - 1) * FH;
        const wall = box(0.2, FH - 0.15, D - 0.7, M.stucco, x, y0 + FH / 2, -0.15);
        wall.castShadow = true;
        villa.add(wall);
      };
      [-9.25, -3, 3, 9.25].forEach((x) => { partition(x, 1); partition(x, 2); });
      [-4.5, 1.5, 7.5].forEach((x) => partition(x, 3));

      // 前立面柱（石柱 + 木饰）
      const pillarXs = [-15.9, -9.25, -3, 3, 9.25, 15.9];
      for (let f = 0; f < 3; f++) {
        const y0 = 0.5 + f * FH;
        const xs = f === 2 ? [-15.9, -4.5, 1.5, 7.5, 15.9] : pillarXs;
        xs.forEach((x) => {
          villa.add(box(0.5, FH, 0.5, f === 0 ? M.stone : M.wood, x, y0 + FH / 2, D / 2));
        });
      }

      // ---------- 独立办公室 ----------
      const rigs: RoomRig[] = [];
      const warmMats: THREE.MeshStandardMaterial[] = [];
      const sorted = [...providers].sort((a, b) => a.floor - b.floor);
      sorted.forEach((p, idx) => {
        const slot = SLOTS[idx] ?? { floor: 1, x: 0, w: 6 };
        const y0 = 0.5 + (slot.floor - 1) * FH;
        const g = new THREE.Group();
        g.position.set(slot.x, y0, 0);
        villa.add(g);
        const accent = new THREE.Color(p.color);
        const isSecretary = p.slug === "Muse";
        // 木地板 + 地毯（部门色）
        g.add(box(slot.w - 0.25, 0.07, D - 0.8, new THREE.MeshStandardMaterial({ color: "#b0895d", roughness: 0.7 }), 0, 0.04, -0.1));
        const rug = box(slot.w - 2.1, 0.045, 4.6,
          new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.55), roughness: 0.95 }), 0, 0.09, 1.4);
        g.add(rug);
        // 后墙部门色墙面 + 名字
        g.add(box(slot.w - 0.5, FH - 0.5, 0.12,
          new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.3).lerp(new THREE.Color("#f1e6d2"), 0.45), roughness: 0.9 }),
          0, FH / 2, -D / 2 + 0.42));
        const wallName = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.min(slot.w - 1.4, 4.4), 0.78),
          new THREE.MeshBasicMaterial({ map: textTexture(p.name, { fg: "#3a2c1c", font: 66, w: 768, h: 128 }), transparent: true }),
        );
        wallName.position.set(0, FH - 0.95, -D / 2 + 0.5);
        g.add(wallName);
        // 落地窗（整面玻璃 + 木框竖梃）
        const glass = glassPane(slot.w - 0.35, FH - 0.45, M.glass);
        glass.position.set(0, FH / 2, D / 2);
        g.add(glass);
        [-slot.w / 4, 0, slot.w / 4].forEach((x) => {
          g.add(box(0.1, FH - 0.45, 0.1, M.darkWood, x, FH / 2, D / 2));
        });
        g.add(box(slot.w - 0.3, 0.12, 0.12, M.darkWood, 0, FH - 0.28, D / 2));
        g.add(box(slot.w - 0.3, 0.12, 0.12, M.darkWood, 0, 0.24, D / 2));
        // 房门（玻璃门 + 门把手）+ 门牌
        const door = glassPane(1.15, 2.45, M.glassCool);
        door.position.set(slot.w / 2 - 0.95, 1.32, D / 2 + 0.03);
        g.add(door);
        g.add(box(1.25, 2.55, 0.07, M.darkWood, slot.w / 2 - 0.95, 1.32, D / 2 - 0.02));
        const handle = cyl(0.035, 0.035, 0.55, M.gold, slot.w / 2 - 1.42, 1.3, D / 2 + 0.14, 8);
        g.add(handle);
        const plate = new THREE.Mesh(
          new THREE.PlaneGeometry(2.5, 0.52),
          new THREE.MeshBasicMaterial({
            map: textTexture(isSecretary ? `${p.name} · 秘书办公室` : `${p.name}办公室`,
              { fg: "#2b1d0e", bg: "#f5c451", font: 50, w: 640, h: 120 }),
            transparent: true,
          }),
        );
        plate.position.set(slot.w / 2 - 0.95, 2.92, D / 2 + 0.09);
        g.add(plate);
        // 状态灯带（门上方）+ 信标
        const stripMat = new THREE.MeshStandardMaterial({ color: "#8a7a63", emissive: "#8a7a63", emissiveIntensity: 0.4, roughness: 0.4 });
        g.add(box(slot.w - 0.4, 0.09, 0.07, stripMat, 0, FH - 0.12, D / 2 + 0.06));
        const beaconMat = new THREE.MeshStandardMaterial({ color: "#8a7a63", emissive: "#8a7a63", emissiveIntensity: 0.7 });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), beaconMat);
        beacon.position.set(-slot.w / 2 + 0.42, 2.92, D / 2 + 0.12);
        g.add(beacon);
        // 吊灯（暖光）
        const lightMat = new THREE.MeshStandardMaterial({ color: "#fff6e0", emissive: "#ffdf9e", emissiveIntensity: 1.1 });
        warmMats.push(lightMat);
        g.add(cyl(0.025, 0.025, 0.55, M.darkMetal, 0, FH - 0.45, 1.2, 6));
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.42, 16, 1, true),
          new THREE.MeshStandardMaterial({ color: "#8a5a3b", roughness: 0.5, side: THREE.DoubleSide }));
        shade.position.set(0, FH - 0.85, 1.2);
        g.add(shade);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), lightMat);
        bulb.position.set(0, FH - 1.02, 1.2);
        g.add(bulb);
        // 办公桌 + 坐着工作的角色
        const screenMat = new THREE.MeshStandardMaterial({ color: "#12283c", emissive: accent, emissiveIntensity: 0.6, roughness: 0.3 });
        const desk = makeDesk(screenMat, 2.1);
        desk.position.set(-0.55, 0.08, 2.5);
        g.add(desk);
        const deptChar = charFor(p.slug);
        const typist = makeFigure(deptChar);
        typist.position.set(-0.55, 0.08, 1.62);
        typist.children.forEach((c) => { c.position.y -= 0.34; });
        g.add(typist);
        // 第二张小桌 / 文件柜
        g.add(box(1.15, 1.05, 0.55, M.wood, slot.w / 2 - 1.05, 0.6, -3.4));
        g.add(box(0.95, 0.07, 0.45, M.darkWood, slot.w / 2 - 1.05, 1.16, -3.4));
        // 书架 + 沙发角 + 绿植
        const shelf = bookshelf(2.5);
        shelf.position.set(-slot.w / 2 + 1.55, 0.08, -D / 2 + 0.85);
        g.add(shelf);
        g.add(box(1.9, 0.52, 0.85, new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.7), roughness: 0.9 }),
          slot.w / 2 - 1.45, 0.36, 3.6));
        g.add(box(1.9, 0.62, 0.24, new THREE.MeshStandardMaterial({ color: accent.clone().multiplyScalar(0.55), roughness: 0.9 }),
          slot.w / 2 - 1.45, 0.78, 4.05));
        g.add(plantPot(-slot.w / 2 + 0.75, 0.08, 4.9, 0.95));
        // 白板
        g.add(box(1.9, 1.25, 0.06, M.white, 1.55, 1.85, -D / 2 + 0.55));
        g.add(box(1.55, 0.07, 0.03, new THREE.MeshBasicMaterial({ color: accent }), 1.55, 2.18, -D / 2 + 0.6));
        g.add(box(1.15, 0.07, 0.03, new THREE.MeshBasicMaterial({ color: "#a8a29e" }), 1.35, 1.88, -D / 2 + 0.6));
        g.add(box(1.35, 0.07, 0.03, new THREE.MeshBasicMaterial({ color: "#a8a29e" }), 1.45, 1.58, -D / 2 + 0.6));
        // 走动的同事
        const walker = makeFigure(deptChar);
        walker.scale.setScalar(0.94);
        walker.position.set(0, 0.08, -2.6);
        g.add(walker);
        if (isSecretary) {
          const secSign = new THREE.Mesh(
            new THREE.PlaneGeometry(1.9, 0.45),
            new THREE.MeshBasicMaterial({ map: textTexture("秘书台", { fg: "#7dd3fc", bg: "rgba(20,28,44,0.88)", font: 56, w: 512, h: 110 }), transparent: true }),
          );
          secSign.position.set(-0.55, 2.62, 2.2);
          g.add(secSign);
        }
        g.traverse((o) => { o.userData.room = p.slug; });
        clickTargets.push(g);
        roomBounds.set(p.slug, { x: slot.x, y: y0 + FH / 2, w: slot.w, h: FH });
        rigs.push({
          providerId: p.id, stripMat, beaconMat, lightMat, screenMat,
          typist, typistPhase: Math.random() * Math.PI * 2,
          walker, walkerBaseX: 0, walkerRange: Math.max(1.2, slot.w / 2 - 1.5),
          walkerPhase: Math.random() * 10,
        });
      });

      // ---------- 客厅 / 门厅（1F 中央挑高 + 2F 回廊） ----------
      const hall = new THREE.Group();
      villa.add(hall);
      const hallY = 0.5;
      hall.add(box(5.7, 0.07, D - 0.8, new THREE.MeshStandardMaterial({ color: "#c9a876", roughness: 0.45 }), 0, hallY + 0.04, -0.1));
      const hallGlass = glassPane(5.6, FH * 2 - 0.5, M.glass);
      hallGlass.position.set(0, hallY + FH, D / 2);
      hall.add(hallGlass);
      [-1.9, 0, 1.9].forEach((x) => hall.add(box(0.1, FH * 2 - 0.5, 0.1, M.darkWood, x, hallY + FH, D / 2)));
      // 入户双开门 + 雨棚
      [-0.62, 0.62].forEach((x) => {
        hall.add(box(1.18, 2.7, 0.12, M.darkWood, x, hallY + 1.4, D / 2 + 0.05));
        const win = glassPane(0.72, 1.7, M.glassCool);
        win.position.set(x, hallY + 1.75, D / 2 + 0.12);
        hall.add(win);
      });
      const canopy = box(4.6, 0.16, 1.9, M.wood, 0, hallY + 3.05, D / 2 + 0.95);
      canopy.castShadow = true;
      hall.add(canopy);
      const hallPlate = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 0.55),
        new THREE.MeshBasicMaterial({ map: textTexture("客厅", { fg: "#2b1d0e", bg: "#f5c451", font: 56, w: 512, h: 110 }), transparent: true }),
      );
      hallPlate.position.set(0, hallY + 3.45, D / 2 + 0.1);
      hall.add(hallPlate);
      // 楼梯（沿后墙上行）
      for (let i = 0; i < 11; i++) {
        hall.add(box(0.62, 0.16, 1.5, M.wood, -2.45 + i * 0.5, hallY + 0.25 + i * 0.335, -4.9));
      }
      const rail = box(5.6, 0.07, 0.07, M.darkWood, 0.05, hallY + 2.75, -4.12);
      rail.rotation.z = Math.atan2(11 * 0.335, 11 * 0.5);
      hall.add(rail);
      // 壁炉 + 沙发 + 茶几 + 地毯
      hall.add(box(1.9, 1.7, 0.55, M.stone, -2.15, hallY + 0.9, -5.9));
      const fireMat = new THREE.MeshStandardMaterial({ color: "#7c2d12", emissive: "#ea580c", emissiveIntensity: 1.8 });
      warmMats.push(fireMat);
      hall.add(box(1.05, 0.85, 0.2, fireMat, -2.15, hallY + 0.62, -5.58));
      hall.add(box(4.3, 0.05, 3.4, new THREE.MeshStandardMaterial({ color: "#6e2434", roughness: 0.95 }), 0, hallY + 0.1, 2.6));
      hall.add(box(3.1, 0.58, 1.05, new THREE.MeshStandardMaterial({ color: "#47617f", roughness: 0.9 }), -0.4, hallY + 0.42, 3.9));
      hall.add(box(3.1, 0.72, 0.26, new THREE.MeshStandardMaterial({ color: "#3a526e", roughness: 0.9 }), -0.4, hallY + 0.95, 4.42));
      hall.add(box(1.7, 0.12, 0.9, M.white, -0.4, hallY + 0.42, 2.45));
      const host = makeFigure(GENERIC_CHAR);
      host.position.set(1.85, hallY + 0.08, 2.2);
      host.rotation.y = -0.5;
      hall.add(host);
      hall.add(plantPot(2.35, hallY + 0.08, 5.2, 1.15));
      hall.add(plantPot(-2.35, hallY + 0.08, 5.2, 1.15));
      // 吊灯
      const chandMat = new THREE.MeshStandardMaterial({ color: "#fff6e0", emissive: "#ffdf9e", emissiveIntensity: 1.6 });
      warmMats.push(chandMat);
      hall.add(cyl(0.03, 0.03, 1.1, M.gold, 0, hallY + FH * 2 - 0.75, 1.4, 6));
      const chandRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 8, 28), M.gold);
      chandRing.rotation.x = Math.PI / 2;
      chandRing.position.set(0, hallY + FH * 2 - 1.35, 1.4);
      hall.add(chandRing);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), chandMat);
        b.position.set(Math.cos(a) * 0.85, hallY + FH * 2 - 1.22, 1.4 + Math.sin(a) * 0.85);
        hall.add(b);
      }
      // 2F 回廊栏杆 + 阅读角
      const landingY = hallY + FH;
      hall.add(box(5.7, 0.07, 3.4, new THREE.MeshStandardMaterial({ color: "#b0895d", roughness: 0.7 }), 0, landingY + 0.04, -4.4));
      for (let i = 0; i < 9; i++) {
        hall.add(cyl(0.035, 0.035, 0.95, M.darkWood, -2.6 + i * 0.65, landingY + 0.55, -2.85, 6));
      }
      hall.add(box(5.6, 0.09, 0.12, M.darkWood, 0, landingY + 1.05, -2.85));
      const landingShelf = bookshelf(2.2);
      landingShelf.position.set(-1.5, landingY + 0.08, -5.75);
      hall.add(landingShelf);
      hall.add(box(1.15, 0.55, 0.95, new THREE.MeshStandardMaterial({ color: "#7a4a35", roughness: 0.9 }), 1.7, landingY + 0.36, -4.6));
      hall.add(plantPot(2.4, landingY + 0.08, -3.4, 0.85));
      hall.traverse((o) => { o.userData.room = "lobby"; });
      clickTargets.push(hall);
      roomBounds.set("lobby", { x: 0, y: hallY + FH, w: 6, h: FH * 2 });

      // ---------- 老板办公室（顶层最好位置） ----------
      const bossY = 0.5 + 2 * FH;
      const boss = new THREE.Group();
      boss.position.set(BOSS_SLOT.x, bossY, 0);
      villa.add(boss);
      boss.add(box(BOSS_SLOT.w - 0.25, 0.07, D - 0.8, new THREE.MeshStandardMaterial({ color: "#8a6544", roughness: 0.5 }), 0, 0.04, -0.1));
      boss.add(box(7.2, 0.05, 4.6, new THREE.MeshStandardMaterial({ color: "#6e2434", roughness: 0.95 }), -0.6, 0.09, 2.2));
      boss.add(box(BOSS_SLOT.w - 0.5, FH - 0.5, 0.12,
        new THREE.MeshStandardMaterial({ color: "#e8dcc4", roughness: 0.9 }), 0, FH / 2, -D / 2 + 0.42));
      const bossGlass = glassPane(BOSS_SLOT.w - 0.35, FH - 0.45, M.glass);
      bossGlass.position.set(0, FH / 2, D / 2);
      boss.add(bossGlass);
      [-3.6, -1.2, 1.2, 3.6].forEach((x) => boss.add(box(0.11, FH - 0.45, 0.11, M.darkWood, x, FH / 2, D / 2)));
      boss.add(box(BOSS_SLOT.w - 0.3, 0.13, 0.13, M.gold, 0, FH - 0.28, D / 2));
      const bossPlate = new THREE.Mesh(
        new THREE.PlaneGeometry(3.6, 0.62),
        new THREE.MeshBasicMaterial({
          map: textTexture("老板办公室", { fg: "#1a1206", bg: "#f5c451", font: 58, w: 768, h: 128 }),
          transparent: true,
        }),
      );
      bossPlate.position.set(BOSS_SLOT.w / 2 - 2.1, 2.98, D / 2 + 0.09);
      boss.add(bossPlate);
      // 大班台 + 老板
      const bossScreen = new THREE.MeshStandardMaterial({ color: "#12283c", emissive: "#f5c451", emissiveIntensity: 0.85 });
      const bossDesk = box(3.8, 0.15, 1.6, M.darkWood, -1.6, 0.84, 1.9);
      bossDesk.castShadow = true;
      boss.add(bossDesk);
      boss.add(box(3.5, 0.74, 1.35, M.wood, -1.6, 0.43, 1.9));
      boss.add(box(1.25, 0.75, 0.06, bossScreen, -2.5, 1.38, 2.35));
      boss.add(box(0.75, 0.04, 0.28, M.chair, -1.6, 0.95, 1.75));
      const bossFig = makeFigure(BOSS_CHAR);
      bossFig.position.set(-1.6, 0.08, 0.85);
      bossFig.children.forEach((c) => { c.position.y -= 0.34; });
      boss.add(bossFig);
      boss.add(box(0.62, 0.08, 0.58, M.chair, -1.6, 0.52, 0.72));
      boss.add(box(0.6, 0.85, 0.09, M.chair, -1.6, 1.02, 0.42));
      // 会客沙发 + 茶几 + 书柜 + 绿植 + 吊灯
      boss.add(box(3.6, 0.6, 1.15, new THREE.MeshStandardMaterial({ color: "#2e3d5c", roughness: 0.9 }), 2.9, 0.42, 4.3));
      boss.add(box(3.6, 0.78, 0.28, new THREE.MeshStandardMaterial({ color: "#27354f", roughness: 0.9 }), 2.9, 0.98, 4.85));
      boss.add(box(1.9, 0.12, 0.95, M.white, 2.9, 0.44, 2.9));
      const bossShelf = bookshelf(4.4);
      bossShelf.position.set(-2.9, 0.08, -D / 2 + 0.85);
      boss.add(bossShelf);
      const bossArt = box(2.6, 1.6, 0.08, new THREE.MeshStandardMaterial({ color: "#274b63", roughness: 0.7 }), 2.9, 2.0, -D / 2 + 0.55);
      boss.add(bossArt);
      boss.add(box(2.75, 0.1, 0.1, M.gold, 2.9, 2.84, -D / 2 + 0.55));
      boss.add(plantPot(-BOSS_SLOT.w / 2 + 0.85, 0.08, 5.0, 1.2));
      boss.add(plantPot(BOSS_SLOT.w / 2 - 0.85, 0.08, -4.9, 1.05));
      const bossLightMat = new THREE.MeshStandardMaterial({ color: "#fff6e0", emissive: "#ffdf9e", emissiveIntensity: 1.5 });
      warmMats.push(bossLightMat);
      [-2.6, 1.6].forEach((x) => {
        boss.add(cyl(0.025, 0.025, 0.5, M.gold, x, FH - 0.42, 1.6, 6));
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 11), bossLightMat);
        b.position.set(x, FH - 0.82, 1.6);
        boss.add(b);
      });
      const bossGlow = new THREE.PointLight("#ffd9a0", 34, 20, 1.7);
      bossGlow.position.set(0, 2.9, 1.5);
      boss.add(bossGlow);
      boss.traverse((o) => { o.userData.room = "boss"; });
      clickTargets.push(boss);
      roomBounds.set("boss", { x: BOSS_SLOT.x, y: bossY + FH / 2, w: BOSS_SLOT.w, h: FH });

      // ---------- 顶层露台（老板办公室旁） ----------
      const terrace = new THREE.Group();
      terrace.position.set(11.5, bossY, 0);
      villa.add(terrace);
      terrace.add(box(8.1, 0.1, D - 0.6, M.deck, 0, 0.06, -0.1));
      // 玻璃栏杆
      const railGlass = glassPane(8, 1.05, M.glassCool);
      railGlass.position.set(0, 0.68, D / 2 - 0.15);
      terrace.add(railGlass);
      terrace.add(box(8.1, 0.09, 0.12, M.darkWood, 0, 1.24, D / 2 - 0.15));
      const railSide = glassPane(D - 0.8, 1.05, M.glassCool);
      railSide.position.set(4.05, 0.68, -0.1);
      railSide.rotation.y = Math.PI / 2;
      terrace.add(railSide);
      // 藤架
      [[-3.6, 4.9], [3.6, 4.9], [-3.6, -3.4], [3.6, -3.4]].forEach(([x = 0, z = 0]) => {
        terrace.add(box(0.22, 2.9, 0.22, M.wood, x, 1.5, z));
      });
      for (let i = 0; i < 7; i++) {
        terrace.add(box(7.9, 0.12, 0.3, M.wood, 0, 3.0, -3.4 + i * 1.38));
      }
      terrace.add(box(0.3, 0.14, 8.9, M.darkWood, -3.6, 2.88, 0.75));
      terrace.add(box(0.3, 0.14, 8.9, M.darkWood, 3.6, 2.88, 0.75));
      // 串灯
      const stringMat = new THREE.MeshStandardMaterial({ color: "#fff3d6", emissive: "#ffca7a", emissiveIntensity: 2.4 });
      gardenLampMats.push(stringMat);
      for (let i = 0; i < 9; i++) {
        const x = -3.4 + i * 0.85;
        const sag = Math.sin((i / 8) * Math.PI) * 0.32;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), stringMat);
        b.position.set(x, 2.72 - sag, 4.9);
        terrace.add(b);
      }
      // 躺椅 + 圆桌 + 绿植
      [[-2.2, 2.6], [0.2, 2.6]].forEach(([x = 0, z = 0]) => {
        terrace.add(box(0.9, 0.18, 2.2, M.white, x, 0.38, z));
        const bk = box(0.9, 0.15, 1.0, M.white, x, 0.72, z - 1.25);
        bk.rotation.x = -0.72;
        terrace.add(bk);
      });
      terrace.add(cyl(0.85, 0.85, 0.09, M.white, 2.5, 0.78, 1.4, 18));
      terrace.add(cyl(0.08, 0.3, 0.74, M.darkMetal, 2.5, 0.4, 1.4, 10));
      terrace.add(plantPot(-3.4, 0.1, -4.9, 1.1));
      terrace.add(plantPot(3.4, 0.1, -4.9, 1.1));
      terrace.add(plantPot(3.5, 0.1, 5.3, 0.9));
      terrace.traverse((o) => { o.userData.room = "boss"; });
      clickTargets.push(terrace);

      // 车道 + 老板的车（左侧）
      const driveway = box(7.5, 0.12, 24, new THREE.MeshStandardMaterial({ color: "#4b4238", roughness: 1 }), -23.5, 0.08, 13);
      driveway.receiveShadow = true;
      world.add(driveway);
      const car = new THREE.Group();
      const carBody = box(2.0, 0.55, 4.6, new THREE.MeshStandardMaterial({ color: "#1f2a44", roughness: 0.25, metalness: 0.65 }), 0, 0.55, 0);
      carBody.castShadow = true;
      car.add(carBody);
      car.add(box(1.8, 0.5, 2.4, new THREE.MeshStandardMaterial({ color: "#16233a", roughness: 0.15, metalness: 0.4 }), 0, 1.05, -0.25));
      [[-0.95, 1.55], [0.95, 1.55], [-0.95, -1.55], [0.95, -1.55]].forEach(([x = 0, z = 0]) => {
        const wheel = cyl(0.37, 0.37, 0.24, M.darkMetal, x, 0.37, z, 14);
        wheel.rotation.z = Math.PI / 2;
        car.add(wheel);
      });
      car.add(box(1.7, 0.16, 0.08, new THREE.MeshBasicMaterial({ color: "#fff2c4" }), 0, 0.62, 2.32));
      car.position.set(-23.5, 0.14, 15);
      world.add(car);

      // 星空（夜晚）
      const starGeo = new THREE.BufferGeometry();
      const starPos: number[] = [];
      for (let i = 0; i < 420; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 150 + Math.random() * 70;
        starPos.push(Math.cos(a) * r, 42 + Math.random() * 90, Math.sin(a) * r);
      }
      starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
      const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: "#dbeafe", size: 1.15, sizeAttenuation: false, transparent: true, opacity: 0.9 }));
      scene.add(stars);
      const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(4.2, 18, 14),
        new THREE.MeshBasicMaterial({ color: "#fde68a" }));
      moonMesh.position.set(-78, 66, -95);
      scene.add(moonMesh);

      // 选中房间高亮框
      const highlight = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
        new THREE.LineBasicMaterial({ color: "#f5c451", transparent: true, opacity: 0.95 }),
      );
      highlight.visible = false;
      world.add(highlight);

      // ---------- 交互 ----------
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downAt = 0;
      let downPos = { x: 0, y: 0 };
      const onPointerDown = (e: PointerEvent) => {
        downAt = performance.now();
        downPos = { x: e.clientX, y: e.clientY };
      };
      const onPointerUp = (e: PointerEvent) => {
        if (performance.now() - downAt > 350) return;
        if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(clickTargets, true);
        for (const hit of hits) {
          const room = hit.object.userData.room as string | undefined;
          if (room !== undefined) {
            onSelectRoom(room);
            return;
          }
        }
      };
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);

      const resize = () => {
        const w = mount.clientWidth || 1;
        const h = mount.clientHeight || 1;
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(mount);

      const clock = new THREE.Clock();
      let lastSelected: string | null | undefined = undefined;
      let lastNight: boolean | undefined = undefined;

      const applyNight = (isNight: boolean) => {
        if (isNight) {
          scene.background = new THREE.Color("#101a2e");
          scene.fog = new THREE.Fog("#101a2e", 110, 260);
          sun.intensity = 0.5;
          sun.color.set("#9db8e8");
          hemi.intensity = 0.34;
          rim.intensity = 0.7;
          warmGlow.intensity = 110;
          scene.environmentIntensity = 0.32;
          M.lawn.color.set("#173d28");
          stars.visible = true;
          moonMesh.visible = true;
          gardenLampMats.forEach((m) => { m.emissiveIntensity = 2.6; });
          renderer.toneMappingExposure = 1.08;
        } else {
          scene.background = new THREE.Color("#a9cdea");
          scene.fog = new THREE.Fog("#a9cdea", 130, 300);
          sun.intensity = 2.7;
          sun.color.set("#fff1d6");
          hemi.intensity = 0.9;
          rim.intensity = 0.3;
          warmGlow.intensity = 26;
          scene.environmentIntensity = 0.75;
          M.lawn.color.set("#2c5c3a");
          stars.visible = false;
          moonMesh.visible = false;
          gardenLampMats.forEach((m) => { m.emissiveIntensity = 0.35; });
          renderer.toneMappingExposure = 1.0;
        }
      };

      const animate = () => {
        if (disposed) return;
        raf = requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.05);
        const t = clock.elapsedTime;
        const st = stateRef.current;
        controls.autoRotate = st.autoRotate;
        if (st.night !== lastNight) {
          applyNight(st.night);
          lastNight = st.night;
        }
        // 选中房间：高亮 + 相机聚焦视察
        if (st.selectedRoom !== lastSelected) {
          lastSelected = st.selectedRoom;
          if (st.selectedRoom === null) {
            highlight.visible = false;
            focusRef.current = { target: overviewTarget.clone(), pos: overviewPos.clone() };
          } else {
            const b = roomBounds.get(st.selectedRoom);
            if (b) {
              highlight.visible = true;
              highlight.geometry.dispose();
              highlight.geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(b.w + 0.5, b.h + 0.3, D + 0.7));
              highlight.position.set(b.x, b.y, 0);
              const dist = st.selectedRoom === "boss" ? 27 : st.selectedRoom === "lobby" ? 30 : 21;
              focusRef.current = {
                target: new THREE.Vector3(b.x, b.y - 0.3, 0.5),
                pos: new THREE.Vector3(b.x * 0.62, b.y + 3.4, dist),
              };
            }
          }
        }
        if (focusRef.current) {
          const k = 1 - Math.pow(0.0018, dt);
          controls.target.lerp(focusRef.current.target, k);
          camera.position.lerp(focusRef.current.pos, k);
          if (camera.position.distanceTo(focusRef.current.pos) < 0.15) focusRef.current = null;
        }
        // 各办公室状态灯光与员工动画
        for (const rig of rigs) {
          const status = st.floorStatus[rig.providerId] ?? "idle";
          const color = new THREE.Color(STATUS_COLOR[status]);
          const pulse = status === "working" ? 1.6 + Math.sin(t * 4.2) * 0.9
            : status === "done" ? 1.7 : status === "failed" ? 1.9 : 0.45;
          rig.stripMat.emissive.copy(color);
          rig.stripMat.color.copy(color);
          rig.stripMat.emissiveIntensity = pulse;
          rig.beaconMat.emissive.copy(color);
          rig.beaconMat.color.copy(color);
          rig.beaconMat.emissiveIntensity = pulse + 0.4;
          rig.lightMat.emissiveIntensity = st.night
            ? (status === "working" ? 2.3 : status === "done" ? 1.7 : 1.15)
            : (status === "working" ? 1.2 : 0.6);
          rig.screenMat.emissiveIntensity = status === "working"
            ? 1.25 + Math.sin(t * 6 + rig.typistPhase) * 0.4
            : status === "done" ? 1.0 : 0.55;
          const amp = status === "working" ? 0.04 : 0.013;
          rig.typist.position.y = 0.08 + Math.sin(t * (status === "working" ? 9 : 3.5) + rig.typistPhase) * amp;
          rig.typist.rotation.x = Math.sin(t * 2.2 + rig.typistPhase) * 0.03;
          const speedMul = status === "working" ? 1.8 : 1;
          const wx = Math.sin(t * 0.5 * speedMul + rig.walkerPhase) * rig.walkerRange;
          const dir = Math.cos(t * 0.5 * speedMul + rig.walkerPhase);
          rig.walker.position.x = rig.walkerBaseX + wx;
          rig.walker.position.y = 0.08 + Math.abs(Math.sin(t * 7 * speedMul + rig.walkerPhase)) * 0.045;
          rig.walker.rotation.y = dir >= 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        // 泳池水光 / 喷泉 / 壁炉 / 树影
        poolWater.position.y = 0.56 + Math.sin(t * 1.6) * 0.02;
        poolWaterMat.emissiveIntensity = st.night ? 0.85 + Math.sin(t * 2.2) * 0.2 : 0.4;
        jet.scale.y = 1 + Math.sin(t * 5) * 0.16;
        fountainWater.position.y = 0.52 + Math.sin(t * 3) * 0.015;
        fireMat.emissiveIntensity = 1.6 + Math.sin(t * 9) * 0.45 + Math.sin(t * 23) * 0.25;
        trees.forEach((tree, i) => {
          tree.rotation.z = Math.sin(t * 0.7 + i * 1.7) * 0.012;
        });
        bossFig.rotation.y = Math.sin(t * 0.45) * 0.2;
        host.rotation.y = -0.5 + Math.sin(t * 0.6) * 0.25;

        controls.update();
        renderer.render(scene, camera);
      };
      animate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "3D 场景加载失败");
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      mount.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerKey]);

  if (error) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#101a2e] p-6 text-center text-sm text-red-300">
        3D 别墅加载失败：{error}
      </div>
    );
  }
  return <div ref={mountRef} className="h-full w-full" role="img" aria-label="AI 别墅 3D 模型，可拖动旋转、点选房间视察" />;
}
