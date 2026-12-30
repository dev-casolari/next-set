import { DEFAULT_FILTERS, catalogOptions, formatDuration, normalizeApproxDuration, selectSet } from "./selection.js";
import { SetPlayer } from "./player.js";
import { createAnalytics } from "./analytics.js";

const $ = id => document.getElementById(id);
const ui = Object.fromEntries(["genre", "duration", "year", "reset", "only-curated", "next", "reload", "frame-message", "frame-message-title", "frame-message-detail", "loader", "player-frame", "player-error", "set-title", "metadata", "genres", "set-duration", "set-year", "catalog-total", "selection-note", "announcement", "play-hint", "set-eyebrow"].map(id => [id, $(id)]));
const state = { catalog: [], curated: false, filters: { ...DEFAULT_FILTERS }, currentVideoId: null, catalogStatus: "loading", playerStatus: "idle", selectionVersion: 0, candidates: 0, item: null };
let catalogController;
let catalogVersion = 0;
const preview = document.body.dataset.preview === "true";
// Enabled only on production hostnames (see analytics.js) and never in preview.
const analytics = createAnalytics({ enabled: preview ? false : undefined });
analytics.sessionStart({
  viewport_bucket: window.innerWidth < 768 ? "mobile" : window.innerWidth < 1200 ? "tablet" : "desktop",
  language: navigator.language,
});
analytics.startHeartbeat();
$("demo-notice").hidden = !preview;
// Static previews contain one snapshot; only the connected app can switch sheets.
ui["only-curated"].disabled = preview;
if (preview) ui["only-curated"].title = "Catalog switching is available in the connected app.";

function announce(message) { ui.announcement.textContent = message; }
function controls() {
  const disabled = state.catalogStatus !== "ready";
  for (const key of ["genre", "duration", "year", "reset"]) ui[key].disabled = disabled;
  ui.next.disabled = disabled || state.candidates < 2 || state.playerStatus === "loading";
}
function frame(title, detail, loading = false, reload = false) {
  ui["frame-message"].hidden = false;
  ui["frame-message-title"].textContent = title;
  ui["frame-message-detail"].textContent = detail;
  ui.loader.hidden = !loading;
  ui.reload.hidden = !reload;
  ui["player-frame"].setAttribute("aria-busy", String(loading));
}

const player = new SetPlayer($("youtube-player"), ({ status, message, version, code, currentTime, duration }) => {
  if (version !== state.selectionVersion) return;
  if (status === "playing") analytics.playerPlay({ currentTime, duration });
  else if (status === "paused") analytics.playerPause({ currentTime, duration });
  else if (status === "progress") analytics.playerProgress({ currentTime, duration });
  else if (status === "buffering") analytics.playerBuffering();
  else if (status === "ended") analytics.playerEnded({ currentTime, duration });
  else if (status === "ready") analytics.playerReady();
  else if (status === "error") analytics.playerError(code ?? "load_error");
  if (["progress", "buffering", "player_error"].includes(status)) return;
  state.playerStatus = status;
  ui["player-frame"].setAttribute("aria-busy", String(status === "loading"));
  ui["player-error"].hidden = status !== "error";
  ui["player-error"].textContent = status === "error" ? message : "";
  if (status === "loading") frame("Loading player", "The video will only start when you press Play.", true);
  else if (status === "error" && !$("youtube-player").querySelector("iframe")) frame("Player unavailable", "You can choose another set or change the filters.");
  else ui["frame-message"].hidden = true;
  if (status === "error") announce(message);
  else if (status === "ready") announce(`${state.item.title}. ${state.candidates} sets available. Press Play to listen.`);
  controls();
});

function renderItem(item) {
  ui.metadata.hidden = !item;
  ui["play-hint"].hidden = !item;
  ui["set-eyebrow"].hidden = !item;
  if (!item) return;
  ui["set-title"].textContent = item.title;
  const tags = item.genres.map(genre => {
    const tag = document.createElement("span");
    tag.className = "genre-tag";
    tag.textContent = genre;
    return tag;
  });
  if (item.event_type) {
    const eventType = document.createElement("span");
    eventType.className = "genre-tag event-type-tag";
    eventType.textContent = item.event_type;
    ui.genres.replaceChildren(eventType, ...tags);
  } else {
    ui.genres.replaceChildren(...tags);
  }
  ui["set-duration"].textContent = formatDuration(item.duration_minutes);
  ui["set-year"].textContent = String(item.year);
}

async function select(trigger = "initial") {
  if (state.catalogStatus !== "ready") return;
  const version = ++state.selectionVersion;
  const result = selectSet(state.catalog, state.filters, state.currentVideoId);
  state.candidates = result.count;
  state.item = result.item;
  state.currentVideoId = result.item?.youtube_id ?? null;
  if (result.item) {
    analytics.setImpression(result.item, {
      trigger, curated: state.curated, candidates: result.count, filters: state.filters,
    });
  } else {
    analytics.noResults({ trigger, curated: state.curated, filters: state.filters });
  }
  state.playerStatus = result.item ? "loading" : "idle";
  ui["selection-note"].textContent = result.count === 1 ? "Only one DJ set available with these filters" : "";
  ui["player-error"].hidden = true;
  renderItem(result.item);
  controls();
  if (!result.item) {
    player.clear(version);
    ui["set-title"].textContent = "Try another combination.";
    frame("No DJ set matches the selected filters", "Modify the filters or reset them to start over.");
    announce("No DJ set matches the selected filters");
    return;
  }
  announce(`Loading ${result.item.title}. ${result.count === 1 ? "Only one DJ set available with these filters." : ""}`);
  await player.replace(result.item.youtube_id, version);
}

function updateFilters(trigger = "filter") {
  state.filters = { genre: ui.genre.value || null, duration: ui.duration.value, year: ui.year.value ? Number(ui.year.value) : null };
  return select(trigger);
}
function optionLabel(label, count) { return `${label} (${count})`; }
function reset() {
  analytics.resetFilters();
  ui.genre.value = ""; ui.duration.value = "all"; ui.year.value = "";
  return updateFilters("reset");
}
function fillOptions() {
  const options = catalogOptions(state.catalog);
  ui.genre.replaceChildren(new Option("All genres", ""), ...options.genres.map(genre =>
    new Option(optionLabel(genre, options.genreCounts.get(genre.toLowerCase())), genre)));
  ui.duration.replaceChildren(new Option("Any duration", "all"),
    ...options.durations.map(duration => {
      const key = normalizeApproxDuration(duration);
      return new Option(optionLabel(duration, options.durationCounts.get(key)), key);
    }));
  ui.year.replaceChildren(new Option("All years", ""), ...options.years.map(y =>
    new Option(optionLabel(String(y), options.yearCounts.get(y)), String(y))));
}

function validCatalog(data) {
  return data && typeof data.fetched_at === "string" && Array.isArray(data.items) && data.items.every(item =>
    /^[A-Za-z0-9_-]{11}$/.test(item.youtube_id) && typeof item.title === "string" && item.title.trim() &&
    (item.event_type === null || item.event_type === undefined || typeof item.event_type === "string") &&
    (item.duration_approx === null || item.duration_approx === undefined || typeof item.duration_approx === "string") &&
    Array.isArray(item.genres) && item.genres.length && item.genres.every(g => typeof g === "string" && g.trim()) &&
    Number.isFinite(item.duration_minutes) && item.duration_minutes > 0 && Number.isInteger(item.year) && item.year >= 1000 && item.year <= 9999);
}

async function initialize(curated = state.curated, trigger = "initial") {
  const loadStartedAt = performance.now();
  const version = ++catalogVersion;
  catalogController?.abort();
  catalogController = new AbortController();
  const controller = catalogController;
  player.clear(++state.selectionVersion);
  Object.assign(state, { catalog: [], curated, filters: { ...DEFAULT_FILTERS }, currentVideoId: null, catalogStatus: "loading", playerStatus: "idle", candidates: 0, item: null });
  ui["only-curated"].checked = curated;
  ui.genre.replaceChildren(new Option("All genres", ""));
  ui.year.replaceChildren(new Option("All years", ""));
  ui.duration.value = "all";
  ui["catalog-total"].textContent = "—";
  ui["set-title"].textContent = "Choosing your next set.";
  ui["selection-note"].textContent = "";
  ui["player-error"].hidden = true;
  renderItem(null); controls();
  frame("Loading catalog", "One moment, choosing your next set.", true);
  announce("Loading catalog");
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const catalogUrl = preview ? "/preview-catalog.json" : curated ? "/api/catalog?curated=true" : "/api/catalog";
    const response = await fetch(catalogUrl, { cache: "no-store", signal: controller.signal });
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      throw new Error(problem.error?.code || "unavailable");
    }
    const data = await response.json();
    if (!validCatalog(data)) throw new Error("invalid");
    if (version !== catalogVersion) return;
    state.catalog = data.items;
    analytics.catalogLoaded({
      curated, catalogSize: data.items.length, loadMs: performance.now() - loadStartedAt,
    });
    ui["catalog-total"].textContent = String(data.items.length);
    if (!data.items.length) {
      state.catalogStatus = "empty";
      ui["set-title"].textContent = "The catalog is currently empty.";
      frame("Catalog empty", "There are no DJ sets available. Reload the catalog or change your catalog selection.", false, true);
      announce("Catalog empty. Reload the catalog or change your catalog selection.");
      controls(); return;
    }
    fillOptions();
    state.catalogStatus = "ready";
    void select(trigger);
  } catch (error) {
    if (version !== catalogVersion) return;
    analytics.catalogError({
      curated,
      code: controller.signal.aborted ? "CATALOG_TIMEOUT" : error.message || "unavailable",
    });
    state.catalogStatus = "error";
    ui["set-title"].textContent = "Let's try again in a moment.";
    const reasons = {
      CATALOG_TIMEOUT: "The catalog is taking too long to load.",
      CATALOG_RATE_LIMITED: "The catalog is temporarily busy.",
      CATALOG_SCHEMA_INVALID: "The catalog format is invalid.",
    };
    const message = controller.signal.aborted ? reasons.CATALOG_TIMEOUT : reasons[error.message] || "Unable to load the catalog.";
    frame(message, "Reload the catalog or change your catalog selection.", false, true);
    announce(`${message} Reload the catalog or change your catalog selection.`);
    controls();
  } finally { clearTimeout(timeout); }
}

for (const key of ["genre", "duration", "year"]) {
  ui[key].addEventListener("change", () => {
    analytics.filterChange(key, ui[key].value);
    void updateFilters("filter");
  });
}
ui.reset.addEventListener("click", reset);
ui["only-curated"].addEventListener("change", () => {
  analytics.curatedToggle(ui["only-curated"].checked);
  void initialize(ui["only-curated"].checked, "curated");
});
ui.next.addEventListener("click", () => {
  analytics.nextClick();
  void select("next");
});
ui.reload.addEventListener("click", () => {
  analytics.reloadClick();
  void initialize(state.curated, "reload");
});
$("filters-form").addEventListener("submit", event => event.preventDefault());
document.addEventListener("click", event => {
  const link = event.target.closest?.("a[href]");
  if (!link) return;
  try {
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin) analytics.outboundClick(url.href);
  } catch { /* ignore malformed links */ }
});
document.addEventListener("visibilitychange", () => {
  analytics.setVisibility(document.visibilityState === "visible");
  if (document.visibilityState === "hidden") analytics.heartbeat();
});
window.addEventListener("pageshow", event => {
  if (event.persisted) {
    analytics.resumeSession();
    void initialize(false, "restore");
  }
});
window.addEventListener("pagehide", () => {
  analytics.sessionSummary("pagehide");
  analytics.stopHeartbeat();
  ++catalogVersion;
  catalogController?.abort();
  player.clear(++state.selectionVersion);
});

// Progressive enhancement: all tools act on the same state as the visible controls.
if (document.modelContext?.registerTool) {
  const lifecycle = new AbortController();
  const snapshot = () => ({ curated: state.curated, filters: state.filters, current: state.item, candidates: state.candidates, playerStatus: state.playerStatus });
  const register = tool => {
    try { Promise.resolve(document.modelContext.registerTool(tool, { signal: lifecycle.signal })).catch(() => {}); } catch { /* Unsupported experimental API. */ }
  };
  register({ name: "nextset_get_selection", description: "Read the selected DJ set and active filters.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, untrustedContentHint: true }, execute: snapshot });
  register({ name: "nextset_select_set", description: "Select another DJ set with the specified filters; stops the current video without starting audio.", inputSchema: { type: "object", properties: { genre: { type: ["string", "null"] }, duration: { type: "string" }, year: { type: ["integer", "null"] } }, additionalProperties: false }, annotations: { readOnlyHint: false, untrustedContentHint: true }, execute: async input => {
    if (state.catalogStatus !== "ready") throw new Error("Catalog unavailable");
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !["genre", "duration", "year"].includes(key))) throw new Error("Invalid filters");
    const filters = { ...state.filters, ...input };
    const options = catalogOptions(state.catalog);
    if ((filters.genre !== null && !options.genres.includes(filters.genre)) ||
        (filters.duration !== "all" && !options.durations.some(duration => normalizeApproxDuration(duration) === filters.duration)) ||
        (filters.year !== null && !options.years.includes(filters.year))) throw new Error("Invalid filters");
    ui.genre.value = filters.genre ?? ""; ui.duration.value = filters.duration; ui.year.value = filters.year ?? "";
    await updateFilters("webmcp"); return snapshot();
  }});
  // Preserve registrations across bfcache restoration.
  window.addEventListener("pagehide", event => { if (!event.persisted) lifecycle.abort(); });
}
void initialize();
