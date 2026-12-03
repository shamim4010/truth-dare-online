"use client";

import { Lightformer } from "@react-three/drei";

/** Round felt table with an amber rim, plus a studio-style light rig that needs no network. */
export function TableTop({ radius = 4.3 }) {
  return (
    <group>
      <mesh position={[0, -0.12, 0]} receiveShadow>
        <cylinderGeometry args={[radius, radius, 0.2, 96]} />
        <meshStandardMaterial color="#2E1A44" roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius * 0.18, radius * 0.185, 96]} />
        <meshBasicMaterial color="#F4B53F" transparent opacity={0.35} />
      </mesh>
      <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius * 0.72, radius * 0.725, 96]} />
        <meshBasicMaterial color="#7FD0FF" transparent opacity={0.18} />
      </mesh>
      <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[radius, 0.09, 20, 120]} />
        <meshStandardMaterial color="#F4B53F" roughness={0.3} metalness={0.7} />
      </mesh>
    </group>
  );
}

export function Rig() {
  return (
    <>
      <ambientLight intensity={0.45} color="#d9c7ff" />
      <directionalLight position={[4, 9, 5]} intensity={1.3} color="#fff1d6" />
      <pointLight position={[0, 2.2, 0]} intensity={14} color="#F4B53F" distance={9} />
      <pointLight position={[-5, 3, -4]} intensity={9} color="#7FD0FF" distance={14} />
      <pointLight position={[5, 3, -3]} intensity={9} color="#FF5535" distance={14} />
    </>
  );
}

export function StudioEnv() {
  // Lightformers become reflections on the glass. Local, so no HDR download.
  return (
    <group>
      <Lightformer form="rect" intensity={3} color="#fff4e0" position={[0, 6, 2]} scale={[8, 3, 1]} rotation-x={Math.PI / 2} />
      <Lightformer form="rect" intensity={2} color="#7FD0FF" position={[-6, 2, 0]} scale={[1.5, 6, 1]} rotation-y={Math.PI / 2} />
      <Lightformer form="rect" intensity={2} color="#FF5535" position={[6, 2, 0]} scale={[1.5, 6, 1]} rotation-y={-Math.PI / 2} />
    </group>
  );
}
