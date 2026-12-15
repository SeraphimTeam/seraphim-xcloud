import { methodOf, urlOf } from '../core/fetch-chain';
import type { Resolution } from '../core/settings';

export type SessionEndpoint = 'play' | 'configuration' | 'ice';

const ENDPOINTS: Array<[SessionEndpoint, string, RegExp]> = [
    ['play', 'POST', /\/sessions\/cloud\/play$/],
    ['configuration', 'GET', /\/sessions\/cloud\/[^/]+\/configuration$/],
    ['ice', 'GET', /\/sessions\/cloud\/[^/]+\/ice$/],
];

export function cloudSessionEndpoint(input: RequestInfo | URL, init?: RequestInit): SessionEndpoint | null {
    const method = methodOf(input, init);
    const path = urlOf(input).split('?')[0];
    return ENDPOINTS.find(([, m, pattern]) => m === method && pattern.test(path))?.[0] ?? null;
}

type OsName = 'android' | 'windows' | 'tizen';

// The server picks the stream resolution from the client OS we report.
export function osNameFor(resolution: Exclude<Resolution, 'auto'>): OsName {
    switch (resolution) {
        case '1080p-hq': return 'tizen';
        case '1080p': return 'windows';
        default: return 'android';
    }
}

export function msDeviceInfo(osName: OsName, clientAppId = 'play.xbox.com') {
    return {
        appInfo: {
            env: {
                clientAppId,
                clientAppType: 'browser',
                clientAppVersion: '26.1.97',
                clientSdkVersion: '10.3.7',
                httpEnvironment: 'prod',
                sdkInstallId: '',
            },
        },
        dev: {
            os: { name: osName, ver: '22631.2715', platform: 'desktop' },
            hw: { make: 'Microsoft', model: 'unknown', sdktype: 'web' },
            browser: { browserName: 'chrome', browserVersion: '140.0.3485.54' },
            displayInfo: {
                dimensions: { widthInPixels: 4096, heightInPixels: 2160 },
                pixelDensity: { dpiX: 1, dpiY: 1 },
            },
        },
    };
}

export async function rewritePlayRequest(request: Request, opts: { resolution: Resolution, locale: string }): Promise<Request> {
    if (opts.resolution === 'auto' && opts.locale === 'default') {
        return request;
    }

    const body = await request.clone().json();
    const headers = new Headers(request.headers);
    body.settings ??= {};

    if (opts.resolution !== 'auto') {
        const osName = osNameFor(opts.resolution);
        headers.set('x-ms-device-info', JSON.stringify(msDeviceInfo(osName)));
        body.settings.osName = osName;
    }

    if (opts.locale !== 'default') {
        body.settings.locale = opts.locale;
    }

    return new Request(request, { body: JSON.stringify(body), headers });
}
