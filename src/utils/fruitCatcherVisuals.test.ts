import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ALL_FRUIT_TYPES, FRUIT_SPECS } from "./fruitCatcherGame";
import {
  BOMB_HAZARD_VISUAL_SPEC,
  getRealisticFruitDisplaySizePx,
  ORCHARD_BASKET_DIMENSIONS,
  ORCHARD_ENVIRONMENT_ASSETS,
  REALISTIC_FRUIT_VISUAL_SPECS,
  verifyVisualAlignmentWithCollisionSpecs,
} from "./fruitCatcherVisuals";

describe("Fruit Catcher — Realistic 3D Fruit Visual Upgrade", () => {
  it("defines realistic non-cartoon 3D specs for all five canonical fruits", () => {
    assert.equal(Object.keys(REALISTIC_FRUIT_VISUAL_SPECS).length, 5);

    for (const type of ALL_FRUIT_TYPES) {
      const spec = REALISTIC_FRUIT_VISUAL_SPECS[type];
      assert.equal(spec.type, type);
      assert.equal(spec.hasCartoonFace, false);
      assert.equal(spec.hasEmojiIcon, false);
      assert.ok(spec.displayName.length > 0);
      assert.ok(spec.ariaLabel.includes("Realistic 3D"));
      assert.ok(spec.visualTraits.length >= 3);
      assert.ok(spec.dropShadowCss.includes("drop-shadow("));
      assert.ok(spec.assetRelativePath.startsWith("src/assets/fruits/"));
      assert.ok(!spec.assetRelativePath.startsWith("http"));
    }
  });

  it("verifies all five optimized local transparent PNG fruit assets exist on disk", () => {
    const repoRoot = path.resolve(process.cwd());
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    for (const type of ALL_FRUIT_TYPES) {
      const spec = REALISTIC_FRUIT_VISUAL_SPECS[type];
      const absPath = path.join(repoRoot, spec.assetRelativePath);
      assert.ok(fs.existsSync(absPath), `Missing local fruit asset: ${absPath}`);

      const buf = fs.readFileSync(absPath);
      assert.ok(
        buf.subarray(0, 8).equals(pngSignature),
        `Invalid PNG header for ${spec.assetRelativePath}`
      );
      // Lightweight desktop asset target: strictly between 10 KB and 200 KB each
      assert.ok(
        buf.length >= 10 * 1024 && buf.length <= 200 * 1024,
        `Unexpected asset size for ${type}: ${buf.length} bytes`
      );
    }
  });

  it("preserves realistic produce proportions aligned with FRUIT_SPECS collision boundaries", () => {
    assert.equal(verifyVisualAlignmentWithCollisionSpecs(), true);
    assert.equal(getRealisticFruitDisplaySizePx("strawberry"), 54);
    assert.equal(getRealisticFruitDisplaySizePx("apple"), 58);
    assert.equal(getRealisticFruitDisplaySizePx("orange"), 58);
    assert.equal(getRealisticFruitDisplaySizePx("banana"), 62);
    assert.equal(getRealisticFruitDisplaySizePx("watermelon"), 66);
    assert.equal(getRealisticFruitDisplaySizePx("apple", 64), 64);

    // Ensure largest hitbox fruit (watermelon) also has largest visual model
    assert.ok(FRUIT_SPECS.watermelon.radiusPercentX > FRUIT_SPECS.strawberry.radiusPercentX);
    assert.ok(
      getRealisticFruitDisplaySizePx("watermelon") > getRealisticFruitDisplaySizePx("strawberry")
    );
  });

  it("replaces cartoon fruit sprites in FruitCatcherExercise without altering orchard/basket/bomb", () => {
    const compPath = path.resolve(
      process.cwd(),
      "src/components/exercise/FruitCatcherExercise.tsx"
    );
    const source = fs.readFileSync(compPath, "utf8");

    assert.ok(!source.includes("CartoonFruitSprite"), "CartoonFruitSprite should be removed");
    assert.ok(!source.includes("Cartoon Apple"), "Old cartoon SVG should be removed");
    assert.ok(source.includes("RealisticFruitModel"), "RealisticFruitModel should be used");
    assert.ok(source.includes("OrchardSceneBackdrop"), "Upgraded OrchardSceneBackdrop should be rendered");
    assert.ok(source.includes("WovenOrchardBasket"), "Upgraded WovenOrchardBasket should be rendered");
    assert.ok(source.includes("OrchardCatchBasket"), "Orchard basket wrapper must be preserved");
    assert.ok(source.includes("RealisticBombModel"), "Upgraded 3D RealisticBombModel should be used");
    assert.ok(source.includes("CartoonBombSprite"), "Bomb hazard compatibility export must be preserved");
    assert.ok(source.includes("bomb-warning-beacon"), "Bomb glowing red warning beacon should be rendered");
    assert.ok(source.includes("bomb-fuse-flame"), "Bomb flickering burning fuse flame should be rendered");

    const bombAssetPath = path.resolve(process.cwd(), BOMB_HAZARD_VISUAL_SPEC.assetRelativePath);
    assert.ok(fs.existsSync(bombAssetPath), `Missing local bomb asset: ${bombAssetPath}`);
    const bombBuf = fs.readFileSync(bombAssetPath);
    assert.ok(
      bombBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      "Invalid PNG header for 3D bomb asset"
    );
    assert.ok(
      BOMB_HAZARD_VISUAL_SPEC.gameplaySizePx > REALISTIC_FRUIT_VISUAL_SPECS.watermelon.gameplaySizePx,
      "Bomb should be larger and immediately distinguishable from every fruit"
    );
  });

  it("verifies all realistic orchard environment assets exist locally and basket preserves 156x74 hitbox dimensions", () => {
    const repoRoot = path.resolve(process.cwd());
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    for (const relPath of Object.values(ORCHARD_ENVIRONMENT_ASSETS)) {
      assert.ok(relPath.startsWith("src/assets/orchard/"));
      assert.ok(!relPath.startsWith("http"));
      const absPath = path.join(repoRoot, relPath);
      assert.ok(fs.existsSync(absPath), `Missing orchard asset: ${absPath}`);
      const buf = fs.readFileSync(absPath);
      assert.ok(buf.subarray(0, 8).equals(pngSignature), `Invalid PNG header for ${relPath}`);
    }

    assert.equal(ORCHARD_BASKET_DIMENSIONS.widthPx, 156);
    assert.equal(ORCHARD_BASKET_DIMENSIONS.heightPx, 74);
    assert.equal(ORCHARD_BASKET_DIMENSIONS.bottomOffsetPx, 18);

    const envComp = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/exercise/OrchardEnvironment.tsx"),
      "utf8"
    );
    assert.ok(envComp.includes("React.memo"), "OrchardEnvironment components should be memoized");
    assert.ok(envComp.includes("orchard-vegetation-left"), "Left ground vegetation should be rendered");
    assert.ok(envComp.includes("orchard-vegetation-right"), "Right ground vegetation should be rendered");
    assert.ok(envComp.includes("orchard-fence-left"), "Left rustic timber fence should be rendered");
    assert.ok(envComp.includes("orchard-fence-right"), "Right rustic timber fence should be rendered");
    assert.ok(envComp.includes("orchard-ground-shading"), "Grounded meadow shading and depth should be rendered");
    assert.ok(envComp.includes("orchard-sky-layer"), "Atmospheric sky layer should be rendered");
    assert.ok(envComp.includes("orchard-sun"), "Natural circular sun and corona should be rendered");
    assert.ok(envComp.includes("orchard-clouds-layer"), "Volumetric drifting clouds layer should be rendered");
    assert.ok(envComp.includes("orchard-sunlight-illumination"), "Subtle directional sunlight illumination should be rendered");
    assert.ok(envComp.includes("orchardCloudDriftA"), "Smooth CSS GPU cloud animation should be defined");
    assert.ok(envComp.includes("woven-orchard-basket"), "Realistic woven basket component should be rendered");
    assert.ok(envComp.includes("woven-orchard-basket-shadow"), "Basket grounded directional shadow should be rendered");
    assert.ok(envComp.includes("orchard-tree-left"), "Left orchard tree container should be rendered");
    assert.ok(envComp.includes("orchard-tree-right"), "Right orchard tree container should be rendered");
    assert.ok(envComp.includes("leftTrunkBase"), "Left tree trunk should remain grounded and stationary");
    assert.ok(envComp.includes("rightTrunkBase"), "Right tree trunk should remain grounded and stationary");
    assert.ok(envComp.includes("orchardBoughSwayA"), "Multi-tier tree bough wind sway should be defined");
    assert.ok(envComp.includes("orchardCrownSway"), "Upper crown wind sway should be defined");
    assert.ok(envComp.includes("orchardBushRustle"), "Bushes should rustle gently in wind");
    assert.ok(envComp.includes("orchard-grass-patches"), "Grass patches should sway subtly");
    assert.ok(envComp.includes("orchard-falling-leaves-layer"), "Occasional small outer leaves layer should be rendered");
    assert.ok(envComp.includes("data-wind-paused"), "Orchard wind animations should support pause state");
    assert.ok(envComp.includes('contain: "strict"'), "Orchard backdrop should isolate layout/paint with CSS strict containment");
    assert.ok(envComp.includes("prefers-reduced-motion"), "Environmental animations should respect reduced motion");

    const exerciseSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/exercise/FruitCatcherExercise.tsx"),
      "utf8"
    );
    const rafCalls = exerciseSrc.match(/window\.requestAnimationFrame\(/g) || [];
    assert.equal(rafCalls.length, 2, "Must preserve the single gameplay requestAnimationFrame loop without duplicates");
    assert.equal(
      (envComp.match(/requestAnimationFrame/g) || []).length,
      0,
      "Environmental backdrop should use CSS GPU animations with zero duplicate RAF loops"
    );
    assert.ok(exerciseSrc.includes("isAmbienceEnabled"), "Gentle orchard breeze ambience should be independently muteable");
  });
});
