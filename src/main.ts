import { Bus } from './core/events';
import { FeatureRegistry, type RuntimeState } from './core/features';
import { logger } from './core/log';
import { SettingsStore } from './core/settings';
import { mkb } from './features/mkb';
import { peerConnection } from './features/peer';
import { region } from './features/region';
import { stats } from './features/stats';
import { streamRequests } from './features/stream-requests';
import { shortcuts } from './features/shortcuts';
import { streamWatch } from './features/stream-watch';
import { userAgent } from './features/user-agent';
import { video } from './features/video';
import { syncTerritoryCookie } from './net/territory';
import { settingsPanel } from './ui/panel';

declare const SERAPHIM_VERSION: string;

const log = logger('main');
const dev = !!(window as any).__SERAPHIM_DEV__;

function boot() {
    const settings = new SettingsStore(window.localStorage);

    // the bypass needs its cookie in place before the site loads, which can cost one reload
    const territory = dev ? 'ok' : syncTerritoryCookie(document, window.localStorage, window.sessionStorage, settings.get('bypass'));
    if (territory === 'reload') {
        log.info('reloading to apply the region bypass');
        window.stop();
        window.location.reload();
        return;
    }

    const bus = new Bus();
    const state: RuntimeState = { peer: null, video: null, regions: [], capturingKey: false, nativeMkb: false, mkbActive: false };
    const registry = new FeatureRegistry();
    registry.add(userAgent, peerConnection, streamRequests, region, streamWatch, video, stats, shortcuts, mkb, settingsPanel(registry));

    // for poking around in devtools
    (window as any).Seraphim = { version: SERAPHIM_VERSION, settings, registry, state, bus };

    registry.installAll({ win: window, settings, bus, state }).then(statuses => {
        if (territory === 'stuck') {
            registry.fail('region', 'the browser did not keep the territory cookie; check that cookies are allowed for play.xbox.com');
        }
        log.info(`v${SERAPHIM_VERSION}`, statuses.map(s => `${s.id}:${s.state}`).join(' '));
    });
}

if ((window.location.hostname === 'play.xbox.com' || dev) && window.top === window) {
    try {
        boot();
    } catch (e) {
        log.error('boot failed', e);
    }
}
