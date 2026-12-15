import { withJsonBody, wrapFetch } from '../core/fetch-chain';
import type { Feature } from '../core/features';
import { rewriteIceBody } from '../net/ice';
import { cloudSessionEndpoint, rewritePlayRequest } from '../net/session';

export const streamRequests: Feature = {
    id: 'stream-requests',
    name: 'Resolution, language & IPv6',
    install({ win, settings, log }) {
        wrapFetch(win, inner => async function (input: RequestInfo | URL, init?: RequestInit) {
            const endpoint = cloudSessionEndpoint(input, init);

            if (endpoint === 'play') {
                const resolution = settings.get('resolution');
                const locale = settings.get('locale');
                const request = await rewritePlayRequest(new Request(input, init), { resolution, locale });
                log.info('play request', { resolution, locale });
                return inner(request);
            }

            if (endpoint === 'ice' && settings.get('preferIpv6')) {
                const response = await inner(input, init);
                const text = await response.clone().text();
                if (!response.ok || !text) {
                    return response;
                }

                const body = JSON.parse(text);
                if (!rewriteIceBody(body)) {
                    return response;
                }

                log.info('ICE candidates reordered: IPv6 first');
                return withJsonBody(response, body);
            }

            return inner(input, init);
        } as typeof fetch);
    },
};
