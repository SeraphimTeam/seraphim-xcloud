import { describe, expect, test } from 'bun:test';
import { preferIpv6Candidates, rewriteIceBody } from '../src/net/ice';
import { describeRegions, isCloudLogin, pinRegion } from '../src/net/regions';
import { limitVideoBitrate, preferCodecProfile } from '../src/net/sdp';
import { cloudSessionEndpoint, rewritePlayRequest } from '../src/net/session';

const SDP = [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'c=IN IP4 0.0.0.0',
    'a=rtpmap:111 opus/48000/2',
    'm=video 9 UDP/TLS/RTP/SAVPF 96 102 104 106',
    'c=IN IP4 0.0.0.0',
    'a=rtpmap:102 H264/90000',
    'a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f',
    'a=rtpmap:104 H264/90000',
    'a=fmtp:104 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
    'a=rtpmap:106 H264/90000',
    'a=fmtp:106 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=4d001f',
    '',
].join('\r\n');

const videoLine = (sdp: string) => sdp.split('\r\n').find(l => l.startsWith('m=video'));

describe('sdp', () => {
    test('moves the chosen H.264 profile to the front', () => {
        expect(videoLine(preferCodecProfile(SDP, 'high'))).toBe('m=video 9 UDP/TLS/RTP/SAVPF 106 96 102 104');
        expect(videoLine(preferCodecProfile(SDP, 'normal'))).toBe('m=video 9 UDP/TLS/RTP/SAVPF 104 96 102 106');
        expect(videoLine(preferCodecProfile(SDP, 'low'))).toBe('m=video 9 UDP/TLS/RTP/SAVPF 102 96 104 106');
    });

    test('default and unknown profiles leave the SDP alone', () => {
        expect(preferCodecProfile(SDP, 'default')).toBe(SDP);
        expect(preferCodecProfile(SDP.replaceAll('4d001f', '64001f'), 'high')).toBe(SDP.replaceAll('4d001f', '64001f'));
    });

    test('adds b=AS after c= in the video section only', () => {
        const lines = limitVideoBitrate(SDP, 8000).split('\r\n');
        const video = lines.indexOf('m=video 9 UDP/TLS/RTP/SAVPF 96 102 104 106');
        expect(lines[video + 1]).toBe('c=IN IP4 0.0.0.0');
        expect(lines[video + 2]).toBe('b=AS:8000');
        expect(lines.filter(l => l.startsWith('b=AS:'))).toHaveLength(1);
    });

    test('replaces an existing b=AS and ignores 0', () => {
        const once = limitVideoBitrate(SDP, 8000);
        expect(limitVideoBitrate(once, 4000)).toContain('b=AS:4000');
        expect(limitVideoBitrate(once, 4000)).not.toContain('b=AS:8000');
        expect(limitVideoBitrate(SDP, 0)).toBe(SDP);
    });
});

describe('session requests', () => {
    test('matches cloud session endpoints, not Remote Play', () => {
        const base = 'https://weu.core.gssv-play-prod.xboxlive.com/v5/sessions';
        expect(cloudSessionEndpoint(`${base}/cloud/play`, { method: 'POST' })).toBe('play');
        expect(cloudSessionEndpoint(`${base}/cloud/abc-123/ice`)).toBe('ice');
        expect(cloudSessionEndpoint(`${base}/cloud/abc-123/configuration`)).toBe('configuration');
        expect(cloudSessionEndpoint(`${base}/home/play`, { method: 'POST' })).toBeNull();
        expect(cloudSessionEndpoint(`${base}/cloud/play`)).toBeNull();
    });

    test('play request reports a device for the resolution and sets the locale', async () => {
        const original = new Request('https://x/v5/sessions/cloud/play', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ titleId: 'X', settings: { osName: 'windows', locale: 'en-US' } }),
        });

        const rewritten = await rewritePlayRequest(original, { resolution: '1080p-hq', locale: 'ja-JP' });
        const body = await rewritten.json();
        expect(body.settings.osName).toBe('tizen');
        expect(body.settings.locale).toBe('ja-JP');
        expect(body.titleId).toBe('X');
        expect(JSON.parse(rewritten.headers.get('x-ms-device-info')!).dev.os.name).toBe('tizen');
        expect(rewritten.headers.get('content-type')).toBe('application/json');
    });

    test('auto + default locale passes the request through', async () => {
        const original = new Request('https://x/v5/sessions/cloud/play', { method: 'POST', body: '{"settings":{}}' });
        expect(await rewritePlayRequest(original, { resolution: 'auto', locale: 'default' })).toBe(original);
    });
});

describe('ice', () => {
    const candidates = [
        { candidate: 'a=candidate:1 1 UDP 100 20.1.2.3 1000 typ host', messageType: 'iceCandidate' },
        { candidate: 'a=candidate:2 1 UDP 50 2603:1000::1 1001 typ host', messageType: 'iceCandidate' },
        { candidate: 'a=end-of-candidates' },
    ];

    test('puts IPv6 first with top priority and re-ends the list', () => {
        const out = preferIpv6Candidates(candidates).map(c => c.candidate);
        expect(out).toEqual([
            'a=candidate:1 1 UDP 2130706431 2603:1000::1 1001 typ host',
            'a=candidate:2 1 UDP 1 20.1.2.3 1000 typ host',
            'a=end-of-candidates',
        ]);
    });

    test('rewrites the exchangeResponse string in place', () => {
        const body = { exchangeResponse: JSON.stringify(candidates) };
        expect(rewriteIceBody(body)).toBe(true);
        expect(JSON.parse(body.exchangeResponse)[0].candidate).toContain('2603:1000::1');
        expect(rewriteIceBody({})).toBe(false);
    });
});

describe('regions', () => {
    const regions = [
        { name: 'WestEurope', baseUri: 'https://weu.core.gssv-play-prod.xboxlive.com', isDefault: true },
        { name: 'EastUS', baseUri: 'https://eus.core.gssv-play-prod.xboxlive.com', isDefault: false },
        { name: 'Mars', baseUri: 'https://mars.core.example.com', isDefault: false },
    ];

    test('describes and orders known regions first', () => {
        const described = describeRegions(regions);
        expect(described.map(r => r.name)).toEqual(['EastUS', 'WestEurope', 'Mars']);
        expect(described[1]).toMatchObject({ shortName: '🇳🇱 WEU', displayName: 'West Europe', isDefault: true });
        expect(described[2]).toMatchObject({ shortName: 'MARS', displayName: 'Mars' });
    });

    test('pins the preferred region as the only, default one', () => {
        const login = { offeringSettings: { regions: structuredClone(regions) } };
        expect(pinRegion(login, 'EastUS')).toBe(true);
        expect(login.offeringSettings.regions).toEqual([{ ...regions[1], isDefault: true }]);
        expect(pinRegion({ offeringSettings: { regions: structuredClone(regions) } }, 'Nowhere')).toBe(false);
    });

    test('recognises the cloud login call only', () => {
        expect(isCloudLogin('https://xgpuweb.gssv-play-prod.xboxlive.com/v2/login/user')).toBe(true);
        expect(isCloudLogin('https://xhome.gssv-play-prod.xboxlive.com/v2/login/user')).toBe(false);
        expect(isCloudLogin('https://xgpuweb.gssv-play-prod.xboxlive.com/v2/titles')).toBe(false);
    });
});
