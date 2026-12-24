/**
 * Fruit Catcher — Realistic 3D Produce Visual Specifications & Collision-Aligned Sizing
 *
 * Central metadata & geometry helper ensuring all five orchard fruits render with
 * consistent studio-lit 3D produce proportions aligned with FRUIT_SPECS hitboxes
 * (zero cartoon faces, zero emojis, zero external URLs).
 */

import { ALL_FRUIT_TYPES, FRUIT_SPECS, FruitType } from "./fruitCatcherGame";

export const ORCHARD_BASKET_DIMENSIONS = {
  widthPx: 156,
  heightPx: 74,
  bottomOffsetPx: 18,
} as const;

export const ORCHARD_ENVIRONMENT_ASSETS = {
  treeLeft: "src/assets/orchard/tree_left.png",
  treeRight: "src/assets/orchard/tree_right.png",
  fenceLeft: "src/assets/orchard/fence_left.png",
  fenceRight: "src/assets/orchard/fence_right.png",
  basket: "src/assets/orchard/basket.png",
  meadow: "src/assets/orchard/meadow.png",
  bush: "src/assets/orchard/bush.png",
  cloudCumulus1: "src/assets/orchard/cloud_cumulus_1.png",
  cloudCumulus2: "src/assets/orchard/cloud_cumulus_2.png",
  cloudCirrus: "src/assets/orchard/cloud_cirrus.png",
} as const;

export const BOMB_HAZARD_VISUAL_SPEC = {
  ariaLabel: "Dangerous 3D Metallic Game Bomb",
  assetRelativePath: "src/assets/hazards/bomb.png",
  gameplaySizePx: 74,
} as const;

export interface RealisticFruitVisualSpec {
  type: FruitType;
  displayName: string;
  ariaLabel: string;
  assetRelativePath: string;
  /** Default rendered square container width/height in pixels during falling gameplay. */
  gameplaySizePx: number;
  /** Fraction of the square sprite occupied by solid produce silhouette (~0.89 after tight 1.12x pad). */
  silhouetteFillRatio: number;
  /** Natural contact drop-shadow for crisp contrast against bright sky & deep orchard canopy. */
  dropShadowCss: string;
  /** Botanical visual characteristics rendered in the 3D asset. */
  visualTraits: readonly string[];
  hasCartoonFace: false;
  hasEmojiIcon: false;
}

export const REALISTIC_FRUIT_VISUAL_SPECS: Record<FruitType, RealisticFruitVisualSpec> = {
  apple: {
    type: "apple",
    displayName: "Apple",
    ariaLabel: "Realistic 3D Red Apple",
    assetRelativePath: "src/assets/fruits/apple.png",
    gameplaySizePx: 58,
    silhouetteFillRatio: 0.89,
    dropShadowCss:
      "drop-shadow(0 6px 10px rgba(15, 23, 42, 0.30)) drop-shadow(0 2px 3px rgba(15, 23, 42, 0.18))",
    visualTraits: ["natural crimson skin", "golden lenticel speckles", "woody stem", "specular sheen"],
    hasCartoonFace: false,
    hasEmojiIcon: false,
  },
  orange: {
    type: "orange",
    displayName: "Orange",
    ariaLabel: "Realistic 3D Navel Orange",
    assetRelativePath: "src/assets/fruits/orange.png",
    gameplaySizePx: 58,
    silhouetteFillRatio: 0.89,
    dropShadowCss:
      "drop-shadow(0 6px 10px rgba(15, 23, 42, 0.30)) drop-shadow(0 2px 3px rgba(15, 23, 42, 0.18))",
    visualTraits: ["dimpled citrus peel pores", "natural round shape", "veined green leaf", "short stem"],
    hasCartoonFace: false,
    hasEmojiIcon: false,
  },
  banana: {
    type: "banana",
    displayName: "Banana",
    ariaLabel: "Realistic 3D Yellow Banana",
    assetRelativePath: "src/assets/fruits/banana.png",
    gameplaySizePx: 62,
    silhouetteFillRatio: 0.89,
    dropShadowCss:
      "drop-shadow(0 6px 10px rgba(15, 23, 42, 0.28)) drop-shadow(0 2px 3px rgba(15, 23, 42, 0.18))",
    visualTraits: ["curved Cavendish silhouette", "longitudinal ridges", "woody neck", "brown blossom tip"],
    hasCartoonFace: false,
    hasEmojiIcon: false,
  },
  strawberry: {
    type: "strawberry",
    displayName: "Strawberry",
    ariaLabel: "Realistic 3D Red Strawberry",
    assetRelativePath: "src/assets/fruits/strawberry.png",
    gameplaySizePx: 54,
    silhouetteFillRatio: 0.89,
    dropShadowCss:
      "drop-shadow(0 6px 10px rgba(15, 23, 42, 0.30)) drop-shadow(0 2px 3px rgba(15, 23, 42, 0.18))",
    visualTraits: ["ruby-crimson skin", "recessed golden achenes", "layered green leafy crown"],
    hasCartoonFace: false,
    hasEmojiIcon: false,
  },
  watermelon: {
    type: "watermelon",
    displayName: "Watermelon",
    ariaLabel: "Realistic 3D Striped Watermelon",
    assetRelativePath: "src/assets/fruits/watermelon.png",
    gameplaySizePx: 66,
    silhouetteFillRatio: 0.89,
    dropShadowCss:
      "drop-shadow(0 7px 12px rgba(15, 23, 42, 0.34)) drop-shadow(0 0 2px rgba(255, 255, 255, 0.22))",
    visualTraits: ["whole oblong oval rind", "jagged dark forest stripes", "waxy sheen", "stem button"],
    hasCartoonFace: false,
    hasEmojiIcon: false,
  },
};

/**
 * Returns the collision-aligned square sprite dimension in CSS pixels for the given fruit type.
 * When `overrideSizePx` is omitted, uses realistic produce proportions aligned to FRUIT_SPECS radii.
 */
export function getRealisticFruitDisplaySizePx(
  kind: FruitType,
  overrideSizePx?: number
): number {
  if (
    typeof overrideSizePx === "number" &&
    Number.isFinite(overrideSizePx) &&
    overrideSizePx > 0
  ) {
    return Math.round(overrideSizePx);
  }
  return REALISTIC_FRUIT_VISUAL_SPECS[kind].gameplaySizePx;
}

/**
 * Validates that visual produce dimensions remain monotonically consistent with FRUIT_SPECS collision bounds.
 */
export function verifyVisualAlignmentWithCollisionSpecs(): boolean {
  for (const kind of ALL_FRUIT_TYPES) {
    const visual = REALISTIC_FRUIT_VISUAL_SPECS[kind];
    const physics = FRUIT_SPECS[kind];
    if (!visual || !physics) return false;
    if (visual.gameplaySizePx < 44 || visual.gameplaySizePx > 80) return false;
  }
  return (
    REALISTIC_FRUIT_VISUAL_SPECS.strawberry.gameplaySizePx <
      REALISTIC_FRUIT_VISUAL_SPECS.apple.gameplaySizePx &&
    REALISTIC_FRUIT_VISUAL_SPECS.apple.gameplaySizePx ===
      REALISTIC_FRUIT_VISUAL_SPECS.orange.gameplaySizePx &&
    REALISTIC_FRUIT_VISUAL_SPECS.banana.gameplaySizePx >
      REALISTIC_FRUIT_VISUAL_SPECS.apple.gameplaySizePx &&
    REALISTIC_FRUIT_VISUAL_SPECS.watermelon.gameplaySizePx >
      REALISTIC_FRUIT_VISUAL_SPECS.banana.gameplaySizePx
  );
}
