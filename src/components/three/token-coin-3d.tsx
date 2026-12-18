"use client";

import {
  Component,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CoinFinish, CoinPreview } from "@/types/ui-contracts";
import { coinMonogram, createCoinTextures } from "./coin-texture";

/**
 * Pièce de médaille 3D « Obsidian & Champagne Gold ».
 * Tout le rendu WebGL vit dans <Canvas> ; le composant externe reste SSR-safe
 * (détection WebGL et montage uniquement dans useEffect).
 */

const COIN_RADIUS = 1;
const COIN_THICKNESS = 0.16;
/** Contrainte de performance : jamais plus de 96 segments radiaux. */
const RADIAL_SEGMENTS = 96;

type FinishSpec = {
  color: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envIntensity: number;
};

const FINISHES: Record<CoinFinish, FinishSpec> = {
  champagne: {
    color: "#D4AF37",
    roughness: 0.24,
    metalness: 1,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    envIntensity: 1.15,
  },
  platinum: {
    color: "#E5E4E2",
    roughness: 0.19,
    metalness: 1,
    clearcoat: 0.55,
    clearcoatRoughness: 0.14,
    envIntensity: 1.05,
  },
  silver: {
    color: "#C0C0C0",
    roughness: 0.17,
    metalness: 1,
    clearcoat: 0.5,
    clearcoatRoughness: 0.12,
    envIntensity: 1,
  },
  obsidian: {
    color: "#1A1A1C",
    roughness: 0.32,
    metalness: 0.96,
    clearcoat: 0.85,
    clearcoatRoughness: 0.2,
    envIntensity: 1.25,
  },
};

/**
 * Environnement studio procédural (aucun HDR externe) : dégradé équirectangulaire
 * avec bande dorée à l'horizon et deux sources douces.
 */
function createStudioEnvironment(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");

  if (context) {
    const background = context.createLinearGradient(0, 0, 0, 256);
    background.addColorStop(0, "#101015");
    background.addColorStop(0.42, "#37332c");
    background.addColorStop(0.52, "#c8a568");
    background.addColorStop(0.62, "#2a2622");
    background.addColorStop(1, "#040405");
    context.fillStyle = background;
    context.fillRect(0, 0, 512, 256);

    const key = context.createRadialGradient(150, 84, 6, 150, 84, 118);
    key.addColorStop(0, "rgba(255, 247, 224, 0.95)");
    key.addColorStop(0.5, "rgba(255, 241, 206, 0.35)");
    key.addColorStop(1, "rgba(255, 241, 206, 0)");
    context.fillStyle = key;
    context.fillRect(0, 0, 512, 256);

    const rim = context.createRadialGradient(396, 70, 4, 396, 70, 84);
    rim.addColorStop(0, "rgba(212, 175, 55, 0.9)");
    rim.addColorStop(1, "rgba(212, 175, 55, 0)");
    context.fillStyle = rim;
    context.fillRect(0, 0, 512, 256);

    const cool = context.createRadialGradient(60, 210, 4, 60, 210, 70);
    cool.addColorStop(0, "rgba(120, 130, 160, 0.5)");
    cool.addColorStop(1, "rgba(120, 130, 160, 0)");
    context.fillStyle = cool;
    context.fillRect(0, 0, 512, 256);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function StudioEnvironment(): null {
  const scene = useThree((state) => state.scene);

  useEffect(() => {
    const environment = createStudioEnvironment();
    scene.environment = environment;
    return () => {
      scene.environment = null;
      environment.dispose();
    };
  }, [scene]);

  return null;
}

function StudioLights(): React.JSX.Element {
  return (
    <>
      {/* Lumière ambiante volontairement faible. */}
      <ambientLight intensity={0.35} color="#fff4e0" />
      {/* Key light : source principale chaude. */}
      <directionalLight position={[3.2, 4, 5]} intensity={2.4} color="#fff1d6" />
      {/* Rim light dorée derrière la pièce. */}
      <directionalLight position={[-4, 2.5, -2.5]} intensity={2.8} color="#d4af37" />
      {/* Fill froid discret sous la pièce. */}
      <pointLight position={[0, -3, 3]} intensity={6} distance={12} decay={2} color="#8f8fa4" />
    </>
  );
}

type CoinMeshProps = {
  preview: CoinPreview;
  interactive: boolean;
};

type CoinResources = {
  geometry: THREE.CylinderGeometry;
  textures: ReturnType<typeof createCoinTextures>;
  materials: THREE.Material[];
};

function buildResources(preview: CoinPreview): CoinResources {
  const finish = FINISHES[preview.finish ?? "champagne"];

  const geometry = new THREE.CylinderGeometry(
    COIN_RADIUS,
    COIN_RADIUS,
    COIN_THICKNESS,
    RADIAL_SEGMENTS,
    1,
    false,
  );

  const textures = createCoinTextures({
    name: preview.name,
    symbol: preview.symbol,
    imageUrl: preview.imageUrl,
  });

  const shared = {
    metalness: finish.metalness,
    roughness: finish.roughness,
    clearcoat: finish.clearcoat,
    clearcoatRoughness: finish.clearcoatRoughness,
    envMapIntensity: finish.envIntensity,
  } satisfies THREE.MeshPhysicalMaterialParameters;

  // Tranche polie : la finition s'y lit pleinement.
  const edge = new THREE.MeshPhysicalMaterial({
    ...shared,
    color: new THREE.Color(finish.color),
    roughness: Math.max(finish.roughness - 0.06, 0.08),
  });

  // Faces gravées : la texture porte le dessin, la finition pilote le poli.
  const face = new THREE.MeshPhysicalMaterial({
    ...shared,
    color: new THREE.Color("#ffffff"),
    roughness: Math.min(finish.roughness + 0.05, 0.6),
    map: textures.map,
    bumpMap: textures.bumpMap,
    bumpScale: 0.5,
  });

  return { geometry, textures, materials: [edge, face, face] };
}

function disposeResources(resources: CoinResources): void {
  resources.geometry.dispose();
  resources.textures.dispose();
  new Set(resources.materials).forEach((material) => material.dispose());
}

function CoinMesh({ preview, interactive }: CoinMeshProps): React.JSX.Element | null {
  const groupRef = useRef<THREE.Group | null>(null);
  const pointer = useThree((state) => state.pointer);
  const [resources, setResources] = useState<CoinResources | null>(null);
  const { name, symbol, imageUrl, finish } = preview;

  // Création dans un effet : aucun accès DOM au rendu, et le nettoyage couvre
  // aussi le double montage du mode strict (aucune fuite GPU).
  useEffect(() => {
    const next = buildResources({ name, symbol, imageUrl, finish });
    setResources(next);
    return () => {
      disposeResources(next);
    };
  }, [name, symbol, imageUrl, finish]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) {
      return;
    }

    const elapsed = state.clock.elapsedTime;
    const step = Math.min(delta, 0.05);
    const damping = 1 - Math.exp(-4.5 * step);

    // Influence du pointeur bornée : jamais plus de ~0.15 rad.
    const pointerX = interactive ? THREE.MathUtils.clamp(pointer.x, -1, 1) : 0;
    const pointerY = interactive ? THREE.MathUtils.clamp(pointer.y, -1, 1) : 0;

    const targetY = THREE.MathUtils.clamp(
      Math.sin(elapsed * 0.32) * 0.08 + pointerX * 0.15,
      -0.15,
      0.15,
    );
    const targetX = THREE.MathUtils.clamp(
      Math.cos(elapsed * 0.26) * 0.035 + pointerY * 0.09,
      -0.12,
      0.12,
    );

    group.rotation.y += (targetY - group.rotation.y) * damping;
    group.rotation.x += (targetX - group.rotation.x) * damping;
  });

  if (!resources) {
    return null;
  }

  return (
    <group ref={groupRef}>
      {/* La face inférieure du cylindre est tournée vers la caméra : les UV
          de cette face donnent un motif droit avec la rotation de texture -90°. */}
      <mesh
        geometry={resources.geometry}
        material={resources.materials}
        rotation-x={-Math.PI / 2}
        castShadow={false}
        receiveShadow={false}
      />
    </group>
  );
}

function CoinScene({ preview, interactive }: CoinMeshProps): React.JSX.Element {
  return (
    <>
      <StudioEnvironment />
      <StudioLights />
      <Suspense fallback={null}>
        <CoinMesh preview={preview} interactive={interactive} />
      </Suspense>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Repli CSS métallique (sans WebGL ou en cas d'erreur de rendu)        */
/* ------------------------------------------------------------------ */

type FallbackPalette = {
  edge: string;
  metal: readonly [string, string, string];
  ink: string;
  glow: string;
};

const FALLBACK_PALETTES: Record<CoinFinish, FallbackPalette> = {
  champagne: {
    edge: "rgba(212, 175, 55, 0.65)",
    metal: ["#f7e7b5", "#b8923d", "#4a3710"],
    ink: "#f6e7bb",
    glow: "rgba(212, 175, 55, 0.35)",
  },
  platinum: {
    edge: "rgba(229, 228, 226, 0.55)",
    metal: ["#ffffff", "#b9b8b4", "#3b3b3e"],
    ink: "#f2f1ee",
    glow: "rgba(229, 228, 226, 0.3)",
  },
  silver: {
    edge: "rgba(192, 192, 192, 0.5)",
    metal: ["#f4f6f8", "#a7abb0", "#2f3236"],
    ink: "#eceff2",
    glow: "rgba(192, 192, 192, 0.3)",
  },
  obsidian: {
    edge: "rgba(212, 175, 55, 0.5)",
    metal: ["#4a4a52", "#1d1d21", "#060607"],
    ink: "#e8d19a",
    glow: "rgba(212, 175, 55, 0.25)",
  },
};

const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

function FallbackLogo({ preview, ink }: { preview: CoinPreview; ink: string }): React.JSX.Element {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(preview.imageUrl) && !imageFailed;

  return (
    <div
      style={{
        width: "38%",
        aspectRatio: "1",
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
        background:
          "radial-gradient(circle at 35% 30%, rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.6))",
        boxShadow:
          "inset 0 0 0 1px rgba(212, 175, 55, 0.45), inset 0 2px 6px rgba(0, 0, 0, 0.6)",
      }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview.imageUrl ?? ""}
          alt=""
          onError={() => setImageFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <span
          style={{
            fontFamily: '"Segoe UI", Arial, sans-serif',
            fontWeight: 700,
            fontSize: "clamp(18px, 5vw, 38px)",
            letterSpacing: "0.04em",
            color: ink,
            textShadow:
              "0 1px 0 rgba(0, 0, 0, 0.65), 0 -1px 0 rgba(255, 255, 255, 0.25)",
          }}
        >
          {coinMonogram(preview.symbol)}
        </span>
      )}
    </div>
  );
}

function CoinFallback({ preview }: { preview: CoinPreview }): React.JSX.Element {
  const palette = FALLBACK_PALETTES[preview.finish ?? "champagne"];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background:
          "radial-gradient(circle at 50% 45%, rgba(212, 175, 55, 0.08), transparent 62%)",
      }}
    >
      <div
        style={{
          position: "relative",
          height: "min(84%, 280px)",
          aspectRatio: "1 / 1",
          borderRadius: "50%",
          border: `1px solid ${palette.edge}`,
          background: `radial-gradient(circle at 32% 26%, ${palette.metal[0]} 0%, ${palette.metal[1]} 42%, ${palette.metal[2]} 82%, #050506 100%)`,
          boxShadow: `0 18px 40px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(0, 0, 0, 0.4), inset 0 2px 6px rgba(255, 255, 255, 0.35), inset 0 -10px 24px rgba(0, 0, 0, 0.55), 0 0 32px ${palette.glow}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "4%",
          overflow: "hidden",
        }}
      >
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: "6%",
            borderRadius: "50%",
            border: "1px dashed rgba(0, 0, 0, 0.35)",
            boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.12)",
          }}
        />
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: "13%",
            borderRadius: "50%",
            border: `1px solid ${palette.edge}`,
          }}
        />
        <div
          style={{
            position: "relative",
            maxWidth: "72%",
            padding: "0 4%",
            fontFamily: '"Segoe UI", Arial, sans-serif',
            fontSize: "clamp(9px, 1.6vw, 11px)",
            letterSpacing: "0.22em",
            textTransform: "uppercase",
            textAlign: "center",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            color: palette.ink,
            opacity: 0.9,
          }}
        >
          {preview.name}
        </div>
        <FallbackLogo preview={preview} ink={palette.ink} />
        <div
          style={{
            position: "relative",
            fontFamily: MONO_FONT,
            fontSize: "clamp(11px, 2vw, 14px)",
            letterSpacing: "0.18em",
            color: palette.ink,
            textShadow: "0 1px 0 rgba(0, 0, 0, 0.7)",
          }}
        >
          {preview.symbol.toUpperCase()}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Garde-fou d'erreur local                                            */
/* ------------------------------------------------------------------ */

type CoinErrorBoundaryProps = {
  fallback: ReactNode;
  children: ReactNode;
};

type CoinErrorBoundaryState = {
  hasError: boolean;
};

class CoinErrorBoundary extends Component<CoinErrorBoundaryProps, CoinErrorBoundaryState> {
  state: CoinErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): CoinErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.warn("Rendu 3D indisponible, repli métallique affiché.", error);
  }

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Composant public                                                   */
/* ------------------------------------------------------------------ */

export type TokenCoin3DProps = {
  preview: CoinPreview;
  className?: string;
  /** Hauteur du conteneur (nombre de pixels ou valeur CSS). */
  height?: number | string;
  /** Active la légère influence du pointeur (désactivée pour la vitrine). */
  interactive?: boolean;
};

const DEFAULT_HEIGHT = 340;

export function TokenCoin3D({
  preview,
  className,
  height = DEFAULT_HEIGHT,
  interactive = true,
}: TokenCoin3DProps): React.JSX.Element {
  // "attente" : rendu initial (SSR inclus), puis détection côté client.
  const [webgl, setWebgl] = useState<"attente" | "disponible" | "indisponible">("attente");

  useEffect(() => {
    let supported = false;
    try {
      const probe = document.createElement("canvas");
      const context = probe.getContext("webgl2") ?? probe.getContext("webgl");
      supported = Boolean(context);
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      supported = false;
    }
    setWebgl(supported ? "disponible" : "indisponible");
  }, []);

  const fallback = <CoinFallback preview={preview} />;

  return (
    <div
      className={className}
      role="img"
      aria-label={`Pièce ${preview.name} (${preview.symbol})`}
      style={{
        position: "relative",
        width: "100%",
        height,
        overflow: "hidden",
        touchAction: interactive ? "none" : "auto",
      }}
    >
      {webgl === "disponible" ? (
        <CoinErrorBoundary fallback={fallback}>
          <Canvas
            dpr={[1, 1.5]}
            camera={{ position: [0, 0, 4.2], fov: 30, near: 0.1, far: 20 }}
            gl={{
              antialias: true,
              alpha: true,
              powerPreference: "high-performance",
            }}
            style={{ width: "100%", height: "100%" }}
            onCreated={({ gl }) => {
              gl.setClearColor(0x000000, 0);
            }}
          >
            <CoinScene preview={preview} interactive={interactive} />
          </Canvas>
        </CoinErrorBoundary>
      ) : (
        fallback
      )}
    </div>
  );
}
