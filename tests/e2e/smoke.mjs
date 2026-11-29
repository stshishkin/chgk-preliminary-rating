import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const browserName = process.argv[2];

if (!new Set(["chrome", "firefox"]).has(browserName)) {
  throw new Error("Usage: node tests/e2e/smoke.mjs <chrome|firefox>");
}

const outputDir = path.join(
  rootDir,
  ".output",
  browserName === "chrome" ? "chrome-mv3-e2e" : "firefox-mv2-e2e",
);
const fixture = await readFile(new URL("./fixture.html", import.meta.url));
const chromeProfile =
  browserName === "chrome"
    ? await mkdtemp(path.join(os.tmpdir(), "chgk-smoke-chrome-"))
    : null;

const server = http.createServer((request, response) => {
  if (request.url === "/tournaments/smoke") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(fixture);
    return;
  }

  response.writeHead(404);
  response.end("Not found");
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});

const address = server.address();
if (!address || typeof address === "string") throw new Error("Fixture server did not start");

const capabilities = {
  browserName,
  browserVersion: process.env.SMOKE_BROWSER_VERSION ?? "stable",
  webSocketUrl: true,
  ...(browserName === "chrome"
    ? {
        "goog:chromeOptions": {
          args: [
            "--headless=new",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--enable-unsafe-extension-debugging",
            "--remote-debugging-pipe",
            `--user-data-dir=${chromeProfile}`,
          ],
        },
      }
    : {
        "moz:firefoxOptions": {
          args: ["-headless"],
        },
      }),
};

let browser;
let extensionId;

try {
  browser = await remote({
    logLevel: process.env.WDIO_LOG_LEVEL ?? "warn",
    capabilities,
  });

  extensionId = await browser.installExtension(outputDir);
  assert.ok(extensionId, "The browser did not return an extension id");

  await browser.url(`http://127.0.0.1:${address.port}/tournaments/smoke`);

  const panel = await browser.$("#chgk-prelim-rating-panel");
  await panel.waitForDisplayed({ timeout: 15_000 });

  assert.equal(
    await panel.$(".chgk-pr-header strong").getText(),
    "CHGK ≈ Rating",
  );
  assert.match(
    await panel.$('[data-field="team"]').getText(),
    /Smoke Team \(#103759\)/,
  );

  await panel.$(".chgk-pr-settings summary").click();
  assert.equal(await panel.$('[data-field="parametersMode"]').getValue(), "auto");
  assert.match(
    await panel.$('[data-role="modelParametersStatus"]').getText(),
    /Q=0[.,]36624.*C=0[.,]06010.*резервные значения/,
  );
  assert.equal(await panel.$('[data-field="q"]').isEnabled(), false);
  assert.equal(await panel.$('[data-field="c"]').isEnabled(), false);
  assert.match(await panel.$('[data-role="details"]').getText(), /U:\s*1[.,]000/);

  const rating = await panel.$('[data-metric="rg"]').getText();
  const delta = await panel.$('[data-metric="d"]').getText();
  assert.notEqual(rating, "—", "RG was not calculated");
  assert.notEqual(delta, "—", "D was not calculated");

  const taken = await panel.$('[data-field="taken"]');
  assert.equal(await taken.getValue(), "30");
  await panel.$('[data-delta="1"]').click();
  await browser.waitUntil(async () => (await taken.getValue()) === "31", {
    timeout: 5_000,
    timeoutMsg: "The +1 control did not update the scenario score",
  });

  const capabilitiesUsed = browser.capabilities;
  console.log(
    `Smoke test passed in ${capabilitiesUsed.browserName} ${capabilitiesUsed.browserVersion ?? "unknown"}`,
  );
} catch (error) {
  if (browser) {
    const resultsDir = path.join(rootDir, "test-results");
    await mkdir(resultsDir, { recursive: true });
    await browser
      .saveScreenshot(path.join(resultsDir, `smoke-${browserName}.png`))
      .catch(() => {});
  }
  throw error;
} finally {
  if (browser && extensionId) {
    await browser.uninstallExtension(extensionId).catch(() => {});
  }
  if (browser) await browser.deleteSession().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  if (chromeProfile) await rm(chromeProfile, { recursive: true, force: true });
}
