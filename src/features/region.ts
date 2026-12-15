import { urlOf, withJsonBody, wrapFetch } from '../core/fetch-chain';
import type { Feature } from '../core/features';
import { BYPASS_IPS, describeRegions, isCloudLogin, pinRegion, type Region } from '../net/regions';
import { EXPERIMENTATION_URLS, rewriteSsrTerritory, rewriteStoredTerritory, withIpTerritory } from '../net/territory';

const REGIONS_KEY = 'Seraphim.Regions';

export function cachedRegions(local: Storage): Region[] {
    try {
        const regions = JSON.parse(local.getItem(REGIONS_KEY) ?? '[]');
        return Array.isArray(regions) ? regions : [];
    } catch {
        return [];
    }
}

export const region: Feature = {
    id: 'region',
    name: 'Server region & bypass',
    async install({ win, settings, bus, state, log }) {
        state.regions = cachedRegions(win.localStorage);

        // read once, changing the bypass needs a reload anyway
        const bypass = settings.get('bypass');
        const bypassIp = bypass === 'off' ? null : BYPASS_IPS[bypass];
        const territory = bypass === 'off' ? null : bypass.toUpperCase();

        wrapFetch(win, inner => async function (input: RequestInfo | URL, init?: RequestInit) {
            const url = urlOf(input);

            if (territory && EXPERIMENTATION_URLS.includes(url.split('?')[0])) {
                const response = await inner(input, init);
                if (!response.ok) {
                    return response;
                }
                const body = withIpTerritory(await response.text(), territory);
                return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
            }

            if (!isCloudLogin(url)) {
                return inner(input, init);
            }

            const request = new Request(input, init);
            bypassIp && request.headers.set('X-Forwarded-For', bypassIp);

            const response = await inner(request);
            if (!response.ok) {
                return response;
            }

            const login = await response.clone().json();
            const regions = describeRegions(login.offeringSettings?.regions ?? []);
            state.regions = regions;
            win.localStorage.setItem(REGIONS_KEY, JSON.stringify(regions));
            bus.emit('regions:listed', { regions });
            log.info('regions', regions.map(r => r.name + (r.isDefault ? ' (default)' : '')).join(', '));

            const preferred = settings.get('region');
            if (preferred === 'default') {
                return response;
            }

            if (!pinRegion(login, preferred)) {
                log.warn(`preferred region ${preferred} is not offered; using the server default`);
                return response;
            }

            log.info('stream region pinned to', preferred);
            return withJsonBody(response, login);
        } as typeof fetch);

        if (territory) {
            rewriteStoredTerritory(win.localStorage, territory);
            await rewriteSsrTerritory(win.document, territory);
            log.info('territory set to', territory);
        }
    },
};
