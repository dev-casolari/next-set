import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnalytics, secondsBucket, trafficAttribution } from "../app/static/analytics.js";

const item = {
  youtube_id: "AbCdEf12345",
  title: "Artist @ Event",
  genres: ["House", "Tech House"],
  event_type: "Festival",
  duration_minutes: 64,
  year: 2026,
};
const other = { ...item, youtube_id: "ZbCdEf12345", title: "Other @ Club" };

function setup() {
  const events = [];
  let now = 1_000_000;
  const analytics = createAnalytics({
    enabled: true,
    send: (name, data) => events.push({ name, data }),
    now: () => now,
    url: "https://next-set.club/?utm_source=instagram&utm_medium=social&utm_campaign=launch",
    referrer: "https://l.instagram.com/",
  });
  return { analytics, events, advance: ms => { now += ms; } };
}

test("attribution prefers UTM, then known referrers, then direct", () => {
  assert.deepEqual(
    trafficAttribution("https://next-set.club/?utm_source=Newsletter&utm_medium=email&utm_campaign=weekly", ""),
    {
      traffic_source: "newsletter",
      traffic_medium: "email",
      referrer_domain: "none",
      landing_path: "/",
      utm_source: "Newsletter",
      utm_medium: "email",
      utm_campaign: "weekly",
    },
  );
  assert.equal(trafficAttribution("https://next-set.club/", "https://www.google.com/search?q=x").traffic_source, "google");
  assert.equal(trafficAttribution("https://next-set.club/", "https://www.reddit.com/r/DJs").traffic_medium, "social");
  assert.equal(trafficAttribution("https://next-set.club/", "").traffic_source, "direct");
  assert.equal(trafficAttribution("https://next-set.club/", "https://next-set.club/").traffic_source, "internal");
});

test("seconds buckets are coarse and stable", () => {
  assert.equal(secondsBucket(0), "0-5s");
  assert.equal(secondsBucket(45), "31-60s");
  assert.equal(secondsBucket(900), "10-30min");
  assert.equal(secondsBucket(7200), "30min+");
});

test("session, impression, play, milestone, skip and summary carry precise metrics", () => {
  const { analytics, events, advance } = setup();
  analytics.sessionStart({ viewport_bucket: "mobile" });
  analytics.setImpression(item, {
    trigger: "initial", curated: false, candidates: 4782,
    filters: { genre: null, duration: "all", year: null },
  });
  advance(4000);
  analytics.playerReady();
  analytics.playerPlay({ currentTime: 0, duration: 3600 });
  advance(600000); // 10 minutes of listening
  analytics.playerProgress({ currentTime: 900, duration: 3600 });
  analytics.playerPause({ currentTime: 900, duration: 3600 });
  analytics.nextClick();
  analytics.setImpression(other, {
    trigger: "next", curated: false, candidates: 4782,
    filters: { genre: null, duration: "all", year: null },
  });
  advance(8000);
  analytics.nextClick();
  analytics.setVisibility(false);
  advance(120000); // hidden time is not engaged time
  analytics.sessionSummary();

  const byName = name => events.filter(event => event.name === name);
  assert.equal(byName("session_start")[0].data.traffic_source, "instagram");
  assert.equal(byName("session_start")[0].data.utm_campaign, "launch");
  assert.equal(byName("set_impression")[0].data.primary_genre, "House");
  assert.equal(byName("play_start")[0].data.seconds_to_first_play, 4);
  assert.deepEqual(byName("playback_milestone").map(e => e.data.milestone_percent), [25]);
  assert.equal(byName("play_pause")[0].data.listen_seconds, 600);
  assert.equal(byName("next_set_click")[0].data.skip_type, "listened");
  assert.equal(byName("set_exit")[0].data.listen_seconds, 600);
  assert.equal(byName("next_set_click")[1].data.skip_type, "no_play");
  const summary = byName("session_summary")[0].data;
  assert.equal(summary.listen_seconds, 600);
  assert.equal(summary.engaged_seconds, 612);
  assert.equal(summary.sets_seen, 2);
  assert.equal(summary.next_clicks, 2);
  assert.equal(summary.max_completion_percent, 25);
  assert.equal(summary.traffic_source, "instagram");
});

test("disabled analytics sends nothing", () => {
  const events = [];
  const analytics = createAnalytics({
    enabled: false,
    send: (name, data) => events.push({ name, data }),
  });
  analytics.sessionStart();
  analytics.setImpression(item, {});
  analytics.nextClick();
  analytics.sessionSummary();
  assert.deepEqual(events, []);
});
