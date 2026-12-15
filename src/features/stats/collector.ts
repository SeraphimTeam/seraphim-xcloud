export type Grade = '' | 'good' | 'ok' | 'bad';

export type Snapshot = {
    ping: number | null,
    jitter: number | null,
    fps: number,
    bitrateMbps: number | null,
    decodeMs: number | null,
    resolution: string,
    packetsLost: number,
    packetsReceived: number,
    framesDropped: number,
    framesReceived: number,
    downloadBytes: number,
    uploadBytes: number,
};

export const GRADES = {
    ping: [75, 100],
    jitter: [40, 60],
    decodeMs: [9, 12],
} as const;

export function gradeOf(value: number | null, [good, ok]: readonly [number, number]): Grade {
    if (value === null || !Number.isFinite(value)) {
        return '';
    }
    return value <= good ? 'good' : value <= ok ? 'ok' : 'bad';
}

type Stat = Record<string, any> & { type: string, id: string };

export class StatsCollector {
    #lastVideo: Stat | null = null;
    #pairId: string | null = null;

    reset() {
        this.#lastVideo = null;
        this.#pairId = null;
    }

    sample(report: { forEach(cb: (stat: any) => void): void }): Snapshot {
        const stats: Stat[] = [];
        report.forEach(stat => stats.push(stat));

        const snap: Snapshot = {
            ping: null, jitter: null, fps: 0, bitrateMbps: null, decodeMs: null, resolution: '',
            packetsLost: 0, packetsReceived: 0, framesDropped: 0, framesReceived: 0, downloadBytes: 0, uploadBytes: 0,
        };

        if (!this.#pairId) {
            const transport = stats.find(s => s.type === 'transport' && s.selectedCandidatePairId);
            this.#pairId = transport?.selectedCandidatePairId ?? null;
        }

        const pair = stats.find(s => s.type === 'candidate-pair' && (this.#pairId ? s.id === this.#pairId : s.nominated && s.state === 'succeeded'));
        if (pair) {
            snap.ping = typeof pair.currentRoundTripTime === 'number' ? pair.currentRoundTripTime * 1000 : null;
            snap.downloadBytes = pair.bytesReceived ?? 0;
            snap.uploadBytes = pair.bytesSent ?? 0;
        }

        const video = stats.find(s => s.type === 'inbound-rtp' && s.kind === 'video');
        if (video) {
            snap.resolution = video.frameWidth ? `${video.frameWidth}x${video.frameHeight}` : '';
            snap.fps = video.framesPerSecond ?? 0;
            snap.packetsLost = Math.max(0, video.packetsLost ?? 0);
            snap.packetsReceived = video.packetsReceived ?? 0;
            snap.framesDropped = video.framesDropped ?? 0;
            snap.framesReceived = video.framesReceived ?? 0;

            const last = this.#lastVideo;
            if (last) {
                const ms = video.timestamp - last.timestamp;
                if (ms > 0) {
                    snap.bitrateMbps = 8 * (video.bytesReceived - last.bytesReceived) / ms / 1000;
                }

                const emitted = (video.jitterBufferEmittedCount ?? 0) - (last.jitterBufferEmittedCount ?? 0);
                if (emitted > 0) {
                    snap.jitter = ((video.jitterBufferDelay ?? 0) - (last.jitterBufferDelay ?? 0)) / emitted * 1000;
                }

                const decoded = (video.framesDecoded ?? 0) - (last.framesDecoded ?? 0);
                if (decoded > 0) {
                    snap.decodeMs = ((video.totalDecodeTime ?? 0) - (last.totalDecodeTime ?? 0)) / decoded * 1000;
                }
            }
            this.#lastVideo = video;
        }

        return snap;
    }
}

export function formatBytes(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function formatDuration(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
}

export function formatLoss(lost: number, total: number): string {
    const percent = lost * 100 / (total || 1);
    return percent < 0.1 ? String(lost) : `${lost} (${percent.toFixed(1)}%)`;
}
