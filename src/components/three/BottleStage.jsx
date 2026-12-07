"use client";

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Html } from "@react-three/drei";
import Avatar, { displayNameOf } from "../Avatar";
import { useStore } from "@/lib/store";
import { playFx } from "@/lib/fx";
import BottleModel from "./BottleModel";
import { Rig, StudioEnv, TableTop } from "./Table";

const SEAT_RADIUS = 3.35;
const TAU = Math.PI * 2;

function ResponsiveCamera() {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const aspect = size.width / size.height;
    const dist = Math.max(12.2, 12.6 / aspect);
    const dir = [0, 0.84, 0.54];
    camera.position.set(dir[0] * dist, dir[1] * dist, dir[2] * dist);
    camera.lookAt(0, 0, 0.9);
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

function seatPos(i, n) {
  const a = (i / n) * TAU;
  return [Math.sin(a) * SEAT_RADIUS, 0.05, -Math.cos(a) * SEAT_RADIUS];
}

function SpinningBottle({ players, spinEvent, currentIdx, quality, isSpinning, onSettled, onTick, onStart }) {
  const group = useRef();
  const anim = useRef(null);
  const rot = useRef(-(Math.max(currentIdx, 0) / Math.max(players.length, 1)) * TAU);
  // IMPORTANT: start as null, NOT as the incoming spinEvent. The stage mounts
  // lazily (dynamic import + WebGL probe) and usually mounts AFTER the
  // server's spin event already reached the page — seeding the ref with that
  // event marks it "already seen" and the bottle never spins.
  const lastSpin = useRef(null);
  const lastSeat = useRef(null);
  const n = Math.max(players.length, 1);

  useEffect(() => {
    if (!spinEvent) return;
    // Key spins by the server's monotonic spinId so every spin — including
    // one that arrived before this component mounted — animates exactly once.
    const key = spinEvent.spinId != null ? spinEvent.spinId : spinEvent;
    if (key === lastSpin.current) return;
    lastSpin.current = key;
    const idx = players.findIndex((p) => p.userId === spinEvent.targetId);
    if (idx < 0) return;
    const target = -(idx / n) * TAU;
    const from = rot.current;
    const k = Math.ceil((target - (from - 4 * Math.PI)) / TAU);
    const to = target - TAU * k;
    anim.current = { from, to, start: performance.now(), dur: 3300 };
    onStart();
  }, [spinEvent, players, n, onStart]);

  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    const a = anim.current;
    if (a) {
      const p = Math.min((performance.now() - a.start) / a.dur, 1);
      const eased = 1 - Math.pow(1 - p, 4);
      rot.current = a.from + (a.to - a.from) * eased;
      const seat = Math.floor(((-rot.current % TAU) + TAU) % TAU / (TAU / n) + 0.5) % n;
      if (seat !== lastSeat.current) { lastSeat.current = seat; if (p < 0.97) onTick(); }
      if (p >= 1) { anim.current = null; onSettled(); }
    }
    g.rotation.y = rot.current;
    // gentle idle bob so the bottle never looks frozen between turns
    g.position.y = 0.52 + Math.sin(state.clock.elapsedTime * 1.6) * (anim.current ? 0 : 0.015);
  });

  return (
    <group ref={group} position={[0, 0.52, 0]}>
      <BottleModel quality={quality} isSpinning={isSpinning} />
    </group>
  );
}

function Seats({ players, activeId, dealerId }) {
  const n = Math.max(players.length, 1);
  return players.map((p, i) => {
    const isActive = p.userId === activeId;
    // The seat the bottle's BACK selected: this player deals the card.
    const isDealer = Boolean(dealerId) && p.userId === dealerId;
    const pos = seatPos(i, n);
    return (
      <group key={p.userId} position={pos}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
          <ringGeometry args={[0.62, 0.72, 48]} />
          <meshBasicMaterial color={isActive ? "#FF5535" : isDealer ? "#22d3ee" : "#F4B53F"} transparent opacity={isActive ? 0.95 : isDealer ? 0.9 : 0.22} />
        </mesh>
        <Html center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className={`flex flex-col items-center gap-1 transition-transform duration-300 ${isActive ? "scale-110" : "opacity-85"}`}>
            <div className={`relative rounded-full ${isActive ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : isDealer ? "ring-2 ring-cyan-300" : ""}`}>
              <Avatar user={p} size={40} />
              {isDealer && (
                <span
                  title="Dealer — asks the question"
                  className="absolute -right-1.5 -top-1.5 z-10 grid h-5 w-5 place-items-center rounded-full bg-cyan-300 text-[11px] font-black leading-none text-[#06333d] shadow-[0_0_10px_rgba(34,211,238,0.85)]"
                >
                  ?
                </span>
              )}
            </div>
            <span className={`max-w-[76px] truncate rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${isActive ? "bg-accent text-white" : "bg-black/55 text-zinc-100"}`}>
              {displayNameOf(p)}
            </span>
          </div>
        </Html>
      </group>
    );
  });
}

export default function BottleStage({ players, spinEvent, currentPlayerId, dealerId }) {
  const quality = useStore((s) => s.quality);
  const sound = useStore((s) => s.sound);
  const haptics = useStore((s) => s.haptics);
  const [settled, setSettled] = useState(true);

  const currentIdx = useMemo(() => players.findIndex((p) => p.userId === currentPlayerId), [players, currentPlayerId]);
  const activeId = settled ? currentPlayerId : null;

  const handlers = useMemo(() => ({
    onStart: () => setSettled(false),
    onTick: () => playFx("tick", { sound, haptics: false }),
    onSettled: () => { setSettled(true); playFx("land", { sound, haptics }); },
  }), [sound, haptics]);

  return (
    <div className="relative mx-auto h-[330px] w-full max-w-xl sm:h-[430px]" role="img" aria-label="Table with a spinning bottle">
      <Canvas dpr={[1, quality === "high" ? 2 : 1.25]} camera={{ fov: 40, near: 0.1, far: 60 }} gl={{ antialias: quality === "high", alpha: true, powerPreference: "high-performance" }}>
        <ResponsiveCamera />
        <Rig />
        <Suspense fallback={null}>
          <Environment resolution={128} frames={1}><StudioEnv /></Environment>
        </Suspense>
        <TableTop />
        <Seats players={players} activeId={activeId} dealerId={dealerId} />
        <SpinningBottle players={players} spinEvent={spinEvent} currentIdx={currentIdx} quality={quality} isSpinning={!settled} {...handlers} />
      </Canvas>
    </div>
  );
}
