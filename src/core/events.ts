import type { Region } from '../net/regions';

export type EventMap = {
    'stream:playing': { video: HTMLVideoElement },
    'stream:stopped': {},
    'peer:changed': { peer: RTCPeerConnection },
    'regions:listed': { regions: Region[] },
    'stats:toggle': {},
    'panel:toggle': {},
    'panel:opened': {},
    'panel:closed': {},
    'mkb:toggle': {},
    'screenshot:take': {},
    'video:toggle': {},
};

type Handler<T> = (payload: T) => void;

export class Bus {
    #handlers = new Map<keyof EventMap, Set<Handler<any>>>();

    on<K extends keyof EventMap>(name: K, handler: Handler<EventMap[K]>): () => void {
        const set = this.#handlers.get(name) ?? new Set();
        this.#handlers.set(name, set.add(handler));
        return () => set.delete(handler);
    }

    emit<K extends keyof EventMap>(name: K, payload: EventMap[K]) {
        for (const handler of this.#handlers.get(name) ?? []) {
            try {
                handler(payload);
            } catch (e) {
                console.error(`[Seraphim] ${name} handler failed`, e);
            }
        }
    }
}
