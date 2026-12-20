import { expect, it } from "vitest";
import { BG_01, ribbonUniforms } from "../src/domain/ribbon-field";
it("preserves the supplied BG_01 recipe and stable ordering of coincident stops", () => {
  expect(BG_01.colors.map((c) => [c.hex, c.pos])).toEqual([
    ["#FFFFFF", 18],
    ["#78B8F9", 57],
    ["#5667FF", 18],
    ["#4D2FF9", 100],
  ]);
  expect(BG_01).toMatchObject({
    angle: 32,
    softness: 24,
    wave: 14,
    speed: 100,
    motionAmount: 0,
    animated: true,
    seed: 174074637,
    grain: 42,
  });
  const uniforms = ribbonUniforms();
  expect(uniforms.divisions).toEqual([0.18, 0.375, 0.785]);
  expect(uniforms.softness).toBe(0.12);
  expect(uniforms.wave).toBeCloseTo(0.049);
  expect(uniforms.colors[0]).toBeCloseTo(1, 6);
});
