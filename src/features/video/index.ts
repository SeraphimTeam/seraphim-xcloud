import { addStyle } from '../../core/dom';
import type { Feature } from '../../core/features';
import type { Settings } from '../../core/settings';
import { CssRenderer, RENDERER_CSS, WebGl2Renderer, type Renderer, type VideoOptions } from './renderers';

const OPTION_KEYS: Array<keyof VideoOptions> = ['sharpenFilter', 'sharpness', 'qualityMode', 'saturation', 'contrast', 'brightness', 'maxFps'];
const REBUILD_KEYS: Array<keyof Settings> = ['renderer', 'powerPreference'];

function optionsOf(settings: Readonly<Settings>): VideoOptions {
    return Object.fromEntries(OPTION_KEYS.map(key => [key, settings[key]])) as VideoOptions;
}

export const video: Feature = {
    id: 'video',
    name: 'Video filters',
    install({ settings, bus, state, log }) {
        let renderer: Renderer | null = null;

        const create = (video: HTMLVideoElement) => {
            renderer?.destroy();
            renderer = null;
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
