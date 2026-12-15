import type { Feature } from '../core/features';

export const STREAM_CONTAINER = '#game-stream [data-testid=media-container]';

function hasVideoTrack(source: unknown): boolean {
    return typeof (source as MediaStream | null)?.getVideoTracks === 'function' && (source as MediaStream).getVideoTracks().length > 0;
}

export const streamWatch: Feature = {
    id: 'stream-watch',
    name: 'Stream detection',
    install({ win, bus, state, log }) {
        const proto = win.HTMLMediaElement.prototype;
        const srcObject = Object.getOwnPropertyDescriptor(proto, 'srcObject');
        if (!srcObject?.set) {
            throw new Error('HTMLMediaElement.prototype.srcObject has no setter');
        }

        const stop = () => {
            if (state.video) {
                state.video = null;
                log.info('stream stopped');
                bus.emit('stream:stopped', {});
            }
        };

        const start = (e: Event) => {
            const video = e.target as HTMLVideoElement;
            if (video === state.video || !video.videoWidth || !hasVideoTrack(video.srcObject)) {
                return;
            }

            stop();
            state.video = video;
            log.info('stream playing', `${video.videoWidth}x${video.videoHeight}`);
            bus.emit('stream:playing', { video });
        };

        Object.defineProperty(proto, 'srcObject', {
            ...srcObject,
            set(this: HTMLMediaElement, source: MediaProvider | null) {
                srcObject.set!.call(this, source);
                if (!hasVideoTrack(source)) {
                    this === state.video && stop();
                } else if (this instanceof HTMLVideoElement && this.closest(STREAM_CONTAINER)) {
                    this.addEventListener('loadedmetadata', start);
                    this.addEventListener('resize', start);
                }
            },
        });
    },
};
