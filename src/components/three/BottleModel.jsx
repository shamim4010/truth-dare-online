"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Glass bottle lying along the Z axis, neck pointing to -Z at rotation 0.
 * quality "high" uses real light transmission; "low" uses a cheap tinted glass.
 */
export const BOTTLE_LENGTH = 3.1;

function useBottleGeometry() {
  return useMemo(() => {
    const pts = [
      [0, 0], [0.38, 0], [0.47, 0.07], [0.5, 0.25], [0.5, 1.35], [0.46, 1.62],
      [0.33, 1.92], [0.2, 2.2], [0.155, 2.5], [0.155, 2.92], [0.2, 2.97], [0.2, 3.08], [0.14, 3.1], [0, 3.1],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const curve = new THREE.SplineCurve(pts);
    const smooth = curve.getPoints(90).map((p) => new THREE.Vector2(Math.max(p.x, 0), p.y));
    const geo = new THREE.LatheGeometry(smooth, 56);
    geo.translate(0, -BOTTLE_LENGTH / 2, 0);
    return geo;
  }, []);
}

export default function BottleModel({ quality = "high", isSpinning = false }) {
  const geo = useBottleGeometry();
  const high = quality === "high";
  const energyRef = useRef();
  const sparkRef = useRef();
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (energyRef.current) {
      const pulse = 1 + Math.sin(t * (isSpinning ? 11 : 2.2)) * (isSpinning ? 0.12 : 0.025);
      energyRef.current.scale.setScalar(pulse);
      energyRef.current.rotation.y = t * (isSpinning ? 2.8 : 0.28);
    }
    if (sparkRef.current) {
      sparkRef.current.rotation.y = -t * (isSpinning ? 3.8 : 0.35);
      sparkRef.current.visible = isSpinning;
    }
  });
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      <mesh geometry={geo} castShadow>
        {high ? (
          <meshPhysicalMaterial
            color="#ffd27a" transmission={0.92} thickness={1.1} roughness={0.06} ior={1.48}
            attenuationColor="#f4a021" attenuationDistance={1.6} clearcoat={1} clearcoatRoughness={0.05}
            envMapIntensity={1.4}
          />
        ) : (
          <meshPhysicalMaterial color="#b9770f" roughness={0.14} metalness={0.1} clearcoat={1} clearcoatRoughness={0.1} envMapIntensity={1.2} />
        )}
      </mesh>
      {/* paper label */}
      <mesh position={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.508, 0.508, 0.9, 48, 1, true]} />
        <meshStandardMaterial color="#F4EADB" roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.512, 0.512, 0.08, 48, 1, true]} />
        <meshStandardMaterial color="#FF5535" roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      {/* Original bottle cap with a premium violet energy halo. */}
      <mesh position={[0, BOTTLE_LENGTH / 2 - 0.07, 0]}>
        <cylinderGeometry args={[0.215, 0.215, 0.2, 40]} />
        <meshStandardMaterial color="#c084fc" emissive="#7c3aed" emissiveIntensity={0.45} roughness={0.28} metalness={0.48} />
      </mesh>
      <group ref={energyRef} position={[0, BOTTLE_LENGTH / 2 - 0.02, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.29, 0.025, 8, 48]} />
          <meshBasicMaterial color="#d8b4fe" transparent opacity={isSpinning ? 0.95 : 0.48} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.39, 0.012, 6, 48]} />
          <meshBasicMaterial color="#a855f7" transparent opacity={isSpinning ? 0.72 : 0.2} />
        </mesh>
      </group>
      <group ref={sparkRef} position={[0, BOTTLE_LENGTH / 2 + 0.02, 0]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[Math.cos(i * Math.PI * 2 / 3) * 0.38, 0, Math.sin(i * Math.PI * 2 / 3) * 0.38]}>
            <sphereGeometry args={[0.035, 10, 10]} />
            <meshBasicMaterial color={i === 1 ? "#f0abfc" : "#c4b5fd"} />
          </mesh>
        ))}
      </group>
      <pointLight position={[0, BOTTLE_LENGTH / 2 + 0.12, 0]} color="#a855f7" intensity={isSpinning ? 1.8 : 0.45} distance={isSpinning ? 2.3 : 1.2} />
    </group>
  );
}
