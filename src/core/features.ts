import type { Bus } from './events';
import type { SettingsStore } from './settings';
import { logger, type Logger } from './log';
import type { Region } from '../net/regions';

export type RuntimeState = {
    peer: RTCPeerConnection | null,
    video: HTMLVideoElement | null,
    regions: Region[],
    // true while a keybind field is waiting for a key, so shortcuts and the game don't react
    capturingKey: boolean,
    // the current stream has the game's own mouse & keyboard support switched on
    nativeMkb: boolean,
    mkbActive: boolean,
};

export type FeatureContext = {
    win: Window & typeof globalThis,
    settings: SettingsStore,
    bus: Bus,
    state: RuntimeState,
    log: Logger,
};

export type Feature = {
    id: string,
    name: string,
    install(ctx: FeatureContext): void | Promise<void>,
};

export type FeatureStatus = { id: string, name: string, state: 'pending' | 'ok' | 'failed', reason?: string };

export class FeatureRegistry {
    #features: Feature[] = [];
    #status = new Map<string, FeatureStatus>();
    #listeners = new Set<() => void>();

    add(...features: Feature[]) {
        for (const feature of features) {
            this.#features.push(feature);
            this.#status.set(feature.id, { id: feature.id, name: feature.name, state: 'pending' });
        }
        return this;
    }

    async installAll(base: Omit<FeatureContext, 'log'>): Promise<FeatureStatus[]> {
        await Promise.all(this.#features.map(async feature => {
            const log = logger(feature.id);
            try {
                await feature.install({ ...base, log });
                this.#set({ id: feature.id, name: feature.name, state: 'ok' });
            } catch (e) {
                const reason = e instanceof Error ? e.message : String(e);
                log.error('failed to install', e);
                this.#set({ id: feature.id, name: feature.name, state: 'failed', reason });
            }
        }));

        return this.statuses();
    }

    fail(id: string, reason: string) {
        const current = this.#status.get(id);
        current && this.#set({ id, name: current.name, state: 'failed', reason });
    }

    statuses(): FeatureStatus[] {
        return [...this.#status.values()];
    }

    onChange(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    #set(status: FeatureStatus) {
        this.#status.set(status.id, status);
        this.#listeners.forEach(listener => listener());
    }
}
