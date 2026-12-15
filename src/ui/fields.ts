import { ALL_STATS, type Settings } from '../core/settings';
import { STAT_LABELS } from '../features/stats';
import type { RuntimeState } from '../core/features';
import { BYPASS_LABELS } from '../net/regions';
import { supportedCodecProfiles } from '../net/sdp';
import type { IconName } from './icons';

type Options = Array<[value: string, label: string]>;

export type Applies = 'live' | 'next-stream' | 'reload';

type Base<K extends keyof Settings> = {
    key: K,
    label: string,
    icon: IconName,
    group: string,
    note?: string,
    applies: Applies,
};

export type Field =
    | Base<keyof Settings> & { kind: 'select', options: (state: RuntimeState, current: string) => Options }
    | Base<keyof Settings> & { kind: 'toggle' }
    | Base<keyof Settings> & { kind: 'range', min: number, max: number, step: number, format: (value: number) => string, toSlider?: (v: number) => number, fromSlider?: (v: number) => number }
    | Base<'statsItems'> & { kind: 'multi', options: Options };

export type Section = { id: string, title: string, icon: IconName, fields: Field[] };

const fixed = (options: Options) => () => options;
const percent = (v: number) => `${v}%`;

const LOCALES: Options = [
    ['default', 'Default'],
    ['ar-SA', 'العربية'], ['bg-BG', 'Български'], ['cs-CZ', 'Čeština'], ['da-DK', 'Dansk'], ['de-DE', 'Deutsch'],
    ['el-GR', 'Ελληνικά'], ['en-GB', 'English (UK)'], ['en-US', 'English (US)'], ['es-ES', 'Español (España)'],
    ['es-MX', 'Español (Latinoamérica)'], ['fi-FI', 'Suomi'], ['fr-FR', 'Français'], ['he-IL', 'עברית'], ['hu-HU', 'Magyar'],
    ['it-IT', 'Italiano'], ['ja-JP', '日本語'], ['ko-KR', '한국어'], ['nb-NO', 'Norsk bokmål'], ['nl-NL', 'Nederlands'],
    ['pl-PL', 'Polski'], ['pt-BR', 'Português (Brasil)'], ['pt-PT', 'Português (Portugal)'], ['ro-RO', 'Română'],
    ['ru-RU', 'Русский'], ['sk-SK', 'Slovenčina'], ['sv-SE', 'Svenska'], ['th-TH', 'ไทย'], ['tr-TR', 'Türkçe'],
    ['uk-UA', 'Українська'], ['vi-VN', 'Tiếng Việt'], ['zh-CN', '中文(简体)'], ['zh-TW', '中文 (繁體)'],
];

const CODEC_LABELS: Record<string, string> = {
    default: 'Default',
    high: 'High',
    normal: 'Normal',
    low: 'Low',
};

const BITRATE_MAX = 30_500;

export const SECTIONS: Section[] = [
    {
        id: 'stream',
        title: 'Stream quality',
        icon: 'stream',
        fields: [
            {
                key: 'resolution', kind: 'select', label: 'Target resolution', icon: 'resolution', group: 'Picture', applies: 'next-stream',
                note: 'Reports a device that gets this resolution. 1080p (HQ) also raises the bitrate.',
                options: fixed([['auto', 'Default'], ['720p', '720p'], ['1080p', '1080p'], ['1080p-hq', '1080p (HQ)']]),
            },
            {
                key: 'codec', kind: 'select', label: 'Visual quality', icon: 'layers', group: 'Picture', applies: 'next-stream',
                note: 'H.264 profile to prefer. High looks best; Low is easiest to decode.',
                options: () => supportedCodecProfiles().map(p => [p, CODEC_LABELS[p]]),
            },
            {
                key: 'maxBitrateKbps', kind: 'range', label: 'Maximum video bitrate', icon: 'gauge', group: 'Picture', applies: 'next-stream',
                note: 'Lower it on a weak connection. Some games may misbehave.',
                min: 1000, max: BITRATE_MAX, step: 500,
                toSlider: v => v === 0 ? BITRATE_MAX : v,
                fromSlider: v => v >= BITRATE_MAX ? 0 : v,
                format: v => v === 0 ? 'Unlimited' : `${(v / 1000).toFixed(1)} Mbps`,
            },
            { key: 'locale', kind: 'select', label: 'Game language', icon: 'language', group: 'Game & network', applies: 'next-stream', note: 'Language the game asks the server for.', options: fixed(LOCALES) },
            { key: 'preferIpv6', kind: 'toggle', label: 'Prefer IPv6 server', icon: 'network', group: 'Game & network', applies: 'next-stream', note: "Try the server's IPv6 address first. Can lower latency on some networks." },
        ],
    },
    {
        id: 'region',
        title: 'Region',
        icon: 'globe',
        fields: [
            {
                key: 'region', kind: 'select', label: 'Server region', icon: 'pin', group: 'Server', applies: 'next-stream',
                note: 'The list fills in the first time you launch a game.',
                options: (state, current) => {
                    const options: Options = [['default', 'Default']];
                    for (const r of state.regions) {
                        options.push([r.name, `${r.displayName} (${r.shortName})${r.isDefault ? ' (default)' : ''}`]);
                    }
                    if (current !== 'default' && !state.regions.some(r => r.name === current)) {
                        options.push([current, current]);
                    }
                    return options;
                },
            },
            {
                key: 'bypass', kind: 'select', label: 'Bypass region restriction', icon: 'shield', group: 'Restrictions', applies: 'reload',
                note: 'Use at your own risk. Makes the service think your account is in another country.',
                options: fixed(Object.entries(BYPASS_LABELS)),
            },
        ],
    },
    {
        id: 'video',
        title: 'Video',
        icon: 'image',
        fields: [
            {
                key: 'renderer', kind: 'select', label: 'Renderer', icon: 'chip', group: 'Renderer', applies: 'live',
                note: 'WebGL2 adds CAS sharpening and the FPS limit, at some GPU cost.',
                options: fixed([['css', 'CSS filters'], ['webgl2', 'WebGL2 shader']]),
            },
            {
                key: 'powerPreference', kind: 'select', label: 'GPU preference', icon: 'bolt', group: 'Renderer', applies: 'live',
                note: 'Which GPU the WebGL2 renderer asks for on laptops with two.',
                options: fixed([['default', 'Default'], ['high-performance', 'High performance'], ['low-power', 'Power saving']]),
            },
            {
                key: 'sharpenFilter', kind: 'select', label: 'Sharpening filter', icon: 'sparkle', group: 'Sharpening', applies: 'live',
                note: 'AMD CAS needs the WebGL2 renderer; CSS filters always use unsharp mask.',
                options: fixed([['usm', 'Unsharp mask'], ['cas', 'AMD CAS']]),
            },
            { key: 'sharpness', kind: 'range', label: 'Clarity boost', icon: 'focus', group: 'Sharpening', applies: 'live', min: 0, max: 10, step: 1, format: v => v === 0 ? 'Off' : String(v) },
            { key: 'qualityMode', kind: 'toggle', label: 'High-quality sharpening', icon: 'diamond', group: 'Sharpening', applies: 'live', note: 'Samples more pixels per frame. WebGL2 only.' },
            { key: 'saturation', kind: 'range', label: 'Saturation', icon: 'drop', group: 'Colour', applies: 'live', min: 50, max: 150, step: 1, format: percent },
            { key: 'contrast', kind: 'range', label: 'Contrast', icon: 'contrast', group: 'Colour', applies: 'live', min: 50, max: 150, step: 1, format: percent },
            { key: 'brightness', kind: 'range', label: 'Brightness', icon: 'sun', group: 'Colour', applies: 'live', min: 50, max: 150, step: 1, format: percent },
            { key: 'maxFps', kind: 'range', label: 'Frame rate limit', icon: 'timer', group: 'Performance', applies: 'live', note: 'Draws fewer frames to save power. WebGL2 only.', min: 10, max: 60, step: 5, format: v => v >= 60 ? 'Unlimited' : `${v} fps` },
        ],
    },
    {
        id: 'stats',
        title: 'Stats',
        icon: 'chart',
        fields: [
            { key: 'statsShowOnStart', kind: 'toggle', label: 'Show when a stream starts', icon: 'play', group: 'Behaviour', applies: 'next-stream', note: 'Press F9 to show or hide the stats at any time.' },
            { key: 'statsItems', kind: 'multi', label: 'Items', icon: 'list', group: 'Content', applies: 'live', note: 'What the overlay shows, left to right.', options: ALL_STATS.map(key => [key, STAT_LABELS[key][1]]) },
            { key: 'statsColors', kind: 'toggle', label: 'Colour-code values', icon: 'palette', group: 'Content', applies: 'live', note: 'Green, yellow or red for ping, jitter and decode time.' },
            {
                key: 'statsPosition', kind: 'select', label: 'Position', icon: 'layout', group: 'Appearance', applies: 'live',
                options: fixed([['top-left', 'Top left'], ['top-center', 'Top center'], ['top-right', 'Top right']]),
            },
            { key: 'statsTextSize', kind: 'select', label: 'Text size', icon: 'text', group: 'Appearance', applies: 'live', options: fixed([['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]) },
            { key: 'statsOpacity', kind: 'range', label: 'Background opacity', icon: 'opacity', group: 'Appearance', applies: 'live', min: 0, max: 100, step: 5, format: percent },
        ],
    },
];
