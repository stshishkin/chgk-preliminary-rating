import { describe, expect, it } from "vitest";

import { rawTechnicalRating } from "../../src/rating/technical-rating";

describe("rawTechnicalRating", () => {
  it("sorts players by rating and applies the six roster weights", () => {
    expect(rawTechnicalRating([600, 1000, 800, 400, 200, 300])).toBeCloseTo(
      1000 + 800 * (5 / 6) + 600 * (2 / 3) + 400 * (1 / 2) + 300 * (1 / 3) + 200 * (1 / 6),
    );
  });

  it("ignores invalid values and players beyond the first six", () => {
    expect(rawTechnicalRating([700, Number.NaN, 100, 600, 500, 400, 300, 200, 1000])).toBeCloseTo(
      1000 + 700 * (5 / 6) + 600 * (2 / 3) + 500 * (1 / 2) + 400 * (1 / 3) + 300 * (1 / 6),
    );
  });

  it("returns zero for an empty roster", () => {
    expect(rawTechnicalRating([])).toBe(0);
  });
});
