import type { CodecProfile } from '../core/settings';

const PROFILE_PREFIX: Record<Exclude<CodecProfile, 'default'>, string> = {
    high: '4d',
    normal: '42e',
    low: '420',
};

export function preferCodecProfile(sdp: string, profile: CodecProfile): string {
    if (profile === 'default') {
        return sdp;
    }

    const prefix = PROFILE_PREFIX[profile];
    const preferred: string[] = [];
    for (const [, id, profileId] of sdp.matchAll(/a=fmtp:(\d+) .*profile-level-id=([0-9a-fA-F]{6})/g)) {
        profileId.toLowerCase().startsWith(prefix) && preferred.push(id);
    }

    if (!preferred.length) {
        return sdp;
    }

    const lines = sdp.split('\r\n');
    const index = lines.findIndex(line => line.startsWith('m=video'));
    if (index === -1) {
        return sdp;
    }

    // m=<media> <port> <proto> <fmt> ...
    const parts = lines[index].trim().split(' ');
    const formats = parts.slice(3);
    lines[index] = [...parts.slice(0, 3), ...preferred.filter(id => formats.includes(id)), ...formats.filter(id => !preferred.includes(id))].join(' ');
    return lines.join('\r\n');
}

export function limitVideoBitrate(sdp: string, kbps: number): string {
    if (!kbps) {
        return sdp;
    }

    const lines = sdp.split('\r\n');
    const start = lines.findIndex(line => line.startsWith('m=video'));
    if (start === -1) {
        return sdp;
    }

    const bLine = `b=AS:${Math.round(kbps)}`;
    let insertAt = start + 1;
    for (let i = start + 1; i < lines.length && !lines[i].startsWith('m='); i++) {
        if (lines[i].startsWith('b=AS:')) {
            lines[i] = bLine;
            return lines.join('\r\n');
        }
        // RFC 4566 order inside a media section: m=, i=, c=, b=, ...
        if (lines[i].startsWith('i=') || lines[i].startsWith('c=')) {
            insertAt = i + 1;
        }
    }

    lines.splice(insertAt, 0, bLine);
    return lines.join('\r\n');
}

export function supportedCodecProfiles(): CodecProfile[] {
    const found = new Set<CodecProfile>(['default']);
    const codecs = typeof RTCRtpReceiver !== 'undefined' && 'getCapabilities' in RTCRtpReceiver
        ? RTCRtpReceiver.getCapabilities('video')?.codecs ?? []
        : [];

    for (const codec of codecs) {
        const fmtp = codec.sdpFmtpLine?.toLowerCase() ?? '';
        if (codec.mimeType.toLowerCase() !== 'video/h264' || !fmtp) {
            continue;
        }
        for (const [profile, prefix] of Object.entries(PROFILE_PREFIX)) {
            fmtp.includes(`profile-level-id=${prefix}`) && found.add(profile as CodecProfile);
        }
    }

    return (['default', 'high', 'normal', 'low'] as CodecProfile[]).filter(p => found.has(p));
}
