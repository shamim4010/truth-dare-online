"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Float, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { useStore } from "@/lib/store";
import { playFx } from "@/lib/fx";
import BottleModel from "./BottleModel";
import { Rig, StudioEnv, TableTop } from "./Table";

function cardTexture(word, accent) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 720;
  const draw = () => {
    const family = getComputedStyle(document.body).fontFamily || "sans-serif";
    const x = c.getContext("2d");
    x.fillStyle = "#F4EADB"; x.fillRect(0, 0, 512, 720);
    x.strokeStyle = accent; x.lineWidth = 14; x.strokeRect(28, 28, 456, 664);
    x.fillStyle = accent; x.textAlign = "center";
    x.font = `800 112px ${family}`; x.fillText(word, 256, 400);
    x.font = `700 44px ${family}`; x.fillStyle = "#170C1F";
    x.fillText(word === "TRUTH" ? "answer honestly" : "do it, no excuses", 256, 470);
    x.fillStyle = accent; x.beginPath(); x.arc(256, 190, 54, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#F4EADB"; x.font = `800 70px ${family}`; x.fillText(word === "TRUTH" ? "?" : "!", 256, 214);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (document.fonts?.ready) document.fonts.ready.then(() => { draw(); tex.needsUpdate = true; });
  return tex;
}

function Card({ word, accent, position, rotation }) {
  const tex = useMemo(() => cardTexture(word, accent), [word, accent]);
  return (
    <Float speed={1.4} rotationIntensity={0.25} floatIntensity={0.7}>
      <group position={position} rotation={rotation}>
        <RoundedBox args={[1.5, 2.1, 0.04]} radius={0.07} smoothness={4}>
          <meshStandardMaterial color="#F4EADB" roughness={0.7} />
        </RoundedBox>
        <mesh position={[0, 0, 0.025]}>
          <planeGeometry args={[1.46, 2.06]} />
          <meshStandardMaterial map={tex} roughness={0.75} />
        </mesh>
      </group>
    </Float>
  );
}

/** Bottle that idles in a slow spin; drag to throw it, click to spin it hard. */
function DraggableBottle({ quality, onSpin }) {
  const group = useRef();
  const vel = useRef(0.35);
  const dragging = useRef(false);
  const lastX = useRef(0);
  const { gl } = useThree();

  useEffect(() => {
    const el = gl.domElement;
    const down = (e) => { dragging.current = true; lastX.current = e.clientX; el.setPointerCapture?.(e.pointerId); };
    const move = (e) => {
      if (!dragging.current) return;
      vel.current = THREE.MathUtils.clamp((e.clientX - lastX.current) * 0.06, -14, 14);
      group.current.rotation.y += (e.clientX - lastX.current) * 0.012;
      lastX.current = e.clientX;
    };
    const up = () => { if (dragging.current && Math.abs(vel.current) > 3) onSpin(); dragging.current = false; };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [gl, onSpin]);

  useFrame((_, dt) => {
    if (!group.current) return;
    if (!dragging.current) {
      const idle = 0.35;
      vel.current += (idle - vel.current) * Math.min(dt * 0.9, 1);
      group.current.rotation.y += vel.current * dt;
    }
  });

  return (
    <group ref={group} position={[0, 0.5, 0]}>
      <BottleModel quality={quality} />
    </group>
  );
}

function Camera() {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / size.height;
    const d = Math.max(9.2, 9.6 / aspect);
    camera.position.set(0, d * 0.62, d * 0.78);
    camera.lookAt(0, 0.3, 0);
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

export default function HeroScene() {
  const quality = useStore((s) => s.quality);
  const sound = useStore((s) => s.sound);
  const haptics = useStore((s) => s.haptics);
  return (
    <div className="hero-canvas touch-pan-y cursor-grab active:cursor-grabbing" aria-hidden>
      <Canvas dpr={[1, quality === "high" ? 2 : 1.25]} camera={{ fov: 38, near: 0.1, far: 60 }} gl={{ alpha: true, antialias: quality === "high" }}>
        <Camera />
        <Rig />
        <Suspense fallback={null}>
          <Environment resolution={128} frames={1}><StudioEnv /></Environment>
        </Suspense>
        <TableTop radius={4.2} />
        <DraggableBottle quality={quality} onSpin={() => playFx("tick", { sound, haptics })} />
        <Card word="TRUTH" accent="#2C9ED8" position={[-2.7, 1.25, -1.0]} rotation={[0, 0.45, 0.16]} />
        <Card word="DARE" accent="#E8401F" position={[2.7, 1.35, -1.2]} rotation={[0, -0.45, -0.14]} />
      </Canvas>
    </div>
  );
}
