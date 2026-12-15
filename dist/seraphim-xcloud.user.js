// ==UserScript==
// @name         Seraphim xCloud
// @namespace    https://github.com/SeraphimTeam/seraphim-xcloud
// @version      0.3.0
// @description  Stream quality, region, video filters and stats for Xbox Cloud Gaming
// @author       SeraphimTeam
// @license      MIT
// @homepageURL  https://github.com/SeraphimTeam/seraphim-xcloud
// @supportURL   https://github.com/SeraphimTeam/seraphim-xcloud/issues
// @match        https://play.xbox.com/*
// @run-at       document-start
// @grant        none
// @noframes
// @updateURL    https://raw.githubusercontent.com/SeraphimTeam/seraphim-xcloud/main/dist/seraphim-xcloud.meta.js
// @downloadURL  https://raw.githubusercontent.com/SeraphimTeam/seraphim-xcloud/main/dist/seraphim-xcloud.user.js
// ==/UserScript==

(() => {
  // src/core/events.ts
  class Bus {
    #handlers = new Map;
    on(name, handler) {
      const set = this.#handlers.get(name) ?? new Set;
      this.#handlers.set(name, set.add(handler));
      return () => set.delete(handler);
    }
    emit(name, payload) {
      for (const handler of this.#handlers.get(name) ?? []) {
        try {
          handler(payload);
        } catch (e) {
          console.error(`[Seraphim] ${name} handler failed`, e);
        }
      }
    }
  }

  // src/core/log.ts
  var STYLE = "color:#60cdff;font-weight:bold";
  function logger(tag) {
    return {
      info: (...args) => console.info(`%c[Seraphim:${tag}]`, STYLE, ...args),
      warn: (...args) => console.warn(`%c[Seraphim:${tag}]`, STYLE, ...args),
      error: (...args) => console.error(`%c[Seraphim:${tag}]`, STYLE, ...args)
    };
  }

  // src/core/features.ts
  class FeatureRegistry {
    #features = [];
    #status = new Map;
    #listeners = new Set;
    add(...features) {
      for (const feature of features) {
        this.#features.push(feature);
        this.#status.set(feature.id, { id: feature.id, name: feature.name, state: "pending" });
      }
      return this;
    }
    async installAll(base) {
      await Promise.all(this.#features.map(async (feature) => {
        const log = logger(feature.id);
        try {
          await feature.install({ ...base, log });
          this.#set({ id: feature.id, name: feature.name, state: "ok" });
        } catch (e) {
          const reason = e instanceof Error ? e.message : String(e);
          log.error("failed to install", e);
          this.#set({ id: feature.id, name: feature.name, state: "failed", reason });
        }
      }));
      return this.statuses();
    }
    fail(id, reason) {
      const current = this.#status.get(id);
      current && this.#set({ id, name: current.name, state: "failed", reason });
    }
    statuses() {
      return [...this.#status.values()];
    }
    onChange(listener) {
      this.#listeners.add(listener);
      return () => this.#listeners.delete(listener);
    }
    #set(status) {
      this.#status.set(status.id, status);
      this.#listeners.forEach((listener) => listener());
    }
  }

  // src/core/settings.ts
  var ALL_STATS = ["clock", "playtime", "ping", "jitter", "fps", "bitrate", "decode", "resolution", "packets-lost", "frames-lost", "download", "upload"];
  var DEFAULTS = {
    resolution: "auto",
    locale: "default",
    codec: "default",
    maxBitrateKbps: 0,
    preferIpv6: false,
    region: "default",
    bypass: "off",
    renderer: "css",
    powerPreference: "default",
    sharpenFilter: "usm",
    sharpness: 0,
    qualityMode: false,
    saturation: 100,
    contrast: 100,
    brightness: 100,
    maxFps: 60,
    statsShowOnStart: false,
    statsItems: ["ping", "fps", "bitrate", "decode", "packets-lost", "frames-lost"],
    statsPosition: "top-right",
    statsTextSize: "medium",
    statsOpacity: 70,
    statsColors: true
  };
  var ONE_OF = {
    resolution: ["auto", "720p", "1080p", "1080p-hq"],
    codec: ["default", "low", "normal", "high"],
    bypass: ["off", "br", "jp", "kr", "pl", "us"],
    renderer: ["css", "webgl2"],
    powerPreference: ["default", "low-power", "high-performance"],
    sharpenFilter: ["usm", "cas"],
    statsPosition: ["top-left", "top-center", "top-right"],
    statsTextSize: ["small", "medium", "large"]
  };
  var RANGES = {
    maxBitrateKbps: [0, 50000],
    sharpness: [0, 10],
    saturation: [50, 150],
    contrast: [50, 150],
    brightness: [50, 150],
    maxFps: [10, 60],
    statsOpacity: [0, 100]
  };
  function sanitize(key, value) {
    const fallback = DEFAULTS[key];
    if (typeof value !== typeof fallback) {
      return fallback;
    }
    const allowed = ONE_OF[key];
    if (allowed && !allowed.includes(value)) {
      return fallback;
    }
    const range = RANGES[key];
    if (range) {
      const n = value;
      if (!Number.isFinite(n)) {
        return fallback;
      }
      return Math.min(range[1], Math.max(range[0], n));
    }
    if (key === "statsItems") {
      if (!Array.isArray(value)) {
        return fallback;
      }
      return ALL_STATS.filter((stat) => value.includes(stat));
    }
    return value;
  }

  class SettingsStore {
    #storage;
    #key;
    #values;
    #listeners = new Set;
    constructor(storage, key = "Seraphim.Settings") {
      this.#storage = storage;
      this.#key = key;
      this.#values = { ...DEFAULTS };
      let saved = {};
      try {
        saved = JSON.parse(storage.getItem(key) ?? "{}") ?? {};
      } catch {}
      for (const name of Object.keys(DEFAULTS)) {
        if (name in saved) {
          this.#values[name] = sanitize(name, saved[name]);
        }
      }
    }
    get(key) {
      return this.#values[key];
    }
    all() {
      return this.#values;
    }
    set(key, value) {
      const clean = sanitize(key, value);
      if (JSON.stringify(clean) === JSON.stringify(this.#values[key])) {
        return;
      }
      this.#values = { ...this.#values, [key]: clean };
      this.#save();
      for (const listener of this.#listeners) {
        listener(key, this.#values);
      }
    }
    reset() {
      for (const key of Object.keys(DEFAULTS)) {
        this.set(key, DEFAULTS[key]);
      }
    }
    subscribe(listener) {
      this.#listeners.add(listener);
      return () => this.#listeners.delete(listener);
    }
    #save() {
      const diff = {};
      for (const key of Object.keys(DEFAULTS)) {
        if (JSON.stringify(this.#values[key]) !== JSON.stringify(DEFAULTS[key])) {
          diff[key] = this.#values[key];
        }
      }
      this.#storage.setItem(this.#key, JSON.stringify(diff));
    }
  }

  // src/net/sdp.ts
  var PROFILE_PREFIX = {
    high: "4d",
    normal: "42e",
    low: "420"
  };
  function preferCodecProfile(sdp, profile) {
    if (profile === "default") {
      return sdp;
    }
    const prefix = PROFILE_PREFIX[profile];
    const preferred = [];
    for (const [, id, profileId] of sdp.matchAll(/a=fmtp:(\d+) .*profile-level-id=([0-9a-fA-F]{6})/g)) {
      profileId.toLowerCase().startsWith(prefix) && preferred.push(id);
    }
    if (!preferred.length) {
      return sdp;
    }
    const lines = sdp.split(`\r
`);
    const index = lines.findIndex((line) => line.startsWith("m=video"));
    if (index === -1) {
      return sdp;
    }
    const parts = lines[index].trim().split(" ");
    const formats = parts.slice(3);
    lines[index] = [...parts.slice(0, 3), ...preferred.filter((id) => formats.includes(id)), ...formats.filter((id) => !preferred.includes(id))].join(" ");
    return lines.join(`\r
`);
  }
  function limitVideoBitrate(sdp, kbps) {
    if (!kbps) {
      return sdp;
    }
    const lines = sdp.split(`\r
`);
    const start = lines.findIndex((line) => line.startsWith("m=video"));
    if (start === -1) {
      return sdp;
    }
    const bLine = `b=AS:${Math.round(kbps)}`;
    let insertAt = start + 1;
    for (let i = start + 1;i < lines.length && !lines[i].startsWith("m="); i++) {
      if (lines[i].startsWith("b=AS:")) {
        lines[i] = bLine;
        return lines.join(`\r
`);
      }
      if (lines[i].startsWith("i=") || lines[i].startsWith("c=")) {
        insertAt = i + 1;
      }
    }
    lines.splice(insertAt, 0, bLine);
    return lines.join(`\r
`);
  }
  function supportedCodecProfiles() {
    const found = new Set(["default"]);
    const codecs = typeof RTCRtpReceiver !== "undefined" && "getCapabilities" in RTCRtpReceiver ? RTCRtpReceiver.getCapabilities("video")?.codecs ?? [] : [];
    for (const codec of codecs) {
      const fmtp = codec.sdpFmtpLine?.toLowerCase() ?? "";
      if (codec.mimeType.toLowerCase() !== "video/h264" || !fmtp) {
        continue;
      }
      for (const [profile, prefix] of Object.entries(PROFILE_PREFIX)) {
        fmtp.includes(`profile-level-id=${prefix}`) && found.add(profile);
      }
    }
    return ["default", "high", "normal", "low"].filter((p) => found.has(p));
  }

  // src/features/peer.ts
  var peerConnection = {
    id: "peer",
    name: "Codec, bitrate & connection tracking",
    install({ win, settings, bus, state, log }) {
      const proto = win.RTCPeerConnection?.prototype;
      if (!proto?.setLocalDescription) {
        throw new Error("RTCPeerConnection is not available");
      }
      const native = proto.setLocalDescription;
      proto.setLocalDescription = function(description) {
        if (description?.sdp) {
          const codec = settings.get("codec");
          const kbps = settings.get("maxBitrateKbps");
          let sdp = preferCodecProfile(description.sdp, codec);
          sdp = limitVideoBitrate(sdp, kbps);
          if (sdp !== description.sdp) {
            log.info("SDP rewritten", { codec, maxBitrateKbps: kbps || "unlimited" });
            description = { type: description.type, sdp };
          }
        }
        if (state.peer !== this && (description?.type === "offer" || !state.peer)) {
          state.peer = this;
          this.addEventListener("connectionstatechange", () => {
            log.info("connection", this.connectionState);
            if (this.connectionState === "closed" && state.peer === this) {
              state.peer = null;
            }
          });
          bus.emit("peer:changed", { peer: this });
        }
        return native.call(this, description);
      };
    }
  };

  // src/core/fetch-chain.ts
  var NATIVE_FETCH_SOURCE = "function fetch() { [native code] }";
  function wrapFetch(win, wrap) {
    const wrapped = wrap(win.fetch);
    Object.defineProperty(wrapped, "toString", { value: () => NATIVE_FETCH_SOURCE });
    win.fetch = wrapped;
  }
  function urlOf(input) {
    return input instanceof Request ? input.url : String(input);
  }
  function methodOf(input, init) {
    return (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  }
  function withJsonBody(response, body) {
    return new Response(JSON.stringify(body), { status: response.status, statusText: response.statusText, headers: response.headers });
  }

  // src/net/regions.ts
  var KNOWN = {
    EASTUS: ["\uD83C\uDDFA\uD83C\uDDF8", "East US"],
    EASTUS2: ["\uD83C\uDDFA\uD83C\uDDF8", "East US 2"],
    NORTHCENTRALUS: ["\uD83C\uDDFA\uD83C\uDDF8", "North Central US"],
    SOUTHCENTRALUS: ["\uD83C\uDDFA\uD83C\uDDF8", "South Central US"],
    WESTUS: ["\uD83C\uDDFA\uD83C\uDDF8", "West US"],
    WESTUS2: ["\uD83C\uDDFA\uD83C\uDDF8", "West US 2"],
    WESTUS3: ["\uD83C\uDDFA\uD83C\uDDF8", "West US 3"],
    MEXICOCENTRAL: ["\uD83C\uDDF2\uD83C\uDDFD", "Mexico Central"],
    BRAZILSOUTH: ["\uD83C\uDDE7\uD83C\uDDF7", "Brazil South"],
    CHILECENTRAL: ["\uD83C\uDDE8\uD83C\uDDF1", "Chile Central"],
    JAPANEAST: ["\uD83C\uDDEF\uD83C\uDDF5", "Japan East"],
    KOREACENTRAL: ["\uD83C\uDDF0\uD83C\uDDF7", "Korea Central"],
    CENTRALINDIA: ["\uD83C\uDDEE\uD83C\uDDF3", "Central India"],
    SOUTHINDIA: ["\uD83C\uDDEE\uD83C\uDDF3", "South India"],
    AUSTRALIAEAST: ["\uD83C\uDDE6\uD83C\uDDFA", "Australia East"],
    AUSTRALIASOUTHEAST: ["\uD83C\uDDE6\uD83C\uDDFA", "Australia South East"],
    SWEDENCENTRAL: ["\uD83C\uDDF8\uD83C\uDDEA", "Sweden Central"],
    UKSOUTH: ["\uD83C\uDDEC\uD83C\uDDE7", "UK South"],
    WESTEUROPE: ["\uD83C\uDDF3\uD83C\uDDF1", "West Europe"]
  };
  var BYPASS_IPS = {
    br: "169.150.198.66",
    jp: "138.199.21.239",
    kr: "121.125.60.151",
    pl: "45.134.212.66",
    us: "143.244.47.65"
  };
  var BYPASS_LABELS = {
    off: "Off",
    br: "Brazil",
    jp: "Japan",
    kr: "Korea",
    pl: "Poland",
    us: "United States"
  };
  function describeRegions(regions) {
    const order = Object.keys(KNOWN);
    const rank = (name) => {
      const i = order.indexOf(name.toUpperCase());
      return i === -1 ? order.length : i;
    };
    return [...regions].sort((a, b) => rank(a.name) - rank(b.name)).map((region) => {
      const known = KNOWN[region.name.toUpperCase()];
      const host = /\/\/(\w+)\./.exec(region.baseUri)?.[1] ?? region.name;
      return {
        name: region.name,
        baseUri: region.baseUri,
        isDefault: region.isDefault,
        shortName: (known ? `${known[0]} ${host}` : host).toUpperCase(),
        displayName: known?.[1] ?? region.name
      };
    });
  }
  function isCloudLogin(url) {
    return url.split("?")[0].endsWith("/v2/login/user") && !url.startsWith("https://xhome.");
  }
  function pinRegion(login, preferred) {
    const regions = login.offeringSettings?.regions;
    const match = regions?.find((region) => region.name === preferred);
    if (!match || !login.offeringSettings) {
      return false;
    }
    login.offeringSettings.regions = [{ ...match, isDefault: true }];
    return true;
  }

  // src/net/territory.ts
  var COOKIE = "territory";
  var COOKIE_SCOPE = "path=/; domain=.play.xbox.com; secure; samesite=lax";
  var MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
  var WRITTEN_KEY = "Seraphim.Territory.Written";
  var RELOADED_KEY = "Seraphim.Territory.ReloadedFor";
  var EXPERIMENTATION_URLS = [
    "https://gears.xboxservices.com/Assignments/experimentation",
    "https://emerald.xboxservices.com/xboxcomfd/experimentation"
  ];
  function readCookie(jar) {
    for (const pair of jar.cookie.split(";")) {
      const [name, value] = pair.trim().split("=");
      if (name === COOKIE) {
        return value ?? "";
      }
    }
    return null;
  }
  function syncTerritoryCookie(jar, local, session, bypass) {
    const current = readCookie(jar);
    if (bypass === "off") {
      const written = local.getItem(WRITTEN_KEY);
      local.removeItem(WRITTEN_KEY);
      if (written === null || current !== written) {
        return "ok";
      }
      jar.cookie = `${COOKIE}=; max-age=0; ${COOKIE_SCOPE}`;
      return "reload";
    }
    const wanted = bypass.toUpperCase();
    if (current === wanted) {
      session.removeItem(RELOADED_KEY);
      return "ok";
    }
    if (session.getItem(RELOADED_KEY) === wanted) {
      return "stuck";
    }
    jar.cookie = `${COOKIE}=${wanted}; max-age=${MAX_AGE_SECONDS}; ${COOKIE_SCOPE}`;
    local.setItem(WRITTEN_KEY, wanted);
    session.setItem(RELOADED_KEY, wanted);
    return "reload";
  }
  var IP_TERRITORY_QUERY_HASH = JSON.stringify(["system", "experimentation", "ipDerivedTerritory"]);
  function withIpTerritory(json, territory) {
    return JSON.stringify(JSON.parse(json, (key, value) => {
      if (key === "trafficFilters" && value && typeof value === "object") {
        return { ...value, territory };
      }
      if (value?.queryHash === IP_TERRITORY_QUERY_HASH) {
        return { ...value, state: { ...value.state, data: territory } };
      }
      return value;
    }));
  }
  function rewriteStoredTerritory(local, territory) {
    const keys = Array.from({ length: local.length }, (_, i) => local.key(i)).filter((key) => key.endsWith("experimentationInfo_user") || key.endsWith("experimentationInfo_anonymous"));
    for (const key of keys) {
      try {
        const stored = JSON.parse(local.getItem(key));
        local.setItem(key, JSON.stringify({ ...stored, data: withIpTerritory(stored.data, territory) }));
      } catch {}
    }
  }
  function rewriteSsrTerritory(doc, territory) {
    return new Promise((resolve, reject) => {
      const tryRewrite = () => {
        const script = doc.getElementById("__SSR_LOADER_DATA__");
        if (!script) {
          return false;
        }
        try {
          script.textContent = withIpTerritory(script.textContent ?? "", territory);
          return true;
        } catch {
          return false;
        }
      };
      let done = false;
      const observer = new MutationObserver(() => {
        if (tryRewrite()) {
          done = true;
          observer.disconnect();
          resolve();
        }
      });
      observer.observe(doc, { childList: true, subtree: true });
      doc.addEventListener("DOMContentLoaded", () => {
        observer.disconnect();
        if (done || tryRewrite()) {
          resolve();
        } else {
          reject(new Error("__SSR_LOADER_DATA__ not found before DOMContentLoaded"));
        }
      }, { once: true });
    });
  }

  // src/features/region.ts
  var REGIONS_KEY = "Seraphim.Regions";
  function cachedRegions(local) {
    try {
      const regions = JSON.parse(local.getItem(REGIONS_KEY) ?? "[]");
      return Array.isArray(regions) ? regions : [];
    } catch {
      return [];
    }
  }
  var region = {
    id: "region",
    name: "Server region & bypass",
    async install({ win, settings, bus, state, log }) {
      state.regions = cachedRegions(win.localStorage);
      const bypass = settings.get("bypass");
      const bypassIp = bypass === "off" ? null : BYPASS_IPS[bypass];
      const territory = bypass === "off" ? null : bypass.toUpperCase();
      wrapFetch(win, (inner) => async function(input, init) {
        const url = urlOf(input);
        if (territory && EXPERIMENTATION_URLS.includes(url.split("?")[0])) {
          const response2 = await inner(input, init);
          if (!response2.ok) {
            return response2;
          }
          const body = withIpTerritory(await response2.text(), territory);
          return new Response(body, { status: response2.status, statusText: response2.statusText, headers: response2.headers });
        }
        if (!isCloudLogin(url)) {
          return inner(input, init);
        }
        const request = new Request(input, init);
        bypassIp && request.headers.set("X-Forwarded-For", bypassIp);
        const response = await inner(request);
        if (!response.ok) {
          return response;
        }
        const login = await response.clone().json();
        const regions = describeRegions(login.offeringSettings?.regions ?? []);
        state.regions = regions;
        win.localStorage.setItem(REGIONS_KEY, JSON.stringify(regions));
        bus.emit("regions:listed", { regions });
        log.info("regions", regions.map((r) => r.name + (r.isDefault ? " (default)" : "")).join(", "));
        const preferred = settings.get("region");
        if (preferred === "default") {
          return response;
        }
        if (!pinRegion(login, preferred)) {
          log.warn(`preferred region ${preferred} is not offered; using the server default`);
          return response;
        }
        log.info("stream region pinned to", preferred);
        return withJsonBody(response, login);
      });
      if (territory) {
        rewriteStoredTerritory(win.localStorage, territory);
        await rewriteSsrTerritory(win.document, territory);
        log.info("territory set to", territory);
      }
    }
  };

  // src/core/dom.ts
  function h(tag, attrs = null, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs ?? {})) {
      if (value === undefined || value === null || value === false) {
        continue;
      }
      if (name.startsWith("on") && typeof value === "function") {
        el.addEventListener(name.slice(2), value);
      } else if (name in el && typeof value !== "string") {
        el[name] = value;
      } else {
        el.setAttribute(name, value === true ? "" : String(value));
      }
    }
    for (const child of children) {
      if (child === null || child === undefined || child === false) {
        continue;
      }
      el.append(child instanceof Node ? child : String(child));
    }
    return el;
  }
  function addStyle(css, id) {
    let style = document.getElementById(id);
    if (!style) {
      style = h("style", { id });
      (document.head ?? document.documentElement).append(style);
    }
    style.textContent = css;
  }
  function domReady() {
    if (document.readyState !== "loading") {
      return Promise.resolve();
    }
    return new Promise((resolve) => document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
  }
  function hydrationCommitted(timeoutMs = 20000) {
    const committed = () => {
      const key = Object.keys(document.documentElement).find((k) => k.startsWith("__reactContainer$"));
      if (!key) {
        return false;
      }
      const root = document.documentElement[key];
      return root?.stateNode?.current?.memoizedState?.isDehydrated === false;
    };
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (committed()) {
          clearInterval(poll);
          resolve();
        } else if (Date.now() - started > timeoutMs && document.readyState === "complete") {
          clearInterval(poll);
          reject(new Error("React hydration not detected"));
        }
      }, 100);
    });
  }

  // src/features/stats/collector.ts
  var GRADES = {
    ping: [75, 100],
    jitter: [40, 60],
    decodeMs: [9, 12]
  };
  function gradeOf(value, [good, ok]) {
    if (value === null || !Number.isFinite(value)) {
      return "";
    }
    return value <= good ? "good" : value <= ok ? "ok" : "bad";
  }

  class StatsCollector {
    #lastVideo = null;
    #pairId = null;
    reset() {
      this.#lastVideo = null;
      this.#pairId = null;
    }
    sample(report) {
      const stats = [];
      report.forEach((stat) => stats.push(stat));
      const snap = {
        ping: null,
        jitter: null,
        fps: 0,
        bitrateMbps: null,
        decodeMs: null,
        resolution: "",
        packetsLost: 0,
        packetsReceived: 0,
        framesDropped: 0,
        framesReceived: 0,
        downloadBytes: 0,
        uploadBytes: 0
      };
      if (!this.#pairId) {
        const transport = stats.find((s) => s.type === "transport" && s.selectedCandidatePairId);
        this.#pairId = transport?.selectedCandidatePairId ?? null;
      }
      const pair = stats.find((s) => s.type === "candidate-pair" && (this.#pairId ? s.id === this.#pairId : s.nominated && s.state === "succeeded"));
      if (pair) {
        snap.ping = typeof pair.currentRoundTripTime === "number" ? pair.currentRoundTripTime * 1000 : null;
        snap.downloadBytes = pair.bytesReceived ?? 0;
        snap.uploadBytes = pair.bytesSent ?? 0;
      }
      const video = stats.find((s) => s.type === "inbound-rtp" && s.kind === "video");
      if (video) {
        snap.resolution = video.frameWidth ? `${video.frameWidth}x${video.frameHeight}` : "";
        snap.fps = video.framesPerSecond ?? 0;
        snap.packetsLost = Math.max(0, video.packetsLost ?? 0);
        snap.packetsReceived = video.packetsReceived ?? 0;
        snap.framesDropped = video.framesDropped ?? 0;
        snap.framesReceived = video.framesReceived ?? 0;
        const last = this.#lastVideo;
        if (last) {
          const ms = video.timestamp - last.timestamp;
          if (ms > 0) {
            snap.bitrateMbps = 8 * (video.bytesReceived - last.bytesReceived) / ms / 1000;
          }
          const emitted = (video.jitterBufferEmittedCount ?? 0) - (last.jitterBufferEmittedCount ?? 0);
          if (emitted > 0) {
            snap.jitter = ((video.jitterBufferDelay ?? 0) - (last.jitterBufferDelay ?? 0)) / emitted * 1000;
          }
          const decoded = (video.framesDecoded ?? 0) - (last.framesDecoded ?? 0);
          if (decoded > 0) {
            snap.decodeMs = ((video.totalDecodeTime ?? 0) - (last.totalDecodeTime ?? 0)) / decoded * 1000;
          }
        }
        this.#lastVideo = video;
      }
      return snap;
    }
  }
  function formatBytes(bytes) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
  }
  function formatDuration(seconds) {
    const h2 = Math.floor(seconds / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    return h2 ? `${h2}h${String(m).padStart(2, "0")}m` : `${m}m`;
  }
  function formatLoss(lost, total) {
    const percent = lost * 100 / (total || 1);
    return percent < 0.1 ? String(lost) : `${lost} (${percent.toFixed(1)}%)`;
  }

  // src/features/stats/stats.css
  var stats_default = `#seraphim-stats {\r
    position: fixed;\r
    top: 0;\r
    z-index: 2147483000;\r
    display: flex;\r
    flex-wrap: wrap;\r
    align-items: baseline;\r
    gap: 2px 14px;\r
    max-width: calc(100vw - 24px);\r
    margin: 10px 12px;\r
    padding: 6px 12px;\r
    border: 1px solid rgba(255, 255, 255, 0.0837);\r
    border-radius: 8px;\r
    background: var(--seraphim-stats-bg, rgba(32, 32, 32, 0.7));\r
    backdrop-filter: blur(24px) saturate(140%);\r
    -webkit-backdrop-filter: blur(24px) saturate(140%);\r
    box-shadow: 0 8px 16px rgba(0, 0, 0, 0.26);\r
    color: #fff;\r
    font: 400 14px/20px "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;\r
    font-variant-numeric: tabular-nums;\r
    pointer-events: none;\r
    user-select: none;\r
    animation: seraphim-stats-in 0.2s cubic-bezier(0, 0, 0, 1);\r
}\r
\r
@keyframes seraphim-stats-in {\r
    from { opacity: 0; transform: translateY(-4px); }\r
}\r
\r
#seraphim-stats[data-position=top-left] { left: 0; }\r
#seraphim-stats[data-position=top-right] { right: 0; }\r
#seraphim-stats[data-position=top-center] { left: 50%; transform: translateX(-50%); animation: none; }\r
\r
#seraphim-stats[data-size=small] { font-size: 12px; line-height: 16px; }\r
#seraphim-stats[data-size=large] { font-size: 17px; line-height: 24px; }\r
\r
#seraphim-stats .seraphim-stat {\r
    display: flex;\r
    align-items: baseline;\r
    gap: 6px;\r
    white-space: pre;\r
}\r
\r
#seraphim-stats label {\r
    color: rgba(255, 255, 255, 0.544);\r
    font-size: 0.8em;\r
    font-weight: 600;\r
    letter-spacing: 0.02em;\r
}\r
\r
#seraphim-stats[data-colors=true] [data-grade=good] span { color: #6ccb5f; }\r
#seraphim-stats[data-colors=true] [data-grade=ok] span { color: #fce100; }\r
#seraphim-stats[data-colors=true] [data-grade=bad] span { color: #ff99a4; }\r
\r
#seraphim-stats .seraphim-stat-wait {\r
    color: rgba(255, 255, 255, 0.786);\r
}\r
`;

  // src/features/stats/index.ts
  var INTERVAL_MS = 1000;
  var STAT_LABELS = {
    clock: ["CLK", "Clock"],
    playtime: ["PLAY", "Play time"],
    ping: ["PING", "Ping (round trip)"],
    jitter: ["JIT", "Jitter"],
    fps: ["FPS", "Frames per second"],
    bitrate: ["BTR", "Bitrate"],
    decode: ["DT", "Decode time"],
    resolution: ["RES", "Resolution"],
    "packets-lost": ["PL", "Packets lost"],
    "frames-lost": ["FL", "Frames dropped"],
    download: ["DL", "Downloaded"],
    upload: ["UL", "Uploaded"]
  };
  function render(key, s, settings, startedAt) {
    const ms = (value) => value === null ? "--" : `${value.toFixed(1)}ms`;
    switch (key) {
      case "clock":
        return [new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }), ""];
      case "playtime":
        return [formatDuration((Date.now() - startedAt) / 1000), ""];
      case "ping":
        return [s.ping === null ? "--" : String(Math.round(s.ping)), gradeOf(s.ping, GRADES.ping)];
      case "jitter":
        return [ms(s.jitter), gradeOf(s.jitter, GRADES.jitter)];
      case "fps":
        return [settings.renderer === "webgl2" && settings.maxFps < 60 ? `${settings.maxFps}/${Math.round(s.fps)}` : String(Math.round(s.fps)), ""];
      case "bitrate":
        return [s.bitrateMbps === null ? "--" : `${s.bitrateMbps.toFixed(1)} Mbps`, ""];
      case "decode":
        return [ms(s.decodeMs), gradeOf(s.decodeMs, GRADES.decodeMs)];
      case "resolution":
        return [s.resolution || "--", ""];
      case "packets-lost":
        return [formatLoss(s.packetsLost, s.packetsLost + s.packetsReceived), ""];
      case "frames-lost":
        return [formatLoss(s.framesDropped, s.framesDropped + s.framesReceived), ""];
      case "download":
        return [formatBytes(s.downloadBytes), ""];
      case "upload":
        return [formatBytes(s.uploadBytes), ""];
    }
  }
  var stats = {
    id: "stats",
    name: "Stats overlay",
    install({ settings, bus, state, log }) {
      const collector = new StatsCollector;
      const box = h("div", { id: "seraphim-stats", role: "status", "aria-live": "off" });
      let visible = false;
      let timer = 0;
      let startedAt = Date.now();
      let mounted = false;
      const applyLook = () => {
        const all = settings.all();
        box.dataset.position = all.statsPosition;
        box.dataset.size = all.statsTextSize;
        box.dataset.colors = String(all.statsColors);
        box.style.setProperty("--seraphim-stats-bg", `rgba(32, 32, 32, ${all.statsOpacity / 100})`);
      };
      const tick = async () => {
        const peer = state.peer;
        if (!peer || !state.video) {
          box.replaceChildren(h("span", { class: "seraphim-stat-wait" }, "Seraphim stats: waiting for a stream..."));
          return;
        }
        let snap;
        try {
          snap = collector.sample(await peer.getStats());
        } catch (e) {
          log.warn("getStats failed", e);
          return;
        }
        const all = settings.all();
        box.replaceChildren(...all.statsItems.map((key) => {
          const [text, grade] = render(key, snap, all, startedAt);
          return h("div", { class: "seraphim-stat", "data-grade": grade || undefined }, h("label", null, STAT_LABELS[key][0]), h("span", null, text));
        }));
      };
      const show = (yes) => {
        visible = yes;
        clearInterval(timer);
        if (!yes) {
          box.remove();
          return;
        }
        if (!mounted) {
          addStyle(stats_default, "seraphim-stats-css");
          mounted = true;
        }
        applyLook();
        document.documentElement.append(box);
        tick();
        timer = window.setInterval(tick, INTERVAL_MS);
      };
      bus.on("stats:toggle", () => show(!visible));
      bus.on("peer:changed", () => collector.reset());
      bus.on("stream:playing", () => {
        startedAt = Date.now();
        collector.reset();
        settings.get("statsShowOnStart") && show(true);
      });
      bus.on("stream:stopped", () => show(false));
      settings.subscribe((key) => {
        if (visible && key.startsWith("stats")) {
          applyLook();
          tick();
        }
      });
    }
  };

  // src/net/ice.ts
  var CANDIDATE = /^a=candidate:(\d+) (\d+) UDP (\d+) (\S+) (\d+) (.*)$/;
  function preferIpv6Candidates(candidates) {
    const parsed = candidates.map((item) => CANDIDATE.exec(item.candidate)).filter((match) => !!match).map(([, , , , ip, port, rest]) => ({ ip, port, rest }));
    const ipv6First = [...parsed.filter((c) => c.ip.includes(":")), ...parsed.filter((c) => !c.ip.includes(":"))];
    const message = (candidate) => ({ candidate, messageType: "iceCandidate", sdpMLineIndex: "0", sdpMid: "0" });
    return [
      ...ipv6First.map((c, i) => message(`a=candidate:${i + 1} 1 UDP ${i === 0 ? 2130706431 : 1} ${c.ip} ${c.port} ${c.rest}`)),
      message("a=end-of-candidates")
    ];
  }
  function rewriteIceBody(body) {
    if (!body.exchangeResponse) {
      return false;
    }
    body.exchangeResponse = JSON.stringify(preferIpv6Candidates(JSON.parse(body.exchangeResponse)));
    return true;
  }

  // src/net/session.ts
  var ENDPOINTS = [
    ["play", "POST", /\/sessions\/cloud\/play$/],
    ["configuration", "GET", /\/sessions\/cloud\/[^/]+\/configuration$/],
    ["ice", "GET", /\/sessions\/cloud\/[^/]+\/ice$/]
  ];
  function cloudSessionEndpoint(input, init) {
    const method = methodOf(input, init);
    const path = urlOf(input).split("?")[0];
    return ENDPOINTS.find(([, m, pattern]) => m === method && pattern.test(path))?.[0] ?? null;
  }
  function osNameFor(resolution) {
    switch (resolution) {
      case "1080p-hq":
        return "tizen";
      case "1080p":
        return "windows";
      default:
        return "android";
    }
  }
  function msDeviceInfo(osName, clientAppId = "play.xbox.com") {
    return {
      appInfo: {
        env: {
          clientAppId,
          clientAppType: "browser",
          clientAppVersion: "26.1.97",
          clientSdkVersion: "10.3.7",
          httpEnvironment: "prod",
          sdkInstallId: ""
        }
      },
      dev: {
        os: { name: osName, ver: "22631.2715", platform: "desktop" },
        hw: { make: "Microsoft", model: "unknown", sdktype: "web" },
        browser: { browserName: "chrome", browserVersion: "140.0.3485.54" },
        displayInfo: {
          dimensions: { widthInPixels: 4096, heightInPixels: 2160 },
          pixelDensity: { dpiX: 1, dpiY: 1 }
        }
      }
    };
  }
  async function rewritePlayRequest(request, opts) {
    if (opts.resolution === "auto" && opts.locale === "default") {
      return request;
    }
    const body = await request.clone().json();
    const headers = new Headers(request.headers);
    body.settings ??= {};
    if (opts.resolution !== "auto") {
      const osName = osNameFor(opts.resolution);
      headers.set("x-ms-device-info", JSON.stringify(msDeviceInfo(osName)));
      body.settings.osName = osName;
    }
    if (opts.locale !== "default") {
      body.settings.locale = opts.locale;
    }
    return new Request(request, { body: JSON.stringify(body), headers });
  }

  // src/features/stream-requests.ts
  var streamRequests = {
    id: "stream-requests",
    name: "Resolution, language & IPv6",
    install({ win, settings, log }) {
      wrapFetch(win, (inner) => async function(input, init) {
        const endpoint = cloudSessionEndpoint(input, init);
        if (endpoint === "play") {
          const resolution = settings.get("resolution");
          const locale = settings.get("locale");
          const request = await rewritePlayRequest(new Request(input, init), { resolution, locale });
          log.info("play request", { resolution, locale });
          return inner(request);
        }
        if (endpoint === "ice" && settings.get("preferIpv6")) {
          const response = await inner(input, init);
          const text = await response.clone().text();
          if (!response.ok || !text) {
            return response;
          }
          const body = JSON.parse(text);
          if (!rewriteIceBody(body)) {
            return response;
          }
          log.info("ICE candidates reordered: IPv6 first");
          return withJsonBody(response, body);
        }
        return inner(input, init);
      });
    }
  };

  // src/features/stream-watch.ts
  var STREAM_CONTAINER = "#game-stream [data-testid=media-container]";
  function hasVideoTrack(source) {
    return typeof source?.getVideoTracks === "function" && source.getVideoTracks().length > 0;
  }
  var streamWatch = {
    id: "stream-watch",
    name: "Stream detection",
    install({ win, bus, state, log }) {
      const proto = win.HTMLMediaElement.prototype;
      const srcObject = Object.getOwnPropertyDescriptor(proto, "srcObject");
      if (!srcObject?.set) {
        throw new Error("HTMLMediaElement.prototype.srcObject has no setter");
      }
      const stop = () => {
        if (state.video) {
          state.video = null;
          log.info("stream stopped");
          bus.emit("stream:stopped", {});
        }
      };
      const start = (e) => {
        const video = e.target;
        if (video === state.video || !video.videoWidth || !hasVideoTrack(video.srcObject)) {
          return;
        }
        stop();
        state.video = video;
        log.info("stream playing", `${video.videoWidth}x${video.videoHeight}`);
        bus.emit("stream:playing", { video });
      };
      Object.defineProperty(proto, "srcObject", {
        ...srcObject,
        set(source) {
          srcObject.set.call(this, source);
          if (!hasVideoTrack(source)) {
            this === state.video && stop();
          } else if (this instanceof HTMLVideoElement && this.closest(STREAM_CONTAINER)) {
            this.addEventListener("loadedmetadata", start);
            this.addEventListener("resize", start);
          }
        }
      });
    }
  };

  // src/features/video/clarity.frag.glsl
  var clarity_frag_default = `#version 300 es

precision highp float;
precision highp sampler2D;

uniform sampler2D frame;
uniform vec2 resolution;
uniform vec2 texel;          // 1.0 / resolution

uniform int filterId;        // 1 = unsharp mask, 2 = contrast adaptive sharpening
uniform bool qualityMode;    // CAS: use the full 3x3 neighbourhood
uniform float sharpness;     // 0..10
uniform float brightness;    // 1.0 = unchanged
uniform float contrast;
uniform float saturation;

out vec4 outColor;

const int FILTER_USM = 1;
const vec3 LUMA709 = vec3(0.2126, 0.7152, 0.0722);
// CAS sharpening peak for contrast 0.8
const float CAS_PEAK = 0.8 * -3.0 + 8.0;

vec3 px(vec2 uv, vec2 offset) {
    return texture(frame, uv + texel * offset).rgb;
}

// Neighbourhood:  a b c
//                 d e f
//                 g h i
vec3 sharpen(vec2 uv, vec3 e) {
    vec3 b = px(uv, vec2( 0,  1));
    vec3 d = px(uv, vec2(-1,  0));
    vec3 f = px(uv, vec2( 1,  0));
    vec3 h = px(uv, vec2( 0, -1));

    if (filterId == FILTER_USM) {
        vec3 a = px(uv, vec2(-1,  1));
        vec3 c = px(uv, vec2( 1,  1));
        vec3 g = px(uv, vec2(-1, -1));
        vec3 i = px(uv, vec2( 1, -1));
        // 3x3 Gaussian blur, then add back the detail it removed
        vec3 blur = ((a + c + g + i) + (b + d + f + h) * 2.0 + e * 4.0) / 16.0;
        return e + (e - blur) * sharpness / 3.0;
    }

    // AMD FidelityFX CAS
    vec3 minRgb = min(min(min(d, e), min(f, b)), h);
    vec3 maxRgb = max(max(max(d, e), max(f, b)), h);
    float headroom = 1.0;

    if (qualityMode) {
        vec3 a = px(uv, vec2(-1,  1));
        vec3 c = px(uv, vec2( 1,  1));
        vec3 g = px(uv, vec2(-1, -1));
        vec3 i = px(uv, vec2( 1, -1));
        minRgb += min(min(a, c), min(g, i));
        maxRgb += max(max(a, c), max(g, i));
        headroom = 2.0;
    }

    vec3 amp = clamp(min(minRgb, headroom - maxRgb) / max(maxRgb, 1e-4), 0.0, 1.0);
    amp = inversesqrt(amp);
    vec3 w = -1.0 / (amp * CAS_PEAK);
    vec3 sharpened = clamp(((b + d + f + h) * w + e) / (4.0 * w + 1.0), 0.0, 1.0);
    return mix(e, sharpened, sharpness / 2.0);
}

void main() {
    // The texture is uploaded without flipping, so flip Y here.
    vec2 uv = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) * texel;
    vec3 color = texture(frame, uv).rgb;

    if (sharpness > 0.0) {
        color = sharpen(uv, color);
    }

    color = mix(vec3(dot(color, LUMA709)), color, saturation);
    color = contrast * (color - 0.5) + 0.5;
    color = brightness * color;

    outColor = vec4(color, 1.0);
}
`;

  // src/features/video/fullscreen.vert.glsl
  var fullscreen_vert_default = `#version 300 es

// One triangle that covers the screen, built from gl_VertexID: no vertex buffer needed.
void main() {
    vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
`;

  // src/features/video/renderers.ts
  var VIDEO_ATTR = "data-seraphim-video";
  var SVG_NS = "http://www.w3.org/2000/svg";

  class CssRenderer {
    kind = "css";
    #video;
    #style = h("style", { id: "seraphim-video-css" });
    #svg;
    #matrix;
    constructor(video) {
      this.#video = video;
      video.setAttribute(VIDEO_ATTR, "css");
      this.#svg = document.createElementNS(SVG_NS, "svg");
      this.#svg.setAttribute("style", "position:absolute;width:0;height:0");
      const filter = document.createElementNS(SVG_NS, "filter");
      filter.id = "seraphim-usm";
      this.#matrix = document.createElementNS(SVG_NS, "feConvolveMatrix");
      this.#matrix.setAttribute("order", "3");
      filter.append(this.#matrix);
      const defs = document.createElementNS(SVG_NS, "defs");
      defs.append(filter);
      this.#svg.append(defs);
      document.documentElement.append(this.#style, this.#svg);
    }
    update(o) {
      const filters = [];
      if (o.sharpness > 0) {
        const centre = (7 - (o.sharpness / 2 - 1) * 0.5).toFixed(2);
        this.#matrix.setAttribute("kernelMatrix", `0 -1 0 -1 ${centre} -1 0 -1 0`);
        filters.push("url(#seraphim-usm)");
      }
      o.saturation !== 100 && filters.push(`saturate(${o.saturation}%)`);
      o.contrast !== 100 && filters.push(`contrast(${o.contrast}%)`);
      o.brightness !== 100 && filters.push(`brightness(${o.brightness}%)`);
      this.#style.textContent = filters.length ? `video[${VIDEO_ATTR}] { filter: ${filters.join(" ")} !important; }` : "";
    }
    destroy() {
      this.#style.remove();
      this.#svg.remove();
      this.#video.removeAttribute(VIDEO_ATTR);
    }
  }
  var UNIFORMS = ["frame", "resolution", "texel", "filterId", "qualityMode", "sharpness", "brightness", "contrast", "saturation"];

  class WebGl2Renderer {
    kind = "webgl2";
    #video;
    #canvas;
    #gl;
    #program;
    #texture;
    #u = {};
    #options;
    #frameHandle = 0;
    #lastDraw = 0;
    #stopped = false;
    #onResize = () => this.#resize();
    constructor(video, powerPreference) {
      this.#video = video;
      this.#canvas = h("canvas", { id: "seraphim-canvas" });
      const gl = this.#canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        desynchronized: true,
        preserveDrawingBuffer: false,
        powerPreference
      });
      if (!gl) {
        throw new Error("WebGL2 is not available");
      }
      this.#gl = gl;
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          throw new Error("shader compile failed: " + gl.getShaderInfoLog(shader));
        }
        return shader;
      };
      const vs = compile(gl.VERTEX_SHADER, fullscreen_vert_default);
      const fs = compile(gl.FRAGMENT_SHADER, clarity_frag_default);
      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error("shader link failed: " + gl.getProgramInfoLog(program));
      }
      gl.detachShader(program, vs);
      gl.detachShader(program, fs);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.useProgram(program);
      this.#program = program;
      for (const name of UNIFORMS) {
        this.#u[name] = gl.getUniformLocation(program, name);
      }
      gl.activeTexture(gl.TEXTURE0);
      this.#texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.#texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.uniform1i(this.#u.frame, 0);
      video.insertAdjacentElement("afterend", this.#canvas);
      video.setAttribute(VIDEO_ATTR, "hidden");
      video.addEventListener("resize", this.#onResize);
      this.#resize();
      this.#scheduleFrame();
    }
    update(options) {
      this.#options = options;
      this.#applyUniforms();
    }
    destroy() {
      this.#stopped = true;
      this.#cancelFrame();
      this.#video.removeEventListener("resize", this.#onResize);
      this.#video.removeAttribute(VIDEO_ATTR);
      this.#canvas.remove();
      const gl = this.#gl;
      gl.deleteTexture(this.#texture);
      gl.deleteProgram(this.#program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    #resize() {
      const { videoWidth, videoHeight } = this.#video;
      if (videoWidth && videoHeight && (this.#canvas.width !== videoWidth || this.#canvas.height !== videoHeight)) {
        this.#canvas.width = videoWidth;
        this.#canvas.height = videoHeight;
      }
      this.#applyUniforms();
    }
    #applyUniforms() {
      const o = this.#options;
      if (!o) {
        return;
      }
      const gl = this.#gl;
      const { width, height } = this.#canvas;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(this.#u.resolution, width, height);
      gl.uniform2f(this.#u.texel, 1 / width, 1 / height);
      gl.uniform1i(this.#u.filterId, o.sharpenFilter === "cas" ? 2 : 1);
      gl.uniform1i(this.#u.qualityMode, o.qualityMode ? 1 : 0);
      gl.uniform1f(this.#u.sharpness, o.qualityMode ? o.sharpness : o.sharpness / 1.2);
      gl.uniform1f(this.#u.brightness, o.brightness / 100);
      gl.uniform1f(this.#u.contrast, o.contrast / 100);
      gl.uniform1f(this.#u.saturation, o.saturation / 100);
    }
    #scheduleFrame() {
      if (this.#stopped) {
        return;
      }
      const video = this.#video;
      this.#frameHandle = "requestVideoFrameCallback" in video ? video.requestVideoFrameCallback(() => this.#frame()) : requestAnimationFrame(() => this.#frame());
    }
    #cancelFrame() {
      const video = this.#video;
      "cancelVideoFrameCallback" in video ? video.cancelVideoFrameCallback(this.#frameHandle) : cancelAnimationFrame(this.#frameHandle);
    }
    #frame() {
      this.#scheduleFrame();
      const maxFps = this.#options?.maxFps ?? 60;
      if (maxFps < 60) {
        const now = performance.now();
        if (now - this.#lastDraw < 1000 / maxFps - 2) {
          return;
        }
        this.#lastDraw = now;
      }
      const gl = this.#gl;
      if (this.#video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        return;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, this.#video);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
  var RENDERER_CSS = `
video[${VIDEO_ATTR}=hidden] { display: none !important; }
#seraphim-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    margin: auto;
    pointer-events: none;
}
`;

  // src/features/video/index.ts
  var OPTION_KEYS = ["sharpenFilter", "sharpness", "qualityMode", "saturation", "contrast", "brightness", "maxFps"];
  var REBUILD_KEYS = ["renderer", "powerPreference"];
  function optionsOf(settings) {
    return Object.fromEntries(OPTION_KEYS.map((key) => [key, settings[key]]));
  }
  var video = {
    id: "video",
    name: "Video filters",
    install({ settings, bus, state, log }) {
      let renderer = null;
      const create = (video2) => {
        renderer?.destroy();
        renderer = null;
        addStyle(RENDERER_CSS, "seraphim-renderer-css");
        if (settings.get("renderer") === "webgl2") {
          try {
            renderer = new WebGl2Renderer(video2, settings.get("powerPreference"));
          } catch (e) {
            log.error("WebGL2 renderer failed, falling back to CSS filters", e);
          }
        }
        renderer ??= new CssRenderer(video2);
        renderer.update(optionsOf(settings.all()));
        log.info("renderer", renderer.kind);
      };
      bus.on("stream:playing", ({ video: video2 }) => create(video2));
      bus.on("stream:stopped", () => {
        renderer?.destroy();
        renderer = null;
      });
      settings.subscribe((key, all) => {
        if (!state.video) {
          return;
        }
        if (REBUILD_KEYS.includes(key)) {
          create(state.video);
        } else if (OPTION_KEYS.includes(key)) {
          renderer?.update(optionsOf(all));
        }
      });
    }
  };

  // src/ui/icons.ts
  var PATHS = {
    logo: '<path d="M7 5.2c1.4-1 3.1-1.5 5-1.5s3.6.5 5 1.5"/><path d="M12 8.5c-.9 3.6-3.4 6.4-8 7.6 2.6 2 5.6 2.4 8 .9 2.4 1.5 5.4 1.1 8-.9-4.6-1.2-7.1-4-8-7.6z"/><path d="M12 17v3.5"/>',
    stream: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/><path d="M10.5 8.3v4.4l3.8-2.2z"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5S9.7 5.9 12 3.5z"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4 17l4.5-4.2 3.2 3 3.3-3.3L20 17.5"/>',
    chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="6" width="3" height="11.5" rx="1"/><rect x="15.5" y="13" width="3" height="4.5" rx="1"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7" fill="currentColor"/>',
    resolution: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10V8h2.5M17 10V8h-2.5M7 14v2h2.5M17 14v2h-2.5"/>',
    layers: '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.2L12 20.5l8.5-4.3"/>',
    gauge: '<path d="M4.6 17.5a8.5 8.5 0 1 1 14.8 0"/><path d="M12 13.5l3.6-4.1"/><circle cx="12" cy="13.8" r="1.3"/>',
    language: '<path d="M5 5.5h14A1.5 1.5 0 0 1 20.5 7v8a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8 9.5h8M8 12.5h5"/>',
    network: '<circle cx="12" cy="5.5" r="2"/><circle cx="5.5" cy="18" r="2"/><circle cx="18.5" cy="18" r="2"/><path d="M11 7.3l-4.5 8.9M13 7.3l4.5 8.9M7.5 18h9"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    shield: '<path d="M12 3.5l7 2.6v5.3c0 4.4-3 7.9-7 9.1-4-1.2-7-4.7-7-9.1V6.1z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
    sparkle: '<path d="M11 3.5c.6 4.3 2.2 5.9 6.5 6.5-4.3.6-5.9 2.2-6.5 6.5-.6-4.3-2.2-5.9-6.5-6.5 4.3-.6 5.9-2.2 6.5-6.5z"/><path d="M18.5 15.5v4.5M16.25 17.75h4.5"/>',
    focus: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
    diamond: '<path d="M7 4.5h10l3.5 4.5L12 20 3.5 9z"/><path d="M3.5 9h17M9.5 4.5L8 9l4 11 4-11-1.5-4.5"/>',
    drop: '<path d="M12 3.5s6 6.3 6 10.7a6 6 0 0 1-12 0C6 9.8 12 3.5 12 3.5z"/><path d="M9.2 14.5a2.8 2.8 0 0 0 2.3 2.6"/>',
    contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/>',
    timer: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V10M10 3.5h4M18.3 7.2l1.2-1.2"/>',
    bolt: '<path d="M13 3.5L5.5 13.5H12l-1 7 7.5-10H12z"/>',
    play: '<circle cx="12" cy="12" r="8.5"/><path d="M10.3 8.8v6.4l5.2-3.2z"/>',
    list: '<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="5" cy="7" r=".9" fill="currentColor"/><circle cx="5" cy="12" r=".9" fill="currentColor"/><circle cx="5" cy="17" r=".9" fill="currentColor"/>',
    layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><rect x="13" y="7" width="5" height="3" rx=".8"/>',
    text: '<path d="M4 7V5.5h10V7M9 5.5v13M7 18.5h4"/><path d="M14 12v-1h6v1M17 11v7.5M15.8 18.5h2.4"/>',
    opacity: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M6 4h6v8H4V6a2 2 0 0 1 2-2zM12 12h8v6a2 2 0 0 1-2 2h-6z" fill="currentColor" stroke="none" opacity=".45"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.1 0 1.6-.8 1.3-1.7-.4-1.1.3-2.3 1.5-2.3h1.7a4 4 0 0 0 4-4c0-5-3.8-9-8.5-9z"/><circle cx="8" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="14.5" cy="7.8" r="1"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8"/>',
    reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
    puzzle: '<path d="M9 4.5h3.5v2a1.75 1.75 0 1 0 3.5 0v-2h2.5a1.5 1.5 0 0 1 1.5 1.5v3.5h-2a1.75 1.75 0 1 0 0 3.5h2V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5z"/>',
    warning: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4"/><circle cx="12" cy="16.8" r=".7" fill="currentColor"/>',
    chevron: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
    chevronUp: '<path d="M6.5 14.5L12 9l5.5 5.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    minimize: '<path d="M6 12h12"/>'
  };
  function seraphimMark() {
    const template = document.createElement("template");
    template.innerHTML = '<svg viewBox="0 0 32 32" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + '<path d="M22.2 9.3C21 7.3 18.8 6 16 6c-3.6 0-6.2 2-6.2 4.9 0 3 2.6 4.1 6.2 4.9 3.8.8 6.4 2.1 6.4 5.3 0 3-2.7 4.9-6.4 4.9-3 0-5.4-1.4-6.4-3.5"/>' + "</svg>";
    return template.content.firstElementChild;
  }
  function icon(name, className = "sx-icon") {
    const span = document.createElement("span");
    span.className = className;
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
    return span;
  }

  // src/ui/controls.ts
  function comboBox(id, options, value, onChange) {
    const select = h("select", { id, class: "sx-combo-input", onchange: () => onChange(select.value) }, ...options.map(([v, label]) => h("option", { value: v }, label)));
    select.value = value;
    return {
      el: h("div", { class: "sx-combo" }, select, icon("chevron", "sx-combo-chevron")),
      sync: (v) => {
        select.value = v;
      }
    };
  }
  function toggleSwitch(id, value, onChange) {
    const state = h("span", { class: "sx-toggle-state" }, value ? "On" : "Off");
    const input = h("input", {
      id,
      type: "checkbox",
      role: "switch",
      class: "sx-toggle-input",
      onchange: () => {
        state.textContent = input.checked ? "On" : "Off";
        onChange(input.checked);
      }
    });
    input.checked = value;
    return {
      el: h("label", { class: "sx-toggle" }, state, input),
      sync: (v) => {
        input.checked = v;
        state.textContent = v ? "On" : "Off";
      }
    };
  }
  function slider(id, value, opts, onChange) {
    const toSlider = opts.toSlider ?? ((v) => v);
    const fromSlider = opts.fromSlider ?? ((v) => v);
    const output = h("output", { class: "sx-slider-value", for: id });
    const input = h("input", { id, type: "range", class: "sx-slider-input", min: opts.min, max: opts.max, step: opts.step });
    const paint = () => {
      const fill = (Number(input.value) - opts.min) / (opts.max - opts.min) * 100;
      input.style.setProperty("--sx-fill", `${fill}%`);
      output.textContent = opts.format(fromSlider(Number(input.value)));
    };
    input.addEventListener("input", paint);
    input.addEventListener("change", () => onChange(fromSlider(Number(input.value))));
    const sync = (v) => {
      input.value = String(toSlider(v));
      paint();
    };
    sync(value);
    return { el: h("div", { class: "sx-slider" }, input, output), sync };
  }
  function checkGroup(name, options, values, onChange) {
    const inputs = options.map(([v, label]) => {
      const input = h("input", { type: "checkbox", class: "sx-check-input", name, value: v });
      return { input, el: h("label", { class: "sx-check" }, input, h("span", null, label)) };
    });
    const emit = () => onChange(inputs.filter((i) => i.input.checked).map((i) => i.input.value));
    inputs.forEach((i) => i.input.addEventListener("change", emit));
    const sync = (vs) => inputs.forEach((i) => {
      i.input.checked = vs.includes(i.input.value);
    });
    sync(values);
    return { el: h("div", { class: "sx-checks", role: "group" }, ...inputs.map((i) => i.el)), sync };
  }
  function button(label, onClick, variant = "standard") {
    return h("button", { type: "button", class: `sx-button sx-button-${variant}`, onclick: onClick }, label);
  }

  // src/ui/fields.ts
  var fixed = (options) => () => options;
  var percent = (v) => `${v}%`;
  var LOCALES = [
    ["default", "Default"],
    ["ar-SA", "العربية"],
    ["bg-BG", "Български"],
    ["cs-CZ", "Čeština"],
    ["da-DK", "Dansk"],
    ["de-DE", "Deutsch"],
    ["el-GR", "Ελληνικά"],
    ["en-GB", "English (UK)"],
    ["en-US", "English (US)"],
    ["es-ES", "Español (España)"],
    ["es-MX", "Español (Latinoamérica)"],
    ["fi-FI", "Suomi"],
    ["fr-FR", "Français"],
    ["he-IL", "עברית"],
    ["hu-HU", "Magyar"],
    ["it-IT", "Italiano"],
    ["ja-JP", "日本語"],
    ["ko-KR", "한국어"],
    ["nb-NO", "Norsk bokmål"],
    ["nl-NL", "Nederlands"],
    ["pl-PL", "Polski"],
    ["pt-BR", "Português (Brasil)"],
    ["pt-PT", "Português (Portugal)"],
    ["ro-RO", "Română"],
    ["ru-RU", "Русский"],
    ["sk-SK", "Slovenčina"],
    ["sv-SE", "Svenska"],
    ["th-TH", "ไทย"],
    ["tr-TR", "Türkçe"],
    ["uk-UA", "Українська"],
    ["vi-VN", "Tiếng Việt"],
    ["zh-CN", "中文(简体)"],
    ["zh-TW", "中文 (繁體)"]
  ];
  var CODEC_LABELS = {
    default: "Default",
    high: "High",
    normal: "Normal",
    low: "Low"
  };
  var BITRATE_MAX = 30500;
  var SECTIONS = [
    {
      id: "stream",
      title: "Stream quality",
      icon: "stream",
      fields: [
        {
          key: "resolution",
          kind: "select",
          label: "Target resolution",
          icon: "resolution",
          group: "Picture",
          applies: "next-stream",
          note: "Reports a device that gets this resolution. 1080p (HQ) also raises the bitrate.",
          options: fixed([["auto", "Default"], ["720p", "720p"], ["1080p", "1080p"], ["1080p-hq", "1080p (HQ)"]])
        },
        {
          key: "codec",
          kind: "select",
          label: "Visual quality",
          icon: "layers",
          group: "Picture",
          applies: "next-stream",
          note: "H.264 profile to prefer. High looks best; Low is easiest to decode.",
          options: () => supportedCodecProfiles().map((p) => [p, CODEC_LABELS[p]])
        },
        {
          key: "maxBitrateKbps",
          kind: "range",
          label: "Maximum video bitrate",
          icon: "gauge",
          group: "Picture",
          applies: "next-stream",
          note: "Lower it on a weak connection. Some games may misbehave.",
          min: 1000,
          max: BITRATE_MAX,
          step: 500,
          toSlider: (v) => v === 0 ? BITRATE_MAX : v,
          fromSlider: (v) => v >= BITRATE_MAX ? 0 : v,
          format: (v) => v === 0 ? "Unlimited" : `${(v / 1000).toFixed(1)} Mbps`
        },
        { key: "locale", kind: "select", label: "Game language", icon: "language", group: "Game & network", applies: "next-stream", note: "Language the game asks the server for.", options: fixed(LOCALES) },
        { key: "preferIpv6", kind: "toggle", label: "Prefer IPv6 server", icon: "network", group: "Game & network", applies: "next-stream", note: "Try the server's IPv6 address first. Can lower latency on some networks." }
      ]
    },
    {
      id: "region",
      title: "Region",
      icon: "globe",
      fields: [
        {
          key: "region",
          kind: "select",
          label: "Server region",
          icon: "pin",
          group: "Server",
          applies: "next-stream",
          note: "The list fills in the first time you launch a game.",
          options: (state, current) => {
            const options = [["default", "Default"]];
            for (const r of state.regions) {
              options.push([r.name, `${r.displayName} (${r.shortName})${r.isDefault ? " (default)" : ""}`]);
            }
            if (current !== "default" && !state.regions.some((r) => r.name === current)) {
              options.push([current, current]);
            }
            return options;
          }
        },
        {
          key: "bypass",
          kind: "select",
          label: "Bypass region restriction",
          icon: "shield",
          group: "Restrictions",
          applies: "reload",
          note: "Use at your own risk. Makes the service think your account is in another country.",
          options: fixed(Object.entries(BYPASS_LABELS))
        }
      ]
    },
    {
      id: "video",
      title: "Video",
      icon: "image",
      fields: [
        {
          key: "renderer",
          kind: "select",
          label: "Renderer",
          icon: "chip",
          group: "Renderer",
          applies: "live",
          note: "WebGL2 adds CAS sharpening and the FPS limit, at some GPU cost.",
          options: fixed([["css", "CSS filters"], ["webgl2", "WebGL2 shader"]])
        },
        {
          key: "powerPreference",
          kind: "select",
          label: "GPU preference",
          icon: "bolt",
          group: "Renderer",
          applies: "live",
          note: "Which GPU the WebGL2 renderer asks for on laptops with two.",
          options: fixed([["default", "Default"], ["high-performance", "High performance"], ["low-power", "Power saving"]])
        },
        {
          key: "sharpenFilter",
          kind: "select",
          label: "Sharpening filter",
          icon: "sparkle",
          group: "Sharpening",
          applies: "live",
          note: "AMD CAS needs the WebGL2 renderer; CSS filters always use unsharp mask.",
          options: fixed([["usm", "Unsharp mask"], ["cas", "AMD CAS"]])
        },
        { key: "sharpness", kind: "range", label: "Clarity boost", icon: "focus", group: "Sharpening", applies: "live", min: 0, max: 10, step: 1, format: (v) => v === 0 ? "Off" : String(v) },
        { key: "qualityMode", kind: "toggle", label: "High-quality sharpening", icon: "diamond", group: "Sharpening", applies: "live", note: "Samples more pixels per frame. WebGL2 only." },
        { key: "saturation", kind: "range", label: "Saturation", icon: "drop", group: "Colour", applies: "live", min: 50, max: 150, step: 1, format: percent },
        { key: "contrast", kind: "range", label: "Contrast", icon: "contrast", group: "Colour", applies: "live", min: 50, max: 150, step: 1, format: percent },
        { key: "brightness", kind: "range", label: "Brightness", icon: "sun", group: "Colour", applies: "live", min: 50, max: 150, step: 1, format: percent },
        { key: "maxFps", kind: "range", label: "Frame rate limit", icon: "timer", group: "Performance", applies: "live", note: "Draws fewer frames to save power. WebGL2 only.", min: 10, max: 60, step: 5, format: (v) => v >= 60 ? "Unlimited" : `${v} fps` }
      ]
    },
    {
      id: "stats",
      title: "Stats",
      icon: "chart",
      fields: [
        { key: "statsShowOnStart", kind: "toggle", label: "Show when a stream starts", icon: "play", group: "Behaviour", applies: "next-stream", note: "Press F9 to show or hide the stats at any time." },
        { key: "statsItems", kind: "multi", label: "Items", icon: "list", group: "Content", applies: "live", note: "What the overlay shows, left to right.", options: ALL_STATS.map((key) => [key, STAT_LABELS[key][1]]) },
        { key: "statsColors", kind: "toggle", label: "Colour-code values", icon: "palette", group: "Content", applies: "live", note: "Green, yellow or red for ping, jitter and decode time." },
        {
          key: "statsPosition",
          kind: "select",
          label: "Position",
          icon: "layout",
          group: "Appearance",
          applies: "live",
          options: fixed([["top-left", "Top left"], ["top-center", "Top center"], ["top-right", "Top right"]])
        },
        { key: "statsTextSize", kind: "select", label: "Text size", icon: "text", group: "Appearance", applies: "live", options: fixed([["small", "Small"], ["medium", "Medium"], ["large", "Large"]]) },
        { key: "statsOpacity", kind: "range", label: "Background opacity", icon: "opacity", group: "Appearance", applies: "live", min: 0, max: 100, step: 5, format: percent }
      ]
    }
  ];

  // src/ui/panel.css
  var panel_default = `\r
#seraphim-panel,\r
#seraphim-entry {\r
    --sx-font: "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif;\r
    --sx-font-display: "Segoe UI Variable Display", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;\r
\r
    --sx-text-1: #ffffff;\r
    --sx-text-2: rgba(255, 255, 255, 0.786);\r
    --sx-text-3: rgba(255, 255, 255, 0.544);\r
    --sx-text-disabled: rgba(255, 255, 255, 0.363);\r
    --sx-text-on-accent: #000000;\r
\r
    --sx-accent: #60cdff;\r
    --sx-accent-hover: #5bb8e6;\r
    --sx-accent-press: #56a4cc;\r
\r
    --sx-control: rgba(255, 255, 255, 0.0605);\r
    --sx-control-hover: rgba(255, 255, 255, 0.0837);\r
    --sx-control-press: rgba(255, 255, 255, 0.0326);\r
    --sx-control-stroke: rgba(255, 255, 255, 0.0698);\r
    --sx-control-stroke-bottom: rgba(255, 255, 255, 0.0465);\r
    --sx-control-strong: rgba(255, 255, 255, 0.544);\r
    --sx-subtle-hover: rgba(255, 255, 255, 0.0605);\r
    --sx-subtle-press: rgba(255, 255, 255, 0.0419);\r
\r
    --sx-card: rgba(255, 255, 255, 0.0512);\r
    --sx-card-hover: rgba(255, 255, 255, 0.0698);\r
    --sx-card-stroke: rgba(0, 0, 0, 0.1);\r
    --sx-layer: rgba(58, 58, 58, 0.3);\r
    --sx-layer-stroke: rgba(255, 255, 255, 0.0535);\r
    --sx-divider: rgba(255, 255, 255, 0.0837);\r
\r
    --sx-radius-control: 4px;\r
    --sx-radius-overlay: 8px;\r
    --sx-ease: cubic-bezier(0, 0, 0, 1);\r
}\r
\r
#seraphim-entry {\r
    display: inline-grid;\r
    place-items: center;\r
    flex: none;\r
    width: 38px;\r
    height: 38px;\r
    margin: 0;\r
    padding: 0;\r
    border: 0;\r
    border-radius: 9999px;\r
    background: transparent;\r
    color: #fff;\r
    cursor: pointer;\r
    outline: none;\r
    transition: background 0.15s;\r
}\r
#seraphim-entry:hover {\r
    background: linear-gradient(180deg, #484e58 0%, #25282c 100%);\r
}\r
#seraphim-entry:active {\r
    background: linear-gradient(180deg, rgba(72, 78, 88, 0.6) 0%, rgba(37, 40, 44, 0.6) 100%);\r
}\r
#seraphim-entry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }\r
#seraphim-entry svg { display: block; }\r
\r
#seraphim-panel {\r
    box-sizing: border-box;\r
    position: fixed;\r
    z-index: 2147483600;\r
    display: flex;\r
    flex-direction: column;\r
    max-height: min(680px, calc(100vh - 24px));\r
    overflow: hidden;\r
    color-scheme: dark;\r
    border: 1px solid rgba(255, 255, 255, 0.0837);\r
    border-radius: var(--sx-radius-overlay);\r
    background: rgba(40, 40, 40, 0.8);\r
    backdrop-filter: blur(30px) saturate(140%);\r
    -webkit-backdrop-filter: blur(30px) saturate(140%);\r
    box-shadow: 0 16px 32px rgba(0, 0, 0, 0.36), 0 2px 8px rgba(0, 0, 0, 0.2);\r
    color: var(--sx-text-1);\r
    font: 400 14px/20px var(--sx-font);\r
    text-align: left;\r
    letter-spacing: normal;\r
    overscroll-behavior: contain;\r
    outline: none;\r
    animation: sx-open 0.25s var(--sx-ease);\r
}\r
\r
@keyframes sx-open {\r
    from { opacity: 0; transform: translateY(-8px); }\r
}\r
\r
#seraphim-panel *,\r
#seraphim-panel *::before,\r
#seraphim-panel *::after {\r
    box-sizing: border-box;\r
}\r
\r
#seraphim-panel.sx-dragging {\r
    user-select: none;\r
    box-shadow: 0 24px 48px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.2);\r
}\r
\r
#seraphim-panel button,\r
#seraphim-panel select,\r
#seraphim-panel input {\r
    font: inherit;\r
    color: inherit;\r
    margin: 0;\r
}\r
\r
#seraphim-panel .sx-icon,\r
#seraphim-panel .sx-row-icon,\r
#seraphim-panel .sx-infobar-icon,\r
#seraphim-panel .sx-combo-chevron {\r
    display: inline-block;\r
    flex: none;\r
    line-height: 0;\r
}\r
\r
#seraphim-panel .sx-header {\r
    display: flex;\r
    flex: none;\r
    align-items: center;\r
    gap: 10px;\r
    height: 44px;\r
    padding: 0 6px 0 14px;\r
    cursor: grab;\r
    touch-action: none;\r
}\r
#seraphim-panel.sx-dragging .sx-header { cursor: grabbing; }\r
#seraphim-panel .sx-title { font-weight: 600; }\r
#seraphim-panel .sx-header-spacer { flex: 1; }\r
\r
#seraphim-panel .sx-icon-button {\r
    display: grid;\r
    place-items: center;\r
    width: 32px;\r
    height: 32px;\r
    border: 0;\r
    border-radius: var(--sx-radius-control);\r
    background: transparent;\r
    color: var(--sx-text-2);\r
    cursor: default;\r
    transition: background 0.083s;\r
}\r
#seraphim-panel .sx-icon-button .sx-icon { width: 14px; height: 14px; }\r
#seraphim-panel .sx-icon-button:hover { background: var(--sx-subtle-hover); color: var(--sx-text-1); }\r
#seraphim-panel .sx-icon-button:active { background: var(--sx-subtle-press); }\r
#seraphim-panel .sx-icon-button:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }\r
\r
#seraphim-panel .sx-tabs {\r
    display: flex;\r
    flex: none;\r
    align-items: stretch;\r
    gap: 2px;\r
    padding: 0 8px;\r
    border-bottom: 1px solid var(--sx-divider);\r
}\r
\r
#seraphim-panel .sx-tab {\r
    position: relative;\r
    height: 40px;\r
    padding: 0 10px;\r
    border: 0;\r
    border-radius: var(--sx-radius-control) var(--sx-radius-control) 0 0;\r
    background: transparent;\r
    color: var(--sx-text-2);\r
    white-space: nowrap;\r
    cursor: default;\r
    transition: background 0.083s, color 0.083s;\r
}\r
#seraphim-panel .sx-tab:hover { background: var(--sx-subtle-hover); color: var(--sx-text-1); }\r
#seraphim-panel .sx-tab:active { background: var(--sx-subtle-press); }\r
#seraphim-panel .sx-tab[aria-selected=true] { color: var(--sx-text-1); font-weight: 600; }\r
#seraphim-panel .sx-tab[aria-selected=true]::after {\r
    content: "";\r
    position: absolute;\r
    left: 50%;\r
    bottom: 0;\r
    width: 16px;\r
    height: 3px;\r
    margin-left: -8px;\r
    border-radius: 2px;\r
    background: var(--sx-accent);\r
    animation: sx-pill 0.2s var(--sx-ease);\r
}\r
@keyframes sx-pill { from { transform: scaleX(0); } }\r
#seraphim-panel .sx-tab:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }\r
#seraphim-panel .sx-tab-icon { margin-left: auto; padding: 0 9px; }\r
#seraphim-panel .sx-tab-icon .sx-icon { width: 18px; height: 18px; vertical-align: middle; }\r
\r
#seraphim-panel .sx-scroll {\r
    flex: 1;\r
    min-height: 0;\r
    overflow-y: auto;\r
    padding: 4px 12px 14px;\r
    overscroll-behavior: contain;\r
    scrollbar-width: thin;\r
    scrollbar-color: rgba(255, 255, 255, 0.3) transparent;\r
}\r
\r
@property --sx-fade-above { syntax: "<length>"; inherits: false; initial-value: 0px; }\r
@property --sx-fade-below { syntax: "<length>"; inherits: false; initial-value: 0px; }\r
#seraphim-panel .sx-scroll {\r
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--sx-fade-above), #000 calc(100% - var(--sx-fade-below)), transparent 100%);\r
    mask-image: linear-gradient(to bottom, transparent 0, #000 var(--sx-fade-above), #000 calc(100% - var(--sx-fade-below)), transparent 100%);\r
    transition: --sx-fade-above 0.2s var(--sx-ease), --sx-fade-below 0.2s var(--sx-ease);\r
}\r
#seraphim-panel .sx-scroll[data-more-above] { --sx-fade-above: 32px; }\r
#seraphim-panel .sx-scroll[data-more-below] { --sx-fade-below: 40px; }\r
\r
#seraphim-panel .sx-group-title {\r
    margin: 14px 4px 6px;\r
    color: var(--sx-text-2);\r
    font: 600 12px/16px var(--sx-font);\r
}\r
\r
#seraphim-panel .sx-group {\r
    border: 1px solid var(--sx-card-stroke);\r
    border-radius: var(--sx-radius-control);\r
    background: var(--sx-card);\r
}\r
\r
#seraphim-panel .sx-row {\r
    display: grid;\r
    grid-template-columns: 16px minmax(0, 1fr) auto;\r
    align-items: center;\r
    column-gap: 12px;\r
    min-height: 48px;\r
    padding: 8px 12px 8px 14px;\r
}\r
#seraphim-panel .sx-row + .sx-row { border-top: 1px solid var(--sx-divider); }\r
\r
#seraphim-panel .sx-row-icon { grid-column: 1; grid-row: 1; width: 16px; height: 16px; color: var(--sx-text-2); }\r
#seraphim-panel .sx-row-label {\r
    grid-column: 2;\r
    grid-row: 1;\r
    display: flex;\r
    flex-wrap: wrap;\r
    align-items: center;\r
    gap: 2px 8px;\r
    min-width: 0;\r
}\r
#seraphim-panel .sx-row > .sx-combo,\r
#seraphim-panel .sx-row > .sx-toggle { grid-column: 3; grid-row: 1; }\r
#seraphim-panel .sx-row-note {\r
    grid-column: 2 / 4;\r
    grid-row: 2;\r
    margin-top: 2px;\r
    color: var(--sx-text-3);\r
    font-size: 12px;\r
    line-height: 16px;\r
}\r
\r
#seraphim-panel .sx-row[data-changed] .sx-row-icon { color: var(--sx-accent); }\r
\r
#seraphim-panel .sx-tag {\r
    padding: 0 6px;\r
    border-radius: 10px;\r
    background: rgba(252, 225, 0, 0.12);\r
    color: #fce100;\r
    font-size: 11px;\r
    line-height: 16px;\r
}\r
\r
#seraphim-panel .sx-hint {\r
    margin: 10px 4px 0;\r
    color: var(--sx-text-3);\r
    font-size: 12px;\r
    line-height: 16px;\r
}\r
\r
#seraphim-panel .sx-row[data-kind=range] .sx-slider { display: contents; }\r
#seraphim-panel .sx-row[data-kind=range] .sx-slider-value { grid-column: 3; grid-row: 1; }\r
#seraphim-panel .sx-row[data-kind=range] .sx-slider-input {\r
    grid-column: 2 / 4;\r
    grid-row: 2;\r
    width: 100%;\r
    margin: 6px 0 2px;\r
}\r
#seraphim-panel .sx-row[data-kind=range] .sx-row-note { grid-row: 3; }\r
\r
#seraphim-panel .sx-row[data-kind=multi] .sx-checks {\r
    grid-column: 2 / 4;\r
    grid-row: 3;\r
    margin-top: 6px;\r
}\r
\r
#seraphim-panel .sx-row-plain {\r
    display: flex;\r
    gap: 12px;\r
    min-height: 40px;\r
    color: var(--sx-text-2);\r
}\r
\r
#seraphim-panel .sx-footer {\r
    display: flex;\r
    flex: none;\r
    justify-content: flex-end;\r
    gap: 8px;\r
    padding: 10px 12px;\r
    border-top: 1px solid var(--sx-divider);\r
    background: rgba(32, 32, 32, 0.5);\r
}\r
#seraphim-panel .sx-footer:empty { display: none; }\r
\r
#seraphim-panel .sx-combo {\r
    position: relative;\r
    display: inline-flex;\r
    width: 150px;\r
    max-width: 100%;\r
}\r
#seraphim-panel .sx-combo-input {\r
    appearance: none;\r
    width: 100%;\r
    height: 32px;\r
    padding: 0 36px 0 11px;\r
    border: 1px solid var(--sx-control-stroke);\r
    border-bottom-color: var(--sx-control-stroke-bottom);\r
    border-radius: var(--sx-radius-control);\r
    background: var(--sx-control);\r
    color: var(--sx-text-1);\r
    font-size: 14px;\r
    line-height: 20px;\r
    text-overflow: ellipsis;\r
    cursor: default;\r
    transition: background 0.083s;\r
}\r
#seraphim-panel .sx-combo-input:hover { background: var(--sx-control-hover); }\r
#seraphim-panel .sx-combo-input:active { background: var(--sx-control-press); }\r
#seraphim-panel .sx-combo-input:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }\r
#seraphim-panel .sx-combo-input option { background: #2c2c2c; color: #fff; }\r
#seraphim-panel .sx-combo-chevron {\r
    position: absolute;\r
    top: 50%;\r
    right: 11px;\r
    width: 14px;\r
    height: 14px;\r
    margin-top: -7px;\r
    color: var(--sx-text-2);\r
    pointer-events: none;\r
}\r
\r
#seraphim-panel .sx-toggle {\r
    display: inline-flex;\r
    align-items: center;\r
    gap: 12px;\r
    cursor: default;\r
}\r
#seraphim-panel .sx-toggle-state { display: none; }\r
\r
#seraphim-panel .sx-toggle-input {\r
    appearance: none;\r
    position: relative;\r
    flex: none;\r
    width: 40px;\r
    height: 20px;\r
    border: 1px solid var(--sx-control-strong);\r
    border-radius: 10px;\r
    background: rgba(0, 0, 0, 0.1);\r
    transition: background 0.083s, border-color 0.083s;\r
}\r
#seraphim-panel .sx-toggle-input::after {\r
    content: "";\r
    position: absolute;\r
    top: 3px;\r
    left: 3px;\r
    width: 12px;\r
    height: 12px;\r
    border-radius: 6px;\r
    background: var(--sx-text-2);\r
    transition: transform 0.167s var(--sx-ease), width 0.167s var(--sx-ease), height 0.167s var(--sx-ease), top 0.167s var(--sx-ease);\r
}\r
#seraphim-panel .sx-toggle-input:hover { background: rgba(255, 255, 255, 0.0419); }\r
#seraphim-panel .sx-toggle-input:hover::after { width: 14px; height: 14px; top: 2px; }\r
#seraphim-panel .sx-toggle-input:active::after { width: 17px; }\r
#seraphim-panel .sx-toggle-input:checked {\r
    border-color: var(--sx-accent);\r
    background: var(--sx-accent);\r
}\r
#seraphim-panel .sx-toggle-input:checked:hover { background: var(--sx-accent-hover); border-color: var(--sx-accent-hover); }\r
#seraphim-panel .sx-toggle-input:checked::after {\r
    background: var(--sx-text-on-accent);\r
    transform: translateX(20px);\r
}\r
#seraphim-panel .sx-toggle-input:checked:hover::after { transform: translateX(18px); }\r
#seraphim-panel .sx-toggle-input:checked:active::after { transform: translateX(15px); }\r
#seraphim-panel .sx-toggle-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }\r
\r
#seraphim-panel .sx-slider {\r
    display: flex;\r
    align-items: center;\r
    gap: 12px;\r
}\r
#seraphim-panel .sx-slider-input {\r
    --sx-fill: 50%;\r
    appearance: none;\r
    width: 180px;\r
    height: 20px;\r
    background: transparent;\r
    cursor: default;\r
}\r
#seraphim-panel .sx-slider-input::-webkit-slider-runnable-track {\r
    height: 4px;\r
    border-radius: 2px;\r
    background: linear-gradient(to right, var(--sx-accent) var(--sx-fill), var(--sx-control-strong) var(--sx-fill));\r
}\r
#seraphim-panel .sx-slider-input::-moz-range-track {\r
    height: 4px;\r
    border-radius: 2px;\r
    background: linear-gradient(to right, var(--sx-accent) var(--sx-fill), var(--sx-control-strong) var(--sx-fill));\r
}\r
#seraphim-panel .sx-slider-input::-webkit-slider-thumb {\r
    appearance: none;\r
    width: 20px;\r
    height: 20px;\r
    margin-top: -8px;\r
    border: 1px solid rgba(255, 255, 255, 0.094);\r
    border-radius: 50%;\r
    background: radial-gradient(circle, var(--sx-accent) 0 6px, #454545 6.5px);\r
    transition: background 0.083s;\r
}\r
#seraphim-panel .sx-slider-input::-moz-range-thumb {\r
    width: 20px;\r
    height: 20px;\r
    border: 1px solid rgba(255, 255, 255, 0.094);\r
    border-radius: 50%;\r
    background: radial-gradient(circle, var(--sx-accent) 0 6px, #454545 6.5px);\r
}\r
#seraphim-panel .sx-slider-input:hover::-webkit-slider-thumb { background: radial-gradient(circle, var(--sx-accent) 0 7px, #454545 7.5px); }\r
#seraphim-panel .sx-slider-input:active::-webkit-slider-thumb { background: radial-gradient(circle, var(--sx-accent-press) 0 5px, #454545 5.5px); }\r
#seraphim-panel .sx-slider-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 4px; }\r
\r
#seraphim-panel .sx-slider-value {\r
    min-width: 0;\r
    color: var(--sx-text-2);\r
    text-align: right;\r
    font-variant-numeric: tabular-nums;\r
}\r
\r
#seraphim-panel .sx-checks {\r
    display: grid;\r
    grid-template-columns: repeat(2, minmax(0, 1fr));\r
    gap: 0 12px;\r
    width: 100%;\r
}\r
#seraphim-panel .sx-check {\r
    display: flex;\r
    align-items: center;\r
    gap: 8px;\r
    min-height: 32px;\r
    cursor: default;\r
}\r
#seraphim-panel .sx-check-input {\r
    appearance: none;\r
    flex: none;\r
    width: 20px;\r
    height: 20px;\r
    border: 1px solid var(--sx-control-strong);\r
    border-radius: var(--sx-radius-control);\r
    background: rgba(0, 0, 0, 0.1);\r
    transition: background 0.083s;\r
}\r
#seraphim-panel .sx-check-input:hover { background: rgba(255, 255, 255, 0.0419); }\r
#seraphim-panel .sx-check-input:checked {\r
    border-color: var(--sx-accent);\r
    background: var(--sx-accent) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M5 10.4l3.3 3.1L15 6.8' fill='none' stroke='%23000' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / 20px no-repeat;\r
}\r
#seraphim-panel .sx-check-input:checked:hover { background-color: var(--sx-accent-hover); }\r
#seraphim-panel .sx-check-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }\r
\r
#seraphim-panel .sx-button {\r
    flex: none;\r
    min-width: 96px;\r
    height: 32px;\r
    padding: 0 12px;\r
    border: 1px solid var(--sx-control-stroke);\r
    border-bottom-color: var(--sx-control-stroke-bottom);\r
    border-radius: var(--sx-radius-control);\r
    background: var(--sx-control);\r
    color: var(--sx-text-1);\r
    font-size: 14px;\r
    cursor: default;\r
    transition: background 0.083s;\r
}\r
#seraphim-panel .sx-button:hover { background: var(--sx-control-hover); }\r
#seraphim-panel .sx-button:active { background: var(--sx-control-press); color: var(--sx-text-2); }\r
#seraphim-panel .sx-button-accent {\r
    border-color: rgba(255, 255, 255, 0.08);\r
    border-bottom-color: rgba(0, 0, 0, 0.14);\r
    background: var(--sx-accent);\r
    color: var(--sx-text-on-accent);\r
}\r
#seraphim-panel .sx-button-accent:hover { background: var(--sx-accent-hover); }\r
#seraphim-panel .sx-button-accent:active { background: var(--sx-accent-press); color: rgba(0, 0, 0, 0.5); }\r
#seraphim-panel .sx-button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }\r
#seraphim-panel .sx-button[data-armed] { background: #c42b1c; border-color: #c42b1c; color: #fff; }\r
\r
#seraphim-panel .sx-infobar {\r
    display: flex;\r
    align-items: center;\r
    gap: 10px;\r
    margin-top: 10px;\r
    padding: 8px 8px 8px 12px;\r
    border: 1px solid var(--sx-card-stroke);\r
    border-radius: var(--sx-radius-control);\r
    background: #433519;\r
}\r
#seraphim-panel .sx-infobar-icon { width: 18px; height: 18px; color: #fce100; }\r
#seraphim-panel .sx-infobar-text {\r
    display: flex;\r
    flex: 1;\r
    flex-wrap: wrap;\r
    column-gap: 12px;\r
}\r
#seraphim-panel .sx-infobar-text strong { font-weight: 600; }\r
\r
#seraphim-panel .sx-about-hero {\r
    margin-top: 10px;\r
    padding: 14px;\r
    border: 1px solid var(--sx-card-stroke);\r
    border-radius: var(--sx-radius-control);\r
    background: var(--sx-card);\r
}\r
#seraphim-panel .sx-about-name { font: 600 16px/22px var(--sx-font-display); }\r
\r
#seraphim-panel kbd {\r
    min-width: 40px;\r
    padding: 1px 8px;\r
    border: 1px solid var(--sx-control-stroke);\r
    border-bottom-width: 2px;\r
    border-radius: var(--sx-radius-control);\r
    background: var(--sx-control);\r
    color: var(--sx-text-1);\r
    font: 600 12px/18px var(--sx-font);\r
    text-align: center;\r
}\r
\r
#seraphim-panel .sx-feature { flex-wrap: wrap; align-items: center; color: var(--sx-text-1); }\r
#seraphim-panel .sx-dot {\r
    width: 8px;\r
    height: 8px;\r
    border-radius: 50%;\r
    background: var(--sx-text-3);\r
}\r
#seraphim-panel .sx-feature[data-state=ok] .sx-dot { background: #6ccb5f; }\r
#seraphim-panel .sx-feature[data-state=failed] .sx-dot { background: #ff99a4; }\r
#seraphim-panel .sx-feature-reason {\r
    flex-basis: 100%;\r
    padding-left: 20px;\r
    color: #ff99a4;\r
    font-size: 12px;\r
}\r
`;

  // src/ui/panel.ts
  var TITLE_BAR_SLOT = "#title-bar [role=toolbar] > :last-child";
  var POSITION_KEY = "Seraphim.Panel";
  var WIDTH = 400;
  var MARGIN = 12;
  var APPLIES_TAG = { reload: "Needs reload" };
  var TAB_HINT = {
    stream: "Changes apply when you start your next game.",
    region: "The region applies to your next game; the bypass needs a reload."
  };
  var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  class Flyout {
    #ctx;
    #registry;
    #initial;
    #root = null;
    #content;
    #footer;
    #tabs;
    #tab = "stream";
    #controls = new Map;
    #position;
    constructor(ctx, registry) {
      this.#ctx = ctx;
      this.#registry = registry;
      this.#initial = ctx.settings.all();
      this.#position = this.#loadPosition();
      ctx.settings.subscribe((key) => this.#onSetting(key));
      registry.onChange(() => this.#tab === "about" && this.#render());
      ctx.bus.on("regions:listed", () => this.#tab === "region" && this.#render());
      window.addEventListener("resize", () => {
        this.#place();
        this.#updateEdges();
      });
    }
    toggle() {
      this.#root ? this.close() : this.open();
    }
    open() {
      if (this.#root) {
        return;
      }
      addStyle(panel_default, "seraphim-panel-css");
      this.#root = this.#build();
      document.documentElement.append(this.#root);
      this.#render();
      this.#place();
      this.#updateEdges();
      this.#root.focus({ preventScroll: true });
    }
    close() {
      this.#root?.remove();
      this.#root = null;
      this.#controls.clear();
    }
    #build() {
      const header = h("header", { class: "sx-header" }, h("span", { class: "sx-title" }, "Seraphim"), h("span", { class: "sx-header-spacer" }), h("button", { type: "button", class: "sx-icon-button", title: "Close (Insert)", "aria-label": "Close", onclick: () => this.close() }, icon("close")));
      this.#enableDrag(header);
      const tab = (id, label, iconName, iconOnly = false) => h("button", {
        type: "button",
        role: "tab",
        class: `sx-tab${iconOnly ? " sx-tab-icon" : ""}`,
        "data-tab": id,
        "aria-selected": String(id === this.#tab),
        title: label,
        "aria-label": iconOnly ? label : undefined,
        onclick: () => this.#select(id)
      }, iconOnly ? icon(iconName) : label);
      this.#tabs = h("nav", { class: "sx-tabs", role: "tablist", "aria-label": "Settings" }, ...SECTIONS.map((s) => tab(s.id, s.id === "stream" ? "Stream" : s.title, s.icon)), tab("about", "About", "info", true));
      this.#content = h("div", { class: "sx-scroll", role: "tabpanel", onscroll: () => this.#updateEdges() });
      this.#footer = h("div", { class: "sx-footer" });
      const root = h("div", {
        id: "seraphim-panel",
        class: "sx-flyout",
        role: "dialog",
        "aria-label": "Seraphim settings",
        tabindex: -1,
        onkeydown: (e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            this.close();
          }
        }
      }, header, this.#tabs, this.#content, this.#footer);
      root.addEventListener("wheel", (e) => {
        e.stopPropagation();
        const list = this.#content;
        const inList = list.contains(e.target);
        const canScroll = inList && (e.deltaY < 0 ? list.scrollTop > 0 : list.scrollTop + list.clientHeight < list.scrollHeight - 1);
        if (!canScroll) {
          e.preventDefault();
        }
      }, { passive: false });
      return root;
    }
    #enableDrag(handle) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest("button") || !this.#root) {
          return;
        }
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const rect = this.#root.getBoundingClientRect();
        const offsetX = e.clientX - rect.left;
        const offsetY = e.clientY - rect.top;
        this.#root.classList.add("sx-dragging");
        const move = (ev) => {
          this.#position = { x: ev.clientX - offsetX, y: ev.clientY - offsetY };
          this.#place();
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          this.#root?.classList.remove("sx-dragging");
          this.#position && localStorage.setItem(POSITION_KEY, JSON.stringify(this.#position));
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      });
    }
    #place() {
      const root = this.#root;
      if (!root) {
        return;
      }
      const width = Math.min(WIDTH, window.innerWidth - MARGIN * 2);
      root.style.width = `${width}px`;
      const wanted = this.#position ?? { x: window.innerWidth - width - MARGIN * 2, y: 72 };
      const x = Math.min(Math.max(wanted.x, MARGIN), window.innerWidth - width - MARGIN);
      const y = Math.min(Math.max(wanted.y, MARGIN), Math.max(MARGIN, window.innerHeight - root.offsetHeight - MARGIN));
      root.style.left = `${x}px`;
      root.style.top = `${y}px`;
      if (this.#position) {
        this.#position = { x, y };
      }
    }
    #loadPosition() {
      try {
        const saved = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null");
        return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? { x: saved.x, y: saved.y } : null;
      } catch {
        return null;
      }
    }
    #updateEdges() {
      const el = this.#content;
      if (!el) {
        return;
      }
      const more = (yes, name) => yes ? el.setAttribute(name, "") : el.removeAttribute(name);
      more(el.scrollTop > 1, "data-more-above");
      more(el.scrollTop + el.clientHeight < el.scrollHeight - 1, "data-more-below");
    }
    #select(tab) {
      this.#tab = tab;
      this.#tabs.querySelectorAll(".sx-tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
      this.#render();
      this.#content.scrollTop = 0;
      this.#place();
    }
    #render() {
      if (!this.#root) {
        return;
      }
      const scroll = this.#content.scrollTop;
      this.#controls.clear();
      this.#content.replaceChildren(...this.#tab === "about" ? this.#about() : this.#settingsTab());
      this.#footer.replaceChildren(...this.#footerActions());
      this.#content.scrollTop = scroll;
      this.#updateEdges();
    }
    #settingsTab() {
      const section = SECTIONS.find((s) => s.id === this.#tab);
      const nodes = [];
      const info = this.#reloadNotice();
      info && nodes.push(info);
      const hint = TAB_HINT[section.id];
      hint && nodes.push(h("p", { class: "sx-hint" }, hint));
      const groups = new Map;
      for (const field of section.fields) {
        groups.set(field.group, [...groups.get(field.group) ?? [], field]);
      }
      for (const [title, fields] of groups) {
        nodes.push(h("h3", { class: "sx-group-title" }, title), h("div", { class: "sx-group" }, ...fields.map((f) => this.#row(f))));
      }
      return nodes;
    }
    #row(field) {
      const { settings, state } = this.#ctx;
      const id = `sx-${field.key}`;
      const value = settings.get(field.key);
      const set = (v) => settings.set(field.key, v);
      let control;
      switch (field.kind) {
        case "select":
          control = comboBox(id, field.options(state, String(value)), String(value), set);
          break;
        case "toggle":
          control = toggleSwitch(id, value, set);
          break;
        case "range":
          control = slider(id, value, field, set);
          break;
        case "multi":
          control = checkGroup(id, field.options, value, set);
          break;
      }
      this.#controls.set(field.key, control);
      const tag = APPLIES_TAG[field.applies];
      return h("div", {
        class: "sx-row",
        "data-kind": field.kind,
        "data-key": field.key,
        "data-changed": !same(value, DEFAULTS[field.key]) || undefined
      }, icon(field.icon, "sx-row-icon"), h("label", { class: "sx-row-label", for: field.kind === "multi" ? undefined : id }, field.label, tag && h("span", { class: "sx-tag", "data-applies": field.applies }, tag)), control.el, field.note && h("div", { class: "sx-row-note" }, field.note));
    }
    #reloadNotice() {
      const pending = SECTIONS.flatMap((s) => s.fields).filter((f) => f.applies === "reload" && !same(this.#ctx.settings.get(f.key), this.#initial[f.key]));
      if (!pending.length) {
        return null;
      }
      return h("div", { class: "sx-infobar", role: "status" }, icon("warning", "sx-infobar-icon"), h("span", { class: "sx-infobar-text" }, "Reload the page to apply the region bypass."), button("Reload", () => location.reload(), "accent"));
    }
    #footerActions() {
      if (this.#tab === "stats") {
        return [button("Show / hide stats (F9)", () => this.#ctx.bus.emit("stats:toggle", {}))];
      }
      if (this.#tab !== "about") {
        return [];
      }
      const reset = button("Reset all settings", () => {
        if (reset.dataset.armed) {
          this.#ctx.settings.reset();
          this.#render();
          return;
        }
        reset.dataset.armed = "true";
        reset.textContent = "Click again to confirm";
        setTimeout(() => {
          delete reset.dataset.armed;
          reset.textContent = "Reset all settings";
        }, 3000);
      });
      return [reset];
    }
    #about() {
      const statuses = this.#registry.statuses();
      const failed = statuses.filter((s) => s.state === "failed");
      const shortcut = (key, what) => h("div", { class: "sx-row sx-row-plain" }, h("kbd", null, key), h("span", null, what));
      return [
        h("div", { class: "sx-about-hero" }, h("div", { class: "sx-about-name" }, "Seraphim xCloud"), h("div", { class: "sx-row-note" }, `Version ${"0.3.0"}`)),
        h("h3", { class: "sx-group-title" }, "Shortcuts"),
        h("div", { class: "sx-group" }, shortcut("Insert", "Open or close this panel"), shortcut("F9", "Show or hide stats"), shortcut("Esc", "Close this panel while it has focus")),
        h("h3", { class: "sx-group-title" }, failed.length ? `Features (${failed.length} failed)` : `Features (${statuses.length} running)`),
        h("div", { class: "sx-group" }, ...statuses.map((s) => h("div", { class: "sx-row sx-row-plain sx-feature", "data-state": s.state }, h("span", { class: "sx-dot" }), h("span", null, s.name), s.state === "failed" && h("span", { class: "sx-feature-reason" }, s.reason))))
      ];
    }
    #onSetting(key) {
      if (!this.#root) {
        return;
      }
      const value = this.#ctx.settings.get(key);
      this.#controls.get(key)?.sync(value);
      const row = this.#content.querySelector(`.sx-row[data-key="${key}"]`);
      if (row) {
        same(value, DEFAULTS[key]) ? row.removeAttribute("data-changed") : row.setAttribute("data-changed", "");
      }
      if (SECTIONS.some((s) => s.fields.some((f) => f.key === key && f.applies === "reload"))) {
        this.#render();
      }
    }
  }
  function settingsPanel(registry) {
    return {
      id: "panel",
      name: "Settings panel",
      async install(ctx) {
        const { bus, log } = ctx;
        const flyout = new Flyout(ctx, registry);
        bus.on("panel:toggle", () => flyout.toggle());
        window.addEventListener("keydown", (e) => {
          if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) {
            return;
          }
          if (e.key === "Insert") {
            e.preventDefault();
            bus.emit("panel:toggle", {});
          } else if (e.key === "F9") {
            e.preventDefault();
            bus.emit("stats:toggle", {});
          }
        }, true);
        await domReady();
        if (!window.__SERAPHIM_DEV__) {
          await hydrationCommitted();
        }
        addStyle(panel_default, "seraphim-panel-css");
        const entry = h("button", {
          type: "button",
          id: "seraphim-entry",
          title: "Seraphim (Insert)",
          "aria-label": "Seraphim settings",
          onclick: () => bus.emit("panel:toggle", {})
        }, seraphimMark());
        const inject = () => {
          if (!entry.isConnected) {
            document.querySelector(TITLE_BAR_SLOT)?.prepend(entry);
          }
        };
        inject();
        new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
        log.info("ready: press Insert for settings, F9 for stats");
      }
    };
  }

  // src/main.ts
  var log = logger("main");
  var dev = !!window.__SERAPHIM_DEV__;
  function boot() {
    const settings = new SettingsStore(window.localStorage);
    const territory = dev ? "ok" : syncTerritoryCookie(document, window.localStorage, window.sessionStorage, settings.get("bypass"));
    if (territory === "reload") {
      log.info("reloading to apply the region bypass");
      window.stop();
      window.location.reload();
      return;
    }
    const bus = new Bus;
    const state = { peer: null, video: null, regions: [] };
    const registry = new FeatureRegistry;
    registry.add(peerConnection, streamRequests, region, streamWatch, video, stats, settingsPanel(registry));
    window.Seraphim = { version: "0.3.0", settings, registry, state, bus };
    registry.installAll({ win: window, settings, bus, state }).then((statuses) => {
      if (territory === "stuck") {
        registry.fail("region", "the browser did not keep the territory cookie; check that cookies are allowed for play.xbox.com");
      }
      log.info(`v${"0.3.0"}`, statuses.map((s) => `${s.id}:${s.state}`).join(" "));
    });
  }
  if ((window.location.hostname === "play.xbox.com" || dev) && window.top === window) {
    try {
      boot();
    } catch (e) {
      log.error("boot failed", e);
    }
  }
})();
