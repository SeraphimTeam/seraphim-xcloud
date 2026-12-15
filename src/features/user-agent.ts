import type { Feature } from '../core/features';
import type { UserAgentProfile } from '../core/settings';

export function userAgentFor(profile: UserAgentProfile, custom: string, real: string): string {
    const chrome = /\s(?:Chrome|Edg)\/([\d.]+)/.exec(real)?.[1] ?? '140.0.0.0';

    switch (profile) {
        case 'windows-edge':
            return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36 Edg/${chrome}`;
        case 'macos-safari':
            return 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
        case 'smart-tv':
            return `Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) ${chrome}/7.0 TV Safari/537.36`;
        case 'android':
            return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Mobile Safari/537.36`;
        case 'custom':
            return custom.trim() || real;
        default:
            return real;
    }
}

export const userAgent: Feature = {
    id: 'user-agent',
    name: 'User agent',
    install({ win, settings, log }) {
        const profile = settings.get('userAgent');
        if (profile === 'default') {
            return;
        }

        const nav = win.navigator;
        const real = nav.userAgent;
        const ua = userAgentFor(profile, settings.get('userAgentCustom'), real);
        if (ua === real) {
            return;
        }

        Object.defineProperty(nav, 'userAgent', { get: () => ua, configurable: true });
        Object.defineProperty(nav, 'appVersion', { get: () => ua.replace(/^Mozilla\//, ''), configurable: true });
        // the site prefers userAgentData when it exists, hide it so the string above wins
        Object.defineProperty(nav, 'userAgentData', { get: () => undefined, configurable: true });
        log.info('user agent', profile, ua);
    },
};
