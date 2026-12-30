// Privacy-friendly product analytics on top of Umami.
//
// Umami already records pageviews with referrer and UTM parameters. This
// module adds the events a single-page randomizer needs to be understood:
// where the visit came from, which sets were shown/skipped/played, how long
// people actually listened, and how long the page stayed visible.
//
// No cookies, no persistent identifiers and no personal data are sent.
// Event properties only describe the public catalog and coarse buckets.

const ALLOWED_HOSTNAMES = new Set([
  "next-set.club",
  "www.next-set.club",
  "next-set-ulrc.onrender.com",
]);

const REFERRER_SOURCES = [
  [/(^|\.)google\./, "google", "organic"],
  [/(^|\.)bing\.com$/, "bing", "organic"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo", "organic"],
  [/(^|\.)instagram\.com$/, "instagram", "social"],
  [/(^|\.)facebook\.com$/, "facebook", "social"],
  [/(^|\.)tiktok\.com$/, "tiktok", "social"],
  [/(^|\.)youtube\.com$/, "youtube", "social"],
  [/(^|\.)youtu\.be$/, "youtube", "social"],
  [/(^|\.)reddit\.com$/, "reddit", "social"],
  [/(^|\.)(x|twitter)\.com$/, "x", "social"],
  [/(^|\.)whatsapp\.com$/, "whatsapp", "messaging"],
  [/(^|\.)t\.me$/, "telegram", "messaging"],
  [/(^|\.)telegram\.org$/, "telegram", "messaging"],
  [/(^|\.)linkedin\.com$/, "linkedin", "social"],
  [/(^|\.)github\.com$/, "github", "referral"],
  [/(^|\.)chatgpt\.com$/, "chatgpt", "ai"],
  [/(^|\.)openai\.com$/, "chatgpt", "ai"],
  [/(^|\.)perplexity\.ai$/, "perplexity", "ai"],
];

function clean(value, maxLength = 200) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed || undefined;
}

function sanitize(data = {}) {
  const result = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "number") {
      if (Number.isFinite(value)) result[key] = Math.round(value * 100) / 100;
    } else if (typeof value === "boolean") {
      result[key] = value;
    } else if (Array.isArray(value)) {
      const joined = clean(value.filter(Boolean).join(", "));
      if (joined) result[key] = joined;
    } else {
      const cleaned = clean(String(value));
      if (cleaned) result[key] = cleaned;
    }
  }
  return result;
}

export function secondsBucket(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  if (value <= 5) return "0-5s";
  if (value <= 15) return "6-15s";
  if (value <= 30) return "16-30s";
  if (value <= 60) return "31-60s";
  if (value <= 180) return "1-3min";
  if (value <= 600) return "3-10min";
  if (value <= 1800) return "10-30min";
  return "30min+";
}

export function trafficAttribution(urlValue, referrerValue) {
  let url;
  try {
    url = new URL(urlValue);
  } catch {
    url = new URL("https://next-set.club/");
  }
  const params = url.searchParams;
  const utm = {
    utm_source: clean(params.get("utm_source") || "", 100),
    utm_medium: clean(params.get("utm_medium") || "", 100),
    utm_campaign: clean(params.get("utm_campaign") || "", 100),
    utm_content: clean(params.get("utm_content") || "", 100),
    utm_term: clean(params.get("utm_term") || "", 100),
  };

  let referrerDomain = "";
  try {
    if (referrerValue) referrerDomain = new URL(referrerValue).hostname.toLowerCase();
  } catch {
    referrerDomain = "";
  }

  let trafficSource = "direct";
  let trafficMedium = "none";
  if (utm.utm_source) {
    trafficSource = utm.utm_source.toLowerCase();
    trafficMedium = (utm.utm_medium || "campaign").toLowerCase();
  } else if (referrerDomain && referrerDomain === url.hostname.toLowerCase()) {
    trafficSource = "internal";
    trafficMedium = "internal";
  } else if (referrerDomain) {
    const match = REFERRER_SOURCES.find(([pattern]) => pattern.test(referrerDomain));
    trafficSource = match ? match[1] : referrerDomain;
    trafficMedium = match ? match[2] : "referral";
  }

  return sanitize({
    traffic_source: trafficSource,
    traffic_medium: trafficMedium,
    referrer_domain: referrerDomain || "none",
    landing_path: url.pathname || "/",
    ...utm,
  });
}

function defaultSender() {
  const queue = [];
  let timer = null;
  let attempts = 0;
  const flush = () => {
    const umami = globalThis.window?.umami;
    if (umami?.track) {
      while (queue.length) {
        const [name, data] = queue.shift();
        try { umami.track(name, data); } catch { /* analytics must never break the app */ }
      }
      if (timer) clearInterval(timer);
      timer = null;
      return;
    }
    attempts += 1;
    if (attempts > 40) { // ~10s: give up silently (blocked script, DNT, opt-out)
      queue.length = 0;
      if (timer) clearInterval(timer);
      timer = null;
    }
  };
  return (name, data) => {
    queue.push([name, data]);
    flush();
    if (queue.length && !timer) timer = setInterval(flush, 250);
  };
}

export function createAnalytics(options = {}) {
  const now = options.now || (() => Date.now());
  const send = options.send || defaultSender();
  const hostname = options.hostname
    ?? globalThis.window?.location?.hostname
    ?? "";
  const enabled = options.enabled ?? ALLOWED_HOSTNAMES.has(hostname);
  const attribution = options.attribution || trafficAttribution(
    options.url ?? globalThis.window?.location?.href ?? "https://next-set.club/",
    options.referrer ?? globalThis.document?.referrer ?? "",
  );
  const heartbeatMs = options.heartbeatMs ?? 60000;
  const setTimer = options.setInterval || ((fn, ms) => setInterval(fn, ms));
  const clearTimer = options.clearInterval || ((id) => clearInterval(id));

  const startedAt = now();
  let visibleSince = options.visible === false ? null : startedAt;
  let visibleMs = 0;
  let heartbeatTimer = null;
  let summarySent = false;

  const counters = {
    sets_seen: 0,
    next_clicks: 0,
    filter_changes: 0,
    curated_toggles: 0,
    plays: 0,
    pauses: 0,
    resumes: 0,
    buffering_events: 0,
    player_errors: 0,
    outbound_clicks: 0,
  };
  let totalListenMs = 0;
  let maxCompletionPercent = 0;
  let firstPlayAt = null;
  let current = null;

  function track(name, data = {}) {
    if (!enabled) return;
    try { send(name, sanitize(data)); } catch { /* never break playback */ }
  }

  function visibleSeconds() {
    const currentVisible = visibleSince === null ? 0 : now() - visibleSince;
    return Math.round((visibleMs + currentVisible) / 1000);
  }

  function currentListenMs() {
    if (!current) return 0;
    return current.listenMs + (current.playingSince === null ? 0 : now() - current.playingSince);
  }

  function listenSeconds() {
    return Math.round((totalListenMs + currentListenMs()) / 1000);
  }

  function setProps(item, context = {}) {
    if (!item) return sanitize(context);
    return sanitize({
      youtube_id: item.youtube_id,
      set_title: item.title,
      primary_genre: item.genres?.[0],
      set_genres: item.genres,
      event_type: item.event_type || "none",
      set_year: item.year,
      set_duration_minutes: Math.round(item.duration_minutes || 0),
      ...context,
    });
  }

  function skipType(listenMs, played) {
    if (!played) return "no_play";
    if (listenMs < 30000) return "quick_skip";
    if (listenMs < 180000) return "partial_listen";
    return "listened";
  }

  function exitCurrent(trigger) {
    if (!current) return;
    const listenMs = currentListenMs();
    totalListenMs += listenMs;
    const secondsOnSet = Math.round((now() - current.impressionAt) / 1000);
    track("set_exit", setProps(current.item, {
      exit_trigger: trigger,
      played: current.played,
      skip_type: skipType(listenMs, current.played),
      seconds_on_set: secondsOnSet,
      seconds_on_set_bucket: secondsBucket(secondsOnSet),
      listen_seconds: Math.round(listenMs / 1000),
      listen_bucket: secondsBucket(listenMs / 1000),
      max_completion_percent: Math.round(current.maxPercent),
      curated: current.curated,
    }));
    current = null;
  }

  function progressPercent(progress = {}) {
    const currentTime = Number(progress.currentTime);
    const duration = Number(progress.duration);
    if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return null;
    return Math.min(100, Math.max(0, (currentTime / duration) * 100));
  }

  const api = {
    attribution,
    track,

    sessionStart(extra = {}) {
      track("session_start", { ...attribution, ...extra });
    },

    resumeSession() {
      summarySent = false;
      if (visibleSince === null) visibleSince = now();
    },

    catalogLoaded({ curated, catalogSize, loadMs } = {}) {
      track("catalog_loaded", {
        curated: Boolean(curated),
        catalog_size: catalogSize,
        load_ms: Math.round(loadMs || 0),
        load_bucket: loadMs < 500 ? "<500ms" : loadMs < 1500 ? "500ms-1.5s" : loadMs < 4000 ? "1.5-4s" : "4s+",
      });
    },

    catalogError({ curated, code } = {}) {
      track("catalog_error", { curated: Boolean(curated), error_code: code || "unknown" });
    },

    setImpression(item, context = {}) {
      if (current && current.item.youtube_id !== item?.youtube_id) {
        exitCurrent(context.trigger || "selection");
      }
      counters.sets_seen += 1;
      current = {
        item,
        curated: Boolean(context.curated),
        impressionAt: now(),
        played: false,
        playingSince: null,
        listenMs: 0,
        milestones: new Set(),
        maxPercent: 0,
      };
      track("set_impression", setProps(item, {
        trigger: context.trigger || "initial",
        curated: Boolean(context.curated),
        candidates: context.candidates,
        genre_filter: context.filters?.genre || "all",
        duration_filter: context.filters?.duration || "all",
        year_filter: context.filters?.year ?? "all",
        sets_seen_in_session: counters.sets_seen,
      }));
    },

    noResults(context = {}) {
      exitCurrent(context.trigger || "filter");
      track("filter_no_results", {
        curated: Boolean(context.curated),
        genre_filter: context.filters?.genre || "all",
        duration_filter: context.filters?.duration || "all",
        year_filter: context.filters?.year ?? "all",
      });
    },

    nextClick() {
      counters.next_clicks += 1;
      const listenMs = currentListenMs();
      track("next_set_click", setProps(current?.item, {
        next_clicks_in_session: counters.next_clicks,
        played_before_skip: Boolean(current?.played),
        skip_type: current ? skipType(listenMs, current.played) : "none",
        listen_seconds_before_skip: Math.round(listenMs / 1000),
        curated: current?.curated,
      }));
    },

    filterChange(filter, value) {
      counters.filter_changes += 1;
      track("filter_change", {
        filter,
        value: value === "" || value === null || value === undefined ? "all" : value,
        filter_changes_in_session: counters.filter_changes,
      });
    },

    curatedToggle(enabledValue) {
      counters.curated_toggles += 1;
      track("curated_toggle", { enabled: Boolean(enabledValue) });
    },

    resetFilters() {
      track("reset_filters", {});
    },

    reloadClick() {
      track("catalog_reload_click", {});
    },

    playerReady() {
      track("player_ready", setProps(current?.item, {
        seconds_to_ready: current ? Math.round((now() - current.impressionAt) / 1000) : undefined,
        curated: current?.curated,
      }));
    },

    playerPlay(progress = {}) {
      if (!current) return;
      const isFirstPlayOfSet = !current.played;
      current.played = true;
      if (current.playingSince === null) current.playingSince = now();
      counters.plays += 1;
      if (!isFirstPlayOfSet) counters.resumes += 1;
      if (firstPlayAt === null) firstPlayAt = now();
      const percent = progressPercent(progress);
      track("play_start", setProps(current.item, {
        first_play_of_set: isFirstPlayOfSet,
        plays_in_session: counters.plays,
        seconds_to_first_play: Math.round((firstPlayAt - startedAt) / 1000),
        position_percent: percent === null ? undefined : Math.round(percent),
        curated: current.curated,
      }));
    },

    playerPause(progress = {}) {
      if (!current) return;
      if (current.playingSince !== null) {
        current.listenMs += now() - current.playingSince;
        current.playingSince = null;
      }
      counters.pauses += 1;
      const percent = progressPercent(progress);
      track("play_pause", setProps(current.item, {
        pauses_in_session: counters.pauses,
        listen_seconds: Math.round(current.listenMs / 1000),
        position_percent: percent === null ? undefined : Math.round(percent),
        curated: current.curated,
      }));
    },

    playerBuffering() {
      counters.buffering_events += 1;
    },

    playerProgress(progress = {}) {
      if (!current) return;
      const percent = progressPercent(progress);
      if (percent === null) return;
      current.maxPercent = Math.max(current.maxPercent, percent);
      maxCompletionPercent = Math.max(maxCompletionPercent, percent);
      for (const milestone of [25, 50, 75, 90]) {
        if (percent >= milestone && !current.milestones.has(milestone)) {
          current.milestones.add(milestone);
          track("playback_milestone", setProps(current.item, {
            milestone_percent: milestone,
            listen_seconds: Math.round(currentListenMs() / 1000),
            curated: current.curated,
          }));
        }
      }
    },

    playerEnded(progress = {}) {
      if (!current) return;
      api.playerProgress({ ...progress, currentTime: progress.duration ?? progress.currentTime });
      if (current.playingSince !== null) {
        current.listenMs += now() - current.playingSince;
        current.playingSince = null;
      }
      track("playback_ended", setProps(current.item, {
        listen_seconds: Math.round(current.listenMs / 1000),
        listen_bucket: secondsBucket(current.listenMs / 1000),
        max_completion_percent: Math.round(current.maxPercent),
        curated: current.curated,
      }));
    },

    playerError(code) {
      counters.player_errors += 1;
      track("player_error", setProps(current?.item, {
        error_code: code ?? "unknown",
        curated: current?.curated,
      }));
    },

    outboundClick(url) {
      counters.outbound_clicks += 1;
      let domain = "unknown";
      try { domain = new URL(url).hostname; } catch { /* keep unknown */ }
      track("outbound_click", { outbound_domain: domain });
    },

    setVisibility(visible) {
      if (visible && visibleSince === null) {
        visibleSince = now();
      } else if (!visible && visibleSince !== null) {
        visibleMs += now() - visibleSince;
        visibleSince = null;
      }
    },

    heartbeat() {
      const engaged = visibleSeconds();
      const listening = listenSeconds();
      if (engaged < 30 && listening < 30) return;
      track("session_heartbeat", {
        ...attribution,
        engaged_seconds: engaged,
        engaged_bucket: secondsBucket(engaged),
        listen_seconds: listening,
        listen_bucket: secondsBucket(listening),
        ...counters,
      });
    },

    startHeartbeat() {
      if (!enabled || heartbeatTimer !== null || heartbeatMs <= 0) return;
      heartbeatTimer = setTimer(() => api.heartbeat(), heartbeatMs);
    },

    stopHeartbeat() {
      if (heartbeatTimer !== null) clearTimer(heartbeatTimer);
      heartbeatTimer = null;
    },

    sessionSummary(reason = "pagehide") {
      if (summarySent) return;
      summarySent = true;
      const engaged = visibleSeconds();
      const listening = listenSeconds();
      track("session_summary", {
        ...attribution,
        reason,
        engaged_seconds: engaged,
        engaged_bucket: secondsBucket(engaged),
        listen_seconds: listening,
        listen_bucket: secondsBucket(listening),
        played_any_set: counters.plays > 0,
        max_completion_percent: Math.round(maxCompletionPercent),
        seconds_to_first_play: firstPlayAt === null
          ? undefined
          : Math.round((firstPlayAt - startedAt) / 1000),
        ...counters,
      });
    },
  };

  return api;
}
