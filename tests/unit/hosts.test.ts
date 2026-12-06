import { describe, expect, it } from "vitest";
import {
  BACKGROUND_FETCH_HOSTS,
  CONTENT_SCRIPT_MATCHES,
  HOST_PERMISSIONS,
  TOURNAMENT_HOSTS,
} from "../../src/hosts";

describe("supported hosts", () => {
  it("runs on the tournament site and both official mirrors", () => {
    expect(TOURNAMENT_HOSTS).toEqual([
      "rating.chgk.info",
      "rating.pecheny.me",
      "rating.pecheny.kz",
    ]);

    for (const host of TOURNAMENT_HOSTS) {
      expect(CONTENT_SCRIPT_MATCHES).toContain(`https://${host}/tournament/*`);
      expect(CONTENT_SCRIPT_MATCHES).toContain(`https://${host}/tournaments/*`);
      expect(HOST_PERMISSIONS).toContain(`https://${host}/*`);
    }
  });

  it("keeps background fetches restricted to known data sources", () => {
    expect(BACKGROUND_FETCH_HOSTS).toEqual(["rating.chgk.gg"]);
    expect(CONTENT_SCRIPT_MATCHES).not.toContain("https://rating.chgk.gg/b/tournament/*");
    expect(HOST_PERMISSIONS).toContain("https://rating.chgk.gg/*");
    expect(BACKGROUND_FETCH_HOSTS).not.toContain("rating.chgk.info");
    expect(BACKGROUND_FETCH_HOSTS).not.toContain("rating.pecheny.me");
    expect(BACKGROUND_FETCH_HOSTS).not.toContain("rating.pecheny.kz");
  });
});
