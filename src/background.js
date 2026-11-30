"use strict";

import { browser } from "wxt/browser";
import { BACKGROUND_FETCH_HOSTS } from "./hosts";

const ALLOWED_HOSTS = new Set(BACKGROUND_FETCH_HOSTS);
const memoryCache = new Map();
const TTL_MS = 15 * 60 * 1000;

export function registerBackground() {
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== "CHGK_FETCH_TEXT") return;

    (async () => {
      try {
        const url = new URL(message.url);
        if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
          throw new Error(`Blocked host: ${url.hostname}`);
        }

        const cacheKey = url.toString();
        const cached = memoryCache.get(cacheKey);
        if (!message.force && cached && Date.now() - cached.ts < TTL_MS) {
          sendResponse({ ok: true, text: cached.text, status: 200, cached: true });
          return;
        }

        const response = await fetch(cacheKey, {
          method: "GET",
          credentials: "omit",
          cache: message.force ? "reload" : "default",
          redirect: "follow",
          headers: { "Accept": "application/json,text/html,application/xhtml+xml" }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${cacheKey}`);

        const text = await response.text();
        memoryCache.set(cacheKey, { text, ts: Date.now() });
        sendResponse({ ok: true, text, status: response.status, cached: false });
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message || error) });
      }
    })();

    return true;
  });
}
