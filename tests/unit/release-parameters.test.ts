import { describe, expect, it } from "vitest";

import {
  calculateC,
  parseReleasesResponse,
  parseTopTeamRatings,
  selectRatingInterval,
} from "../../src/rating/release-parameters";

const releases = parseReleasesResponse({
  items: [
    { id: 467, date: "2026-12-03", q: 0.37287, updated_at: "2026-11-28T21:10:25Z" },
    { id: 466, date: "2026-11-26", q: 0.37102, updated_at: "2026-11-28T21:08:52Z" },
    { id: 465, date: "2026-11-19", q: 0.36925, updated_at: "2026-11-28T21:07:06Z" },
  ],
});

describe("rating release parameters", () => {
  it("selects the release interval containing the tournament end date", () => {
    expect(selectRatingInterval(releases, { tournamentEndDate: "2026-11-29" })).toEqual({
      baseRelease: releases[1],
      targetRelease: releases[2],
    });
  });

  it("uses the previous release when a tournament ends exactly on release day", () => {
    expect(selectRatingInterval(releases, { tournamentEndDate: "2026-11-26" })).toEqual({
      baseRelease: releases[0],
      targetRelease: releases[1],
    });
  });

  it("treats a manual release date as the base release", () => {
    expect(selectRatingInterval(releases, { baseReleaseDate: "2026-11-26" })).toEqual({
      baseRelease: releases[1],
      targetRelease: releases[2],
    });
  });

  it("calculates C from the top 15 team ratings using the official weights", () => {
    const ratings = [
      23607, 16156, 16134, 16004, 15802,
      15632, 15352, 15120, 15000, 14937,
      14762, 14747, 14715, 14702, 14650,
    ];
    expect(calculateC(ratings)).toBeCloseTo(0.05798009, 8);
  });

  it("extracts and sorts team ratings from an API response", () => {
    const items = Array.from({ length: 15 }, (_, index) => ({ rating: 1000 + index }));
    expect(parseTopTeamRatings({ items })).toEqual(
      Array.from({ length: 15 }, (_, index) => 1014 - index),
    );
  });

  it("rejects responses that cannot produce reliable parameters", () => {
    expect(() => parseReleasesResponse({ items: [{ id: 1, date: "bad", q: 0 }] })).toThrow();
    expect(() => calculateC([1000, 900])).toThrow();
  });
});
