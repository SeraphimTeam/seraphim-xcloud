import { addStyle } from '../../core/dom';
import type { Feature } from '../../core/features';
import type { Settings } from '../../core/settings';
import { toast } from '../../ui/toast';
import { CssRenderer, frameToPng, RENDERER_CSS, WebGl2Renderer, type Renderer, type VideoOptions } from './renderers';

const OPTION_KEYS: Array<keyof VideoOptions> = ['sharpenFilter', 'sharpness', 'qualityMode', 'saturation', 'contrast', 'brightness', 'maxFps'];
const REBUILD_KEYS: Array<keyof Settings> = ['renderer', 'powerPreference'];

function optionsOf(settings: Readonly<Settings>): VideoOptions {
    return Object.fromEntries(OPTION_KEYS.map(key => [key, settings[key]])) as VideoOptions;
}

function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function screenshotName() {
    const game = location.pathname.split('/').filter(Boolean).pop() ?? 'xcloud';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    return `${game}-${stamp}.png`;
}

export const video: Feature = {
    id: 'video',
    name: 'Video filters',
    install({ settings, bus, state, log }) {
        let renderer: Renderer | null = null;
        // the filters shortcut turns everything off for a quick before/after look
        let enabled = true;

        const create = (video: HTMLVideoElement) => {
            renderer?.destroy();
            renderer = null;
            if (!enabled) {
                return;
            }
            addStyle(RENDERER_CSS, 'seraphim-renderer-css');

            if (settings.get('renderer') === 'webgl2') {
                try {
                    renderer = new WebGl2Renderer(video, settings.get('powerPreference'));
                } catch (e) {
                    log.error('WebGL2 renderer failed, falling back to CSS filters', e);
                }
            }

            renderer ??= new CssRenderer(video);
            renderer.update(optionsOf(settings.all()));
            log.info('renderer', renderer.kind);
        };

        bus.on('stream:playing', ({ video }) => create(video));
        bus.on('stream:stopped', () => {
            renderer?.destroy();
            renderer = null;
        });

        bus.on('video:toggle', () => {
            enabled = !enabled;
            if (state.video) {
                create(state.video);
            }
            toast(enabled ? 'Video filters on' : 'Video filters off');
        });

        bus.on('screenshot:take', async () => {
            const video = state.video;
            if (!video?.videoWidth) {
                toast('No stream to capture');
                return;
            }
            try {
                download(await (renderer ? renderer.snapshot() : frameToPng(video)), screenshotName());
                toast('Screenshot saved');
            } catch (e) {
                log.error('screenshot failed', e);
                toast('Screenshot failed');
            }
        });

        settings.subscribe((key, all) => {
            if (!state.video) {
                return;
            }
            if (REBUILD_KEYS.includes(key)) {
                create(state.video);
            } else if ((OPTION_KEYS as string[]).includes(key)) {
                renderer?.update(optionsOf(all));
            }
        });
    },
};
