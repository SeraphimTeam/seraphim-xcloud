import { addStyle, h } from '../../core/dom';
import type { Feature } from '../../core/features';
import type { Settings, StatKey } from '../../core/settings';
import { formatBytes, formatDuration, formatLoss, GRADES, gradeOf, StatsCollector, type Grade, type Snapshot } from './collector';
import css from './stats.css' with { type: 'text' };

const INTERVAL_MS = 1000;

export const STAT_LABELS: Record<StatKey, [short: string, long: string]> = {
    'clock': ['CLK', 'Clock'],
    'playtime': ['PLAY', 'Play time'],
    'ping': ['PING', 'Ping (round trip)'],
    'jitter': ['JIT', 'Jitter'],
    'fps': ['FPS', 'Frames per second'],
    'bitrate': ['BTR', 'Bitrate'],
    'decode': ['DT', 'Decode time'],
    'resolution': ['RES', 'Resolution'],
    'packets-lost': ['PL', 'Packets lost'],
    'frames-lost': ['FL', 'Frames dropped'],
    'download': ['DL', 'Downloaded'],
    'upload': ['UL', 'Uploaded'],
};

type Cell = [text: string, grade: Grade];

function render(key: StatKey, s: Snapshot, settings: Readonly<Settings>, startedAt: number): Cell {
    const ms = (value: number | null) => value === null ? '--' : `${value.toFixed(1)}ms`;
    switch (key) {
        case 'clock': return [new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }), ''];
        case 'playtime': return [formatDuration((Date.now() - startedAt) / 1000), ''];
        case 'ping': return [s.ping === null ? '--' : String(Math.round(s.ping)), gradeOf(s.ping, GRADES.ping)];
        case 'jitter': return [ms(s.jitter), gradeOf(s.jitter, GRADES.jitter)];
        case 'fps': return [settings.renderer === 'webgl2' && settings.maxFps < 60 ? `${settings.maxFps}/${Math.round(s.fps)}` : String(Math.round(s.fps)), ''];
        case 'bitrate': return [s.bitrateMbps === null ? '--' : `${s.bitrateMbps.toFixed(1)} Mbps`, ''];
        case 'decode': return [ms(s.decodeMs), gradeOf(s.decodeMs, GRADES.decodeMs)];
        case 'resolution': return [s.resolution || '--', ''];
        case 'packets-lost': return [formatLoss(s.packetsLost, s.packetsLost + s.packetsReceived), ''];
        case 'frames-lost': return [formatLoss(s.framesDropped, s.framesDropped + s.framesReceived), ''];
        case 'download': return [formatBytes(s.downloadBytes), ''];
        case 'upload': return [formatBytes(s.uploadBytes), ''];
    }
}

export const stats: Feature = {
    id: 'stats',
    name: 'Stats overlay',
    install({ settings, bus, state, log }) {
        const collector = new StatsCollector();
        const box = h('div', { id: 'seraphim-stats', role: 'status', 'aria-live': 'off' });
        let visible = false;
        let timer = 0;
        let startedAt = Date.now();
        let mounted = false;

        const applyLook = () => {
            const all = settings.all();
            box.dataset.position = all.statsPosition;
            box.dataset.size = all.statsTextSize;
            box.dataset.colors = String(all.statsColors);
            box.style.setProperty('--seraphim-stats-bg', `rgba(32, 32, 32, ${all.statsOpacity / 100})`);
        };

        const tick = async () => {
            const peer = state.peer;
            if (!peer || !state.video) {
                box.replaceChildren(h('span', { class: 'seraphim-stat-wait' }, 'Seraphim stats: waiting for a stream...'));
                return;
            }

            let snap: Snapshot;
            try {
                snap = collector.sample(await peer.getStats());
            } catch (e) {
                log.warn('getStats failed', e);
                return;
            }

            const all = settings.all();
            box.replaceChildren(...all.statsItems.map(key => {
                const [text, grade] = render(key, snap, all, startedAt);
                return h('div', { class: 'seraphim-stat', 'data-grade': grade || undefined },
                    h('label', null, STAT_LABELS[key][0]),
                    h('span', null, text));
            }));
        };

        const show = (yes: boolean) => {
            visible = yes;
            clearInterval(timer);
            if (!yes) {
                box.remove();
                return;
            }

            if (!mounted) {
                addStyle(css, 'seraphim-stats-css');
                mounted = true;
            }
            applyLook();
            document.documentElement.append(box);
            tick();
            timer = window.setInterval(tick, INTERVAL_MS);
        };

        bus.on('stats:toggle', () => show(!visible));
        bus.on('peer:changed', () => collector.reset());
        bus.on('stream:playing', () => {
            startedAt = Date.now();
            collector.reset();
            settings.get('statsShowOnStart') && show(true);
        });
        bus.on('stream:stopped', () => show(false));

        settings.subscribe(key => {
            if (visible && key.startsWith('stats')) {
                applyLook();
                tick();
            }
        });
    },
};
