"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useStore } from "@/lib/store";
import { webglSupported } from "@/lib/fx";
import ErrorBoundary from "./ErrorBoundary";
import Bottle2D from "./Bottle2D";

const BottleStage = dynamic(() => import("./three/BottleStage"), { ssr: false });

/**
 * Spin-the-bottle stage. The server picks the target; the client animates.
 * Renders the 3D table when WebGL is available and effects are not turned off,
 * otherwise falls back to the original lightweight 2D version.
 */
export default function Bottle(props) {
  const quality = useStore((s) => s.quality);
  const [gl, setGl] = useState(null);
  useEffect(() => setGl(webglSupported()), []);

  if (gl === null) return <div className="mx-auto h-[330px] w-full max-w-xl sm:h-[430px]" aria-hidden />;
  if (!gl || quality === "off") return <Bottle2D {...props} />;
  return (
    <ErrorBoundary fallback={<Bottle2D {...props} />}>
      <BottleStage {...props} />
    </ErrorBoundary>
  );
}
