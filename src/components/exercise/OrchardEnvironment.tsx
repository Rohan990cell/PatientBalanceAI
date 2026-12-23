/**
 * Realistic Sunlit Orchard Environment & Braided Wicker Harvest Basket
 *
 * Strictly presentational (React.memo) layers:
 * - Zero runtime JS loops or WebGL context overhead during 60 FPS gameplay.
 * - Uses locally bundled 3D meadow terrain, asymmetric orchard trees, rustic fences,
 *   volumetric morning clouds/sun, and braided wicker basket matching reference framing.
 * - Preserves exact 156x74px basket footprint so collision & COP bounds stay identical.
 */

import React from "react";
import treeLeftImg from "../../assets/orchard/tree_left.png";
import treeRightImg from "../../assets/orchard/tree_right.png";
import fenceLeftImg from "../../assets/orchard/fence_left.png";
import fenceRightImg from "../../assets/orchard/fence_right.png";
import basketImg from "../../assets/orchard/basket.png";
import meadowImg from "../../assets/orchard/meadow.png";
import bushImg from "../../assets/orchard/bush.png";
import cloudCumulus1Img from "../../assets/orchard/cloud_cumulus_1.png";
import cloudCumulus2Img from "../../assets/orchard/cloud_cumulus_2.png";
import cloudCirrusImg from "../../assets/orchard/cloud_cirrus.png";
import { ORCHARD_BASKET_DIMENSIONS } from "../../utils/fruitCatcherVisuals";

const ORCHARD_IMAGE_URLS: readonly string[] = [
  treeLeftImg,
  treeRightImg,
  fenceLeftImg,
  fenceRightImg,
  basketImg,
  meadowImg,
  bushImg,
  cloudCumulus1Img,
  cloudCumulus2Img,
  cloudCirrusImg,
];

/** Preloads and decodes orchard environment textures before Start is clicked to avoid frame-1 pop-in. */
export function preloadOrchardEnvironmentImages(extraUrls: readonly string[] = []): void {
  if (typeof Image === "undefined") return;
  for (const url of [...ORCHARD_IMAGE_URLS, ...extraUrls]) {
    const img = new Image();
    img.src = url;
    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }
  }
}

interface DriftingCloudLayerSpec {
  id: string;
  src: string;
  topCss: string;
  widthCss: string;
  aspectRatio: string;
  durationSec: number;
  delaySec: number;
  opacity: number;
  driftVariant: "A" | "B";
  mirrorX?: boolean;
}

/** Non-harmonic GPU-composited daytime cloud tracks with staggered natural depth spacing. */
const DAYTIME_CLOUD_LAYERS: readonly DriftingCloudLayerSpec[] = [
  {
    id: "cirrus-high-far",
    src: cloudCirrusImg,
    topCss: "clamp(8px, 2.2%, 18px)",
    widthCss: "clamp(200px, 22vw, 310px)",
    aspectRatio: "480 / 217",
    durationSec: 148,
    delaySec: -48,
    opacity: 0.68,
    driftVariant: "A",
  },
  {
    id: "cirrus-high-soft",
    src: cloudCirrusImg,
    topCss: "clamp(14px, 3.8%, 32px)",
    widthCss: "clamp(185px, 20vw, 282px)",
    aspectRatio: "480 / 217",
    durationSec: 184,
    delaySec: -112,
    opacity: 0.52,
    driftVariant: "B",
    mirrorX: true,
  },
  {
    id: "cumulus-mid-primary",
    src: cloudCumulus1Img,
    topCss: "clamp(14px, 3.8%, 32px)",
    widthCss: "clamp(170px, 18.8vw, 268px)",
    aspectRatio: "440 / 213",
    durationSec: 94,
    delaySec: -22,
    opacity: 0.94,
    driftVariant: "A",
  },
  {
    id: "cumulus-mid-breeze",
    src: cloudCumulus2Img,
    topCss: "clamp(30px, 8%, 62px)",
    widthCss: "clamp(154px, 17vw, 240px)",
    aspectRatio: "420 / 160",
    durationSec: 76,
    delaySec: -53,
    opacity: 0.88,
    driftVariant: "B",
  },
  {
    id: "cumulus-distant-puff",
    src: cloudCumulus2Img,
    topCss: "clamp(50px, 12.5%, 90px)",
    widthCss: "clamp(120px, 13.2vw, 186px)",
    aspectRatio: "420 / 160",
    durationSec: 122,
    delaySec: -55,
    opacity: 0.64,
    driftVariant: "A",
    mirrorX: true,
  },
];

export interface OrchardSceneBackdropProps {
  /** Pauses all GPU-composited wind, foliage, cloud, and leaf animations safely when gameplay is paused. */
  isPaused?: boolean;
}

interface FallingLeafSpec {
  id: string;
  side: "left" | "right";
  anchorOffsetCss: string;
  startTopCss: string;
  sizePx: number;
  fillHex: string;
  veinHex: string;
  durationSec: number;
  delaySec: number;
  driftVariant: "A" | "B";
}

/**
 * Low-count (5 leaves) subtle falling leaves confined exclusively to the outer orchard tree flanks
 * so falling 3D fruits and basket movement remain 100% unobstructed.
 */
const OUTER_FALLING_LEAVES: readonly FallingLeafSpec[] = [
  {
    id: "leaf-left-1",
    side: "left",
    anchorOffsetCss: "clamp(18px, 6.5%, 94px)",
    startTopCss: "24%",
    sizePx: 13,
    fillHex: "#6DA63A",
    veinHex: "#467322",
    durationSec: 12.6,
    delaySec: -2.4,
    driftVariant: "A",
  },
  {
    id: "leaf-left-2",
    side: "left",
    anchorOffsetCss: "clamp(48px, 12.5%, 168px)",
    startTopCss: "31%",
    sizePx: 11,
    fillHex: "#87B644",
    veinHex: "#557D27",
    durationSec: 15.8,
    delaySec: -9.8,
    driftVariant: "B",
  },
  {
    id: "leaf-left-3",
    side: "left",
    anchorOffsetCss: "clamp(10px, 3.8%, 54px)",
    startTopCss: "36%",
    sizePx: 12,
    fillHex: "#AFA039",
    veinHex: "#7A6D22",
    durationSec: 14.4,
    delaySec: -6.1,
    driftVariant: "A",
  },
  {
    id: "leaf-right-1",
    side: "right",
    anchorOffsetCss: "clamp(26px, 8.2%, 118px)",
    startTopCss: "27%",
    sizePx: 13,
    fillHex: "#74AB3D",
    veinHex: "#497523",
    durationSec: 13.7,
    delaySec: -4.9,
    driftVariant: "B",
  },
  {
    id: "leaf-right-2",
    side: "right",
    anchorOffsetCss: "clamp(58px, 13.8%, 184px)",
    startTopCss: "33%",
    sizePx: 11,
    fillHex: "#A69E3B",
    veinHex: "#726B22",
    durationSec: 16.9,
    delaySec: -11.5,
    driftVariant: "A",
  },
];

const FOLIAGE_MASK_STYLES = {
  /** Stationary rooted trunk + lower inner shaft (never tilts in wind). */
  leftTrunkBase: {
    WebkitMaskImage:
      "radial-gradient(ellipse 26% 36% at 50% 82%, #000 0%, #000 72%, rgba(0,0,0,0) 98%)",
    maskImage:
      "radial-gradient(ellipse 26% 36% at 50% 82%, #000 0%, #000 72%, rgba(0,0,0,0) 98%)",
  },
  leftBough: {
    WebkitMaskImage: [
      "linear-gradient(to right, #000 0%, #000 52%, rgba(0,0,0,0) 60%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 76%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    WebkitMaskComposite: "source-in" as const,
    maskImage: [
      "linear-gradient(to right, #000 0%, #000 52%, rgba(0,0,0,0) 60%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 76%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    maskComposite: "intersect" as const,
  },
  leftRightBough: {
    WebkitMaskImage: [
      "linear-gradient(to left, #000 0%, #000 52%, rgba(0,0,0,0) 60%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 76%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    WebkitMaskComposite: "source-in" as const,
    maskImage: [
      "linear-gradient(to left, #000 0%, #000 52%, rgba(0,0,0,0) 60%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 76%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    maskComposite: "intersect" as const,
  },
  leftUpperCrown: {
    WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 28%, rgba(0,0,0,0) 40%)",
    maskImage: "linear-gradient(to bottom, #000 0%, #000 28%, rgba(0,0,0,0) 40%)",
  },
  rightTrunkBase: {
    WebkitMaskImage:
      "radial-gradient(ellipse 24% 36% at 52% 83%, #000 0%, #000 72%, rgba(0,0,0,0) 98%)",
    maskImage:
      "radial-gradient(ellipse 24% 36% at 52% 83%, #000 0%, #000 72%, rgba(0,0,0,0) 98%)",
  },
  rightLeftBough: {
    WebkitMaskImage: [
      "linear-gradient(to right, #000 0%, #000 56%, rgba(0,0,0,0) 64%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 78%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    WebkitMaskComposite: "source-in" as const,
    maskImage: [
      "linear-gradient(to right, #000 0%, #000 56%, rgba(0,0,0,0) 64%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 78%, rgba(0,0,0,0) 90%)",
    ].join(", "),
    maskComposite: "intersect" as const,
  },
  rightRightBough: {
    WebkitMaskImage: [
      "linear-gradient(to left, #000 0%, #000 50%, rgba(0,0,0,0) 58%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 84%, rgba(0,0,0,0) 95%)",
    ].join(", "),
    WebkitMaskComposite: "source-in" as const,
    maskImage: [
      "linear-gradient(to left, #000 0%, #000 50%, rgba(0,0,0,0) 58%)",
      "linear-gradient(to bottom, rgba(0,0,0,0) 16%, #000 28%, #000 84%, rgba(0,0,0,0) 95%)",
    ].join(", "),
    maskComposite: "intersect" as const,
  },
  rightUpperCrown: {
    WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 28%, rgba(0,0,0,0) 40%)",
    maskImage: "linear-gradient(to bottom, #000 0%, #000 28%, rgba(0,0,0,0) 40%)",
  },
};

/** Rich, non-cropping layered daytime orchard backdrop synchronized across all screen sizes. */
export const OrchardSceneBackdrop: React.FC<OrchardSceneBackdropProps> = React.memo(
  ({ isPaused = false }) => (
  <div
    data-testid="orchard-scene-backdrop"
    data-wind-paused={isPaused ? "true" : "false"}
    aria-hidden="true"
    style={{
      position: "absolute",
      inset: 0,
      width: "100%",
      height: "100%",
      overflow: "hidden",
      contain: "strict",
      pointerEvents: "none",
      userSelect: "none",
      zIndex: 0,
      background:
        "linear-gradient(180deg, #2D8CD5 0%, #4EA7E8 22%, #7CC2F2 48%, #B7DFF9 72%, #DCEFF9 88%, #EDF4EE 100%)",
    }}
  >
    <style>{`
      @keyframes orchardCloudDriftA {
        0% { transform: translate3d(0%, 0px, 0); }
        35% { transform: translate3d(35%, 4px, 0); }
        70% { transform: translate3d(70%, -3px, 0); }
        100% { transform: translate3d(102%, 0px, 0); }
      }
      @keyframes orchardCloudDriftB {
        0% { transform: translate3d(0%, 0px, 0); }
        40% { transform: translate3d(40%, -5px, 0); }
        75% { transform: translate3d(75%, 3px, 0); }
        100% { transform: translate3d(102%, 0px, 0); }
      }
      @keyframes orchardBoughSwayA {
        0%, 100% { transform: rotate(-0.35deg) translate3d(0px, 0px, 0); }
        32% { transform: rotate(1.15deg) translate3d(2px, -0.5px, 0); }
        64% { transform: rotate(-0.95deg) translate3d(-1.5px, 0.4px, 0); }
      }
      @keyframes orchardBoughSwayB {
        0%, 100% { transform: rotate(0.4deg) translate3d(0px, 0px, 0); }
        38% { transform: rotate(-1.05deg) translate3d(-2px, 0.5px, 0); }
        72% { transform: rotate(1.2deg) translate3d(1.6px, -0.4px, 0); }
      }
      @keyframes orchardCrownSway {
        0%, 100% { transform: rotate(-0.45deg) skewX(-0.3deg); }
        28% { transform: rotate(1.35deg) skewX(0.6deg); }
        58% { transform: rotate(0.2deg) skewX(0.1deg); }
        82% { transform: rotate(-1.1deg) skewX(-0.5deg); }
      }
      @keyframes orchardBushRustle {
        0%, 100% { transform: skewX(-0.6deg) scaleY(1); }
        42% { transform: skewX(1.6deg) scaleY(1.012); }
        76% { transform: skewX(-1.3deg) scaleY(0.992); }
      }
      @keyframes orchardGrassSway {
        0%, 100% { transform: skewX(-1.2deg); }
        45% { transform: skewX(3.2deg); }
        80% { transform: skewX(-2.4deg); }
      }
      @keyframes orchardLeafFallA {
        0% { transform: translate3d(0px, 0px, 0) rotate(-14deg); opacity: 0; }
        10% { opacity: 0.84; }
        28% { transform: translate3d(14px, 56px, 0) rotate(32deg); opacity: 0.84; }
        46% { transform: translate3d(-10px, 124px, 0) rotate(-26deg); opacity: 0.78; }
        60% { transform: translate3d(11px, 182px, 0) rotate(42deg); opacity: 0.25; }
        66%, 100% { transform: translate3d(14px, 200px, 0) rotate(54deg); opacity: 0; }
      }
      @keyframes orchardLeafFallB {
        0% { transform: translate3d(0px, 0px, 0) rotate(18deg); opacity: 0; }
        10% { opacity: 0.80; }
        26% { transform: translate3d(-15px, 52px, 0) rotate(-38deg); opacity: 0.82; }
        44% { transform: translate3d(12px, 118px, 0) rotate(24deg); opacity: 0.76; }
        58% { transform: translate3d(-8px, 176px, 0) rotate(-46deg); opacity: 0.22; }
        64%, 100% { transform: translate3d(-10px, 196px, 0) rotate(-52deg); opacity: 0; }
      }
      [data-wind-paused="true"] .orchard-wind-anim {
        animation-play-state: paused !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .orchard-wind-anim {
          animation-play-state: paused !important;
        }
      }
    `}</style>

    {/* Atmospheric Sky Color Dome (deep cerulean azimuth left blending toward sunlit east right) */}
    <div
      data-testid="orchard-sky-layer"
      style={{
        position: "absolute",
        inset: 0,
        background: [
          "radial-gradient(ellipse 68% 64% at 14% 12%, rgba(28, 108, 188, 0.34) 0%, rgba(45, 140, 213, 0.12) 48%, rgba(45, 140, 213, 0) 76%)",
          "radial-gradient(ellipse 56% 58% at 90% 14%, rgba(255, 250, 224, 0.48) 0%, rgba(254, 240, 178, 0.20) 38%, rgba(254, 243, 199, 0) 72%)",
        ].join(", "),
      }}
    />

    {/* Natural Circular Daytime Sun & Soft Corona Glow */}
    <div
      data-testid="orchard-sun"
      style={{
        position: "absolute",
        top: "clamp(10px, 3%, 24px)",
        right: "clamp(26px, 4.5%, 58px)",
        width: "clamp(138px, 14.5vw, 196px)",
        height: "clamp(138px, 14.5vw, 196px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transform: "translate(18%, -18%)",
      }}
    >
      {/* Outer soft atmospheric solar halo */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(255, 254, 244, 0.92) 0%, rgba(255, 249, 214, 0.56) 28%, rgba(254, 238, 172, 0.22) 52%, rgba(254, 238, 172, 0) 76%)",
        }}
      />
      {/* Natural circular solar disc with smooth luminous limb feathering */}
      <div
        style={{
          width: "36%",
          height: "36%",
          borderRadius: "50%",
          background:
            "radial-gradient(circle at 46% 46%, #FFFFFF 0%, #FFFDF5 44%, rgba(255, 248, 204, 0.94) 68%, rgba(254, 240, 148, 0.48) 88%, rgba(254, 240, 148, 0) 100%)",
          boxShadow:
            "0 0 20px rgba(255, 250, 224, 0.92), 0 0 46px rgba(254, 235, 165, 0.40)",
          filter: "blur(0.5px)",
        }}
      />
    </div>

    {/* Multi-Depth Volumetric Clouds with Smooth Continuous GPU Drift */}
    <div
      data-testid="orchard-clouds-layer"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
      }}
    >
      {DAYTIME_CLOUD_LAYERS.map((cloud) => (
        <div
          key={cloud.id}
          style={{
            position: "absolute",
            top: cloud.topCss,
            left: "-360px",
            right: 0,
            height: "clamp(96px, 28%, 180px)",
          }}
        >
          <div
            className="orchard-cloud-mover orchard-wind-anim"
            style={{
              position: "relative",
              width: "100%",
              height: "100%",
              willChange: isPaused ? "auto" : "transform",
              animation: `orchardCloudDrift${cloud.driftVariant} ${cloud.durationSec}s linear ${cloud.delaySec}s infinite`,
            }}
          >
            <img
              src={cloud.src}
              alt=""
              draggable={false}
              decoding="async"
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: cloud.widthCss,
                aspectRatio: cloud.aspectRatio,
                objectFit: "contain",
                opacity: cloud.opacity,
                transform: cloud.mirrorX ? "scaleX(-1)" : undefined,
                display: "block",
              }}
            />
          </div>
        </div>
      ))}
    </div>

    {/* Subtle Daytime Horizon Aerial Mist Blending Distant Hills into Clear Sky */}
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: "14%",
        height: "28%",
        background:
          "linear-gradient(180deg, rgba(244, 249, 253, 0) 0%, rgba(235, 246, 252, 0.42) 58%, rgba(247, 249, 240, 0.68) 100%)",
      }}
    />

    {/* Subtle Directional Sunlight Illumination & Gentle Upper-Right Canopy Glow */}
    <div
      data-testid="orchard-sunlight-illumination"
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 2,
        background: [
          "linear-gradient(128deg, rgba(255, 249, 214, 0) 44%, rgba(255, 249, 214, 0.08) 64%, rgba(255, 246, 198, 0.03) 76%, rgba(255, 246, 198, 0) 92%)",
          "radial-gradient(ellipse 26% 36% at 88% 36%, rgba(255, 248, 205, 0.16) 0%, rgba(255, 245, 190, 0) 76%)",
          "radial-gradient(ellipse 18% 28% at 11% 34%, rgba(255, 249, 214, 0.10) 0%, rgba(255, 249, 214, 0) 78%)",
        ].join(", "),
      }}
    />

    {/* Photorealistic 3D Grassy Rolling Meadow Hills Floor with Uncropped Hilltop Silhouette */}
    <img
      src={meadowImg}
      alt=""
      draggable={false}
      decoding="async"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "auto",
        minHeight: "clamp(160px, 34%, 250px)",
        maxHeight: "clamp(240px, 50%, 340px)",
        objectFit: "cover",
        objectPosition: "center top",
        display: "block",
        zIndex: 0,
      }}
    />

    {/* Sunlit Clearing Depth & Atmospheric Lawn Shading */}
    <div
      data-testid="orchard-ground-shading"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: "clamp(120px, 28%, 220px)",
        WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,0) 0%, #000 38%, #000 100%)",
        maskImage: "linear-gradient(to bottom, rgba(0,0,0,0) 0%, #000 38%, #000 100%)",
        background:
          "radial-gradient(ellipse 46% 65% at 50% 68%, rgba(217, 249, 157, 0.22) 0%, rgba(134, 239, 172, 0.06) 55%, rgba(21, 128, 61, 0) 80%), linear-gradient(180deg, rgba(167, 243, 208, 0.08) 0%, rgba(20, 83, 45, 0) 34%, rgba(15, 65, 28, 0.24) 84%, rgba(10, 48, 20, 0.42) 100%)",
        zIndex: 0,
      }}
    />

    {/* Natural Dappled Tree-Canopy Ground Shadows Cast Along Left & Right Orchard Borders */}
    <div
      style={{
        position: "absolute",
        left: "-2%",
        bottom: "clamp(8px, 3.5%, 24px)",
        width: "clamp(190px, 24%, 340px)",
        height: "clamp(38px, 10%, 64px)",
        borderRadius: "50%",
        background:
          "radial-gradient(ellipse, rgba(12, 52, 22, 0.36) 0%, rgba(18, 72, 30, 0.16) 52%, rgba(18, 72, 30, 0) 80%)",
        zIndex: 1,
      }}
    />
    <div
      style={{
        position: "absolute",
        right: "-2%",
        bottom: "clamp(8px, 3.5%, 24px)",
        width: "clamp(200px, 26%, 360px)",
        height: "clamp(38px, 10%, 64px)",
        borderRadius: "50%",
        background:
          "radial-gradient(ellipse, rgba(12, 52, 22, 0.36) 0%, rgba(18, 72, 30, 0.16) 52%, rgba(18, 72, 30, 0) 80%)",
        zIndex: 1,
      }}
    />

    {/* Left Orchard Tree (stationary rooted trunk + independently swaying upper/outer foliage tiers) */}
    <div
      data-testid="orchard-tree-left"
      style={{
        position: "absolute",
        left: "clamp(-88px, -3.5%, -14px)",
        bottom: "clamp(22px, 6.5%, 44px)",
        height: "clamp(220px, 86%, 510px)",
        maxWidth: "20%",
        aspectRatio: "387 / 540",
        zIndex: 1,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "18%",
          right: "18%",
          bottom: "-5px",
          height: "16px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(15, 55, 22, 0.42) 0%, rgba(15, 55, 22, 0) 74%)",
        }}
      />
      {/* Grounded motionless trunk base */}
      <img
        src={treeLeftImg}
        alt=""
        draggable={false}
        decoding="async"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "left bottom",
          display: "block",
          ...FOLIAGE_MASK_STYLES.leftTrunkBase,
        }}
      />
      {/* Outer-left foliage boughs */}
      <img
        src={treeLeftImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "left bottom",
          display: "block",
          transformOrigin: "50% 62%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBoughSwayA 6.4s ease-in-out -1.2s infinite",
          ...FOLIAGE_MASK_STYLES.leftBough,
        }}
      />
      {/* Inner-right foliage boughs */}
      <img
        src={treeLeftImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "left bottom",
          display: "block",
          transformOrigin: "50% 62%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBoughSwayB 7.3s ease-in-out -3.8s infinite",
          ...FOLIAGE_MASK_STYLES.leftRightBough,
        }}
      />
      {/* Upper sunlit crown leaves */}
      <img
        src={treeLeftImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "left bottom",
          display: "block",
          transformOrigin: "50% 38%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardCrownSway 5.5s ease-in-out -0.9s infinite",
          ...FOLIAGE_MASK_STYLES.leftUpperCrown,
        }}
      />
    </div>

    {/* Right Orchard Tree (stationary rooted trunk + organic multi-tier branch/leaf sway) */}
    <div
      data-testid="orchard-tree-right"
      style={{
        position: "absolute",
        right: "clamp(-125px, -5.2%, -26px)",
        bottom: "clamp(22px, 6.5%, 44px)",
        height: "clamp(220px, 84%, 500px)",
        maxWidth: "23%",
        aspectRatio: "500 / 456",
        zIndex: 1,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "18%",
          right: "18%",
          bottom: "-5px",
          height: "16px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(15, 55, 22, 0.42) 0%, rgba(15, 55, 22, 0) 74%)",
        }}
      />
      {/* Grounded motionless trunk base */}
      <img
        src={treeRightImg}
        alt=""
        draggable={false}
        decoding="async"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "right bottom",
          display: "block",
          ...FOLIAGE_MASK_STYLES.rightTrunkBase,
        }}
      />
      {/* Left sweeping bough */}
      <img
        src={treeRightImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "right bottom",
          display: "block",
          transformOrigin: "53% 63%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBoughSwayB 6.9s ease-in-out -2.4s infinite",
          ...FOLIAGE_MASK_STYLES.rightLeftBough,
        }}
      />
      {/* Outer-right boughs */}
      <img
        src={treeRightImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "right bottom",
          display: "block",
          transformOrigin: "53% 63%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBoughSwayA 7.9s ease-in-out -4.7s infinite",
          ...FOLIAGE_MASK_STYLES.rightRightBough,
        }}
      />
      {/* Upper sunlit crown leaves */}
      <img
        src={treeRightImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "right bottom",
          display: "block",
          transformOrigin: "52% 38%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardCrownSway 6.1s ease-in-out -1.9s infinite",
          ...FOLIAGE_MASK_STYLES.rightUpperCrown,
        }}
      />
    </div>

    {/* Subtle Low Orchard Bushes & Ground Vegetation Framing Tree Bases (Central Zone Kept Clear) */}
    <div
      data-testid="orchard-vegetation-left"
      style={{
        position: "absolute",
        left: "clamp(4px, 0.8%, 16px)",
        bottom: "clamp(12px, 3%, 24px)",
        height: "clamp(58px, 15%, 94px)",
        aspectRatio: "340 / 161",
        zIndex: 1,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "10%",
          right: "10%",
          bottom: "-4px",
          height: "12px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(15, 55, 22, 0.44) 0%, rgba(15, 55, 22, 0) 76%)",
        }}
      />
      <img
        src={bushImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          transformOrigin: "50% 94%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBushRustle 6.4s ease-in-out -1.1s infinite",
          filter: "drop-shadow(2px 4px 8px rgba(15, 55, 22, 0.25))",
        }}
      />
    </div>

    <div
      style={{
        position: "absolute",
        left: "clamp(82px, 7.2%, 126px)",
        bottom: "clamp(14px, 3.6%, 28px)",
        height: "clamp(40px, 10%, 62px)",
        aspectRatio: "340 / 161",
        zIndex: 1,
        opacity: 0.96,
      }}
    >
      <img
        src={bushImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          transformOrigin: "50% 94%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBushRustle 5.8s ease-in-out -3.4s infinite",
          filter: "drop-shadow(2px 3px 6px rgba(15, 55, 22, 0.22))",
        }}
      />
    </div>

    <div
      data-testid="orchard-vegetation-right"
      style={{
        position: "absolute",
        right: "clamp(4px, 0.8%, 16px)",
        bottom: "clamp(12px, 3%, 24px)",
        height: "clamp(58px, 15%, 94px)",
        aspectRatio: "340 / 161",
        zIndex: 1,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "10%",
          right: "10%",
          bottom: "-4px",
          height: "12px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(15, 55, 22, 0.44) 0%, rgba(15, 55, 22, 0) 76%)",
        }}
      />
      <img
        src={bushImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          transformOrigin: "50% 94%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBushRustle 7.1s ease-in-out -2.5s infinite",
          filter: "drop-shadow(-2px 4px 8px rgba(15, 55, 22, 0.25))",
        }}
      />
    </div>

    <div
      style={{
        position: "absolute",
        right: "clamp(82px, 7.2%, 126px)",
        bottom: "clamp(14px, 3.6%, 28px)",
        height: "clamp(40px, 10%, 62px)",
        aspectRatio: "340 / 161",
        zIndex: 1,
        opacity: 0.96,
      }}
    >
      <img
        src={bushImg}
        alt=""
        draggable={false}
        decoding="async"
        className="orchard-wind-anim"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          transformOrigin: "50% 94%",
          willChange: isPaused ? "auto" : "transform",
          animation: "orchardBushRustle 6.1s ease-in-out -0.7s infinite",
          filter: "drop-shadow(-2px 3px 6px rgba(15, 55, 22, 0.22))",
        }}
      />
    </div>

    {/* Occasional Gentle Falling Orchard Leaves Confined to Outer Tree Flanks */}
    <div
      data-testid="orchard-falling-leaves-layer"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 3,
      }}
    >
      {OUTER_FALLING_LEAVES.map((leaf) => (
        <div
          key={leaf.id}
          className="orchard-wind-anim"
          style={{
            position: "absolute",
            top: leaf.startTopCss,
            ...(leaf.side === "left"
              ? { left: leaf.anchorOffsetCss }
              : { right: leaf.anchorOffsetCss }),
            width: `${leaf.sizePx}px`,
            height: `${leaf.sizePx}px`,
            willChange: isPaused ? "auto" : "transform, opacity",
            animation: `orchardLeafFall${leaf.driftVariant} ${leaf.durationSec}s ease-in-out ${leaf.delaySec}s infinite`,
          }}
        >
          <svg viewBox="0 0 24 24" width={leaf.sizePx} height={leaf.sizePx} style={{ display: "block" }}>
            <path
              d="M4 18 C6 8, 13 3, 21 4 C20 12, 15 19, 4 18 Z"
              fill={leaf.fillHex}
            />
            <path
              d="M5 17 C10 13, 15 9, 20 5"
              fill="none"
              stroke={leaf.veinHex}
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </div>
      ))}
    </div>

    {/* Left Natural Rustic Timber Boundary Fence */}
    <div
      data-testid="orchard-fence-left"
      style={{
        position: "absolute",
        left: "clamp(6px, 1%, 16px)",
        bottom: "clamp(6px, 1.8%, 16px)",
        height: "clamp(60px, 14.5%, 92px)",
        aspectRatio: "320 / 150",
        zIndex: 2,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "6%",
          right: "6%",
          bottom: "-4px",
          height: "13px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(10, 42, 16, 0.5) 0%, rgba(12, 48, 20, 0.2) 55%, rgba(12, 48, 20, 0) 80%)",
        }}
      />
      <img
        src={fenceLeftImg}
        alt=""
        draggable={false}
        decoding="async"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          filter: "drop-shadow(2px 5px 8px rgba(12, 42, 18, 0.30))",
        }}
      />
    </div>

    {/* Right Natural Rustic Timber Boundary Fence */}
    <div
      data-testid="orchard-fence-right"
      style={{
        position: "absolute",
        right: "clamp(6px, 1%, 16px)",
        bottom: "clamp(6px, 1.8%, 16px)",
        height: "clamp(66px, 16.5%, 104px)",
        aspectRatio: "320 / 216",
        zIndex: 2,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "6%",
          right: "6%",
          bottom: "-4px",
          height: "13px",
          borderRadius: "50%",
          background:
            "radial-gradient(ellipse, rgba(10, 42, 16, 0.5) 0%, rgba(12, 48, 20, 0.2) 55%, rgba(12, 48, 20, 0) 80%)",
        }}
      />
      <img
        src={fenceRightImg}
        alt=""
        draggable={false}
        decoding="async"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
          filter: "drop-shadow(-2px 5px 8px rgba(12, 42, 18, 0.30))",
        }}
      />
    </div>

    {/* Foreground Grass Blades & Swaying Outer Grass Patches Rooted Over Fence Bases */}
    <svg
      data-testid="orchard-grass-patches"
      viewBox="0 0 1200 32"
      preserveAspectRatio="none"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "clamp(16px, 4.2%, 28px)",
        zIndex: 3,
      }}
    >
      <defs>
        <linearGradient id="foregroundTurfEdge" x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#267330" stopOpacity="0" />
          <stop offset="45%" stopColor="#1B5C24" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#114018" stopOpacity="0.48" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="1200" height="32" fill="url(#foregroundTurfEdge)" />
      {/* Subtle organic grass blades wrapping bottom of left fence posts */}
      <g
        fill="#2C6E29"
        opacity="0.88"
        className="orchard-wind-anim"
        style={{
          transformBox: "fill-box",
          transformOrigin: "bottom center",
          animation: "orchardGrassSway 4.4s ease-in-out -0.8s infinite",
        }}
      >
        <path d="M12 32 Q16 14 21 32 Q24 12 29 32 Q33 17 37 32 Z" />
        <path d="M98 32 Q102 15 107 32 Q112 13 116 32 Q121 19 125 32 Z" />
        <path d="M152 32 Q156 18 160 32 Q165 15 169 32 Z" />
      </g>
      <g
        fill="#4D8F36"
        opacity="0.72"
        className="orchard-wind-anim"
        style={{
          transformBox: "fill-box",
          transformOrigin: "bottom center",
          animation: "orchardGrassSway 5.2s ease-in-out -2.6s infinite",
        }}
      >
        <path d="M18 32 Q22 18 25 32 Q29 16 33 32 Z" />
        <path d="M104 32 Q108 17 113 32 Q118 20 121 32 Z" />
        <path d="M214 32 Q218 19 222 32 Q226 16 230 32 Q234 21 237 32 Z" />
      </g>
      {/* Subtle organic grass blades wrapping bottom of right fence posts */}
      <g
        fill="#2C6E29"
        opacity="0.88"
        className="orchard-wind-anim"
        style={{
          transformBox: "fill-box",
          transformOrigin: "bottom center",
          animation: "orchardGrassSway 4.8s ease-in-out -1.5s infinite",
        }}
      >
        <path d="M1052 32 Q1056 16 1060 32 Q1065 14 1069 32 Q1074 19 1078 32 Z" />
        <path d="M1148 32 Q1152 14 1157 32 Q1162 12 1166 32 Q1171 17 1176 32 Z" />
      </g>
      <g
        fill="#4D8F36"
        opacity="0.72"
        className="orchard-wind-anim"
        style={{
          transformBox: "fill-box",
          transformOrigin: "bottom center",
          animation: "orchardGrassSway 5.7s ease-in-out -3.2s infinite",
        }}
      >
        <path d="M968 32 Q972 20 976 32 Q980 17 984 32 Q988 21 991 32 Z" />
        <path d="M1058 32 Q1062 19 1067 32 Z" />
        <path d="M1154 32 Q1159 17 1164 32 Q1170 20 1174 32 Z" />
      </g>
    </svg>
  </div>
  )
);

/**
 * Realistic braided wicker harvest basket preserving the exact 156x74px hitbox footprint
 * used by ResizeObserver boundary math and basketWrapperRef 60 FPS COP tracking.
 */
export const WovenOrchardBasket: React.FC = React.memo(() => (
  <div
    data-testid="woven-orchard-basket"
    style={{
      position: "relative",
      width: `${ORCHARD_BASKET_DIMENSIONS.widthPx}px`,
      height: `${ORCHARD_BASKET_DIMENSIONS.heightPx}px`,
      pointerEvents: "none",
      userSelect: "none",
    }}
  >
    {/* Directional lower-left grass shadow matching upper-right sunlit sky illumination */}
    <div
      data-testid="woven-orchard-basket-shadow"
      style={{
        position: "absolute",
        left: "4px",
        right: "18px",
        bottom: "-6px",
        height: "16px",
        borderRadius: "50%",
        background:
          "radial-gradient(ellipse, rgba(14, 46, 16, 0.48) 0%, rgba(18, 56, 20, 0.20) 56%, rgba(18, 56, 20, 0) 80%)",
      }}
    />
    {/* Tight ambient occlusion grounding directly under flat woven base */}
    <div
      style={{
        position: "absolute",
        left: "18px",
        right: "18px",
        bottom: "-2px",
        height: "9px",
        borderRadius: "50%",
        background:
          "radial-gradient(ellipse, rgba(22, 16, 6, 0.44) 0%, rgba(22, 16, 6, 0) 76%)",
      }}
    />
    <img
      src={basketImg}
      alt="Fruit Catcher Basket"
      width={ORCHARD_BASKET_DIMENSIONS.widthPx}
      height={ORCHARD_BASKET_DIMENSIONS.heightPx}
      draggable={false}
      decoding="async"
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        objectFit: "contain",
        display: "block",
        filter: "drop-shadow(-3px 6px 10px rgba(24, 34, 10, 0.34))",
        pointerEvents: "none",
        userSelect: "none",
      }}
    />
  </div>
));
