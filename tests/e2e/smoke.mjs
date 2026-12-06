import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const targetName = process.argv[2];

const targets = {
  chrome: {
    browserName: "chrome",
    optionsKey: "goog:chromeOptions",
  },
  chromium: {
    browserName: "chrome",
    optionsKey: "goog:chromeOptions",
    binary: "/usr/bin/chromium",
  },
  brave: {
    browserName: "chrome",
    optionsKey: "goog:chromeOptions",
    binary: "/usr/bin/brave-browser",
  },
  edge: {
    browserName: "MicrosoftEdge",
    optionsKey: "ms:edgeOptions",
    binary: "/usr/bin/microsoft-edge",
  },
  opera: {
    browserName: "chrome",
    optionsKey: "goog:chromeOptions",
    binary: "/usr/bin/opera",
    chromiumVersionFile: "/usr/lib/x86_64-linux-gnu/opera-stable/opera",
    enforceWebDriverClassic: true,
    loadExtensionAtStartup: true,
  },
  firefox: {
    browserName: "firefox",
    optionsKey: "moz:firefoxOptions",
  },
};

const target = targets[targetName];

if (!target) {
  throw new Error(
    "Usage: node tests/e2e/smoke.mjs <chrome|chromium|brave|edge|opera|firefox>",
  );
}

const isFirefox = targetName === "firefox";
const browserBinary = process.env.SMOKE_BROWSER_BINARY ?? target.binary;
const detectedBrowserVersion = target.chromiumVersionFile
  ? execFileSync(
      "grep",
      [
        "-aom1",
        "-E",
        "Chrome/[0-9]+(\\.[0-9]+){3}",
        target.chromiumVersionFile,
      ],
      { encoding: "utf8" },
    )
      .trim()
      .replace("Chrome/", "")
  : undefined;
const browserVersion =
  process.env.SMOKE_BROWSER_VERSION ??
  detectedBrowserVersion ??
  (!browserBinary ? "stable" : undefined);

const outputDir = path.join(
  rootDir,
  ".output",
  isFirefox ? "firefox-mv2-e2e" : "chrome-mv3-e2e",
);
const fixture = await readFile(new URL("./fixture.html", import.meta.url));
const chromeProfile =
  !isFirefox
    ? await mkdtemp(path.join(os.tmpdir(), `chgk-smoke-${targetName}-`))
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
  browserName: target.browserName,
  ...(browserVersion && { browserVersion }),
  ...(target.enforceWebDriverClassic
    ? { "wdio:enforceWebDriverClassic": true }
    : { webSocketUrl: true }),
  [target.optionsKey]: isFirefox
    ? {
        args: ["-headless"],
      }
    : {
        ...(browserBinary && { binary: browserBinary }),
        args: [
          "--headless=new",
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--enable-unsafe-extension-debugging",
          "--remote-debugging-pipe",
          `--user-data-dir=${chromeProfile}`,
          ...(target.loadExtensionAtStartup
            ? [
                `--disable-extensions-except=${outputDir}`,
                `--load-extension=${outputDir}`,
              ]
            : []),
        ],
      },
};

let browser;
let extensionId;

try {
  browser = await remote({
    logLevel: process.env.WDIO_LOG_LEVEL ?? "warn",
    capabilities,
  });

  if (!target.loadExtensionAtStartup) {
    extensionId = await browser.installExtension(outputDir);
    assert.ok(extensionId, "The browser did not return an extension id");
  }

  await browser.url(`http://127.0.0.1:${address.port}/tournaments/smoke`);

  const panel = await browser.$("#chgk-prelim-rating-panel");
  await panel.waitForDisplayed({ timeout: 15_000 });
  assert.match(
    await panel.$('[data-role="extensionVersion"]').getText(),
    /^v\d+\.\d+\.\d+$/,
    "The panel should display the version from the extension manifest",
  );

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
  assert.equal(
    await browser.execute((element) => getComputedStyle(element).colorScheme, taken),
    "light",
    "Number inputs should use the extension's light color scheme",
  );
  assert.equal(
    await browser.execute((element) => getComputedStyle(element).appearance, taken),
    "textfield",
    "Number input steppers should stay hidden until hover",
  );
  await taken.moveTo();
  assert.equal(
    await browser.execute((element) => getComputedStyle(element).appearance, taken),
    "auto",
    "Number input steppers should use the native appearance on hover",
  );
  await panel.$('[data-delta="1"]').click();
  await browser.waitUntil(async () => (await taken.getValue()) === "31", {
    timeout: 5_000,
    timeoutMsg: "The +1 control did not update the scenario score",
  });

  if (targetName === "chrome" && extensionId) {
    await browser.url(`chrome-extension://${extensionId}/demo.html`);

    const demoPanel = await browser.$("#chgk-prelim-rating-panel");
    await demoPanel.waitForDisplayed({ timeout: 15_000 });

    assert.match(
      await browser.$("h1").getText(),
      /Открытый демонстрационный синхронный чемпионат/,
    );
    assert.match(
      await browser.$("#demo-note").getText(),
      /Демонстрационная страница расширения/,
    );
    const demoRows = await browser.$$("#teams_table_new tbody tr");
    assert.equal(demoRows.length, 8, "The bundled demo should contain all sample teams");
    assert.equal(
      await demoPanel.$('[data-field="realRgEnabled"]').isSelected(),
      false,
      "The demo must not start remote RG requests automatically",
    );
    await demoPanel.$(".chgk-pr-settings summary").click();
    assert.match(
      await demoPanel.$('[data-role="modelParametersStatus"]').getText(),
      /резервные значения/,
    );
  }

  const capabilitiesUsed = browser.capabilities;
  console.log(
    `Smoke test passed for ${targetName} in ${capabilitiesUsed.browserName} ${capabilitiesUsed.browserVersion ?? "unknown"}`,
  );
} catch (error) {
  if (browser) {
    const resultsDir = path.join(rootDir, "test-results");
    await mkdir(resultsDir, { recursive: true });
    await browser
      .saveScreenshot(path.join(resultsDir, `smoke-${targetName}.png`))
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
