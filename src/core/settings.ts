export type Resolution = 'auto' | '720p' | '1080p' | '1080p-hq';
export type CodecProfile = 'default' | 'low' | 'normal' | 'high';
export type BypassCountry = 'off' | 'br' | 'jp' | 'kr' | 'pl' | 'us';
export type Renderer = 'css' | 'webgl2';
export type SharpenFilter = 'usm' | 'cas';
export type PowerPreference = 'default' | 'low-power' | 'high-performance';
export type StatKey = 'clock' | 'playtime' | 'ping' | 'jitter' | 'fps' | 'bitrate' | 'decode' | 'resolution' | 'packets-lost' | 'frames-lost' | 'download' | 'upload';
export type StatsPosition = 'top-left' | 'top-center' | 'top-right';
export type TextSize = 'small' | 'medium' | 'large';

export type Settings = {
    // Stream quality
    resolution: Resolution,
    locale: string,
    codec: CodecProfile,
    maxBitrateKbps: number,
    preferIpv6: boolean,

    // Region
    region: string,
    bypass: BypassCountry,

    // Video
    renderer: Renderer,
    powerPreference: PowerPreference,
    sharpenFilter: SharpenFilter,
    sharpness: number,
    qualityMode: boolean,
    saturation: number,
    contrast: number,
    brightness: number,
    maxFps: number,

    // Stats
    statsShowOnStart: boolean,
    statsItems: StatKey[],
    statsPosition: StatsPosition,
    statsTextSize: TextSize,
    statsOpacity: number,
    statsColors: boolean,
};

export const ALL_STATS: StatKey[] = ['clock', 'playtime', 'ping', 'jitter', 'fps', 'bitrate', 'decode', 'resolution', 'packets-lost', 'frames-lost', 'download', 'upload'];

export const DEFAULTS: Settings = {
    resolution: 'auto',
    locale: 'default',
    codec: 'default',
    maxBitrateKbps: 0,
    preferIpv6: false,

    region: 'default',
    bypass: 'off',

    renderer: 'css',
    powerPreference: 'default',
    sharpenFilter: 'usm',
    sharpness: 0,
    qualityMode: false,
    saturation: 100,
    contrast: 100,
    brightness: 100,
    maxFps: 60,

    statsShowOnStart: false,
    statsItems: ['ping', 'fps', 'bitrate', 'decode', 'packets-lost', 'frames-lost'],
    statsPosition: 'top-right',
    statsTextSize: 'medium',
    statsOpacity: 70,
    statsColors: true,
};

const ONE_OF: { [K in keyof Settings]?: readonly string[] } = {
    resolution: ['auto', '720p', '1080p', '1080p-hq'],
    codec: ['default', 'low', 'normal', 'high'],
    bypass: ['off', 'br', 'jp', 'kr', 'pl', 'us'],
    renderer: ['css', 'webgl2'],
    powerPreference: ['default', 'low-power', 'high-performance'],
    sharpenFilter: ['usm', 'cas'],
    statsPosition: ['top-left', 'top-center', 'top-right'],
    statsTextSize: ['small', 'medium', 'large'],
};

const RANGES: { [K in keyof Settings]?: [number, number] } = {
    maxBitrateKbps: [0, 50_000],
    sharpness: [0, 10],
    saturation: [50, 150],
    contrast: [50, 150],
    brightness: [50, 150],
    maxFps: [10, 60],
    statsOpacity: [0, 100],
};

export function sanitize<K extends keyof Settings>(key: K, value: unknown): Settings[K] {
    const fallback = DEFAULTS[key];
    if (typeof value !== typeof fallback) {
        return fallback;
    }

    const allowed = ONE_OF[key];
    if (allowed && !allowed.includes(value as string)) {
        return fallback;
    }

    const range = RANGES[key];
    if (range) {
        const n = value as number;
        if (!Number.isFinite(n)) {
            return fallback;
        }
        return Math.min(range[1], Math.max(range[0], n)) as Settings[K];
    }

    if (key === 'statsItems') {
        if (!Array.isArray(value)) {
            return fallback;
        }
        return ALL_STATS.filter(stat => (value as unknown[]).includes(stat)) as Settings[K];
    }

    return value as Settings[K];
}

type Listener = (key: keyof Settings, settings: Readonly<Settings>) => void;

export class SettingsStore {
    #storage: Pick<Storage, 'getItem' | 'setItem'>;
    #key: string;
    #values: Settings;
    #listeners = new Set<Listener>();

    constructor(storage: Pick<Storage, 'getItem' | 'setItem'>, key = 'Seraphim.Settings') {
        this.#storage = storage;
        this.#key = key;
        this.#values = { ...DEFAULTS };

        let saved: Record<string, unknown> = {};
        try {
            saved = JSON.parse(storage.getItem(key) ?? '{}') ?? {};
        } catch {
            // bad json, fall back to defaults
        }

        for (const name of Object.keys(DEFAULTS) as Array<keyof Settings>) {
            if (name in saved) {
                (this.#values as any)[name] = sanitize(name, saved[name]);
            }
        }
    }

    get<K extends keyof Settings>(key: K): Settings[K] {
        return this.#values[key];
    }

    all(): Readonly<Settings> {
        return this.#values;
    }

    set<K extends keyof Settings>(key: K, value: Settings[K]) {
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
        for (const key of Object.keys(DEFAULTS) as Array<keyof Settings>) {
            this.set(key, DEFAULTS[key]);
        }
    }

    subscribe(listener: Listener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    #save() {
        // only persist non-defaults, so changing a default later still reaches people
        const diff: Partial<Settings> = {};
        for (const key of Object.keys(DEFAULTS) as Array<keyof Settings>) {
            if (JSON.stringify(this.#values[key]) !== JSON.stringify(DEFAULTS[key])) {
                (diff as any)[key] = this.#values[key];
            }
        }

        this.#storage.setItem(this.#key, JSON.stringify(diff));
    }
}
