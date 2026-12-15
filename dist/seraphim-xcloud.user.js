// ==UserScript==
// @name         Seraphim xCloud
// @namespace    https://github.com/SeraphimTeam/seraphim-xcloud
// @version      0.5.2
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
    statsColors: true,
    userAgent: "default",
    userAgentCustom: "",
    keybinds: {
      panel: "Insert",
      stats: "F9",
      mkb: "F8",
      screenshot: "F2",
      filters: ""
    },
    mkbEnabled: false,
    nativeMkb: "default",
    mkbMouse: "right",
    mkbSensitivity: 100,
    mkbDeadzone: 20,
    mkbMapping: {
      A: "Space",
      B: "KeyC",
      X: "KeyR",
      Y: "KeyV",
      LB: "KeyQ",
      RB: "KeyF",
      LT: "Mouse2",
      RT: "Mouse0",
      View: "Tab",
      Menu: "Enter",
      Nexus: "Backquote",
      LS: "KeyX",
      RS: "KeyZ",
      Up: "ArrowUp",
      Down: "ArrowDown",
      Left: "ArrowLeft",
      Right: "ArrowRight",
      LSUp: "KeyW",
      LSDown: "KeyS",
      LSLeft: "KeyA",
      LSRight: "KeyD",
      RSUp: "KeyU",
      RSDown: "KeyJ",
      RSLeft: "KeyH",
      RSRight: "KeyK"
    },
    pollRateMs: 4
  };
  var ONE_OF = {
    resolution: ["auto", "720p", "1080p", "1080p-hq"],
    codec: ["default", "low", "normal", "high"],
    bypass: ["off", "br", "jp", "kr", "pl", "us"],
    renderer: ["css", "webgl2"],
    powerPreference: ["default", "low-power", "high-performance"],
    sharpenFilter: ["usm", "cas"],
    statsPosition: ["top-left", "top-center", "top-right"],
    statsTextSize: ["small", "medium", "large"],
    userAgent: ["default", "windows-edge", "macos-safari", "smart-tv", "android", "custom"],
    nativeMkb: ["default", "on", "off"],
    mkbMouse: ["right", "left", "off"]
  };
  var RANGES = {
    maxBitrateKbps: [0, 50000],
    sharpness: [0, 10],
    saturation: [50, 150],
    contrast: [50, 150],
    brightness: [50, 150],
    maxFps: [10, 60],
    statsOpacity: [0, 100],
    mkbSensitivity: [10, 300],
    mkbDeadzone: [0, 50],
    pollRateMs: [4, 60]
  };
  var KEY_MAPS = ["keybinds", "mkbMapping"];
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
    if (KEY_MAPS.includes(key)) {
      const saved = value;
      const merged = { ...fallback };
      for (const slot of Object.keys(merged)) {
        typeof saved?.[slot] === "string" && (merged[slot] = saved[slot]);
      }
      return merged;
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

  // src/ui/keys.ts
  var NAMES = {
    Mouse0: "Left click",
    Mouse1: "Middle click",
    Mouse2: "Right click",
    Mouse3: "Mouse 4",
    Mouse4: "Mouse 5",
    WheelUp: "Wheel up",
    WheelDown: "Wheel down",
    Space: "Space",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    ShiftLeft: "Left Shift",
    ShiftRight: "Right Shift",
    ControlLeft: "Left Ctrl",
    ControlRight: "Right Ctrl",
    AltLeft: "Left Alt",
    AltRight: "Right Alt",
    CapsLock: "Caps Lock",
    PageUp: "Page Up",
    PageDown: "Page Down"
  };
  function keyLabel(code) {
    if (!code) {
      return "Not set";
    }
    if (NAMES[code]) {
      return NAMES[code];
    }
    return code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad(\w)/, "Num $1");
  }
  function mouseCode(button) {
    return `Mouse${button}`;
  }
  function wheelCode(e) {
    if (e.deltaY < 0) {
      return "WheelUp";
    }
    return e.deltaY > 0 ? "WheelDown" : null;
  }
  function isTyping(target) {
    const el = target;
    return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  }
  function codeOf(e) {
    if (e.code) {
      return e.code;
    }
    const key = e.key;
    if (/^[a-z]$/i.test(key)) {
      return `Key${key.toUpperCase()}`;
    }
    if (/^\d$/.test(key)) {
      return `Digit${key}`;
    }
    return key === " " ? "Space" : key;
  }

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

  // src/ui/toast.ts
  var CSS = `
#seraphim-toast {
    position: fixed;
    top: 24px;
    left: 50%;
    z-index: 2147483601;
    padding: 10px 16px;
    border: 1px solid rgba(255, 255, 255, 0.0837);
    border-radius: 8px;
    background: rgba(40, 40, 40, 0.86);
    backdrop-filter: blur(30px) saturate(140%);
    box-shadow: 0 8px 16px rgba(0, 0, 0, 0.26);
    color: #fff;
    font: 400 14px/20px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    transform: translateX(-50%);
    pointer-events: none;
    transition: opacity 0.2s, transform 0.2s cubic-bezier(0, 0, 0, 1);
}
#seraphim-toast[hidden] { display: block; opacity: 0; transform: translate(-50%, -8px); }
#seraphim-toast strong { font-weight: 600; }
`;
  var box = null;
  var timer = 0;
  function toast(title, detail = "", ms = 2500) {
    if (!box) {
      addStyle(CSS, "seraphim-toast-css");
      box = h("div", { id: "seraphim-toast", role: "status", hidden: true });
    }
    box.replaceChildren(h("strong", null, title), detail ? ` ${detail}` : "");
    document.documentElement.append(box);
    requestAnimationFrame(() => box && (box.hidden = false));
    clearTimeout(timer);
    timer = window.setTimeout(() => box && (box.hidden = true), ms);
  }

  // src/features/mkb/pad.ts
  var BUTTON_INDEX = {
    A: 0,
    B: 1,
    X: 2,
    Y: 3,
    LB: 4,
    RB: 5,
    LT: 6,
    RT: 7,
    View: 8,
    Menu: 9,
    LS: 10,
    RS: 11,
    Up: 12,
    Down: 13,
    Left: 14,
    Right: 15,
    Nexus: 16
  };
  var STICK_DIRS = {
    LSUp: [0, "y", -1],
    LSDown: [0, "y", 1],
    LSLeft: [0, "x", -1],
    LSRight: [0, "x", 1],
    RSUp: [1, "y", -1],
    RSDown: [1, "y", 1],
    RSLeft: [1, "x", -1],
    RSRight: [1, "x", 1]
  };
  function mouseToStick(dx, dy, sensitivity, deadzone) {
    let x = dx * sensitivity * 0.001;
    let y = dy * sensitivity * 0.001;
    const length = Math.hypot(x, y);
    const floor = deadzone * 0.01;
    if (length > 0 && length < floor) {
      x *= floor / length;
      y *= floor / length;
    } else if (length > 1) {
      x /= length;
      y /= length;
    }
    return [x, y];
  }

  class VirtualPad {
    id = "Seraphim virtual controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)";
    #buttons = new Array(17).fill(0);
    #held = new Set;
    #mouse = [null, null];
    #snapshot = null;
    #unseen = new Set;
    #pendingRelease = new Set;
    press(button, down) {
      if (down) {
        this.#unseen.add(button);
        this.#pendingRelease.delete(button);
      } else if (this.#unseen.has(button)) {
        this.#pendingRelease.add(button);
        return;
      }
      this.#apply(button, down);
    }
    #apply(button, down) {
      if (button in STICK_DIRS) {
        const dir = button;
        down ? this.#held.add(dir) : this.#held.delete(dir);
      } else {
        this.#buttons[BUTTON_INDEX[button]] = down ? 1 : 0;
      }
      this.#snapshot = null;
    }
    setMouse(stick, x, y) {
      this.#mouse[stick] = [x, y];
      this.#snapshot = null;
    }
    clearMouse(stick) {
      if (this.#mouse[stick]) {
        this.#mouse[stick] = null;
        this.#snapshot = null;
      }
    }
    reset() {
      this.#unseen.clear();
      this.#pendingRelease.clear();
      this.#buttons.fill(0);
      this.#held.clear();
      this.#mouse = [null, null];
      this.#snapshot = null;
    }
    axes() {
      const axes = [0, 0, 0, 0];
      for (const dir of this.#held) {
        const [stick, axis, sign] = STICK_DIRS[dir];
        axes[stick * 2 + (axis === "x" ? 0 : 1)] += sign;
      }
      for (const stick of [0, 1]) {
        const mouse = this.#mouse[stick];
        if (mouse) {
          [axes[stick * 2], axes[stick * 2 + 1]] = mouse;
          continue;
        }
        const length = Math.hypot(axes[stick * 2], axes[stick * 2 + 1]);
        if (length > 1) {
          axes[stick * 2] /= length;
          axes[stick * 2 + 1] /= length;
        }
      }
      return axes;
    }
    gamepad(index, connected = true) {
      if (!this.#snapshot || this.#snapshot.index !== index || this.#snapshot.connected !== connected) {
        this.#snapshot = {
          id: this.id,
          index,
          connected,
          mapping: "standard",
          timestamp: performance.now(),
          axes: this.axes(),
          buttons: this.#buttons.map((value) => ({ pressed: value > 0, touched: value > 0, value })),
          vibrationActuator: null,
          hapticActuators: []
        };
      }
      const snapshot = this.#snapshot;
      this.#unseen.clear();
      if (this.#pendingRelease.size) {
        for (const button of this.#pendingRelease) {
          this.#apply(button, false);
        }
        this.#pendingRelease.clear();
      }
      return snapshot;
    }
  }

  // src/features/mkb/index.ts
  var MOUSE_IDLE_MS = 50;
  var WHEEL_HOLD_MS = 60;
  var MIN_HOLD_MS = 40;
  function inUse(gamepad) {
    return gamepad.buttons.some((b) => b.pressed) || gamepad.axes.some((a) => Math.abs(a) > 0.5);
  }
  function padEvent(type, gamepad) {
    const event = new Event(type);
    Object.defineProperty(event, "gamepad", { value: gamepad });
    window.dispatchEvent(event);
  }
  var mkb = {
    id: "mkb",
    name: "Mouse & keyboard",
    install({ win, settings, bus, state, log }) {
      const pad = new VirtualPad;
      const pressedAt = new Map;
      const press = (button, down) => {
        if (down) {
          pressedAt.set(button, performance.now());
          pad.press(button, true);
          return;
        }
        const left = MIN_HOLD_MS - (performance.now() - (pressedAt.get(button) ?? 0));
        left > 0 ? setTimeout(() => pad.press(button, false), left) : pad.press(button, false);
      };
      const nav = win.navigator;
      const nativeGetGamepads = nav.getGamepads.bind(nav);
      const realPads = () => Array.from(nativeGetGamepads()).filter((p) => !!p?.connected);
      let handedOver = false;
      nav.getGamepads = function() {
        const list = Array.from(nativeGetGamepads());
        if (state.mkbActive) {
          if (list.some((p) => p?.connected && inUse(p))) {
            handedOver = true;
            queueMicrotask(() => document.pointerLockElement && document.exitPointerLock());
          } else {
            list[0] = pad.gamepad(0);
          }
        }
        return list;
      };
      const usable = () => settings.get("mkbEnabled") && !!state.video && !state.nativeMkb;
      const buttonFor = (code) => {
        const mapping = settings.get("mkbMapping");
        return Object.keys(mapping).find((button) => mapping[button] === code);
      };
      const isShortcut = (code) => Object.values(settings.get("keybinds")).includes(code);
      const target = () => state.video?.closest("#game-stream") ?? document.body;
      const lock = async () => {
        const el = target();
        try {
          await el.requestPointerLock({ unadjustedMovement: true });
        } catch {
          await el.requestPointerLock();
        }
      };
      let resumeAfterPanel = false;
      const setActive = (active) => {
        if (active === state.mkbActive) {
          return;
        }
        state.mkbActive = active;
        pad.reset();
        padEvent(active ? "gamepadconnected" : "gamepaddisconnected", pad.gamepad(0, active));
        if (!active) {
          for (const real of realPads()) {
            window.dispatchEvent(new GamepadEvent("gamepadconnected", { gamepad: real }));
          }
        }
        log.info(active ? "on" : "off", handedOver ? "(controller took over)" : "");
        if (handedOver && !active) {
          handedOver = false;
          toast("Controller detected", "Mouse & keyboard paused. Click the game to switch back.");
        } else if (!resumeAfterPanel) {
          active ? toast("Mouse & keyboard on", "Press Esc to release the mouse.") : toast("Mouse & keyboard off", "Click the game to turn it back on.");
        }
      };
      document.addEventListener("pointerlockchange", () => setActive(!!document.pointerLockElement && usable()));
      document.addEventListener("pointerlockerror", () => toast("Could not capture the mouse", "Click the game and try again."));
      const onStreamClick = (e) => {
        if (usable() && !state.mkbActive && e.button === 0 && !e.target.closest("#seraphim-panel, .seraphim-guide-entry")) {
          lock().catch((err) => log.warn("pointer lock failed", `${err?.name}: ${err?.message}`));
        }
      };
      bus.on("stream:playing", () => {
        document.addEventListener("mousedown", onStreamClick, true);
        if (usable()) {
          toast("Mouse & keyboard ready", "Click the game to start.", 4000);
        } else if (settings.get("mkbEnabled") && state.nativeMkb) {
          log.info("game has native mouse & keyboard, emulation stays off");
        }
      });
      bus.on("stream:stopped", () => {
        document.removeEventListener("mousedown", onStreamClick, true);
        document.pointerLockElement && document.exitPointerLock();
        setActive(false);
      });
      bus.on("panel:opened", () => {
        if (state.mkbActive && document.pointerLockElement) {
          resumeAfterPanel = true;
          document.exitPointerLock();
        }
      });
      bus.on("panel:closed", () => {
        if (!resumeAfterPanel) {
          return;
        }
        lock().catch((err) => {
          log.warn("could not recapture the mouse", `${err?.name}: ${err?.message}`);
          toast("Click the game to keep playing");
        }).finally(() => {
          resumeAfterPanel = false;
        });
      });
      bus.on("mkb:toggle", () => {
        if (!settings.get("mkbEnabled")) {
          toast("Mouse & keyboard is off", "Turn it on in Seraphim > Controls.");
        } else if (!state.video) {
          toast("Start a game first");
        } else if (state.nativeMkb) {
          toast("This game supports mouse & keyboard itself");
        } else if (state.mkbActive) {
          document.exitPointerLock();
        } else {
          lock().catch((err) => log.warn("pointer lock failed", `${err?.name}: ${err?.message}`));
        }
      });
      settings.subscribe((key) => {
        if (key === "mkbEnabled" && !settings.get("mkbEnabled") && state.mkbActive) {
          document.exitPointerLock();
        }
      });
      const onKey = (e) => {
        const code = codeOf(e);
        if (!state.mkbActive || state.capturingKey || isShortcut(code) || isTyping(e.target)) {
          return;
        }
        const button = buttonFor(code);
        if (!button) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        !e.repeat && press(button, e.type === "keydown");
      };
      win.addEventListener("keydown", onKey, true);
      win.addEventListener("keyup", onKey, true);
      const onMouseButton = (e) => {
        if (!state.mkbActive) {
          return;
        }
        const button = buttonFor(mouseCode(e.button));
        if (button) {
          e.preventDefault();
          e.stopImmediatePropagation();
          press(button, e.type === "mousedown");
        }
      };
      win.addEventListener("mousedown", onMouseButton, true);
      win.addEventListener("mouseup", onMouseButton, true);
      let idle = 0;
      win.addEventListener("mousemove", (e) => {
        const mode = settings.get("mkbMouse");
        if (!state.mkbActive || mode === "off") {
          return;
        }
        const stick = mode === "left" ? 0 : 1;
        const [x, y] = mouseToStick(e.movementX, e.movementY, settings.get("mkbSensitivity"), settings.get("mkbDeadzone"));
        pad.setMouse(stick, x, y);
        clearTimeout(idle);
        idle = window.setTimeout(() => pad.clearMouse(stick), MOUSE_IDLE_MS);
      }, true);
      win.addEventListener("wheel", (e) => {
        if (!state.mkbActive) {
          return;
        }
        const code = wheelCode(e);
        const button = code && buttonFor(code);
        if (!button) {
          return;
        }
        e.preventDefault();
        pad.press(button, true);
        setTimeout(() => pad.press(button, false), WHEEL_HOLD_MS);
        pressedAt.delete(button);
      }, { capture: true, passive: false });
      win.addEventListener("blur", () => pad.reset());
    }
  };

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
      const box2 = h("div", { id: "seraphim-stats", role: "status", "aria-live": "off" });
      let visible = false;
      let timer2 = 0;
      let startedAt = Date.now();
      let mounted = false;
      const applyLook = () => {
        const all = settings.all();
        box2.dataset.position = all.statsPosition;
        box2.dataset.size = all.statsTextSize;
        box2.dataset.colors = String(all.statsColors);
        box2.style.setProperty("--seraphim-stats-bg", `rgba(32, 32, 32, ${all.statsOpacity / 100})`);
      };
      const tick = async () => {
        const peer = state.peer;
        if (!peer || !state.video) {
          box2.replaceChildren(h("span", { class: "seraphim-stat-wait" }, "Seraphim stats: waiting for a stream..."));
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
        box2.replaceChildren(...all.statsItems.map((key) => {
          const [text, grade] = render(key, snap, all, startedAt);
          return h("div", { class: "seraphim-stat", "data-grade": grade || undefined }, h("label", null, STAT_LABELS[key][0]), h("span", null, text));
        }));
      };
      const show = (yes) => {
        visible = yes;
        clearInterval(timer2);
        if (!yes) {
          box2.remove();
          return;
        }
        if (!mounted) {
          addStyle(stats_default, "seraphim-stats-css");
          mounted = true;
        }
        applyLook();
        document.documentElement.append(box2);
        tick();
        timer2 = window.setInterval(tick, INTERVAL_MS);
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
  function rewriteConfiguration(body, opts) {
    let overrides = {};
    try {
      overrides = JSON.parse(body.clientStreamingConfigOverrides || "{}") ?? {};
    } catch {}
    const input = overrides.inputConfiguration ??= {};
    const before = JSON.stringify(overrides);
    if (opts.emulatedMkb) {
      input.offloadGamepadInputToWorker = false;
    }
    if (opts.pollMs) {
      input.pollGamepadsIntervalMs = opts.pollMs;
    }
    if (opts.nativeMkb !== "default") {
      input.enableMouseInput = opts.nativeMkb === "on";
      input.enableKeyboardInput = opts.nativeMkb === "on";
    }
    const changed = JSON.stringify(overrides) !== before;
    changed && (body.clientStreamingConfigOverrides = JSON.stringify(overrides));
    return { changed, nativeMouse: input.enableMouseInput === true };
  }

  // src/features/stream-requests.ts
  var streamRequests = {
    id: "stream-requests",
    name: "Resolution, language & IPv6",
    install({ win, settings, state, log }) {
      wrapFetch(win, (inner) => async function(input, init) {
        const endpoint = cloudSessionEndpoint(input, init);
        if (endpoint === "play") {
          const resolution = settings.get("resolution");
          const locale = settings.get("locale");
          const request = await rewritePlayRequest(new Request(input, init), { resolution, locale });
          log.info("play request", { resolution, locale });
          return inner(request);
        }
        if (endpoint === "configuration") {
          const response = await inner(input, init);
          const text = await response.clone().text();
          if (!response.ok || !text) {
            return response;
          }
          const body = JSON.parse(text);
          const { changed, nativeMouse } = rewriteConfiguration(body, {
            emulatedMkb: settings.get("mkbEnabled"),
            nativeMkb: settings.get("nativeMkb"),
            pollMs: settings.get("pollRateMs")
          });
          state.nativeMkb = nativeMouse;
          log.info("configuration", { nativeMouse, changed });
          return changed ? withJsonBody(response, body) : response;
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

  // src/features/shortcuts.ts
  var EVENTS = {
    panel: "panel:toggle",
    stats: "stats:toggle",
    mkb: "mkb:toggle",
    screenshot: "screenshot:take",
    filters: "video:toggle"
  };
  var shortcuts = {
    id: "shortcuts",
    name: "Keyboard shortcuts",
    install({ win, settings, bus, state }) {
      win.addEventListener("keydown", (e) => {
        if (state.capturingKey || e.repeat || e.ctrlKey || e.altKey || e.metaKey) {
          return;
        }
        const binds = settings.get("keybinds");
        const action = Object.keys(binds).find((a) => binds[a] && binds[a] === codeOf(e));
        if (!action) {
          return;
        }
        if (action !== "panel" && isTyping(e.target)) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        bus.emit(EVENTS[action], {});
      }, true);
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

  // src/features/user-agent.ts
  function userAgentFor(profile, custom, real) {
    const chrome = /\s(?:Chrome|Edg)\/([\d.]+)/.exec(real)?.[1] ?? "140.0.0.0";
    switch (profile) {
      case "windows-edge":
        return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36 Edg/${chrome}`;
      case "macos-safari":
        return "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
      case "smart-tv":
        return `Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome}/7.0 TV Safari/537.36`;
      case "android":
        return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Mobile Safari/537.36`;
      case "custom":
        return custom.trim() || real;
      default:
        return real;
    }
  }
  var userAgent = {
    id: "user-agent",
    name: "User agent",
    install({ win, settings, log }) {
      const profile = settings.get("userAgent");
      if (profile === "default") {
        return;
      }
      const nav = win.navigator;
      const real = nav.userAgent;
      const ua = userAgentFor(profile, settings.get("userAgentCustom"), real);
      if (ua === real) {
        return;
      }
      Object.defineProperty(nav, "userAgent", { get: () => ua, configurable: true });
      Object.defineProperty(nav, "appVersion", { get: () => ua.replace(/^Mozilla\//, ""), configurable: true });
      Object.defineProperty(nav, "userAgentData", { get: () => {
        return;
      }, configurable: true });
      log.info("user agent", profile, ua);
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
  function frameToPng(video, filter = "none") {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    ctx.filter = filter;
    ctx.drawImage(video, 0, 0);
    return toPng(canvas);
  }
  function toPng(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("could not encode the screenshot")), "image/png"));
  }
  var VIDEO_ATTR = "data-seraphim-video";
  var SVG_NS = "http://www.w3.org/2000/svg";

  class CssRenderer {
    kind = "css";
    #video;
    #style = h("style", { id: "seraphim-video-css" });
    #svg;
    #matrix;
    #colour = "none";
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
      this.#colour = filters.filter((f) => !f.startsWith("url(")).join(" ") || "none";
    }
    snapshot() {
      return frameToPng(this.#video, this.#colour);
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
    snapshot() {
      this.#draw();
      return toPng(this.#canvas);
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
      this.#draw();
    }
    #draw() {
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
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1e4);
  }
  function screenshotName() {
    const game = location.pathname.split("/").filter(Boolean).pop() ?? "xcloud";
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");
    return `${game}-${stamp}.png`;
  }
  var video = {
    id: "video",
    name: "Video filters",
    install({ settings, bus, state, log }) {
      let renderer = null;
      let enabled = true;
      const create = (video2) => {
        renderer?.destroy();
        renderer = null;
        if (!enabled) {
          return;
        }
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
      bus.on("video:toggle", () => {
        enabled = !enabled;
        if (state.video) {
          create(state.video);
        }
        toast(enabled ? "Video filters on" : "Video filters off");
      });
      bus.on("screenshot:take", async () => {
        const video2 = state.video;
        if (!video2?.videoWidth) {
          toast("No stream to capture");
          return;
        }
        try {
          download(await (renderer ? renderer.snapshot() : frameToPng(video2)), screenshotName());
          toast("Screenshot saved");
        } catch (e) {
          log.error("screenshot failed", e);
          toast("Screenshot failed");
        }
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
    gamepad: '<path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 3.6l1 5a2.6 2.6 0 0 1-4.6 2.1L15.5 15h-7l-1.8 2.7a2.6 2.6 0 0 1-4.6-2.1l1-5A4.5 4.5 0 0 1 7.5 7z"/><path d="M8 9.8v3M6.5 11.3h3"/><circle cx="15.5" cy="10.3" r=".8" fill="currentColor"/><circle cx="17" cy="12.3" r=".8" fill="currentColor"/>',
    mouse: '<rect x="6.5" y="3.5" width="11" height="17" rx="5.5"/><path d="M12 3.5v6M6.5 9.5h11"/>',
    browser: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 8.5h17"/><circle cx="6.3" cy="6.5" r=".6" fill="currentColor"/><circle cx="8.3" cy="6.5" r=".6" fill="currentColor"/>',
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
    template.innerHTML = '<svg viewBox="0 0 32 32" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + '<path fill="none" d="M22.2 9.3C21 7.3 18.8 6 16 6c-3.6 0-6.2 2-6.2 4.9 0 3 2.6 4.1 6.2 4.9 3.8.8 6.4 2.1 6.4 5.3 0 3-2.7 4.9-6.4 4.9-3 0-5.4-1.4-6.4-3.5"/>' + "</svg>";
    return template.content.firstElementChild;
  }
  function icon(name, className = "sx-icon") {
    const span = document.createElement("span");
    span.className = className;
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
    return span;
  }

  // src/ui/guide-entry.ts
  var GUIDE_ENTRY_CLASS = "seraphim-guide-entry";
  function findBars() {
    if (!document.getElementById("guide-jump-landing-page")) {
      return [];
    }
    return [...document.querySelectorAll("div.flex.min-w-full.items-center")].filter((bar) => bar.querySelectorAll(":scope > .shrink-0 button").length >= 3);
  }
  function build(template, title, onClick) {
    const wrapper = template.cloneNode(true);
    wrapper.classList.add(GUIDE_ENTRY_CLASS);
    const button = wrapper.querySelector("button");
    button.setAttribute("aria-label", "Seraphim");
    button.title = title;
    button.removeAttribute("aria-pressed");
    button.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    const oldIcon = button.querySelector("svg");
    const mark = seraphimMark();
    oldIcon?.getAttribute("class") && mark.setAttribute("class", oldIcon.getAttribute("class"));
    oldIcon ? oldIcon.replaceWith(mark) : button.append(mark);
    return wrapper;
  }
  function injectGuideEntry(title, onClick) {
    for (const bar of findBars()) {
      if (bar.querySelector(`.${GUIDE_ENTRY_CLASS}`)) {
        continue;
      }
      const template = [...bar.children].reverse().find((c) => c.querySelector("button"));
      template?.after(build(template, title, onClick));
    }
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
  function textInput(id, value, placeholder, onChange) {
    const input = h("input", { id, type: "text", class: "sx-text", placeholder, spellcheck: false, onchange: () => onChange(input.value) });
    input.value = value;
    return { el: input, sync: (v) => {
      input.value = v;
    } };
  }
  function keyCapture(id, value, opts, onChange) {
    let current = value;
    let stop = null;
    const btn = h("button", { id, type: "button", class: "sx-keybind" });
    const show = () => {
      btn.textContent = stop ? "Press a key..." : keyLabel(current);
      btn.toggleAttribute("data-unset", !current && !stop);
      btn.toggleAttribute("data-listening", !!stop);
    };
    const listen = () => {
      if (stop) {
        return;
      }
      const done = (code) => {
        stop?.();
        code !== undefined && onChange(code);
      };
      const onKey = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type !== "keydown") {
          return;
        }
        const code = codeOf(e);
        if (code === "Escape") {
          done();
        } else if (code === "Backspace" || code === "Delete") {
          done("");
        } else {
          done(code);
        }
      };
      const swallowClick = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const onMouse = (e) => {
        if (!opts.mouse) {
          done();
          return;
        }
        swallowClick(e);
        window.addEventListener("click", swallowClick, { capture: true, once: true });
        done(mouseCode(e.button));
      };
      const onWheel = (e) => {
        const code = wheelCode(e);
        if (opts.mouse && code) {
          swallowClick(e);
          done(code);
        }
      };
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("keyup", onKey, true);
      window.addEventListener("mousedown", onMouse, true);
      window.addEventListener("wheel", onWheel, { capture: true, passive: false });
      const timeout = setTimeout(() => done(), 1e4);
      stop = () => {
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("keyup", onKey, true);
        window.removeEventListener("mousedown", onMouse, true);
        window.removeEventListener("wheel", onWheel, true);
        clearTimeout(timeout);
        stop = null;
        opts.onListening(false);
        show();
      };
      opts.onListening(true);
      show();
    };
    btn.addEventListener("click", listen);
    show();
    return {
      el: btn,
      sync: (v) => {
        current = v;
        show();
      }
    };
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
  var mkbOn = (s) => s.mkbEnabled;
  var PAD_LABELS = [
    ["A", "A", "Buttons"],
    ["B", "B", "Buttons"],
    ["X", "X", "Buttons"],
    ["Y", "Y", "Buttons"],
    ["LB", "Left bumper", "Buttons"],
    ["RB", "Right bumper", "Buttons"],
    ["LT", "Left trigger", "Buttons"],
    ["RT", "Right trigger", "Buttons"],
    ["View", "View", "Buttons"],
    ["Menu", "Menu", "Buttons"],
    ["Nexus", "Xbox button", "Buttons"],
    ["LS", "Left stick click", "Buttons"],
    ["RS", "Right stick click", "Buttons"],
    ["Up", "Up", "D-pad"],
    ["Down", "Down", "D-pad"],
    ["Left", "Left", "D-pad"],
    ["Right", "Right", "D-pad"],
    ["LSUp", "Up", "Left stick"],
    ["LSDown", "Down", "Left stick"],
    ["LSLeft", "Left", "Left stick"],
    ["LSRight", "Right", "Left stick"],
    ["RSUp", "Up", "Right stick"],
    ["RSDown", "Down", "Right stick"],
    ["RSLeft", "Left", "Right stick"],
    ["RSRight", "Right", "Right stick"]
  ];
  var ACTION_LABELS = [
    ["panel", "Open Seraphim"],
    ["stats", "Stats overlay"],
    ["mkb", "Mouse & keyboard on/off"],
    ["screenshot", "Screenshot"],
    ["filters", "Video filters on/off"]
  ];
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
        { key: "preferIpv6", kind: "toggle", label: "Prefer IPv6 server", icon: "network", group: "Game & network", applies: "next-stream", note: "Try the server's IPv6 address first. Can lower latency on some networks." },
        {
          key: "userAgent",
          kind: "select",
          label: "User agent",
          icon: "browser",
          group: "Device",
          applies: "reload",
          note: "What browser or device the site thinks you are on.",
          options: fixed([
            ["default", "Default"],
            ["windows-edge", "Windows (Edge)"],
            ["macos-safari", "macOS (Safari)"],
            ["smart-tv", "Smart TV (Tizen)"],
            ["android", "Android phone"],
            ["custom", "Custom"]
          ])
        },
        {
          key: "userAgentCustom",
          kind: "text",
          label: "Custom user agent",
          icon: "text",
          group: "Device",
          applies: "reload",
          placeholder: "Mozilla/5.0 ...",
          visible: (s) => s.userAgent === "custom"
        }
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
    },
    {
      id: "controls",
      title: "Controls",
      icon: "gamepad",
      fields: [
        {
          key: "mkbEnabled",
          kind: "toggle",
          label: "Play with mouse & keyboard",
          icon: "mouse",
          group: "Mouse & keyboard",
          applies: "next-stream",
          note: "Turns them into a controller. Click the game to start, Esc to release."
        },
        {
          key: "mkbMouse",
          kind: "select",
          label: "Mouse moves",
          icon: "mouse",
          group: "Mouse & keyboard",
          applies: "live",
          visible: mkbOn,
          options: fixed([["right", "Right stick"], ["left", "Left stick"], ["off", "Nothing"]])
        },
        { key: "mkbSensitivity", kind: "range", label: "Mouse sensitivity", icon: "gauge", group: "Mouse & keyboard", applies: "live", visible: mkbOn, min: 10, max: 300, step: 5, format: percent },
        {
          key: "mkbDeadzone",
          kind: "range",
          label: "Deadzone boost",
          icon: "focus",
          group: "Mouse & keyboard",
          applies: "live",
          visible: mkbOn,
          note: "Pushes small mouse movements past the game's stick deadzone.",
          min: 0,
          max: 50,
          step: 1,
          format: (v) => String(v)
        },
        {
          key: "pollRateMs",
          kind: "range",
          label: "Controller polling rate",
          icon: "timer",
          group: "Controller",
          applies: "next-stream",
          note: "How often the site reads controllers. Higher feels more responsive.",
          min: 4,
          max: 60,
          step: 4,
          toSlider: (ms) => 64 - ms,
          fromSlider: (v) => 64 - v,
          format: (ms) => `${Math.round(1000 / ms)} Hz`
        },
        {
          key: "nativeMkb",
          kind: "select",
          label: "Native mouse & keyboard",
          icon: "keyboard",
          group: "Native support",
          applies: "next-stream",
          note: "For games that support mouse & keyboard themselves, like Fortnite. When it is on, the controller above stays off.",
          options: fixed([["default", "Default"], ["on", "On"], ["off", "Off"]])
        },
        ...PAD_LABELS.map(([slot, label, group]) => ({
          key: "mkbMapping",
          kind: "keybind",
          slot,
          mouse: true,
          label,
          group,
          applies: "live",
          visible: mkbOn
        })),
        ...ACTION_LABELS.map(([slot, label]) => ({
          key: "keybinds",
          kind: "keybind",
          slot,
          mouse: false,
          label,
          group: "Shortcuts",
          applies: "live"
        }))
      ]
    }
  ];

  // src/ui/panel.css
  var panel_default = `
#seraphim-panel,
#seraphim-entry {
    --sx-font: "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif;
    --sx-font-display: "Segoe UI Variable Display", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;

    --sx-text-1: #ffffff;
    --sx-text-2: rgba(255, 255, 255, 0.786);
    --sx-text-3: rgba(255, 255, 255, 0.544);
    --sx-text-disabled: rgba(255, 255, 255, 0.363);
    --sx-text-on-accent: #000000;

    --sx-accent: #60cdff;
    --sx-accent-hover: #5bb8e6;
    --sx-accent-press: #56a4cc;

    --sx-control: rgba(255, 255, 255, 0.0605);
    --sx-control-hover: rgba(255, 255, 255, 0.0837);
    --sx-control-press: rgba(255, 255, 255, 0.0326);
    --sx-control-stroke: rgba(255, 255, 255, 0.0698);
    --sx-control-stroke-bottom: rgba(255, 255, 255, 0.0465);
    --sx-control-strong: rgba(255, 255, 255, 0.544);
    --sx-subtle-hover: rgba(255, 255, 255, 0.0605);
    --sx-subtle-press: rgba(255, 255, 255, 0.0419);

    --sx-card: rgba(255, 255, 255, 0.0512);
    --sx-card-hover: rgba(255, 255, 255, 0.0698);
    --sx-card-stroke: rgba(0, 0, 0, 0.1);
    --sx-layer: rgba(58, 58, 58, 0.3);
    --sx-layer-stroke: rgba(255, 255, 255, 0.0535);
    --sx-divider: rgba(255, 255, 255, 0.0837);

    --sx-radius-control: 4px;
    --sx-radius-overlay: 8px;
    --sx-ease: cubic-bezier(0, 0, 0, 1);
}

#seraphim-entry {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: #fff;
    cursor: pointer;
    outline: none;
    transition: background 0.15s;
}
#seraphim-entry:hover {
    background: linear-gradient(180deg, #484e58 0%, #25282c 100%);
}
#seraphim-entry:active {
    background: linear-gradient(180deg, rgba(72, 78, 88, 0.6) 0%, rgba(37, 40, 44, 0.6) 100%);
}
#seraphim-entry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
#seraphim-entry svg { display: block; }

#seraphim-panel {
    box-sizing: border-box;
    position: fixed;
    z-index: 2147483600;
    display: flex;
    flex-direction: column;
    max-height: min(680px, calc(100vh - 24px));
    overflow: hidden;
    color-scheme: dark;
    border: 1px solid rgba(255, 255, 255, 0.0837);
    border-radius: var(--sx-radius-overlay);
    background: rgba(40, 40, 40, 0.8);
    backdrop-filter: blur(30px) saturate(140%);
    -webkit-backdrop-filter: blur(30px) saturate(140%);
    box-shadow: 0 16px 32px rgba(0, 0, 0, 0.36), 0 2px 8px rgba(0, 0, 0, 0.2);
    color: var(--sx-text-1);
    font: 400 14px/20px var(--sx-font);
    text-align: left;
    letter-spacing: normal;
    overscroll-behavior: contain;
    outline: none;
    animation: sx-open 0.25s var(--sx-ease);
}

@keyframes sx-open {
    from { opacity: 0; transform: translateY(-8px); }
}

#seraphim-panel *,
#seraphim-panel *::before,
#seraphim-panel *::after {
    box-sizing: border-box;
}

#seraphim-panel.sx-dragging {
    user-select: none;
    box-shadow: 0 24px 48px rgba(0, 0, 0, 0.42), 0 2px 8px rgba(0, 0, 0, 0.2);
}

#seraphim-panel button,
#seraphim-panel select,
#seraphim-panel input {
    font: inherit;
    color: inherit;
    margin: 0;
}

#seraphim-panel .sx-icon,
#seraphim-panel .sx-row-icon,
#seraphim-panel .sx-infobar-icon,
#seraphim-panel .sx-combo-chevron {
    display: inline-block;
    flex: none;
    line-height: 0;
}

#seraphim-panel .sx-header {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 6px 0 14px;
    cursor: grab;
    touch-action: none;
}
#seraphim-panel.sx-dragging .sx-header { cursor: grabbing; }
#seraphim-panel .sx-title { font-weight: 600; }
#seraphim-panel .sx-header-spacer { flex: 1; }

#seraphim-panel .sx-icon-button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: var(--sx-radius-control);
    background: transparent;
    color: var(--sx-text-2);
    cursor: default;
    transition: background 0.083s;
}
#seraphim-panel .sx-icon-button .sx-icon { width: 14px; height: 14px; }
#seraphim-panel .sx-icon-button:hover { background: var(--sx-subtle-hover); color: var(--sx-text-1); }
#seraphim-panel .sx-icon-button:active { background: var(--sx-subtle-press); }
#seraphim-panel .sx-icon-button:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }

#seraphim-panel .sx-tabs {
    display: flex;
    flex: none;
    align-items: stretch;
    gap: 2px;
    padding: 0 8px;
    border-bottom: 1px solid var(--sx-divider);
}

#seraphim-panel .sx-tab {
    position: relative;
    height: 40px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--sx-radius-control) var(--sx-radius-control) 0 0;
    background: transparent;
    color: var(--sx-text-2);
    white-space: nowrap;
    cursor: default;
    transition: background 0.083s, color 0.083s;
}
#seraphim-panel .sx-tab:hover { background: var(--sx-subtle-hover); color: var(--sx-text-1); }
#seraphim-panel .sx-tab:active { background: var(--sx-subtle-press); }
#seraphim-panel .sx-tab[aria-selected=true] { color: var(--sx-text-1); font-weight: 600; }
#seraphim-panel .sx-tab[aria-selected=true]::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 0;
    width: 16px;
    height: 3px;
    margin-left: -8px;
    border-radius: 2px;
    background: var(--sx-accent);
    animation: sx-pill 0.2s var(--sx-ease);
}
@keyframes sx-pill { from { transform: scaleX(0); } }
#seraphim-panel .sx-tab:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
#seraphim-panel .sx-tab-icon { margin-left: auto; padding: 0 9px; }
#seraphim-panel .sx-tab-icon .sx-icon { width: 18px; height: 18px; vertical-align: middle; }

#seraphim-panel .sx-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 12px 14px;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.3) transparent;
}

@property --sx-fade-above { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --sx-fade-below { syntax: "<length>"; inherits: false; initial-value: 0px; }
#seraphim-panel .sx-scroll {
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--sx-fade-above), #000 calc(100% - var(--sx-fade-below)), transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, #000 var(--sx-fade-above), #000 calc(100% - var(--sx-fade-below)), transparent 100%);
    transition: --sx-fade-above 0.2s var(--sx-ease), --sx-fade-below 0.2s var(--sx-ease);
}
#seraphim-panel .sx-scroll[data-more-above] { --sx-fade-above: 32px; }
#seraphim-panel .sx-scroll[data-more-below] { --sx-fade-below: 40px; }

#seraphim-panel .sx-group-title {
    margin: 14px 4px 6px;
    color: var(--sx-text-2);
    font: 600 12px/16px var(--sx-font);
}

#seraphim-panel .sx-group {
    border: 1px solid var(--sx-card-stroke);
    border-radius: var(--sx-radius-control);
    background: var(--sx-card);
}

#seraphim-panel .sx-row {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 12px;
    min-height: 48px;
    padding: 8px 12px 8px 14px;
}
#seraphim-panel .sx-row + .sx-row { border-top: 1px solid var(--sx-divider); }

#seraphim-panel .sx-row-icon { grid-column: 1; grid-row: 1; width: 16px; height: 16px; color: var(--sx-text-2); }
#seraphim-panel .sx-row-label {
    grid-column: 2;
    grid-row: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    min-width: 0;
}
#seraphim-panel .sx-row > .sx-combo,
#seraphim-panel .sx-row > .sx-toggle { grid-column: 3; grid-row: 1; }
#seraphim-panel .sx-row-note {
    grid-column: 2 / 4;
    grid-row: 2;
    margin-top: 2px;
    color: var(--sx-text-3);
    font-size: 12px;
    line-height: 16px;
}

#seraphim-panel .sx-row[data-changed] .sx-row-icon { color: var(--sx-accent); }

#seraphim-panel .sx-hint {
    flex: 1;
    margin: 0 4px;
    color: var(--sx-text-3);
    font-size: 12px;
    line-height: 16px;
}

#seraphim-panel .sx-row[data-kind=range] .sx-slider { display: contents; }
#seraphim-panel .sx-row[data-kind=range] .sx-slider-value { grid-column: 3; grid-row: 1; }
#seraphim-panel .sx-row[data-kind=range] .sx-slider-input {
    grid-column: 2 / 4;
    grid-row: 2;
    width: 100%;
    margin: 6px 0 2px;
}
#seraphim-panel .sx-row[data-kind=range] .sx-row-note { grid-row: 3; }

#seraphim-panel .sx-row[data-kind=multi] .sx-checks {
    grid-column: 2 / 4;
    grid-row: 3;
    margin-top: 6px;
}

#seraphim-panel .sx-row-plain {
    display: flex;
    gap: 12px;
    min-height: 40px;
    color: var(--sx-text-2);
}

#seraphim-panel .sx-footer {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 12px;
    border-top: 1px solid var(--sx-divider);
    background: rgba(32, 32, 32, 0.5);
}
#seraphim-panel .sx-footer:empty { display: none; }

#seraphim-panel .sx-combo {
    position: relative;
    display: inline-flex;
    width: 150px;
    max-width: 100%;
}
#seraphim-panel .sx-combo-input {
    appearance: none;
    width: 100%;
    height: 32px;
    padding: 0 36px 0 11px;
    border: 1px solid var(--sx-control-stroke);
    border-bottom-color: var(--sx-control-stroke-bottom);
    border-radius: var(--sx-radius-control);
    background: var(--sx-control);
    color: var(--sx-text-1);
    font-size: 14px;
    line-height: 20px;
    text-overflow: ellipsis;
    cursor: default;
    transition: background 0.083s;
}
#seraphim-panel .sx-combo-input:hover { background: var(--sx-control-hover); }
#seraphim-panel .sx-combo-input:active { background: var(--sx-control-press); }
#seraphim-panel .sx-combo-input:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
#seraphim-panel .sx-combo-input option { background: #2c2c2c; color: #fff; }
#seraphim-panel .sx-combo-chevron {
    position: absolute;
    top: 50%;
    right: 11px;
    width: 14px;
    height: 14px;
    margin-top: -7px;
    color: var(--sx-text-2);
    pointer-events: none;
}

#seraphim-panel .sx-toggle {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    cursor: default;
}
#seraphim-panel .sx-toggle-state { display: none; }

#seraphim-panel .sx-toggle-input {
    appearance: none;
    position: relative;
    flex: none;
    width: 40px;
    height: 20px;
    border: 1px solid var(--sx-control-strong);
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.1);
    transition: background 0.083s, border-color 0.083s;
}
#seraphim-panel .sx-toggle-input::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 12px;
    height: 12px;
    border-radius: 6px;
    background: var(--sx-text-2);
    transition: transform 0.167s var(--sx-ease), width 0.167s var(--sx-ease), height 0.167s var(--sx-ease), top 0.167s var(--sx-ease);
}
#seraphim-panel .sx-toggle-input:hover { background: rgba(255, 255, 255, 0.0419); }
#seraphim-panel .sx-toggle-input:hover::after { width: 14px; height: 14px; top: 2px; }
#seraphim-panel .sx-toggle-input:active::after { width: 17px; }
#seraphim-panel .sx-toggle-input:checked {
    border-color: var(--sx-accent);
    background: var(--sx-accent);
}
#seraphim-panel .sx-toggle-input:checked:hover { background: var(--sx-accent-hover); border-color: var(--sx-accent-hover); }
#seraphim-panel .sx-toggle-input:checked::after {
    background: var(--sx-text-on-accent);
    transform: translateX(20px);
}
#seraphim-panel .sx-toggle-input:checked:hover::after { transform: translateX(18px); }
#seraphim-panel .sx-toggle-input:checked:active::after { transform: translateX(15px); }
#seraphim-panel .sx-toggle-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

#seraphim-panel .sx-slider {
    display: flex;
    align-items: center;
    gap: 12px;
}
#seraphim-panel .sx-slider-input {
    --sx-fill: 50%;
    appearance: none;
    width: 180px;
    height: 20px;
    background: transparent;
    cursor: default;
}
#seraphim-panel .sx-slider-input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--sx-accent) var(--sx-fill), var(--sx-control-strong) var(--sx-fill));
}
#seraphim-panel .sx-slider-input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, var(--sx-accent) var(--sx-fill), var(--sx-control-strong) var(--sx-fill));
}
#seraphim-panel .sx-slider-input::-webkit-slider-thumb {
    appearance: none;
    width: 20px;
    height: 20px;
    margin-top: -8px;
    border: 1px solid rgba(255, 255, 255, 0.094);
    border-radius: 50%;
    background: radial-gradient(circle, var(--sx-accent) 0 6px, #454545 6.5px);
    transition: background 0.083s;
}
#seraphim-panel .sx-slider-input::-moz-range-thumb {
    width: 20px;
    height: 20px;
    border: 1px solid rgba(255, 255, 255, 0.094);
    border-radius: 50%;
    background: radial-gradient(circle, var(--sx-accent) 0 6px, #454545 6.5px);
}
#seraphim-panel .sx-slider-input:hover::-webkit-slider-thumb { background: radial-gradient(circle, var(--sx-accent) 0 7px, #454545 7.5px); }
#seraphim-panel .sx-slider-input:active::-webkit-slider-thumb { background: radial-gradient(circle, var(--sx-accent-press) 0 5px, #454545 5.5px); }
#seraphim-panel .sx-slider-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 4px; }

#seraphim-panel .sx-slider-value {
    min-width: 0;
    color: var(--sx-text-2);
    text-align: right;
    font-variant-numeric: tabular-nums;
}

#seraphim-panel .sx-checks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 12px;
    width: 100%;
}
#seraphim-panel .sx-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    cursor: default;
}
#seraphim-panel .sx-check-input {
    appearance: none;
    flex: none;
    width: 20px;
    height: 20px;
    border: 1px solid var(--sx-control-strong);
    border-radius: var(--sx-radius-control);
    background: rgba(0, 0, 0, 0.1);
    transition: background 0.083s;
}
#seraphim-panel .sx-check-input:hover { background: rgba(255, 255, 255, 0.0419); }
#seraphim-panel .sx-check-input:checked {
    border-color: var(--sx-accent);
    background: var(--sx-accent) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M5 10.4l3.3 3.1L15 6.8' fill='none' stroke='%23000' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / 20px no-repeat;
}
#seraphim-panel .sx-check-input:checked:hover { background-color: var(--sx-accent-hover); }
#seraphim-panel .sx-check-input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

#seraphim-panel .sx-button {
    flex: none;
    min-width: 96px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--sx-control-stroke);
    border-bottom-color: var(--sx-control-stroke-bottom);
    border-radius: var(--sx-radius-control);
    background: var(--sx-control);
    color: var(--sx-text-1);
    font-size: 14px;
    cursor: default;
    transition: background 0.083s;
}
#seraphim-panel .sx-button:hover { background: var(--sx-control-hover); }
#seraphim-panel .sx-button:active { background: var(--sx-control-press); color: var(--sx-text-2); }
#seraphim-panel .sx-button-accent {
    border-color: rgba(255, 255, 255, 0.08);
    border-bottom-color: rgba(0, 0, 0, 0.14);
    background: var(--sx-accent);
    color: var(--sx-text-on-accent);
}
#seraphim-panel .sx-button-accent:hover { background: var(--sx-accent-hover); }
#seraphim-panel .sx-button-accent:active { background: var(--sx-accent-press); color: rgba(0, 0, 0, 0.5); }
#seraphim-panel .sx-button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
#seraphim-panel .sx-button[data-armed] { background: #c42b1c; border-color: #c42b1c; color: #fff; }

#seraphim-panel .sx-infobar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 10px;
    padding: 8px 8px 8px 12px;
    border: 1px solid var(--sx-card-stroke);
    border-radius: var(--sx-radius-control);
    background: #433519;
}
#seraphim-panel .sx-infobar-icon { width: 18px; height: 18px; color: #fce100; }
#seraphim-panel .sx-infobar-text {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    column-gap: 12px;
}
#seraphim-panel .sx-infobar-text strong { font-weight: 600; }

#seraphim-panel .sx-about-hero {
    margin-top: 10px;
    padding: 14px;
    border: 1px solid var(--sx-card-stroke);
    border-radius: var(--sx-radius-control);
    background: var(--sx-card);
}
#seraphim-panel .sx-about-name { font: 600 16px/22px var(--sx-font-display); }

#seraphim-panel kbd {
    min-width: 40px;
    padding: 1px 8px;
    border: 1px solid var(--sx-control-stroke);
    border-bottom-width: 2px;
    border-radius: var(--sx-radius-control);
    background: var(--sx-control);
    color: var(--sx-text-1);
    font: 600 12px/18px var(--sx-font);
    text-align: center;
}

#seraphim-panel .sx-feature { flex-wrap: wrap; align-items: center; color: var(--sx-text-1); }
#seraphim-panel .sx-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--sx-text-3);
}
#seraphim-panel .sx-feature[data-state=ok] .sx-dot { background: #6ccb5f; }
#seraphim-panel .sx-feature[data-state=failed] .sx-dot { background: #ff99a4; }
#seraphim-panel .sx-feature-reason {
    flex-basis: 100%;
    padding-left: 20px;
    color: #ff99a4;
    font-size: 12px;
}

#seraphim-panel .sx-row > .sx-keybind { grid-column: 3; grid-row: 1; }
#seraphim-panel .sx-row[data-kind=keybind] { min-height: 40px; padding-top: 4px; padding-bottom: 4px; }

#seraphim-panel .sx-keybind {
    min-width: 120px;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--sx-control-stroke);
    border-bottom-color: var(--sx-control-stroke-bottom);
    border-radius: var(--sx-radius-control);
    background: var(--sx-control);
    color: var(--sx-text-1);
    font-size: 13px;
    cursor: default;
    transition: background 0.083s, border-color 0.083s;
}
#seraphim-panel .sx-keybind:hover { background: var(--sx-control-hover); }
#seraphim-panel .sx-keybind[data-unset] { color: var(--sx-text-3); }
#seraphim-panel .sx-keybind[data-listening] {
    border-color: var(--sx-accent);
    background: rgba(96, 205, 255, 0.12);
    color: var(--sx-accent);
}
#seraphim-panel .sx-keybind:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }

#seraphim-panel .sx-row[data-kind=text] .sx-text { grid-column: 2 / 4; grid-row: 2; margin-top: 6px; }
#seraphim-panel .sx-row[data-kind=text] .sx-row-note { grid-row: 3; }
#seraphim-panel .sx-text {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--sx-control-stroke);
    border-bottom: 1px solid var(--sx-control-strong);
    border-radius: var(--sx-radius-control);
    background: var(--sx-control);
    color: var(--sx-text-1);
    font: 13px/20px var(--sx-font);
    outline: none;
}
#seraphim-panel .sx-text:hover { background: var(--sx-control-hover); }
#seraphim-panel .sx-text:focus { border-bottom: 2px solid var(--sx-accent); background: rgba(30, 30, 30, 0.7); }
#seraphim-panel .sx-text::placeholder { color: var(--sx-text-3); }
`;

  // src/ui/panel.ts
  var TITLE_BAR_SLOT = "#title-bar [role=toolbar] > :last-child";
  var POSITION_KEY = "Seraphim.Panel";
  var WIDTH = 400;
  var MARGIN = 12;
  var TAB_HINT = {
    stream: "Changes apply when you start your next game.",
    region: "The region applies to your next game; the bypass needs a reload.",
    controls: "Click a key box, then press the new key. Backspace clears it."
  };
  var LAYOUT_KEYS = ["userAgent", "mkbEnabled"];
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
    #controls = [];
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
      this.#ctx.bus.emit("panel:opened", {});
    }
    close() {
      if (!this.#root) {
        return;
      }
      this.#root.remove();
      this.#root = null;
      this.#controls = [];
      this.#ctx.bus.emit("panel:closed", {});
    }
    #build() {
      const header = h("header", { class: "sx-header" }, h("span", { class: "sx-title" }, "Seraphim"), h("span", { class: "sx-header-spacer" }), h("button", { type: "button", class: "sx-icon-button", title: "Close", "aria-label": "Close", onclick: () => this.close() }, icon("close")));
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
      this.#controls = [];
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
      const all = this.#ctx.settings.all();
      const groups = new Map;
      for (const field of section.fields.filter((f) => !f.visible || f.visible(all))) {
        groups.set(field.group, [...groups.get(field.group) ?? [], field]);
      }
      for (const [title, fields] of groups) {
        nodes.push(h("h3", { class: "sx-group-title" }, title), h("div", { class: "sx-group" }, ...fields.map((f) => this.#row(f))));
      }
      return nodes;
    }
    #valueOf(key, slot) {
      const value = this.#ctx.settings.get(key);
      return slot ? value[slot] : value;
    }
    #defaultOf(key, slot) {
      return slot ? DEFAULTS[key][slot] : DEFAULTS[key];
    }
    #row(field) {
      const { settings, state } = this.#ctx;
      const slot = field.kind === "keybind" ? field.slot : undefined;
      const id = `sx-${field.key}${slot ? `-${slot}` : ""}`;
      const value = this.#valueOf(field.key, slot);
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
        case "text":
          control = textInput(id, value, field.placeholder, set);
          break;
        case "keybind":
          control = keyCapture(id, value, {
            mouse: field.mouse,
            onListening: (listening) => {
              state.capturingKey = listening;
            }
          }, (code) => this.#bind(field.key, field.slot, code));
          break;
      }
      this.#controls.push({ key: field.key, slot, control });
      return h("div", {
        class: "sx-row",
        "data-kind": field.kind,
        "data-key": slot ? `${field.key}.${slot}` : field.key,
        "data-changed": !same(value, this.#defaultOf(field.key, slot)) || undefined
      }, field.icon ? icon(field.icon, "sx-row-icon") : h("span", { class: "sx-row-icon" }), h("label", { class: "sx-row-label", for: field.kind === "multi" ? undefined : id }, field.label), control.el, field.note && h("div", { class: "sx-row-note" }, field.note));
    }
    #bind(key, slot, code) {
      const map = { ...this.#ctx.settings.get(key) };
      if (code) {
        for (const other of Object.keys(map)) {
          map[other] === code && (map[other] = "");
        }
      }
      map[slot] = code;
      this.#ctx.settings.set(key, map);
    }
    #reloadNotice() {
      const pending = SECTIONS.flatMap((s) => s.fields).filter((f) => f.applies === "reload" && !same(this.#ctx.settings.get(f.key), this.#initial[f.key]));
      if (!pending.length) {
        return null;
      }
      return h("div", { class: "sx-infobar", role: "status" }, icon("warning", "sx-infobar-icon"), h("span", { class: "sx-infobar-text" }, `Reload the page to apply: ${pending.map((f) => f.label.toLowerCase()).join(", ")}.`), button("Reload", () => location.reload(), "accent"));
    }
    #footerActions() {
      if (this.#tab === "stats") {
        const key = this.#ctx.settings.get("keybinds").stats;
        return [button(key ? `Show / hide stats (${keyLabel(key)})` : "Show / hide stats", () => this.#ctx.bus.emit("stats:toggle", {}))];
      }
      if (this.#tab !== "about") {
        const hint = TAB_HINT[this.#tab];
        return hint ? [h("p", { class: "sx-hint" }, hint)] : [];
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
      const binds = this.#ctx.settings.get("keybinds");
      const shortcut = (key, what) => h("div", { class: "sx-row sx-row-plain" }, h("kbd", null, key), h("span", null, what));
      return [
        h("div", { class: "sx-about-hero" }, h("div", { class: "sx-about-name" }, "Seraphim xCloud"), h("div", { class: "sx-row-note" }, `Version ${"0.5.2"}`)),
        h("h3", { class: "sx-group-title" }, "Shortcuts"),
        h("div", { class: "sx-group" }, ...[
          ["panel", "Open or close this panel"],
          ["stats", "Show or hide stats"],
          ["mkb", "Mouse & keyboard on or off"],
          ["screenshot", "Take a screenshot"],
          ["filters", "Video filters on or off"]
        ].filter(([action]) => binds[action]).map(([action, what]) => shortcut(keyLabel(binds[action]), what)), shortcut("Esc", "Close this panel, or release the mouse in game")),
        h("h3", { class: "sx-group-title" }, failed.length ? `Features (${failed.length} failed)` : `Features (${statuses.length} running)`),
        h("div", { class: "sx-group" }, ...statuses.map((s) => h("div", { class: "sx-row sx-row-plain sx-feature", "data-state": s.state }, h("span", { class: "sx-dot" }), h("span", null, s.name), s.state === "failed" && h("span", { class: "sx-feature-reason" }, s.reason))))
      ];
    }
    #onSetting(key) {
      if (!this.#root) {
        return;
      }
      const needsLayout = LAYOUT_KEYS.includes(key) || SECTIONS.some((s) => s.fields.some((f) => f.key === key && f.applies === "reload")) || key === "keybinds" && this.#tab !== "controls";
      if (needsLayout) {
        this.#render();
        return;
      }
      for (const bound of this.#controls.filter((b) => b.key === key)) {
        const value = this.#valueOf(key, bound.slot);
        bound.control.sync(value);
        const row = this.#content.querySelector(`.sx-row[data-key="${bound.slot ? `${key}.${bound.slot}` : key}"]`);
        row?.toggleAttribute("data-changed", !same(value, this.#defaultOf(key, bound.slot)));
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
        await domReady();
        if (!window.__SERAPHIM_DEV__) {
          await hydrationCommitted();
        }
        addStyle(panel_default, "seraphim-panel-css");
        const panelKey = ctx.settings.get("keybinds").panel;
        const entry = h("button", {
          type: "button",
          id: "seraphim-entry",
          title: panelKey ? `Seraphim (${keyLabel(panelKey)})` : "Seraphim",
          "aria-label": "Seraphim settings",
          onclick: () => bus.emit("panel:toggle", {})
        }, seraphimMark());
        const inject = () => {
          if (!entry.isConnected) {
            document.querySelector(TITLE_BAR_SLOT)?.prepend(entry);
          }
          injectGuideEntry(entry.title, () => bus.emit("panel:toggle", {}));
        };
        inject();
        new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
        log.info("ready");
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
    const state = { peer: null, video: null, regions: [], capturingKey: false, nativeMkb: false, mkbActive: false };
    const registry = new FeatureRegistry;
    registry.add(userAgent, peerConnection, streamRequests, region, streamWatch, video, stats, shortcuts, mkb, settingsPanel(registry));
    window.Seraphim = { version: "0.5.2", settings, registry, state, bus };
    registry.installAll({ win: window, settings, bus, state }).then((statuses) => {
      if (territory === "stuck") {
        registry.fail("region", "the browser did not keep the territory cookie; check that cookies are allowed for play.xbox.com");
      }
      log.info(`v${"0.5.2"}`, statuses.map((s) => `${s.id}:${s.state}`).join(" "));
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
