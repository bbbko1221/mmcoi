import * as THREE from "three";
import type { CoinPreview } from "@/types/ui-contracts";

/**
 * Génération procédurale des textures de la pièce (carte couleur + relief).
 * Aucune ressource externe n'est requise : tout est dessiné dans un canevas 2D,
 * puis converti en THREE.CanvasTexture.
 */

/** Taille de travail des textures (carré). */
export const COIN_TEXTURE_SIZE = 1024;

export type CoinTextureSet = {
  /** Carte couleur appliquée aux faces de la médaille. */
  map: THREE.CanvasTexture;
  /** Carte de relief utilisée pour les gravures. */
  bumpMap: THREE.CanvasTexture;
  /** Libère les deux textures et ignore un chargement d'image encore en cours. */
  dispose: () => void;
};

/** Monogramme de repli : les deux premières lettres du ticker. */
export function coinMonogram(symbol: string): string {
  const cleaned = symbol.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return (cleaned || "TS").slice(0, 2);
}

type DrawMode = "color" | "bump";

type Palette = {
  background: readonly [string, string, string];
  rim: string;
  rimSoft: string;
  tick: string;
  ring: string;
  ink: string;
  inkShadow: string;
  plate: string;
  plateRing: string;
};

const COLOR_PALETTE: Palette = {
  background: ["#3a3630", "#17171b", "#070709"],
  rim: "#ecd28d",
  rimSoft: "rgba(236, 210, 141, 0.55)",
  tick: "rgba(244, 226, 172, 0.9)",
  ring: "rgba(212, 175, 55, 0.5)",
  ink: "#f4e2ae",
  inkShadow: "rgba(0, 0, 0, 0.72)",
  plate: "#0c0c0f",
  plateRing: "rgba(236, 210, 141, 0.75)",
};

const BUMP_PALETTE: Palette = {
  background: ["#828282", "#7f7f7f", "#7c7c7c"],
  rim: "#5c5c5c",
  rimSoft: "#666666",
  tick: "#4c4c4c",
  ring: "#5a5a5a",
  ink: "#262626",
  inkShadow: "#c4c4c4",
  plate: "#9c9c9c",
  plateRing: "#6a6a6a",
};

function strokeCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  lineWidth: number,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawTicks(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  size: number,
  palette: Palette,
): void {
  const count = 120;
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2;
    const major = index % 5 === 0;
    const inner = radius - (major ? size * 0.024 : size * 0.013);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.strokeStyle = major ? palette.tick : palette.ring;
    ctx.lineWidth = major ? size * 0.0036 : size * 0.0018;
    ctx.stroke();
  }
}

type ArcTextOptions = {
  text: string;
  cx: number;
  cy: number;
  radius: number;
  centerAngle: number;
  /** 1 : arc supérieur (lecture vers la droite), -1 : arc inférieur. */
  sweep: 1 | -1;
  font: string;
  color: string;
  shadowColor?: string;
  letterSpacing?: number;
  /** Largeur maximale du texte déroulé, en pixels ; tronque avec une ellipse. */
  maxWidth?: number;
};

function drawArcText(ctx: CanvasRenderingContext2D, options: ArcTextOptions): void {
  const {
    text,
    cx,
    cy,
    radius,
    centerAngle,
    sweep,
    font,
    color,
    shadowColor,
    letterSpacing = 0,
    maxWidth,
  } = options;

  ctx.save();
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const measure = (chars: string[]): number =>
    chars.reduce((total, char) => total + ctx.measureText(char).width + letterSpacing, 0);

  const source = Array.from(text);
  let displayed = source;
  if (maxWidth) {
    while (displayed.length > 1 && measure(displayed) > maxWidth) {
      displayed = displayed.slice(0, -1);
    }
    if (displayed.length < source.length && displayed.length > 1) {
      displayed = [...displayed.slice(0, -1), "…"];
    }
  }

  const widths = displayed.map((char) => ctx.measureText(char).width + letterSpacing);
  const totalAngle = widths.reduce((total, width) => total + width, 0) / radius;
  let cursor = centerAngle - (sweep * totalAngle) / 2;

  for (let index = 0; index < displayed.length; index += 1) {
    const angleWidth = widths[index] / radius;
    const middle = cursor + (sweep * angleWidth) / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(middle) * radius, cy + Math.sin(middle) * radius);
    ctx.rotate(middle + (sweep * Math.PI) / 2);
    if (shadowColor) {
      ctx.fillStyle = shadowColor;
      ctx.fillText(displayed[index], 0, 1.5);
    }
    ctx.fillStyle = color;
    ctx.fillText(displayed[index], 0, 0);
    ctx.restore();
    cursor += sweep * angleWidth;
  }

  ctx.restore();
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  ctx.rotate(angle + Math.PI / 4);
  ctx.fillStyle = color;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  plateRadius: number,
  preview: CoinPreview,
  mode: DrawMode,
  image: HTMLImageElement | null,
  palette: Palette,
): void {
  // Plaque centrale légèrement en creux.
  ctx.beginPath();
  ctx.arc(cx, cy, plateRadius, 0, Math.PI * 2);
  ctx.fillStyle = palette.plate;
  ctx.fill();

  strokeCircle(ctx, cx, cy, plateRadius, palette.plateRing, plateRadius * 0.035);
  strokeCircle(ctx, cx, cy, plateRadius * 0.9, palette.ring, plateRadius * 0.012);

  if (image) {
    if (mode === "color") {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, plateRadius * 0.8, 0, Math.PI * 2);
      ctx.clip();
      // Recadrage centré (carré) de l'image fournie.
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const sx = (image.naturalWidth - side) / 2;
      const sy = (image.naturalHeight - side) / 2;
      const diameter = plateRadius * 1.6;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, sx, sy, side, side, cx - diameter / 2, cy - diameter / 2, diameter, diameter);
      ctx.restore();
    } else {
      // Relief : le logo reste une pastille légèrement bombée.
      strokeCircle(ctx, cx, cy, plateRadius * 0.8, "#b8b8b8", plateRadius * 0.03);
    }
    return;
  }

  // Repli monogramme sur fond obsidienne.
  const monogram = coinMonogram(preview.symbol);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(plateRadius * 0.95)}px "Segoe UI", Arial, sans-serif`;
  if (mode === "color") {
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillText(monogram, cx, cy + plateRadius * 0.06);
  }
  ctx.fillStyle = palette.ink;
  ctx.fillText(monogram, cx, cy);
  ctx.restore();
}

function drawCoinFace(
  ctx: CanvasRenderingContext2D,
  size: number,
  preview: CoinPreview,
  mode: DrawMode,
  image: HTMLImageElement | null,
): void {
  const palette = mode === "color" ? COLOR_PALETTE : BUMP_PALETTE;
  const center = size / 2;
  const radius = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Fond métallique radial.
  const background = ctx.createRadialGradient(
    center * 0.72,
    center * 0.66,
    size * 0.02,
    center,
    center,
    radius,
  );
  background.addColorStop(0, palette.background[0]);
  background.addColorStop(0.55, palette.background[1]);
  background.addColorStop(1, palette.background[2]);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);

  // Reflet diagonal (couleur uniquement).
  if (mode === "color") {
    const sheen = ctx.createLinearGradient(0, 0, size, size);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.1)");
    sheen.addColorStop(0.35, "rgba(255, 255, 255, 0.02)");
    sheen.addColorStop(0.6, "rgba(255, 255, 255, 0)");
    sheen.addColorStop(1, "rgba(0, 0, 0, 0.16)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size);
  }

  // Bords et anneaux gravés.
  strokeCircle(ctx, center, center, radius * 0.955, palette.rim, size * 0.013);
  strokeCircle(ctx, center, center, radius * 0.925, palette.rimSoft, size * 0.0028);
  drawTicks(ctx, center, center, radius * 0.9, size, palette);
  strokeCircle(ctx, center, center, radius * 0.855, palette.ring, size * 0.0022);
  strokeCircle(ctx, center, center, radius * 0.735, palette.ring, size * 0.0032);

  drawLogo(ctx, center, center, radius * 0.5, preview, mode, image, palette);

  // Ticker gravé en arc sous le logo.
  drawArcText(ctx, {
    text: preview.symbol.toUpperCase(),
    cx: center,
    cy: center,
    radius: radius * 0.635,
    centerAngle: Math.PI / 2,
    sweep: -1,
    font: `600 ${Math.round(size * 0.052)}px ui-monospace, "Cascadia Mono", Consolas, monospace`,
    color: palette.ink,
    shadowColor: palette.inkShadow,
    letterSpacing: size * 0.006,
    maxWidth: radius * 1.55,
  });

  // Nom du jeton en arc au-dessus du logo.
  const name = preview.name.trim().toUpperCase();
  if (name) {
    drawArcText(ctx, {
      text: name,
      cx: center,
      cy: center,
      radius: radius * 0.635,
      centerAngle: -Math.PI / 2,
      sweep: 1,
      font: `500 ${Math.round(size * 0.034)}px "Segoe UI", Arial, sans-serif`,
      color: palette.rimSoft,
      shadowColor: mode === "color" ? palette.inkShadow : palette.inkShadow,
      letterSpacing: size * 0.004,
      maxWidth: radius * 1.55,
    });
  }

  // Séparateurs latéraux.
  drawDiamond(ctx, center, center, radius * 0.635, 0, size * 0.012, palette.rimSoft);
  drawDiamond(ctx, center, center, radius * 0.635, Math.PI, size * 0.012, palette.rimSoft);

  // Vignettage final (couleur uniquement).
  if (mode === "color") {
    const vignette = ctx.createRadialGradient(center, center, radius * 0.62, center, center, radius);
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.34)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, size, size);
  }
}

export function createCoinTextures(preview: CoinPreview): CoinTextureSet {
  const size = COIN_TEXTURE_SIZE;
  const colorCanvas = document.createElement("canvas");
  const bumpCanvas = document.createElement("canvas");
  colorCanvas.width = colorCanvas.height = size;
  bumpCanvas.width = bumpCanvas.height = size;

  const colorContext = colorCanvas.getContext("2d");
  const bumpContext = bumpCanvas.getContext("2d");

  // Les UV des faces du cylindre sont paramétrés en (z, ±x) : une rotation de
  // -90° (autour du centre) remet le motif droit sur la face tournée vers la caméra.
  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.center.set(0.5, 0.5);
  map.rotation = -Math.PI / 2;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.center.set(0.5, 0.5);
  bumpMap.rotation = -Math.PI / 2;
  bumpMap.anisotropy = 4;

  if (!colorContext || !bumpContext) {
    return {
      map,
      bumpMap,
      dispose: () => {
        map.dispose();
        bumpMap.dispose();
      },
    };
  }

  let disposed = false;
  let image: HTMLImageElement | null = null;
  let pendingImage: HTMLImageElement | null = null;

  const redraw = (): void => {
    drawCoinFace(colorContext, size, preview, "color", image);
    drawCoinFace(bumpContext, size, preview, "bump", image);
    map.needsUpdate = true;
    bumpMap.needsUpdate = true;
  };

  redraw();

  // Chargement non bloquant : le monogramme est affiché immédiatement.
  if (preview.imageUrl) {
    const loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.decoding = "async";
    pendingImage = loader;

    loader.onload = () => {
      pendingImage = null;
      if (disposed) {
        return;
      }
      image = loader;
      redraw();
      // Sécurité : si le canevas est « tainted », l'envoi en GPU échouerait.
      try {
        colorContext.getImageData(0, 0, 1, 1);
      } catch {
        image = null;
        redraw();
      }
    };

    loader.onerror = () => {
      pendingImage = null;
      if (!disposed) {
        image = null;
        redraw();
      }
    };

    loader.src = preview.imageUrl;
  }

  return {
    map,
    bumpMap,
    dispose: () => {
      disposed = true;
      if (pendingImage) {
        pendingImage.onload = null;
        pendingImage.onerror = null;
        pendingImage = null;
      }
      map.dispose();
      bumpMap.dispose();
    },
  };
}
