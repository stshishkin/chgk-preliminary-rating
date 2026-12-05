import { browser } from "wxt/browser";
import {
  calculateC,
  FALLBACK_C,
  FALLBACK_Q,
  parseReleasesResponse,
  parseTopTeamRatings,
  selectRatingInterval
} from "./rating/release-parameters";
import { rawTechnicalRating } from "./rating/technical-rating";
import { detectTournamentU, IN_PERSON_U, tournamentUFromTypeName } from "./rating/tournament-type";

export function runContentScript(options) {
  "use strict";

  const demoMode = options?.demoMode === true;
  const EXTENSION_VERSION = browser.runtime.getManifest().version;
  const EXT_ID = "chgk-prelim-rating";
  const TABLE_SELECTOR = "#teams_table_new";
  const CACHE_NS = "chgk-pr-v3";
  const RELEASE_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
  const LIVE_RELEASE_PARAMETERS = !demoMode && import.meta.env.MODE !== "e2e";
  const MONTHS_RU = {
    января: 0, февраля: 1, марта: 2, апреля: 3, мая: 4, июня: 5,
    июля: 6, августа: 7, сентября: 8, октября: 9, ноября: 10, декабря: 11
  };

  const DEFAULTS = {
    q: FALLBACK_Q,
    c: FALLBACK_C,
    parametersMode: "auto",
    uMode: "auto",
    includeUnplayedInField: true,
    targetTeamId: "103759",
    rgOverrides: {},
    releaseDateOverride: "",
    autoResolveAll: true,
    realRgEnabled: true,
    trainingMode: false,
    trainingTeamId: "103759",
    trainingSelectedPlayerIds: [],
    trainingTaken: null
  };

  let settings = { ...DEFAULTS };
  let scenarioTaken = null;
  let rows = [];
  let refreshTimer = null;
  let resolving = false;
  let realRgByTeam = new Map();
  let progress = { done: 0, total: 0, failed: 0 };
  let trainingRoster = null;
  let trainingLoading = false;
  let trainingError = "";
  let modelParameters = {
    q: FALLBACK_Q,
    c: FALLBACK_C,
    source: "fallback",
    baseRelease: null,
    targetRelease: null,
    error: null
  };
  let modelParametersLoading = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function parseNumeric(text) {
    if (text == null) return null;
    const cleaned = String(text).trim().replace(/\u2212/g, "-").replace(",", ".").replace(/[^\d.\-]/g, "");
    if (!cleaned || ["-", ".", "-."].includes(cleaned)) return null;
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
  }

  function formatNumber(value, digits = 0) {
    if (!Number.isFinite(value)) return "—";
    return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
  }

  function signed(value) {
    if (!Number.isFinite(value)) return "—";
    return `${value >= 0 ? "+" : ""}${formatNumber(value, 0)}`;
  }

  function average(values) {
    const finite = values.filter(Number.isFinite);
    return finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : null;
  }

  async function loadSettings() {
    if (demoMode) {
      settings = {
        ...DEFAULTS,
        autoResolveAll: false,
        realRgEnabled: false
      };
      return;
    }
    try {
      const stored = await browser.storage.sync.get(null);
      const legacyManualParameters =
        stored.parametersMode == null &&
        ((Number.isFinite(Number(stored.q)) && Number(stored.q) !== DEFAULTS.q) ||
          (Number.isFinite(Number(stored.c)) && Number(stored.c) !== DEFAULTS.c));
      settings = {
        ...DEFAULTS,
        ...stored,
        parametersMode: stored.parametersMode || (legacyManualParameters ? "manual" : "auto"),
        rgOverrides: { ...DEFAULTS.rgOverrides, ...(stored.rgOverrides || {}) }
      };
    } catch (_) {
      settings = { ...DEFAULTS };
    }
  }

  async function saveSettings() {
    if (demoMode) return;
    try { await browser.storage.sync.set(settings); } catch (_) {}
  }

  function explicitTournamentTypeTexts(root) {
    const texts = [];
    root.querySelectorAll("[data-tournament-type], .tournament-type, #tournament-type, #tournament_type").forEach((element) => {
      texts.push(element.getAttribute("data-tournament-type") || element.textContent || "");
    });

    root.querySelectorAll("dt, th, label, strong, b").forEach((element) => {
      const label = String(element.textContent || "").trim();
      if (!/^тип(?:\s+турнира)?\s*:?$/iu.test(label)) return;
      texts.push(`${label} ${element.nextElementSibling?.textContent || ""} ${element.parentElement?.textContent || ""}`);
    });
    return texts;
  }

  function tournamentContentText(root) {
    const clone = root.cloneNode(true);
    clone.querySelectorAll([
      `#${EXT_ID}-panel`,
      TABLE_SELECTOR,
      "nav",
      "header",
      "footer",
      "aside",
      "form",
      "script",
      "style",
      "select",
      "option",
      '[role="navigation"]',
      ".navbar",
      ".sidebar",
      ".dropdown-menu"
    ].join(",")).forEach((element) => element.remove());
    return String(clone.textContent || "").slice(0, 10000);
  }

  function inferU() {
    const typeElement = document.querySelector("body > main > div.tournament_info > div.underline > div.type");
    const structuredType = tournamentUFromTypeName(typeElement?.textContent || "");
    if (structuredType != null) return structuredType;

    const root = document.querySelector("main") || document.body;
    if (!root) return IN_PERSON_U;

    for (const text of explicitTournamentTypeTexts(root)) {
      const detected = detectTournamentU(text);
      if (detected != null) return detected;
    }

    const evidence = [
      document.querySelector("main h1, h1")?.textContent || "",
      document.title,
      tournamentContentText(root)
    ].join(" ");
    return detectTournamentU(evidence) ?? IN_PERSON_U;
  }

  function currentU() {
    if (settings.uMode === "auto") return inferU();
    const value = Number(settings.uMode);
    return Number.isFinite(value) ? value : 1 / 2;
  }

  function parseRuDateTime(text) {
    if (!text) return null;
    const m = String(text).trim().toLowerCase().match(/(\d{1,2})\s+([а-яё]+)\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/u);
    if (!m || !(m[2] in MONTHS_RU)) return null;
    return { day: Number(m[1]), month: MONTHS_RU[m[2]], year: Number(m[3]), hour: Number(m[4] || 0), minute: Number(m[5] || 0) };
  }

  function computeReleaseFromMoscowLocal(parts) {
    if (!parts) return null;
    const pseudo = new Date(Date.UTC(parts.year, parts.month, parts.day, parts.hour, parts.minute));
    const dow = pseudo.getUTCDay();
    const daysBack = (dow - 4 + 7) % 7;
    let releasePseudo = new Date(Date.UTC(parts.year, parts.month, parts.day - daysBack, 23, 59));
    if (releasePseudo > pseudo) releasePseudo = new Date(releasePseudo.getTime() - 7 * 86400000);
    return formatReleaseDate(releasePseudo);
  }

  function formatReleaseDate(date) {
    const dd = String(date.getUTCDate()).padStart(2, "0");
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}.${mm}.${date.getUTCFullYear()}`;
  }

  function datePartsToIso(parts) {
    if (!parts) return "";
    const mm = String(parts.month + 1).padStart(2, "0");
    const dd = String(parts.day).padStart(2, "0");
    return `${parts.year}-${mm}-${dd}`;
  }

  function releaseDateToIso(ddmmyyyy) {
    const m = ddmmyyyy?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  }

  function isoToReleaseDate(iso) {
    const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
  }

  function fallbackReleaseDate() {
    if (settings.releaseDateOverride) return isoToReleaseDate(settings.releaseDateOverride);
    const spans = [...document.querySelectorAll(".dates .datetime")];
    const end = parseRuDateTime(spans[1]?.textContent || "");
    if (end) return computeReleaseFromMoscowLocal(end);

    const nowMsk = new Date(Date.now() + 3 * 3600000);
    return computeReleaseFromMoscowLocal({
      year: nowMsk.getUTCFullYear(), month: nowMsk.getUTCMonth(), day: nowMsk.getUTCDate(),
      hour: nowMsk.getUTCHours(), minute: nowMsk.getUTCMinutes()
    });
  }

  function inferredReleaseDate() {
    if (settings.releaseDateOverride) return isoToReleaseDate(settings.releaseDateOverride);
    if (modelParameters.baseRelease?.date) return isoToReleaseDate(modelParameters.baseRelease.date);
    return fallbackReleaseDate();
  }

  function tournamentEndIsoDate() {
    const spans = [...document.querySelectorAll(".dates .datetime")];
    const end = parseRuDateTime(spans[1]?.textContent || "");
    if (end) return datePartsToIso(end);

    const nowMsk = new Date(Date.now() + 3 * 3600000);
    return datePartsToIso({
      year: nowMsk.getUTCFullYear(), month: nowMsk.getUTCMonth(), day: nowMsk.getUTCDate()
    });
  }

  function activeQ() {
    return settings.parametersMode === "manual" ? Number(settings.q) : Number(modelParameters.q);
  }

  function activeC() {
    return settings.parametersMode === "manual" ? Number(settings.c) : Number(modelParameters.c);
  }

  function getTable() { return document.querySelector(TABLE_SELECTOR); }

  function getColumnMap(table) {
    const map = {};
    [...table.querySelectorAll("thead tr:last-child th")].forEach((th, domIndex) => {
      const dt = Number(th.dataset.dtColumn);
      if (Number.isFinite(dt)) map[dt] = domIndex;
    });
    return map;
  }

  function extractId(href, kind) {
    const re = kind === "team" ? /\/teams\/(\d+)\/?$/ : /\/players\/(\d+)\/?$/;
    return href?.match(re)?.[1] || null;
  }

  function extractRoster(rosterCell) {
    if (!rosterCell) return [];
    return [...rosterCell.querySelectorAll('a[href*="/players/"]')].map((a) => {
      const id = extractId(a.getAttribute("href") || "", "player");
      const rating = parseNumeric((a.textContent || "").match(/\((\d+)\)\s*$/)?.[1]);
      return { id, rating, name: (a.textContent || "").replace(/\s*\(\d+\)\s*$/, "").trim() };
    }).filter((p) => p.id);
  }

  function parseRows() {
    const table = getTable();
    if (!table) return [];
    const map = getColumnMap(table);
    const idx = { place: map[2], team: map[6], roster: map[9], taken: map[10], d: map[11], rg: map[12], mp: map[13], b: map[14] };

    return [...table.querySelectorAll("tbody tr")].map((tr) => {
      const cells = [...tr.children].filter((el) => el.tagName === "TD");
      const teamCell = cells[idx.team];
      const teamLink = [...(teamCell?.querySelectorAll("a") || [])].find((a) => extractId(a.getAttribute("href") || "", "team"));
      const teamId = extractId(teamLink?.getAttribute("href") || "", "team");
      if (!teamId) return null;
      const roster = extractRoster(cells[idx.roster]);
      return {
        tr, teamId, teamName: (teamLink.textContent || teamId).trim(), roster,
        placeOfficial: parseNumeric(cells[idx.place]?.textContent), taken: parseNumeric(cells[idx.taken]?.textContent),
        officialD: parseNumeric(cells[idx.d]?.textContent), officialRg: parseNumeric(cells[idx.rg]?.textContent),
        officialMp: parseNumeric(cells[idx.mp]?.textContent), officialB: parseNumeric(cells[idx.b]?.textContent),
        rawTechnical: rawTechnicalRating(roster.map((p) => p.rating))
      };
    }).filter(Boolean);
  }

  async function fetchText(url, force = false) {
    const resp = await browser.runtime.sendMessage({ type: "CHGK_FETCH_TEXT", url, force });
    if (!resp?.ok) throw new Error(resp?.error || "fetch failed");
    return resp.text;
  }

  function remoteDoc(html) { return new DOMParser().parseFromString(html, "text/html"); }

  function normalizedText(el) { return (el?.textContent || "").replace(/\s+/g, " ").trim(); }

  function parseFirstNumber(text) {
    if (text == null) return null;
    const m = String(text).replace(/\u00a0/g, " ").match(/[+\-]?\d+(?:[.,]\d+)?/);
    if (!m) return null;
    const value = Number(m[0].replace(",", "."));
    return Number.isFinite(value) ? value : null;
  }

  function plausibleRating(value) {
    return Number.isFinite(value) && value >= 0 && value <= 100000;
  }

  function findReleaseRating(doc, releaseDate) {
    const candidates = [];

    // На rating.chgk.gg в ячейке рейтинга команды может быть текст вида
    // "3056 +155". Нельзя прогонять всю строку через parseNumeric():
    // она превратит её в 3056155. Берём только первое число из ячейки.
    for (const table of doc.querySelectorAll("table")) {
      const headers = [...table.querySelectorAll("thead th")].map((th) => normalizedText(th).toLowerCase());
      const releaseIdx = headers.findIndex((h) => h === "релиз");
      const ratingIdx = headers.findIndex((h) => h === "рейтинг");
      if (releaseIdx < 0 || ratingIdx < 0) continue;

      for (const tr of table.querySelectorAll("tbody tr")) {
        const cells = [...tr.querySelectorAll(":scope > th, :scope > td")];
        const date = normalizedText(cells[releaseIdx]).match(/\b\d{2}\.\d{2}\.\d{4}\b/)?.[0];
        const rating = parseFirstNumber(normalizedText(cells[ratingIdx]));
        if (!date || !plausibleRating(rating)) continue;
        candidates.push({ date, rating });
      }
    }

    // Fallback на случай изменения разметки сайта.
    if (!candidates.length) {
      for (const tr of doc.querySelectorAll("table tr")) {
        const cells = [...tr.querySelectorAll(":scope > th, :scope > td")];
        if (cells.length < 3) continue;
        const date = normalizedText(cells[0]).match(/\b\d{2}\.\d{2}\.\d{4}\b/)?.[0];
        const rating = parseFirstNumber(normalizedText(cells[2]));
        if (!date || !plausibleRating(rating)) continue;
        candidates.push({ date, rating });
      }
    }

    const exact = candidates.find((r) => r.date === releaseDate);
    if (exact) return exact;

    const target = releaseDate.split(".").reverse().join("-");
    return candidates.filter((r) => r.date.split(".").reverse().join("-") <= target)
      .sort((a, b) => b.date.split(".").reverse().join("-").localeCompare(a.date.split(".").reverse().join("-")))[0] || null;
  }

  function extractBasePlayers(doc, html) {
    const found = new Map();
    const addLink = (a) => {
      const id = a?.getAttribute("href")?.match(/\/b\/player\/(\d+)\/?/)?.[1];
      if (!id || found.has(id)) return;
      const name = normalizedText(a) || `Игрок #${id}`;
      found.set(id, { id, name });
    };

    const heading = [...doc.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .find((h) => normalizedText(h).toLowerCase().includes("базовый состав"));

    if (heading) {
      let node = heading.nextElementSibling;
      let guard = 0;
      while (node && guard++ < 30) {
        if (/^H[1-6]$/.test(node.tagName) || node.tagName === "TABLE") break;
        for (const a of node.querySelectorAll('a[href*="/b/player/"]')) addLink(a);
        if (normalizedText(node).toLowerCase().includes("показать все составы")) break;
        node = node.nextElementSibling;
      }
    }

    if (!found.size) {
      const lower = html.toLowerCase();
      const start = lower.indexOf("базовый состав");
      const stop = lower.indexOf("показать все составы", start + 1);
      const chunk = start >= 0 ? html.slice(start, stop > start ? stop : start + 16000) : "";
      const fallbackDoc = remoteDoc(`<div>${chunk}</div>`);
      for (const a of fallbackDoc.querySelectorAll('a[href*="/b/player/"]')) addLink(a);
    }

    return [...found.values()];
  }

  async function cacheGet(key) {
    try { return (await browser.storage.local.get(key))[key] ?? null; } catch (_) { return null; }
  }

  async function cacheSet(key, value) {
    try { await browser.storage.local.set({ [key]: value }); } catch (_) {}
  }

  async function fetchJson(url, force = false) {
    const text = await fetchText(url, force);
    try {
      return JSON.parse(text);
    } catch (_) {
      throw new Error(`Некорректный JSON от ${new URL(url).hostname}.`);
    }
  }

  async function getReleaseCatalog(force = false) {
    const key = `${CACHE_NS}:release-catalog`;
    const cached = await cacheGet(key);
    const cachedAge = Date.now() - Number(cached?.fetchedAt || 0);

    if (!force && cached?.payload && cachedAge >= 0 && cachedAge < RELEASE_CATALOG_TTL_MS) {
      return { releases: parseReleasesResponse(cached.payload), source: "cache", warning: null };
    }

    try {
      const payload = await fetchJson("https://rating.chgk.gg/api/v1/b/releases", force);
      const releases = parseReleasesResponse(payload);
      await cacheSet(key, { fetchedAt: Date.now(), payload });
      return { releases, source: "api", warning: null };
    } catch (error) {
      if (cached?.payload) {
        return {
          releases: parseReleasesResponse(cached.payload),
          source: "cache",
          warning: `Не удалось обновить список релизов: ${String(error?.message || error)}`
        };
      }
      throw error;
    }
  }

  async function resolveAutomaticModelParameters(force = false) {
    const catalog = await getReleaseCatalog(force);
    const selection = settings.releaseDateOverride
      ? { baseReleaseDate: settings.releaseDateOverride }
      : { tournamentEndDate: tournamentEndIsoDate() };
    const interval = selectRatingInterval(catalog.releases, selection);
    if (!interval) throw new Error("Не удалось подобрать пару рейтинговых релизов.");

    const { baseRelease, targetRelease } = interval;
    const key = `${CACHE_NS}:model-parameters:${baseRelease.id}:${targetRelease.id}`;
    const fingerprint = `${baseRelease.updatedAt || ""}|${targetRelease.updatedAt || ""}`;
    const cached = await cacheGet(key);

    if (!force && cached?.fingerprint === fingerprint && Number.isFinite(cached.q) && Number.isFinite(cached.c)) {
      return {
        q: cached.q,
        c: cached.c,
        source: "cache",
        baseRelease,
        targetRelease,
        error: catalog.warning
      };
    }

    try {
      const payload = await fetchJson(
        `https://rating.chgk.gg/api/v1/b/teams/${baseRelease.id}?page=1&page_size=15`,
        force
      );
      const c = calculateC(parseTopTeamRatings(payload));
      const resolved = {
        q: targetRelease.q,
        c,
        fingerprint,
        savedAt: Date.now()
      };
      await cacheSet(key, resolved);
      return {
        q: resolved.q,
        c: resolved.c,
        source: catalog.source === "api" ? "api" : "cache",
        baseRelease,
        targetRelease,
        error: catalog.warning
      };
    } catch (error) {
      if (Number.isFinite(cached?.q) && Number.isFinite(cached?.c)) {
        return {
          q: cached.q,
          c: cached.c,
          source: "cache",
          baseRelease,
          targetRelease,
          error: `Не удалось обновить параметры: ${String(error?.message || error)}`
        };
      }
      throw error;
    }
  }

  async function refreshModelParameters(force = false) {
    const previousBaseDate = modelParameters.baseRelease?.date || null;
    modelParametersLoading = true;

    try {
      if (settings.parametersMode === "manual") {
        modelParameters = {
          q: Number(settings.q) || FALLBACK_Q,
          c: Number(settings.c) || FALLBACK_C,
          source: "manual",
          baseRelease: null,
          targetRelease: null,
          error: null
        };
      } else if (!LIVE_RELEASE_PARAMETERS) {
        modelParameters = {
          q: FALLBACK_Q,
          c: FALLBACK_C,
          source: "fallback",
          baseRelease: null,
          targetRelease: null,
          error: null
        };
      } else {
        modelParameters = await resolveAutomaticModelParameters(force);
      }
    } catch (error) {
      modelParameters = {
        q: FALLBACK_Q,
        c: FALLBACK_C,
        source: "fallback",
        baseRelease: null,
        targetRelease: null,
        error: String(error?.message || error)
      };
    } finally {
      modelParametersLoading = false;
    }

    const nextBaseDate = modelParameters.baseRelease?.date || null;
    if (previousBaseDate && previousBaseDate !== nextBaseDate) {
      realRgByTeam.clear();
      trainingRoster = null;
      trainingError = "";
    }
    render();
  }

  async function getTeamProfile(teamId, releaseDate, force = false) {
    const key = `${CACHE_NS}:team:${releaseDate}:${teamId}`;
    if (!force) {
      const cached = await cacheGet(key);
      if (cached) return cached;
    }
    const html = await fetchText(`https://rating.chgk.gg/b/team/${teamId}/`, force);
    const doc = remoteDoc(html);
    const rr = findReleaseRating(doc, releaseDate);
    const basePlayers = extractBasePlayers(doc, html);
    const profile = {
      teamRating: rr?.rating ?? 0,
      teamRatingRelease: rr?.date || null,
      teamName: normalizedText(doc.querySelector("h1")) || `Команда #${teamId}`,
      basePlayers,
      basePlayerIds: basePlayers.map((p) => p.id)
    };
    await cacheSet(key, profile);
    return profile;
  }

  async function getPlayerRating(playerId, releaseDate, force = false) {
    const key = `${CACHE_NS}:player:${releaseDate}:${playerId}`;
    if (!force) {
      const cached = await cacheGet(key);
      if (Number.isFinite(cached?.rating)) return cached;
    }
    const html = await fetchText(`https://rating.chgk.gg/b/player/${playerId}/`, force);
    const rr = findReleaseRating(remoteDoc(html), releaseDate);
    const value = { rating: rr?.rating ?? 0, release: rr?.date || null };
    await cacheSet(key, value);
    return value;
  }

  async function actualRatingsAtRelease(row, releaseDate, force = false) {
    // Всегда берём рейтинг игрока именно из нужного релиза rating.chgk.gg.
    // Число, показанное рядом с игроком на незавершённой странице турнира,
    // может уже относиться к другому/промежуточному состоянию рейтинга.
    return Promise.all(row.roster.map(async (p) => {
      try {
        const r = await getPlayerRating(p.id, releaseDate, force);
        const releaseRating = plausibleRating(r.rating) ? r.rating : 0;
        return { ...p, releaseRating };
      } catch (_) {
        // Fallback оставляем только как деградацию, чтобы одна недоступная
        // страница игрока не ломала весь расчёт.
        return { ...p, releaseRating: plausibleRating(p.rating) ? p.rating : 0 };
      }
    }));
  }

  async function loadTrainingRoster(force = false) {
    if (trainingLoading) return;
    const teamId = String(settings.trainingTeamId || "").trim();
    const releaseDate = inferredReleaseDate();
    if (!teamId || !/^\d+$/.test(teamId)) {
      trainingError = "Укажите числовой ID команды.";
      trainingRoster = null;
      render();
      return;
    }
    if (!releaseDate) {
      trainingError = "Не удалось определить релиз рейтинга.";
      trainingRoster = null;
      render();
      return;
    }

    trainingLoading = true;
    trainingError = "";
    render();

    try {
      const profile = await getTeamProfile(teamId, releaseDate, force);
      const basePlayers = profile.basePlayers || [];
      if (!basePlayers.length) throw new Error("Не удалось найти базовый состав команды.");

      const players = await Promise.all(basePlayers.map(async (player) => {
        try {
          const rr = await getPlayerRating(player.id, releaseDate, force);
          return { ...player, rating: plausibleRating(rr.rating) ? rr.rating : 0, ratingRelease: rr.release || null };
        } catch (_) {
          return { ...player, rating: 0, ratingRelease: null };
        }
      }));

      trainingRoster = {
        teamId,
        teamName: profile.teamName || `Команда #${teamId}`,
        teamRating: plausibleRating(profile.teamRating) ? profile.teamRating : 0,
        teamRatingRelease: profile.teamRatingRelease || null,
        releaseDate,
        players
      };

      const validIds = new Set(players.map((p) => p.id));
      let selected = (settings.trainingSelectedPlayerIds || []).filter((id) => validIds.has(String(id))).map(String);
      if (!selected.length) {
        selected = [...players]
          .filter((p) => plausibleRating(p.rating) && p.rating > 0)
          .sort((a, b) => b.rating - a.rating)
          .slice(0, 6)
          .map((p) => p.id);
      }
      settings.trainingSelectedPlayerIds = selected.slice(0, 6);
      await saveSettings();
    } catch (e) {
      trainingRoster = null;
      trainingError = `Не удалось загрузить данные rating.chgk.gg: ${String(e?.message || e)}`;
    } finally {
      trainingLoading = false;
      render();
    }
  }

  function selectedTrainingPlayers() {
    if (!trainingRoster) return [];
    const selected = new Set((settings.trainingSelectedPlayerIds || []).map(String));
    return trainingRoster.players.filter((p) => selected.has(String(p.id)));
  }

  function computeTrainingRg() {
    if (!trainingRoster) return { error: trainingError || "Сначала загрузите базовый состав." };
    const selected = selectedTrainingPlayers();
    if (!selected.length) return { error: "Выберите хотя бы одного игрока." };

    const actualRaw = rawTechnicalRating(selected.map((p) => p.rating));
    const baseRaw = rawTechnicalRating(trainingRoster.players.map((p) => p.rating));
    const rt = activeQ() * actualRaw;
    const rb = activeQ() * baseRaw;
    const r = trainingRoster.teamRating;
    const continuous = selected.length >= 3;

    if (!actualRaw) return { error: "Не удалось получить рейтинги выбранных игроков." };

    if (!continuous || !baseRaw || !r) {
      return {
        rg: rt, rt, rb, r, actualRaw, baseRaw,
        source: continuous ? "training-rt-no-base" : "training-rt",
        continuous,
        selected
      };
    }

    const rx = r * actualRaw / baseRaw;
    const lower = 0.5 * r;
    const upper = Math.max(r, rt);
    const rg = Math.min(Math.max(rx, lower), upper);

    return {
      rg, rt, rb, r, rx, lower, upper,
      actualRaw, baseRaw, source: "training-real",
      continuous: true, selected
    };
  }

  async function resolveRealRg(row, force = false) {
    const releaseDate = inferredReleaseDate();
    if (!settings.realRgEnabled || !releaseDate) return null;
    if (Number.isFinite(row.officialRg) && row.officialRg > 0) return { rg: row.officialRg, source: "official", releaseDate };

    const actual = await actualRatingsAtRelease(row, releaseDate, force);
    const actualRaw = rawTechnicalRating(actual.map((p) => p.releaseRating));
    const rt = activeQ() * actualRaw;
    if (!actualRaw) return null;

    const profile = await getTeamProfile(row.teamId, releaseDate, force);
    const baseIds = profile.basePlayerIds || [];
    const teamRating = plausibleRating(profile.teamRating) ? profile.teamRating : 0;

    if (!baseIds.length || !teamRating) {
      return { rg: rt, rt, rb: 0, r: teamRating, actualRaw, baseRaw: 0, source: "rt-no-base", releaseDate, continuous: false };
    }

    const baseSet = new Set(baseIds);
    const actualIds = new Set(actual.map((p) => p.id));
    const baseCount = actual.filter((p) => baseSet.has(p.id)).length;
    const legionnaires = actual.length - baseCount;
    const continuous = baseCount >= 3 && legionnaires < baseCount && legionnaires <= 3;

    if (!continuous) {
      return { rg: rt, rt, rb: null, r: teamRating, actualRaw, baseRaw: null, source: "rt-noncontinuous", releaseDate, continuous, baseCount, legionnaires };
    }

    const actualById = new Map(actual.map((p) => [p.id, p.releaseRating]));
    const baseRatings = await Promise.all(baseIds.map(async (id) => {
      if (actualById.has(id)) return actualById.get(id);
      try {
        const value = (await getPlayerRating(id, releaseDate, force)).rating;
        return plausibleRating(value) ? value : 0;
      } catch (_) {
        return 0;
      }
    }));

    const baseRaw = rawTechnicalRating(baseRatings);
    const rb = activeQ() * baseRaw;
    if (!baseRaw || !rb) {
      return { rg: rt, rt, rb, r: teamRating, actualRaw, baseRaw, source: "rt-zero-rb", releaseDate, continuous };
    }

    const rx = teamRating * actualRaw / baseRaw; // Q сокращается
    const lower = 0.5 * teamRating;
    const upper = Math.max(teamRating, rt);
    const rg = Math.min(Math.max(rx, lower), upper);
    if (!plausibleRating(rg) || !plausibleRating(rt) || !plausibleRating(rb)) {
      throw new Error(`Неправдоподобный рейтинг: R=${teamRating}, RT=${rt}, RB=${rb}, RG=${rg}`);
    }

    return { rg, rt, rb, r: teamRating, rx, lower, upper, actualRaw, baseRaw, source: "real", releaseDate, continuous, baseCount, legionnaires, basePlayers: baseIds.length };
  }

  function estimateRg(row) {
    const override = Number(settings.rgOverrides?.[row.teamId]);
    if (Number.isFinite(override) && override > 0) return { value: override, source: "override" };
    if (Number.isFinite(row.officialRg) && row.officialRg > 0) return { value: row.officialRg, source: "official" };
    const real = realRgByTeam.get(row.teamId);
    if (Number.isFinite(real?.rg) && real.rg > 0) return { value: real.rg, source: real.source === "real" ? "real" : real.source };
    if (row.rawTechnical > 0) return { value: activeQ() * row.rawTechnical, source: "technical" };
    return { value: null, source: "missing" };
  }

  function buildField(targetTeamId, includeUnplayed) {
    return rows.map((row) => ({ ...row, _rg: estimateRg(row) }))
      .filter((row) => Number.isFinite(row._rg.value) && row._rg.value > 0)
      .filter((row) => includeUnplayed || Number.isFinite(row.taken) || row.teamId === targetTeamId)
      .map((row) => ({ ...row, rg: row._rg.value, rgSource: row._rg.source }));
  }

  function priceFunction(fieldSorted) {
    const rgs = fieldSorted.map((row) => row.rg);
    return (position) => {
      if (!Number.isInteger(position) || position < 1 || position > rgs.length) return null;
      let sum = 0;
      for (let j = 0; j < 15 && position - 1 + j < rgs.length; j++) sum += rgs[position - 1 + j] / (2 ** j);
      return activeC() * sum;
    };
  }

  function calculateField(field, targetTeamId, targetTaken) {
    const target = field.find((r) => r.teamId === targetTeamId);
    if (!target) return { error: "Не удалось оценить RG выбранной команды.", fieldCount: field.length };

    const sorted = [...field].sort((a, b) => b.rg - a.rg || a.teamName.localeCompare(b.teamName, "ru"));
    const priceAt = priceFunction(sorted);
    const predPositions = sorted.flatMap((r, i) => Math.abs(r.rg - target.rg) < 1e-9 ? [i + 1] : []);
    const mp = average(predPositions);
    const bp = average(predPositions.map(priceAt));

    const groups = new Map();
    for (const r of field) {
      const score = r.teamId === targetTeamId ? targetTaken : r.taken;
      if (!Number.isFinite(score)) continue;
      if (!groups.has(score)) groups.set(score, []);
      groups.get(score).push(r);
    }

    let next = 1, place = null, b = null;
    for (const score of [...groups.keys()].sort((a, b) => b - a)) {
      const group = groups.get(score);
      const pos = group.map((_, i) => next + i);
      if (group.some((r) => r.teamId === targetTeamId)) {
        place = average(pos);
        b = average(pos.map(priceAt));
        break;
      }
      next += group.length;
    }

    let d1 = null, d2 = null, d = null;
    if (Number.isFinite(b) && Number.isFinite(bp)) {
      const diff = b - bp;
      d1 = diff >= 0 ? diff : 0.5 * diff;
      d2 = 300 * Math.exp((b - 2300) / 350);
      d = currentU() * (d1 + d2);
    }

    return {
      target, fieldCount: field.length,
      playedCount: field.filter((r) => Number.isFinite(r.taken) || r.teamId === targetTeamId).length,
      resolvedRealCount: field.filter((r) => ["real", "official", "override", "training-real"].includes(r.rgSource)).length,
      rg: target.rg, rgSource: target.rgSource, mp, bp, place, b, d1, d2, d, u: currentU()
    };
  }

  function calculate(targetTeamId, targetTaken, includeUnplayed) {
    return calculateField(buildField(targetTeamId, includeUnplayed), targetTeamId, targetTaken);
  }

  function calculateTraining(targetTaken, includeUnplayed) {
    const info = computeTrainingRg();
    if (info.error) return { error: info.error, fieldCount: 0, training: info };

    const syntheticId = "__chgk_training__";
    const teamId = String(settings.trainingTeamId || "");
    const baseField = rows.map((row) => ({ ...row, _rg: estimateRg(row) }))
      .filter((row) => row.teamId !== teamId)
      .filter((row) => Number.isFinite(row._rg.value) && row._rg.value > 0)
      .filter((row) => includeUnplayed || Number.isFinite(row.taken))
      .map((row) => ({ ...row, rg: row._rg.value, rgSource: row._rg.source }));

    baseField.push({
      teamId: syntheticId,
      teamName: `Тренировка: ${trainingRoster?.teamName || teamId}`,
      taken: targetTaken,
      rg: info.rg,
      rgSource: info.source,
      tr: null,
      roster: info.selected || []
    });

    const result = calculateField(baseField, syntheticId, targetTaken);
    result.training = info;
    return result;
  }

  async function resolveSelected(force = false) {
    const row = rows.find((r) => r.teamId === settings.targetTeamId);
    if (!row || Number.isFinite(row.officialRg)) return;
    try {
      const result = await resolveRealRg(row, force);
      if (result) realRgByTeam.set(row.teamId, result);
    } catch (e) {
      realRgByTeam.set(row.teamId, { error: String(e?.message || e), source: "error" });
    }
    render();
  }

  async function resolveAll(force = false) {
    if (resolving || !settings.realRgEnabled) return;
    resolving = true;
    const candidates = rows.filter((r) => !Number.isFinite(r.officialRg) && (force || !Number.isFinite(realRgByTeam.get(r.teamId)?.rg)));
    progress = { done: 0, total: candidates.length, failed: 0 };
    render();

    let cursor = 0;
    const worker = async () => {
      while (cursor < candidates.length) {
        const row = candidates[cursor++];
        try {
          const result = await resolveRealRg(row, force);
          if (result) realRgByTeam.set(row.teamId, result);
          else progress.failed++;
        } catch (e) {
          progress.failed++;
          realRgByTeam.set(row.teamId, { error: String(e?.message || e), source: "error" });
        }
        progress.done++;
        if (progress.done % 2 === 0 || progress.done === progress.total) render();
        await sleep(80);
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, candidates.length) }, worker));
    resolving = false;
    render();
  }

  async function clearRealCache() {
    const all = await browser.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(`${CACHE_NS}:`));
    if (keys.length) await browser.storage.local.remove(keys);
    realRgByTeam.clear();
    progress = { done: 0, total: 0, failed: 0 };
    render();
  }

  function createTextElement(tagName, text, className = "") {
    const element = document.createElement(tagName);
    element.textContent = String(text ?? "");
    if (className) element.className = className;
    return element;
  }

  function createDetailElement(label, value) {
    const element = document.createElement("span");
    element.append(`${label}: `, createTextElement("b", value));
    return element;
  }

  function ensurePanel() {
    let panel = document.getElementById(`${EXT_ID}-panel`);
    if (panel) return panel;
    panel = document.createElement("section");
    panel.id = `${EXT_ID}-panel`;
    panel.innerHTML = `
      <div class="chgk-pr-header"><div><strong>CHGK ≈ Rating</strong><span class="chgk-pr-version" data-role="extensionVersion"></span></div><button class="chgk-pr-icon-btn" data-action="collapse">−</button></div>
      <div class="chgk-pr-body">
        <div class="chgk-pr-mode-tabs">
          <button type="button" data-mode="normal">По команде в таблице</button>
          <button type="button" data-mode="training">Тренировка вне зачёта</button>
        </div>

        <div data-section="normal">
          <label class="chgk-pr-field"><span>Команда</span><select data-field="team"></select></label>
        </div>

        <div class="chgk-pr-trainingbox" data-section="training">
          <div class="chgk-pr-training-head">
            <strong>Виртуальный состав</strong>
            <span data-role="trainingStatus">—</span>
          </div>
          <div class="chgk-pr-teamid-line">
            <label class="chgk-pr-field"><span>ID базовой команды</span><input type="text" inputmode="numeric" data-field="trainingTeamId" placeholder="103759"></label>
            <button type="button" data-action="loadTrainingRoster">Загрузить БС</button>
          </div>
          <div class="chgk-pr-training-summary" data-role="trainingSummary"></div>
          <div class="chgk-pr-player-list" data-role="trainingPlayers"></div>
          <div class="chgk-pr-training-note">Можно выбрать до 6 игроков. Рейтинги берутся для указанного ниже релиза. При ≥3 игроках БС рассчитывается командный RG через R/RB; при 1–2 игроках используется технический RT. Показатель B — это также турнирный балл, который получил бы каждый выбранный игрок в личный рейтинг.</div>
        </div>

        <div class="chgk-pr-field"><span>Сценарий «Взято»</span><div class="chgk-pr-score-line"><button data-delta="-1">−1</button><input type="number" min="0" step="1" data-field="taken"><button data-delta="1">+1</button><button data-delta="2">+2</button></div></div>
        <div class="chgk-pr-metrics">
          <div><span>место</span><strong data-metric="place">—</strong></div><div><span>RG</span><strong data-metric="rg">—</strong></div><div><span>MP</span><strong data-metric="mp">—</strong></div>
          <div><span>BP</span><strong data-metric="bp">—</strong></div><div><span>B</span><strong data-metric="b">—</strong></div><div class="chgk-pr-main"><span>D</span><strong data-metric="d">—</strong></div>
        </div>
        <div class="chgk-pr-realbox"><div><strong>Реальный RG поля</strong><span data-role="realStatus">—</span></div><div class="chgk-pr-progress"><i data-role="progressBar"></i></div><div class="chgk-pr-actions"><button data-action="resolveAll">Загрузить RG всех</button><button data-action="resolveSelected" data-section="normal">RG выбранной</button></div></div>
        <div class="chgk-pr-submetrics" data-role="details"></div><div class="chgk-pr-warning" data-role="warning"></div><div class="chgk-pr-compare" data-role="compare"></div>
        <details class="chgk-pr-settings"><summary>Настройки модели</summary>
          <label class="chgk-pr-field"><span>Параметры Q/C</span><select data-field="parametersMode"><option value="auto">автоматически из rating.chgk.gg</option><option value="manual">задать вручную</option></select></label>
          <div class="chgk-pr-model-status" data-role="modelParametersStatus"></div>
          <label class="chgk-pr-field"><span>Базовый релиз рейтинга</span><input type="date" data-field="releaseDate"></label>
          <label class="chgk-pr-field" data-section="normal"><span>RG выбранной команды (override)</span><input type="number" min="1" step="1" data-field="rgOverride" placeholder="авто"></label>
          <div class="chgk-pr-two"><label class="chgk-pr-field"><span>Q</span><input type="number" min="0" step="0.00001" data-field="q"></label><label class="chgk-pr-field"><span>C</span><input type="number" min="0" step="0.00001" data-field="c"></label></div>
          <label class="chgk-pr-field"><span>Коэффициент U</span><select data-field="uMode"><option value="auto">авто</option><option value="0.5">1/2 — синхрон</option><option value="0.6666666666666666">2/3 — строгий</option><option value="1">1 — очный</option></select></label>
          <label class="chgk-pr-check"><input type="checkbox" data-field="includeUnplayed"><span>Учитывать команды без результата в силе поля</span></label>
          <label class="chgk-pr-check"><input type="checkbox" data-field="realRgEnabled"><span>Использовать восстановленный реальный RG</span></label>
          <label class="chgk-pr-check"><input type="checkbox" data-field="autoResolveAll"><span>Автоматически загружать RG всех видимых команд</span></label>
          <div class="chgk-pr-actions"><button data-action="refresh">Пересчитать</button><button data-action="refreshParameters">Обновить Q/C</button><button data-action="clearOverride" data-section="normal">Сбросить RG override</button><button data-action="clearCache">Сбросить кеш</button><button data-action="copy">Копировать расчёт</button></div>
        </details>
      </div>`;
    panel.querySelector('[data-role="extensionVersion"]').textContent = `v${EXTENSION_VERSION}`;
    document.body.appendChild(panel);
    wirePanel(panel);
    return panel;
  }

  function wirePanel(panel) {
    const q = (sel) => panel.querySelector(sel);

    panel.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", async () => {
      settings.trainingMode = button.dataset.mode === "training";
      if (settings.trainingMode) {
        scenarioTaken = Number.isFinite(Number(settings.trainingTaken)) ? Number(settings.trainingTaken) : null;
        q('[data-field="taken"]').value = Number.isFinite(scenarioTaken) ? scenarioTaken : "";
      } else {
        const row = rows.find((r) => r.teamId === settings.targetTeamId);
        scenarioTaken = Number.isFinite(row?.taken) ? row.taken : null;
        q('[data-field="taken"]').value = Number.isFinite(scenarioTaken) ? scenarioTaken : "";
      }
      await saveSettings();
      render();
      if (settings.trainingMode && !trainingRoster && !trainingLoading) loadTrainingRoster(false);
    }));

    q('[data-field="trainingTeamId"]').addEventListener("change", async (e) => {
      settings.trainingTeamId = String(e.target.value || "").trim();
      settings.trainingSelectedPlayerIds = [];
      trainingRoster = null;
      trainingError = "";
      await saveSettings();
      render();
    });

    q('[data-action="loadTrainingRoster"]').addEventListener("click", () => loadTrainingRoster(true));

    q('[data-role="trainingPlayers"]').addEventListener("change", async (e) => {
      const input = e.target.closest('input[type="checkbox"][data-player-id]');
      if (!input) return;
      const id = String(input.dataset.playerId);
      const selected = new Set((settings.trainingSelectedPlayerIds || []).map(String));
      if (input.checked) {
        if (!selected.has(id) && selected.size >= 6) {
          input.checked = false;
          trainingError = "В расчёт можно выбрать не больше 6 игроков.";
          render();
          return;
        }
        selected.add(id);
      } else {
        selected.delete(id);
      }
      settings.trainingSelectedPlayerIds = [...selected];
      trainingError = "";
      await saveSettings();
      render();
    });
    q('[data-field="team"]').addEventListener("change", async (e) => {
      settings.targetTeamId = e.target.value;
      const row = rows.find((r) => r.teamId === settings.targetTeamId);
      scenarioTaken = Number.isFinite(row?.taken) ? row.taken : null;
      q('[data-field="taken"]').value = Number.isFinite(scenarioTaken) ? scenarioTaken : "";
      q('[data-field="rgOverride"]').value = settings.rgOverrides?.[settings.targetTeamId] || "";
      await saveSettings(); render(); resolveSelected(false);
    });
    q('[data-field="taken"]').addEventListener("input", (e) => {
      scenarioTaken = parseNumeric(e.target.value);
      if (settings.trainingMode) settings.trainingTaken = scenarioTaken;
      render();
    });
    q('[data-field="taken"]').addEventListener("change", () => { if (settings.trainingMode) saveSettings(); });
    panel.querySelectorAll("[data-delta]").forEach((b) => b.addEventListener("click", () => {
      scenarioTaken = Math.max(0, (Number.isFinite(scenarioTaken) ? scenarioTaken : 0) + Number(b.dataset.delta));
      q('[data-field="taken"]').value = scenarioTaken;
      if (settings.trainingMode) {
        settings.trainingTaken = scenarioTaken;
        saveSettings();
      }
      render();
    }));
    q('[data-field="parametersMode"]').addEventListener("change", async (e) => {
      settings.parametersMode = e.target.value === "manual" ? "manual" : "auto";
      realRgByTeam.clear();
      trainingRoster = null;
      trainingError = "";
      await saveSettings();
      await refreshModelParameters(settings.parametersMode === "auto");
      populateInputs(panel);
      render();
      if (settings.autoResolveAll) resolveAll(false);
      if (settings.trainingMode) loadTrainingRoster(false);
    });
    q('[data-field="q"]').addEventListener("change", async (e) => { if (settings.parametersMode === "manual" && Number(e.target.value) > 0) settings.q = Number(e.target.value); realRgByTeam.clear(); await saveSettings(); await refreshModelParameters(false); render(); if (settings.autoResolveAll) resolveAll(false); });
    q('[data-field="c"]').addEventListener("change", async (e) => { if (settings.parametersMode === "manual" && Number(e.target.value) > 0) settings.c = Number(e.target.value); await saveSettings(); await refreshModelParameters(false); render(); });
    q('[data-field="uMode"]').addEventListener("change", async (e) => { settings.uMode = e.target.value; await saveSettings(); render(); });
    q('[data-field="includeUnplayed"]').addEventListener("change", async (e) => { settings.includeUnplayedInField = e.target.checked; await saveSettings(); render(); });
    q('[data-field="realRgEnabled"]').addEventListener("change", async (e) => { settings.realRgEnabled = e.target.checked; await saveSettings(); render(); if (e.target.checked) resolveAll(false); });
    q('[data-field="autoResolveAll"]').addEventListener("change", async (e) => { settings.autoResolveAll = e.target.checked; await saveSettings(); if (e.target.checked) resolveAll(false); });
    q('[data-field="releaseDate"]').addEventListener("change", async (e) => {
      settings.releaseDateOverride = e.target.value;
      realRgByTeam.clear();
      trainingRoster = null;
      trainingError = "";
      await saveSettings();
      await refreshModelParameters(true);
      populateInputs(panel);
      render();
      if (settings.autoResolveAll) resolveAll(false);
      if (settings.trainingMode) loadTrainingRoster(false);
    });
    q('[data-field="rgOverride"]').addEventListener("change", async (e) => { settings.rgOverrides = { ...(settings.rgOverrides || {}) }; const v = Number(e.target.value); if (v > 0) settings.rgOverrides[settings.targetTeamId] = v; else delete settings.rgOverrides[settings.targetTeamId]; await saveSettings(); render(); });
    q('[data-action="resolveAll"]').addEventListener("click", () => resolveAll(true));
    q('[data-action="resolveSelected"]').addEventListener("click", () => resolveSelected(true));
    q('[data-action="refresh"]').addEventListener("click", () => refreshFromPage(true));
    q('[data-action="clearOverride"]').addEventListener("click", async () => { settings.rgOverrides = { ...(settings.rgOverrides || {}) }; delete settings.rgOverrides[settings.targetTeamId]; q('[data-field="rgOverride"]').value = ""; await saveSettings(); render(); });
    q('[data-action="refreshParameters"]').addEventListener("click", async () => {
      await refreshModelParameters(true);
      populateInputs(panel);
      realRgByTeam.clear();
      trainingRoster = null;
      if (settings.autoResolveAll) resolveAll(false);
      if (settings.trainingMode) loadTrainingRoster(false);
    });
    q('[data-action="clearCache"]').addEventListener("click", async () => {
      await clearRealCache();
      await refreshModelParameters(true);
      populateInputs(panel);
      if (settings.autoResolveAll) resolveAll(true);
    });
    q('[data-action="copy"]').addEventListener("click", async (e) => {
      const result = settings.trainingMode
        ? calculateTraining(scenarioTaken, settings.includeUnplayedInField)
        : calculate(settings.targetTeamId, scenarioTaken, settings.includeUnplayedInField);
      const real = settings.trainingMode ? computeTrainingRg() : (realRgByTeam.get(settings.targetTeamId) || null);
      await navigator.clipboard.writeText(JSON.stringify({
        tournament: location.href,
        release: inferredReleaseDate(),
        mode: settings.trainingMode ? "training" : "normal",
        teamId: settings.trainingMode ? settings.trainingTeamId : settings.targetTeamId,
        selectedPlayers: settings.trainingMode ? selectedTrainingPlayers() : undefined,
        taken: scenarioTaken,
        modelParameters: {
          q: activeQ(),
          c: activeC(),
          source: modelParameters.source,
          baseRelease: modelParameters.baseRelease?.date || inferredReleaseDate(),
          targetRelease: modelParameters.targetRelease?.date || null
        },
        result,
        realRg: real
      }, null, 2));
      const old = e.target.textContent;
      e.target.textContent = "Скопировано";
      setTimeout(() => e.target.textContent = old, 1200);
    });
    q('[data-action="collapse"]').addEventListener("click", (e) => { panel.classList.toggle("chgk-pr-collapsed"); e.target.textContent = panel.classList.contains("chgk-pr-collapsed") ? "+" : "−"; });
  }

  function refreshTeamOptions(panel) {
    const select = panel.querySelector('[data-field="team"]');
    const prev = settings.targetTeamId;
    const options = [...rows]
      .sort((a, b) => (a.placeOfficial ?? 999999) - (b.placeOfficial ?? 999999) || a.teamName.localeCompare(b.teamName, "ru"))
      .map((row) => {
        const option = createTextElement("option", `${row.teamName} (#${row.teamId})`);
        option.value = row.teamId;
        return option;
      });
    select.replaceChildren(...options);
    const ids = new Set(rows.map((r) => r.teamId));
    settings.targetTeamId = ids.has(prev) ? prev : ids.has("103759") ? "103759" : rows[0]?.teamId;
    if (settings.targetTeamId) select.value = settings.targetTeamId;
  }

  function populateInputs(panel) {
    const manualParameters = settings.parametersMode === "manual";
    panel.querySelector('[data-field="parametersMode"]').value = manualParameters ? "manual" : "auto";
    panel.querySelector('[data-field="q"]').value = activeQ();
    panel.querySelector('[data-field="c"]').value = activeC();
    panel.querySelector('[data-field="q"]').disabled = !manualParameters;
    panel.querySelector('[data-field="c"]').disabled = !manualParameters;
    panel.querySelector('[data-field="uMode"]').value = settings.uMode;
    panel.querySelector('[data-field="includeUnplayed"]').checked = settings.includeUnplayedInField;
    panel.querySelector('[data-field="realRgEnabled"]').checked = settings.realRgEnabled;
    panel.querySelector('[data-field="autoResolveAll"]').checked = settings.autoResolveAll;
    panel.querySelector('[data-field="releaseDate"]').value = settings.releaseDateOverride || releaseDateToIso(inferredReleaseDate());
    panel.querySelector('[data-field="rgOverride"]').value = settings.rgOverrides?.[settings.targetTeamId] || "";
    panel.querySelector('[data-field="trainingTeamId"]').value = settings.trainingTeamId || "103759";
  }

  function renderModelParametersUi(panel) {
    const status = panel.querySelector('[data-role="modelParametersStatus"]');
    if (!status) return;
    if (modelParametersLoading) {
      status.textContent = "Загружаю параметры рейтингового интервала…";
      status.classList.remove("is-warning");
      return;
    }

    const source = ({
      api: "API rating.chgk.gg",
      cache: "кеш",
      manual: "ручные значения",
      fallback: "резервные значения"
    })[modelParameters.source] || modelParameters.source;
    const bits = [
      `Q=${formatNumber(activeQ(), 5)}`,
      `C=${formatNumber(activeC(), 5)}`,
      source
    ];
    if (modelParameters.baseRelease?.date && modelParameters.targetRelease?.date) {
      bits.push(
        `${isoToReleaseDate(modelParameters.baseRelease.date)} → ${isoToReleaseDate(modelParameters.targetRelease.date)}`
      );
    }
    status.textContent = bits.join(" · ") + (modelParameters.error ? ` · ${modelParameters.error}` : "");
    status.classList.toggle("is-warning", modelParameters.source === "fallback" || !!modelParameters.error);
  }

  function renderModeUi(panel) {
    panel.querySelectorAll('[data-section="normal"]').forEach((el) => {
      el.style.display = settings.trainingMode ? "none" : "";
    });
    panel.querySelectorAll('[data-section="training"]').forEach((el) => {
      el.style.display = settings.trainingMode ? "" : "none";
    });
    panel.querySelectorAll("[data-mode]").forEach((button) => {
      const active = (button.dataset.mode === "training") === !!settings.trainingMode;
      button.classList.toggle("is-active", active);
    });
  }

  function renderTrainingRosterUi(panel) {
    const status = panel.querySelector('[data-role="trainingStatus"]');
    const summary = panel.querySelector('[data-role="trainingSummary"]');
    const list = panel.querySelector('[data-role="trainingPlayers"]');

    if (trainingLoading) {
      status.textContent = "загрузка…";
      summary.textContent = `Релиз: ${inferredReleaseDate() || "—"}`;
      list.replaceChildren(createTextElement("div", "Загружаю базовый состав и рейтинги игроков…", "chgk-pr-muted"));
      return;
    }

    if (!trainingRoster) {
      status.textContent = trainingError ? "ошибка" : "не загружен";
      summary.textContent = trainingError || `Релиз: ${inferredReleaseDate() || "—"}`;
      list.replaceChildren(createTextElement("div", "Нажмите «Загрузить БС», затем отметьте игроков тренировочного состава.", "chgk-pr-muted"));
      return;
    }

    const selected = new Set((settings.trainingSelectedPlayerIds || []).map(String));
    const info = computeTrainingRg();
    status.textContent = `${selected.size}/${trainingRoster.players.length}`;

    const summaryBits = [
      `R=${formatNumber(trainingRoster.teamRating, 0)}`,
      `релиз ${trainingRoster.teamRatingRelease || trainingRoster.releaseDate || "—"}`
    ];
    if (!info.error) {
      summaryBits.push(`RT≈${formatNumber(info.rt, 0)}`);
      if (Number.isFinite(info.rb) && info.rb > 0) summaryBits.push(`RB≈${formatNumber(info.rb, 0)}`);
      summaryBits.push(`RG≈${formatNumber(info.rg, 0)}`);
    }
    summary.replaceChildren(createTextElement("b", trainingRoster.teamName));
    summaryBits.forEach((bit) => summary.append(" · ", bit));

    const playerElements = [...trainingRoster.players]
      .sort((a, b) => (b.rating || 0) - (a.rating || 0))
      .map((player) => {
        const label = document.createElement("label");
        label.className = "chgk-pr-player";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.playerId = String(player.id);
        checkbox.checked = selected.has(String(player.id));
        label.append(
          checkbox,
          createTextElement("span", player.name, "chgk-pr-player-name"),
          createTextElement("b", formatNumber(player.rating, 0))
        );
        return label;
      });
    list.replaceChildren(...playerElements);
  }

  function sourceLabel(source) {
    return ({
      real: "реальный",
      official: "официальный",
      override: "override",
      technical: "Q×RT",
      "rt-no-base": "RT (без базы)",
      "rt-noncontinuous": "RT (нет преемственности)",
      "rt-zero-rb": "RT (RB=0)",
      "training-real": "виртуальный RG",
      "training-rt": "виртуальный RT (<3 игроков)",
      "training-rt-no-base": "виртуальный RT (нет R/RB)"
    })[source] || source || "—";
  }

  function render() {
    const panel = ensurePanel();
    if (!rows.length) return;

    renderModelParametersUi(panel);
    renderModeUi(panel);
    renderTrainingRosterUi(panel);

    const targetRow = rows.find((r) => r.teamId === settings.targetTeamId) || rows[0];
    if (!Number.isFinite(scenarioTaken)) {
      scenarioTaken = Number.isFinite(targetRow?.taken) ? targetRow.taken : null;
      panel.querySelector('[data-field="taken"]').value = Number.isFinite(scenarioTaken) ? scenarioTaken : "";
    }

    const result = settings.trainingMode
      ? calculateTraining(scenarioTaken, settings.includeUnplayedInField)
      : calculate(settings.targetTeamId, scenarioTaken, settings.includeUnplayedInField);

    const set = (name, value) => {
      const el = panel.querySelector(`[data-metric="${name}"]`);
      if (el) el.textContent = value;
    };

    if (result.error) {
      ["place", "rg", "mp", "bp", "b", "d"].forEach((name) => set(name, "—"));
      panel.querySelector('[data-role="details"]').replaceChildren(
        createDetailElement("релиз", inferredReleaseDate() || "—")
      );
      panel.querySelector('[data-role="warning"]').textContent = result.error;
    } else {
      set("place", formatNumber(result.place, result.place % 1 ? 1 : 0));
      set("rg", formatNumber(result.rg, 0));
      set("mp", formatNumber(result.mp, result.mp % 1 ? 1 : 0));
      set("bp", formatNumber(result.bp, 0));
      set("b", formatNumber(result.b, 0));
      set("d", signed(result.d));

      const trainingInfo = result.training;
      const details = [
        createDetailElement("релиз", inferredReleaseDate() || "—"),
        createDetailElement("поле", result.fieldCount),
        createDetailElement("сыграло", result.playedCount),
        createDetailElement("real RG", `${result.resolvedRealCount}/${result.fieldCount}`),
        createDetailElement("источник RG", sourceLabel(result.rgSource)),
        createDetailElement("Q/C", modelParameters.source),
        createDetailElement("U", formatNumber(result.u, 3))
      ];
      if (settings.trainingMode && trainingInfo?.selected) {
        details.push(createDetailElement("игроков", trainingInfo.selected.length));
      }
      panel.querySelector('[data-role="details"]').replaceChildren(...details);

      const warnings = [];
      if (modelParameters.source === "fallback") {
        warnings.push(`Параметры релиза недоступны; используются резервные Q=${formatNumber(activeQ(),5)} и C=${formatNumber(activeC(),5)}.`);
      } else if (modelParameters.error) {
        warnings.push(`Используются параметры из кеша. ${modelParameters.error}`);
      }
      if (!settings.trainingMode) {
        const selectedReal = realRgByTeam.get(settings.targetTeamId);
        if (result.rgSource === "technical") {
          warnings.push(selectedReal?.error
            ? "Точные данные rating.chgk.gg недоступны; используется техническая оценка RG по составу на странице."
            : "RG выбранной команды пока приблизительный: загрузите реальные RG.");
        }
        if (selectedReal?.source === "real") warnings.push(`R=${formatNumber(selectedReal.r,0)}, RT≈${formatNumber(selectedReal.rt,0)}, RB≈${formatNumber(selectedReal.rb,0)}, RX≈${formatNumber(selectedReal.rx,0)}.`);
        if (selectedReal?.source === "rt-noncontinuous") warnings.push(`Состав не проходит критерий преемственности: базовых ${selectedReal.baseCount}, легионеров ${selectedReal.legionnaires}; используется RT.`);
        if (selectedReal?.error) warnings.push(`Ошибка загрузки: ${selectedReal.error}`);
      } else {
        const info = result.training;
        if (trainingError) warnings.push(trainingError);
        if (info?.source === "training-real") {
          warnings.push(`Виртуальный состав: R=${formatNumber(info.r,0)}, RT≈${formatNumber(info.rt,0)}, RB≈${formatNumber(info.rb,0)}, RX≈${formatNumber(info.rx,0)}, RG≈${formatNumber(info.rg,0)}.`);
        }
        if (info?.source === "training-rt") {
          warnings.push("Выбрано меньше 3 игроков БС: по правилам преемственность отсутствует, поэтому используется технический RT.");
        }
        if (info?.source === "training-rt-no-base") {
          warnings.push("Не удалось восстановить R/RB базовой команды; используется технический RT.");
        }
        if (rows.some((r) => r.teamId === String(settings.trainingTeamId))) {
          warnings.push("Эта команда уже есть в таблице турнира: в тренировочном режиме её реальная строка заменена виртуальной, чтобы не считать команду дважды.");
        }
      }
      panel.querySelector('[data-role="warning"]').textContent = warnings.join(" ");
    }

    rows.forEach((r) => r.tr.classList.toggle(
      "chgk-pr-target-row",
      !settings.trainingMode && r.teamId === settings.targetTeamId
    ));

    const status = panel.querySelector('[data-role="realStatus"]');
    const resolved = result.error ? 0 : result.resolvedRealCount;
    const fieldCount = result.error ? 0 : result.fieldCount;
    status.textContent = resolving ? `${progress.done}/${progress.total}, ошибок ${progress.failed}` : `${resolved}/${fieldCount}`;
    const pct = progress.total ? Math.round(progress.done / progress.total * 100) : (resolving ? 0 : 100);
    panel.querySelector('[data-role="progressBar"]').style.width = `${pct}%`;

    const opposite = settings.trainingMode
      ? calculateTraining(scenarioTaken, !settings.includeUnplayedInField)
      : calculate(settings.targetTeamId, scenarioTaken, !settings.includeUnplayedInField);

    panel.querySelector('[data-role="compare"]').textContent =
      !result.error && !opposite.error && Number.isFinite(opposite.d) && opposite.fieldCount !== result.fieldCount
        ? `Чувствительность поля: текущий режим ${signed(result.d)}; ${settings.includeUnplayedInField ? "только сыгравшие" : "все видимые"} ${signed(opposite.d)}.`
        : "";
  }

  async function refreshFromPage(forceScenarioReset = false) {
    const parsed = parseRows();
    if (!parsed.length) return;
    rows = parsed;
    const panel = ensurePanel();
    refreshTeamOptions(panel); populateInputs(panel);
    const selected = rows.find((r) => r.teamId === settings.targetTeamId);
    if (forceScenarioReset || !Number.isFinite(scenarioTaken)) {
      if (settings.trainingMode) {
        scenarioTaken = Number.isFinite(Number(settings.trainingTaken)) ? Number(settings.trainingTaken) : null;
      } else {
        scenarioTaken = Number.isFinite(selected?.taken) ? selected.taken : null;
      }
      panel.querySelector('[data-field="taken"]').value = Number.isFinite(scenarioTaken) ? scenarioTaken : "";
    }
    render();
    await resolveSelected(false);
    if (settings.autoResolveAll) resolveAll(false);
    if (settings.trainingMode && !trainingRoster && !trainingLoading) loadTrainingRoster(false);
  }

  function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => refreshFromPage(false), 350); }

  async function init() {
    await loadSettings();
    for (let i = 0; i < 40 && !getTable(); i++) await sleep(250);
    if (!getTable()) return;
    await refreshModelParameters(false);
    await refreshFromPage(true);
    const tbody = getTable()?.querySelector("tbody");
    if (tbody) new MutationObserver(scheduleRefresh).observe(tbody, { childList: true, subtree: true });
  }

  init().catch((e) => console.error(`[CHGK prelim v${EXTENSION_VERSION}]`, e));
}
