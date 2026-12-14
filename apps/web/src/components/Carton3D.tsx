import { boxDims, DIM_COLOR, FLUTE_PITCH, type Dieline, type FoldModel } from 'carton-core';
import { blankFootprint } from 'nesting';
import { Pause, Play, RotateCcw, Waves } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Button } from '@/components/ui/button.tsx';
import { type Artwork, artHeight } from '@/lib/artwork.ts';

/** flat dieline → assembled 3D box, folding every crease by its real angle. The flat blank is the
 * print side seen from above, so panels fold away downwards and the print ends up outside. */
export function Carton3D({ dieline, artwork = null }: { dieline: Dieline; artwork?: Artwork | null }) {
  const mount = useRef<HTMLDivElement>(null);
  const [showRules, setShowRules] = useState(true);
  // the print face is repainted in place so moving artwork doesn't rebuild the scene
  const [showFlutes, setShowFlutes] = useState(true);
  const look = useRef({ artwork, showRules, showFlutes });
  look.current = { artwork, showRules, showFlutes };
  const paintRef = useRef<() => void>(() => {});
  useEffect(() => paintRef.current(), [artwork, showRules, showFlutes]);
  const applyRef = useRef<(v: number) => void>(() => {});
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  // thickness is 1% of a carton: ×N draws the board N times thicker so the walls can actually be seen
  const [exag, setExag] = useState(1);
  const [showDims, setShowDims] = useState(true);
  const wireRef = useRef<THREE.Group | null>(null);
  const showDimsRef = useRef(true);
  const bd = boxDims(dieline);
  // which way the flutes run on the blank (unknown for an imported outline with no rule: nothing to show)
  const fluteAxis = dieline.board.material === 'corrugated' && dieline.board.flute ? blankFootprint(dieline).grainAxis : 'none';

  // dimension boxes only show once the carton is folded, and only while the toggle is on
  useEffect(() => {
    showDimsRef.current = showDims;
    if (wireRef.current) wireRef.current.visible = showDims && t > 0.9;
  }, [showDims, t]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: rebuild the scene when the dieline changes
  useEffect(() => {
    const el = mount.current;
    const fm = dieline.foldModel;
    if (!el || !fm) return;
    const cw = el.clientWidth || 600;
    const chH = el.clientHeight || 400;

    // blank bounds
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of fm.panels)
      for (const [x, y] of p.poly) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    const bw = maxX - minX || 1;
    const bh = maxY - minY || 1;
    const span = Math.max(bw, bh, dieline.product.D);

    const scene = new THREE.Scene();
    scene.background = radialBackground();
    const cam = new THREE.PerspectiveCamera(42, cw / chH, span * 0.04, span * 40);
    // a tall, narrow viewport (split view) needs more distance to fit the same width
    cam.position.set(span * 1.4, span * 1.5, span * 1.9).multiplyScalar(Math.max(1, 0.9 / (cw / chH)));

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(cw, chH);
    el.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xfff1de, 0.75));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.05);
    key.position.set(0.6, 1.5, 1);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.35);
    fill.position.set(-1, 0.6, -0.8);
    scene.add(fill);

    const controls = new OrbitControls(cam, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, 0);

    // raw kraft board, unprinted reverse (glue flaps etc.) — a touch darker than the face
    const matBack = new THREE.MeshStandardMaterial({ color: 0xcaa87b, roughness: 0.97, side: THREE.DoubleSide });

    // cut edge of the board: the real flute profile for corrugated, so the wall thickness reads at every rim
    const { mat: matEdge, matAlong, tileMm } = edgeMaterial(dieline);
    // panels are real slabs centred on the fold plane (the board's neutral axis): inside faces end up
    // thickness apart from the creases, which is what makes cavity = panel - thickness
    const thick = dieline.board.caliper * exag;

    // print face: kraft board, then the artwork, then the die rules in their real colours
    const SCL = Math.min(4, 4096 / Math.max(bw, bh));
    const tc = document.createElement('canvas');
    tc.width = Math.max(2, Math.round(bw * SCL));
    tc.height = Math.max(2, Math.round(bh * SCL));
    const tctx = tc.getContext('2d')!;
    const board = document.createElement('canvas');
    board.width = tc.width;
    board.height = tc.height;
    paintKraftBoard(board.getContext('2d')!, board.width, board.height);
    const RULE: Record<string, string> = {
      cut: '#a8271f',
      crease: '#2f6fd6',
      perf: '#1f9d4d',
      bleed: '#0e9bb0',
      'score-half': '#9333a8',
    };
    const tex = new THREE.CanvasTexture(tc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    // the washboard of the flutes under the liner: stripes in blank space, so they fold with each panel and
    // run the same way on every wall. Light on the print face, and a bump map so the light catches the ribs
    let ribs: HTMLCanvasElement | null = null;
    if (fluteAxis !== 'none') {
      const pitch = Math.max(...FLUTE_PITCH[dieline.board.flute!]) * SCL;
      ribs = document.createElement('canvas');
      ribs.width = tc.width;
      ribs.height = tc.height;
      const rc = ribs.getContext('2d')!;
      const acrossX = fluteAxis === 'h'; // flutes run up–down, so the ribs repeat along x
      const n = acrossX ? ribs.width : ribs.height;
      for (let i = 0; i < n; i++) {
        const v = Math.round(255 * (0.81 + 0.19 * Math.cos((i / pitch) * 2 * Math.PI)));
        rc.fillStyle = `rgb(${v},${v},${v})`;
        if (acrossX) rc.fillRect(i, 0, 1, ribs.height);
        else rc.fillRect(0, i, ribs.width, 1);
      }
    }
    const paint = () => {
      const { artwork: art, showRules, showFlutes: flutes } = look.current;
      tctx.drawImage(board, 0, 0);
      if (ribs && flutes && !art) {
        tctx.save();
        tctx.globalCompositeOperation = 'multiply';
        tctx.globalAlpha = 0.5;
        tctx.drawImage(ribs, 0, 0);
        tctx.restore();
      }
      if (art) {
        const h = artHeight(art);
        tctx.save();
        tctx.translate((art.cx - minX) * SCL, (art.cy - minY) * SCL);
        tctx.rotate((art.rot * Math.PI) / 180);
        tctx.drawImage(art.img, (-art.w / 2) * SCL, (-h / 2) * SCL, art.w * SCL, h * SCL);
        tctx.restore();
      }
      if (!art || showRules) {
        tctx.lineCap = 'round';
        tctx.globalAlpha = art ? 0.55 : 0.85;
        for (const s of dieline.segments) {
          if (s.type === 'text') continue;
          tctx.strokeStyle = RULE[s.type] ?? '#666';
          tctx.lineWidth = (s.type === 'cut' ? 0.55 : 0.4) * SCL;
          tctx.beginPath();
          tctx.moveTo((s.x1 - minX) * SCL, (s.y1 - minY) * SCL);
          tctx.lineTo((s.x2 - minX) * SCL, (s.y2 - minY) * SCL);
          tctx.stroke();
        }
        tctx.globalAlpha = 1;
      }
      tex.needsUpdate = true;
    };
    paint();
    paintRef.current = paint;
    const printSide = thick > 0.05 ? THREE.FrontSide : THREE.BackSide;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: printSide });
    // the inside of the box: plain board
    const matInner = new THREE.MeshStandardMaterial({ color: 0xd3b387, roughness: 0.97, side: THREE.FrontSide });
    // flaps that end up lying against an outer panel are drawn "behind" it, or the two flicker
    const behind = { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 };
    const matTucked = Object.assign(mat.clone(), behind);
    Object.assign(matBack, behind);
    const ribMats = [mat, matTucked, matInner, matBack];
    const ribTex = ribs ? new THREE.CanvasTexture(ribs) : null;
    if (ribTex) ribTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const setRibs = () => {
      for (const m of ribMats) {
        m.bumpMap = ribTex && look.current.showFlutes ? ribTex : null;
        m.bumpScale = 1.6;
        m.needsUpdate = true;
      }
    };
    setRibs();
    paintRef.current = () => {
      paint();
      setRibs();
    };

    // panel group tree
    const groups = new Map<string, THREE.Group>();
    const hingeOf = new Map<string, FoldModel['hinges'][number]>();
    for (const h of fm.hinges) hingeOf.set(h.child, h);

    const world = new THREE.Group();
    world.position.set(-(minX + bw / 2), 0, -(minY + bh / 2));
    scene.add(world);

    const makePanel = (id: string, origin: [number, number]): THREE.Group => {
      const p = fm.panels.find((q) => q.id === id)!;
      const g = new THREE.Group();
      const shape = new THREE.Shape(p.poly.map(([x, y]) => new THREE.Vector2(x - origin[0], y - origin[1])));
      for (const hole of p.holes ?? []) {
        shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x - origin[0], y - origin[1]))));
      }
      const geo =
        thick > 0.05
          ? new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 8 })
          : new THREE.ShapeGeometry(shape, 8);
      geo.rotateX(Math.PI / 2); // shape (x,y) -> panel (x, 0, y): blank Y becomes +Z (fold-up axis is +Y)
      if (thick > 0.05) geo.translate(0, thick / 2, 0);
      // remap UVs: caps onto the whole blank so the rasterised dieline lines up; rims onto the flute profile
      const pos = geo.getAttribute('position');
      const uv0 = geo.getAttribute('uv');
      const rimFrom = thick > 0.05 && geo.groups[1] ? geo.groups[1].start : Number.POSITIVE_INFINITY;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        if (i >= rimFrom) {
          uv[i * 2] = uv0.getX(i) / tileMm;
          uv[i * 2 + 1] = (pos.getY(i) + thick / 2) / thick;
          continue;
        }
        uv[i * 2] = (pos.getX(i) + origin[0] - minX) / bw;
        uv[i * 2 + 1] = 1 - (pos.getZ(i) + origin[1] - minY) / bh;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      // glue flaps tuck against another panel: raw board on both faces
      const print = id.startsWith('dust-') ? matTucked : mat;
      if (thick > 0.05) {
        // ExtrudeGeometry puts both caps in one group; split it by face: +Y is printed, -Y is inside
        const caps = geo.groups[0]!.count;
        const runs: { start: number; count: number; mat: number }[] = [];
        for (let i = 0; i < caps; i += 3) {
          const m = pos.getY(i) > 0 ? 0 : 2;
          const last = runs[runs.length - 1];
          if (last?.mat === m) last.count += 3;
          else runs.push({ start: i, count: 3, mat: m });
        }
        // the rim shows the flute wave only where the cut runs ACROSS the flutes; a cut along them shows the
        // board lengthwise (liners with the medium as a straight line)
        for (let i = caps; i < pos.count; i += 3) {
          let m = 1;
          if (fluteAxis !== 'none') {
            const xs = [0, 1, 2].map((k) => pos.getX(i + k));
            const zs = [0, 1, 2].map((k) => pos.getZ(i + k));
            const dx = Math.max(...xs) - Math.min(...xs);
            const dz = Math.max(...zs) - Math.min(...zs);
            if ((fluteAxis === 'h' ? dz : dx) > (fluteAxis === 'h' ? dx : dz)) m = 3;
          }
          const last = runs[runs.length - 1];
          if (last?.mat === m && last.start + last.count === i) last.count += 3;
          else runs.push({ start: i, count: 3, mat: m });
        }
        geo.clearGroups();
        for (const r of runs) geo.addGroup(r.start, r.count, r.mat);
        g.add(new THREE.Mesh(geo, [p.flipTexture ? matBack : print, matEdge, p.flipTexture ? matBack : matInner, matAlong]));
      } else if (p.flipTexture) {
        g.add(new THREE.Mesh(geo, matBack));
      } else {
        // one flat sheet, two faces: its front looks down (inside), its back looks up (print)
        g.add(new THREE.Mesh(geo, print), new THREE.Mesh(geo, matInner));
      }
      groups.set(id, g);
      return g;
    };

    // BFS from root
    const rootGrp = makePanel(fm.root, [0, 0]);
    world.add(rootGrp);
    const queue = [fm.root];
    const seen = new Set([fm.root]);
    const parentGrid = new Map<string, string[]>();
    for (const h of fm.hinges) {
      if (!parentGrid.has(h.parent)) parentGrid.set(h.parent, []);
      parentGrid.get(h.parent)!.push(h.child);
    }
    const originOf = new Map<string, [number, number]>([[fm.root, [0, 0]]]);
    const depthOf = new Map<string, number>([[fm.root, 0]]);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const child of parentGrid.get(cur) ?? []) {
        if (seen.has(child)) continue;
        seen.add(child);
        const h = hingeOf.get(child)!;
        const g = makePanel(child, h.a);
        originOf.set(child, h.a);
        depthOf.set(child, (depthOf.get(cur) ?? 0) + 1);
        const parentOrigin = originOf.get(cur)!;
        g.position.set(h.a[0] - parentOrigin[0], 0, h.a[1] - parentOrigin[1]);
        groups.get(cur)!.add(g);
        queue.push(child);
      }
    }

    // real closing sequence: walls roll up the chain, THEN dust flaps in, lids down, tongues tuck.
    // each fold has its own [s,e] slice of the master t and an angle multiplier.
    const windowOf = (child: string, depth: number): { s: number; e: number; scale: number } => {
      if (child.startsWith('dust-') || child.startsWith('recvflap-')) return { s: 0.4, e: 0.62, scale: 1 };
      if (child.startsWith('lid-')) return { s: 0.58, e: 0.8, scale: 1 };
      if (child.startsWith('tongue-') || child.startsWith('lid-tuck')) return { s: 0.78, e: 1, scale: 1.6 };
      if (child.startsWith('tab-')) return { s: 0.45, e: 0.72, scale: 1 };
      const s = Math.min(0.3, Math.max(0, depth - 1) * 0.07); // body walls, staggered down the chain
      return { s, e: s + 0.4, scale: 1 };
    };

    // per hinge: axis + a signed angle chosen so the child always folds *down*, away from the print side
    const folds = fm.hinges.map((h) => {
      const ux = h.b[0] - h.a[0];
      const uz = h.b[1] - h.a[1];
      const ul = Math.hypot(ux, uz) || 1;
      const nx = ux / ul;
      const nz = uz / ul;
      const p = fm.panels.find((q) => q.id === h.child)!;
      let mx = 0;
      let my = 0;
      for (const [x, y] of p.poly) {
        mx += x;
        my += y;
      }
      const cx = mx / p.poly.length - h.a[0];
      const cz = my / p.poly.length - h.a[1];
      const lift = nz * cx - nx * cz; // sign of child-centroid rise for +angle about this axis
      const dir = lift >= 0 ? -1 : 1;
      const w = windowOf(h.child, depthOf.get(h.child) ?? 1);
      return {
        child: h.child,
        axis: new THREE.Vector3(nx, 0, nz),
        angle: dir * Math.abs(THREE.MathUtils.degToRad(h.angleDeg)) * w.scale,
        s: w.s,
        e: w.e,
      };
    });

    // inside (orange) and outside (violet) boxes of the folded carton: x = L, y = W (wall height), z = D.
    // Same geometry as the slabs: cavity = fold-plane distance minus one board, outside = plus one.
    const wire = new THREE.Group();
    wire.visible = false;
    world.add(wire);
    wireRef.current = wire;
    const frontP = fm.panels.find((q) => q.id === 'front');
    const sideP = fm.panels.find((q) => q.id === 'side-r');
    if (frontP && sideP) {
      const ext = (poly: [number, number][]) => ({
        x0: Math.min(...poly.map((q) => q[0])),
        x1: Math.max(...poly.map((q) => q[0])),
        y0: Math.min(...poly.map((q) => q[1])),
        y1: Math.max(...poly.map((q) => q[1])),
      });
      const F = ext(frontP.poly);
      const S = ext(sideP.poly);
      const wallH = S.x1 - S.x0;
      const h = thick / 2;
      const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string) => {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)),
          new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }),
        );
        edges.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        edges.renderOrder = 10;
        wire.add(edges);
      };
      box(F.x0 + h, F.x1 - h, h - wallH, -h, F.y0 + h, F.y1 - h, DIM_COLOR.inside);
      box(F.x0 - h, F.x1 + h, -h - wallH, h, F.y0 - h, F.y1 + h, DIM_COLOR.outside);
    }

    // frame the flat blank at the start and the folded box at the end; relative moves keep the user's orbit/zoom
    const boxSpan = frontP && sideP ? Math.max(bw, bh, 1) : span;
    const folded = frontP && sideP
      ? Math.max(
          Math.max(...frontP.poly.map((q) => q[0])) - Math.min(...frontP.poly.map((q) => q[0])),
          Math.max(...frontP.poly.map((q) => q[1])) - Math.min(...frontP.poly.map((q) => q[1])),
          Math.max(...sideP.poly.map((q) => q[0])) - Math.min(...sideP.poly.map((q) => q[0])),
        )
      : span;
    const closeUp = Math.min(1, Math.max(0.3, (folded * 1.6) / Math.max(boxSpan, span)));
    // flat: look at the middle of the blank. Folded: at the middle of the box, which hangs under the front panel
    const focus = new THREE.Vector3();
    if (frontP && sideP) {
      const mid = (vals: number[]) => (Math.min(...vals) + Math.max(...vals)) / 2;
      const sideX = sideP.poly.map((q) => q[0]);
      focus.set(
        mid(frontP.poly.map((q) => q[0])) - (minX + bw / 2),
        -(Math.max(...sideX) - Math.min(...sideX)) / 2,
        mid(frontP.poly.map((q) => q[1])) - (minY + bh / 2),
      );
    }
    let camFactor = 1;
    let panned = 0;
    const dolly = (v: number) => {
      const k = Math.min(1, Math.max(0, (v - 0.15) / 0.8));
      const eased = k * k * (3 - 2 * k);
      const next = 1 + (closeUp - 1) * eased;
      cam.position.sub(controls.target).multiplyScalar(next / camFactor).add(controls.target);
      camFactor = next;
      // relative moves, so the user's own orbit and pan survive
      const shift = focus.clone().multiplyScalar(eased - panned);
      controls.target.add(shift);
      cam.position.add(shift);
      panned = eased;
    };

    const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
    const applyT = (v: number) => {
      for (const f of folds) {
        const lp = f.e <= f.s ? (v >= f.e ? 1 : 0) : Math.min(1, Math.max(0, (v - f.s) / (f.e - f.s)));
        groups.get(f.child)!.quaternion.setFromAxisAngle(f.axis, f.angle * ease(lp));
      }
      wire.visible = showDimsRef.current && v > 0.9;
      dolly(v);
    };
    applyRef.current = applyT;

    let raf = 0;
    let last = performance.now();
    let cur = t;
    applyT(cur);
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (playing && cur < 1) {
        cur = Math.min(1, cur + dt * 0.3);
        applyT(cur);
        setT(cur);
        if (cur >= 1) setPlaying(false);
      }
      controls.update();
      renderer.render(scene, cam);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth;
      const nh = el.clientHeight;
      if (!nw || !nh) return;
      cam.aspect = nw / nh;
      cam.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(el);

    return () => {
      paintRef.current = () => {};
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [dieline, playing, exag]);

  if (!dieline.foldModel) {
    return (
      <div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center p-8 text-center text-sm">
        Couldn't work out a 3D fold for this file — its cut/crease lines didn't resolve into a clean panel
        structure. Every coded style and custom template folds in 3D; most exact imports do too, but a genuinely
        messy or unusual source file can still come up empty here even though the 2D dieline is fine.
      </div>
    );
  }

  return (
    <div className="bg-canvas relative h-full min-h-0">
      <div ref={mount} className="h-full w-full" />
      {bd && (
        <div className="bg-background/95 absolute top-3 left-3 flex flex-col gap-1.5 rounded-xl border p-2.5 text-xs shadow-sm backdrop-blur">
          <button type="button" className="flex items-center gap-2 text-left" onClick={() => setShowDims((v) => !v)} title="Show / hide the inside and outside boxes">
            <i className="size-2.5 rounded-sm" style={{ background: DIM_COLOR.inside, opacity: showDims ? 1 : 0.3 }} />
            <span className="font-medium" style={{ color: DIM_COLOR.inside }}>
              Inside {bd.inside.L} × {bd.inside.W} × {bd.inside.D} mm
            </span>
          </button>
          <button type="button" className="flex items-center gap-2 text-left" onClick={() => setShowDims((v) => !v)} title="Show / hide the inside and outside boxes">
            <i className="size-2.5 rounded-sm" style={{ background: DIM_COLOR.outside, opacity: showDims ? 1 : 0.3 }} />
            <span className="font-medium" style={{ color: DIM_COLOR.outside }}>
              Outside {bd.outside.L} × {bd.outside.W} × {bd.outside.D} mm
            </span>
          </button>
          <div className="text-muted-foreground flex items-center gap-1.5">
            <span>Caliper {bd.caliper} mm, drawn</span>
            {[1, 3, 6].map((k) => (
              <Button key={k} size="sm" variant={exag === k ? 'secondary' : 'ghost'} className="h-5 px-1.5 text-[11px]" onClick={() => setExag(k)}>
                ×{k}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="bg-background/95 absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border p-1.5 px-3 shadow-sm backdrop-blur">
        <Button size="icon" variant="ghost" className="size-7" onClick={() => setPlaying((p) => !p)}>
          {playing ? <Pause /> : <Play />}
        </Button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={t}
          onChange={(ev) => {
            setPlaying(false);
            const v = Number(ev.target.value);
            setT(v);
            applyRef.current(v);
          }}
          className="w-48"
        />
        {fluteAxis !== 'none' && (
          <Button
            size="sm"
            variant={showFlutes ? 'secondary' : 'ghost'}
            className="h-7 text-xs"
            onClick={() => setShowFlutes((v) => !v)}
            title={`Show the flute ribs. Flutes run ${fluteAxis === 'h' ? 'up–down' : 'left–right'} on the flat blank`}
          >
            <Waves /> Flutes
          </Button>
        )}
        {artwork && (
          <Button size="sm" variant={showRules ? 'secondary' : 'ghost'} className="h-7 text-xs" onClick={() => setShowRules((v) => !v)} title="Show die lines over the artwork">
            Lines
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          onClick={() => {
            setT(0);
            applyRef.current(0);
            setPlaying(true);
          }}
        >
          <RotateCcw />
        </Button>
      </div>
    </div>
  );
}

/** kraft-board base colour + a fine random fibre-grain speckle, so the box reads as
 * real cardboard rather than blank paper under the die-rule markup lines. */
function paintKraftBoard(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#dcbe93');
  grad.addColorStop(0.5, '#e2c69e');
  grad.addColorStop(1, '#d8bd90');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const speckles = Math.min(60000, Math.round(w * h * 0.012));
  for (let i = 0; i < speckles; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const dark = Math.random() < 0.5;
    ctx.fillStyle = dark ? 'rgba(80,55,25,0.06)' : 'rgba(255,240,210,0.08)';
    const len = 1 + Math.random() * 3;
    ctx.fillRect(x, y, len, 1);
  }
}

/** soft studio-style radial backdrop for the 3D viewport, instead of a flat colour */
function radialBackground(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(256, 220, 40, 256, 256, 380);
  // follows the app theme at mount (DESIGN.md dark mode); a live toggle applies on next open
  const dark = document.documentElement.classList.contains('dark');
  g.addColorStop(0, dark ? '#34363d' : '#f6f5f3');
  g.addColorStop(1, dark ? '#16171b' : '#dedcd8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/**
 * Rim of the cut board. Corrugated gets the real flute profile (liners + wave, one layer per wall) tiled at the
 * flute's true wavelength; paperboard a plain kraft edge. `tileMm` is the texture's repeat length along the rim.
 */
function edgeMaterial(d: Dieline): { mat: THREE.MeshStandardMaterial; matAlong: THREE.MeshStandardMaterial; tileMm: number } {
  const pitches = d.board.material === 'corrugated' && d.board.flute ? FLUTE_PITCH[d.board.flute] : [];
  if (!pitches.length) {
    const plain = new THREE.MeshStandardMaterial({ color: 0xb08a58, roughness: 0.95 });
    return { mat: plain, matAlong: plain, tileMm: 1 };
  }

  const t = d.board.caliper;
  const ints = pitches.map((p) => Math.round(p * 10));
  const tileMm = ints.reduce((a, b) => (a * b) / gcd(a, b)) / 10; // both layers repeat exactly
  const PX_MM = 16;
  const W = Math.round(tileMm * PX_MM);
  const H = 96;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const liners = pitches.length + 1;
  const lt = Math.min(Math.min(0.45, Math.max(0.2, 0.1 * t)), t / (liners * 3));
  const hb = (t - liners * lt) / pitches.length;
  const pxY = H / t;
  g.fillStyle = '#4a3118'; // the hollow between wave and liner
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#d9b98a';
  for (let i = 0; i < liners; i++) g.fillRect(0, i * (lt + hb) * pxY, W, lt * pxY);
  g.strokeStyle = '#a97a3c';
  g.lineWidth = Math.max(2, lt * 0.9 * pxY);
  pitches.forEach((p, k) => {
    const top = lt + k * (lt + hb);
    g.beginPath();
    for (let x = 0; x <= W; x++) {
      const y = (top + hb / 2 - (hb / 2) * Math.cos(((x / PX_MM) / p) * 2 * Math.PI)) * pxY;
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  // the same board cut along the flutes: liners, and between them the hollow with the medium as a thin line
  const L = document.createElement('canvas');
  L.width = 4;
  L.height = H;
  const lg = L.getContext('2d')!;
  lg.fillStyle = '#8a6538';
  lg.fillRect(0, 0, 4, H);
  lg.fillStyle = '#d9b98a';
  for (let i = 0; i < liners; i++) lg.fillRect(0, i * (lt + hb) * pxY, 4, lt * pxY);
  lg.fillStyle = '#a97a3c';
  for (let k = 0; k < pitches.length; k++) lg.fillRect(0, (lt + k * (lt + hb) + hb / 2) * pxY - 1.5, 4, 3);
  const texAlong = new THREE.CanvasTexture(L);
  texAlong.colorSpace = THREE.SRGBColorSpace;
  return {
    mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }),
    matAlong: new THREE.MeshStandardMaterial({ map: texAlong, roughness: 0.95 }),
    tileMm,
  };
}
