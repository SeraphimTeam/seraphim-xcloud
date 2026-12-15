#!/usr/bin/env bun
const root = `${import.meta.dir}/..`;
const port = Number(process.env.PORT ?? 5173);

const REGIONS = [
    { name: 'WestEurope', baseUri: 'https://weu.core.gssv-play-prod.xboxlive.com', isDefault: true },
    { name: 'UKSouth', baseUri: 'https://uks.core.gssv-play-prod.xboxlive.com', isDefault: false },
    { name: 'EastUS', baseUri: 'https://eus.core.gssv-play-prod.xboxlive.com', isDefault: false },
];

Bun.serve({
    port,
    async fetch(req) {
        const { pathname } = new URL(req.url);

        if (pathname === '/') {
            return new Response(Bun.file(`${import.meta.dir}/index.html`), { headers: { 'content-type': 'text/html' } });
        }

        if (pathname === '/seraphim-xcloud.user.js') {
            return new Response(Bun.file(`${root}/dist/seraphim-xcloud.user.js`), { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } });
        }

        // Echo what the script sent, so the page can check the rewrite.
        if (pathname === '/v5/sessions/cloud/play' && req.method === 'POST') {
            return Response.json({ received: { body: await req.json(), deviceInfo: req.headers.get('x-ms-device-info') } });
        }

        if (/^\/v5\/sessions\/cloud\/[^/]+\/ice$/.test(pathname)) {
            return Response.json({
                exchangeResponse: JSON.stringify([
                    { candidate: 'a=candidate:1 1 UDP 100 20.1.2.3 1000 typ host', messageType: 'iceCandidate', sdpMLineIndex: '0', sdpMid: '0' },
                    { candidate: 'a=candidate:2 1 UDP 50 2603:1000::1 1001 typ host', messageType: 'iceCandidate', sdpMLineIndex: '0', sdpMid: '0' },
                    { candidate: 'a=end-of-candidates', messageType: 'iceCandidate', sdpMLineIndex: '0', sdpMid: '0' },
                ]),
            });
        }

        if (pathname === '/v2/login/user') {
            return Response.json({ offeringSettings: { regions: REGIONS }, gsToken: 'x' });
        }

        return new Response('not found', { status: 404 });
    },
});

console.log(`Seraphim test bench on http://localhost:${port}`);
