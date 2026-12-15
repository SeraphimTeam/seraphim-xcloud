import type { Feature } from '../core/features';
import { limitVideoBitrate, preferCodecProfile } from '../net/sdp';

export const peerConnection: Feature = {
    id: 'peer',
    name: 'Codec, bitrate & connection tracking',
    install({ win, settings, bus, state, log }) {
        const proto = win.RTCPeerConnection?.prototype;
        if (!proto?.setLocalDescription) {
            throw new Error('RTCPeerConnection is not available');
        }

        const native = proto.setLocalDescription as (this: RTCPeerConnection, description?: RTCLocalSessionDescriptionInit) => Promise<void>;
        proto.setLocalDescription = function (this: RTCPeerConnection, description?: RTCLocalSessionDescriptionInit) {
            if (description?.sdp) {
                const codec = settings.get('codec');
                const kbps = settings.get('maxBitrateKbps');
                let sdp = preferCodecProfile(description.sdp, codec);
                sdp = limitVideoBitrate(sdp, kbps);
                if (sdp !== description.sdp) {
                    log.info('SDP rewritten', { codec, maxBitrateKbps: kbps || 'unlimited' });
                    description = { type: description.type, sdp };
                }
            }

            // the xcloud client is the side making the offer
            if (state.peer !== this && (description?.type === 'offer' || !state.peer)) {
                state.peer = this;
                this.addEventListener('connectionstatechange', () => {
                    log.info('connection', this.connectionState);
                    if (this.connectionState === 'closed' && state.peer === this) {
                        state.peer = null;
                    }
                });
                bus.emit('peer:changed', { peer: this });
            }

            return native.call(this, description);
        } as typeof proto.setLocalDescription;
    },
};
