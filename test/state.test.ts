import { describe, expect, test } from 'bun:test';
import { DEFAULTS, SettingsStore } from '../src/core/settings';
import { formatLoss, gradeOf, GRADES, StatsCollector } from '../src/features/stats/collector';
import { syncTerritoryCookie, withIpTerritory } from '../src/net/territory';

class MemoryStorage implements Storage {
    #data = new Map<string, string>();
    get length() { return this.#data.size; }
    clear() { this.#data.clear(); }
    getItem(key: string) { return this.#data.get(key) ?? null; }
    key(index: number) { return [...this.#data.keys()][index] ?? null; }
    removeItem(key: string) { this.#data.delete(key); }
    setItem(key: string, value: string) { this.#data.set(key, String(value)); }
}

describe('settings', () => {
    test('loads defaults, sanitises saved values and stores only differences', () => {
        const storage = new MemoryStorage();
        storage.setItem('Seraphim.Settings', JSON.stringify({ resolution: '4k', sharpness: 99, statsItems: ['fps', 'nope', 'ping'], codec: 'high' }));
        const store = new SettingsStore(storage);

        expect(store.get('resolution')).toBe(DEFAULTS.resolution);
        expect(store.get('sharpness')).toBe(10);
        expect(store.get('statsItems')).toEqual(['ping', 'fps']);
        expect(store.get('codec')).toBe('high');

        store.set('codec', 'default');
        expect(JSON.parse(storage.getItem('Seraphim.Settings')!)).toEqual({ sharpness: 10, statsItems: ['ping', 'fps'] });
    });

    test('notifies on real changes only', () => {
        const store = new SettingsStore(new MemoryStorage());
        const seen: string[] = [];
        store.subscribe(key => seen.push(key));
        store.set('sharpness', 4);
        store.set('sharpness', 4);
        store.set('renderer', 'webgl2');
        expect(seen).toEqual(['sharpness', 'renderer']);
    });

    test('survives corrupt storage', () => {
        const storage = new MemoryStorage();
        storage.setItem('Seraphim.Settings', '{not json');
        expect(new SettingsStore(storage).all()).toEqual(DEFAULTS);
    });
});

describe('territory', () => {
    test('sets the cookie, asks for one reload, then reports stuck if it did not stick', () => {
        const jar = { cookie: '' };
        const local = new MemoryStorage();
        const session = new MemoryStorage();

        expect(syncTerritoryCookie(jar, local, session, 'us')).toBe('reload');
        expect(jar.cookie).toStartWith('territory=US;');

        // Browser kept it
        expect(syncTerritoryCookie({ cookie: 'a=1; territory=US' }, local, session, 'us')).toBe('ok');

        // Browser dropped it after the reload
        syncTerritoryCookie({ cookie: '' }, local, session, 'jp');
        expect(syncTerritoryCookie({ cookie: '' }, local, session, 'jp')).toBe('stuck');
    });

    test('turning bypass off removes only a cookie we wrote', () => {
        const local = new MemoryStorage();
        const session = new MemoryStorage();
        syncTerritoryCookie({ cookie: '' }, local, session, 'kr');

        const jar = { cookie: 'territory=KR' };
        expect(syncTerritoryCookie(jar, local, session, 'off')).toBe('reload');
        expect(jar.cookie).toStartWith('territory=; max-age=0');
        expect(syncTerritoryCookie({ cookie: 'territory=GB' }, local, session, 'off')).toBe('ok');
    });

    test('rewrites the IP-derived territory in payloads and cached queries', () => {
        const json = JSON.stringify({
            a: { trafficFilters: { territory: 'GB', market: 'x' } },
            queries: [{ queryHash: '["system","experimentation","ipDerivedTerritory"]', state: { data: 'GB', status: 'success' } }],
        });
        const out = JSON.parse(withIpTerritory(json, 'US'));
        expect(out.a.trafficFilters).toEqual({ territory: 'US', market: 'x' });
        expect(out.queries[0].state).toEqual({ data: 'US', status: 'success' });
    });
});

describe('stats', () => {
    const report = (stats: object[]) => ({ forEach: (cb: (s: any) => void) => stats.forEach(cb) });

    test('computes rates between samples', () => {
        const collector = new StatsCollector();
        const transport = { type: 'transport', id: 'T', selectedCandidatePairId: 'P' };
        const pair = { type: 'candidate-pair', id: 'P', currentRoundTripTime: 0.032, bytesReceived: 5_000_000, bytesSent: 10_000 };
        const video = (t: number, bytes: number, decoded: number, decodeTime: number, delay: number, emitted: number) => ({
            type: 'inbound-rtp', kind: 'video', id: 'V', timestamp: t, bytesReceived: bytes,
            frameWidth: 1920, frameHeight: 1080, framesPerSecond: 60,
            packetsLost: 3, packetsReceived: 997, framesDropped: 0, framesReceived: 600,
            framesDecoded: decoded, totalDecodeTime: decodeTime, jitterBufferDelay: delay, jitterBufferEmittedCount: emitted,
        });

        const first = collector.sample(report([transport, pair, video(1000, 0, 0, 0, 0, 0)]));
        expect(first.ping).toBeCloseTo(32);
        expect(first.bitrateMbps).toBeNull();
        expect(first.resolution).toBe('1920x1080');

        // 1 s later: 2.5 MB received, 60 frames decoded in 0.3 s, 60 frames emitted after 1.2 s total buffering
        const second = collector.sample(report([transport, pair, video(2000, 2_500_000, 60, 0.3, 1.2, 60)]));
        expect(second.bitrateMbps).toBeCloseTo(20);
        expect(second.decodeMs).toBeCloseTo(5);
        expect(second.jitter).toBeCloseTo(20);
    });

    test('grades and loss formatting', () => {
        expect(gradeOf(30, GRADES.ping)).toBe('good');
        expect(gradeOf(90, GRADES.ping)).toBe('ok');
        expect(gradeOf(150, GRADES.ping)).toBe('bad');
        expect(gradeOf(null, GRADES.ping)).toBe('');
        expect(formatLoss(0, 1000)).toBe('0');
        expect(formatLoss(25, 1000)).toBe('25 (2.5%)');
    });
});
