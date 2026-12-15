import { addStyle, domReady, h, hydrationCommitted } from '../core/dom';
import type { Feature, FeatureContext, FeatureRegistry } from '../core/features';
import { DEFAULTS, type Settings } from '../core/settings';
import { injectGuideEntry } from './guide-entry';
import { button, checkGroup, comboBox, keyCapture, slider, textInput, toggleSwitch, type Control } from './controls';
import { SECTIONS, type Field } from './fields';
import { icon, seraphimMark, type IconName } from './icons';
import { keyLabel } from './keys';
import css from './panel.css' with { type: 'text' };

declare const SERAPHIM_VERSION: string;

const TITLE_BAR_SLOT = '#title-bar [role=toolbar] > :last-child';
const POSITION_KEY = 'Seraphim.Panel';
const WIDTH = 400;
const MARGIN = 12;
const TAB_HINT: Partial<Record<string, string>> = {
    stream: 'Changes apply when you start your next game.',
    region: 'The region applies to your next game; the bypass needs a reload.',
    controls: 'Click a key box, then press the new key. Backspace clears it.',
};
// changing these shows or hides other rows
const LAYOUT_KEYS: Array<keyof Settings> = ['userAgent', 'mkbEnabled'];

type Bound = { key: keyof Settings, slot?: string, control: Control<any> };

type Position = { x: number, y: number };
type TabId = typeof SECTIONS[number]['id'] | 'about';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

class Flyout {
    #ctx: FeatureContext;
    #registry: FeatureRegistry;
    #initial: Readonly<Settings>;
    #root: HTMLElement | null = null;
    #content!: HTMLElement;
    #footer!: HTMLElement;
    #tabs!: HTMLElement;
    #tab: TabId = 'stream';
    #controls: Bound[] = [];
    #position: Position | null;

    constructor(ctx: FeatureContext, registry: FeatureRegistry) {
        this.#ctx = ctx;
        this.#registry = registry;
        this.#initial = ctx.settings.all();
        this.#position = this.#loadPosition();

        ctx.settings.subscribe(key => this.#onSetting(key));
        registry.onChange(() => this.#tab === 'about' && this.#render());
        ctx.bus.on('regions:listed', () => this.#tab === 'region' && this.#render());
        window.addEventListener('resize', () => {
            this.#place();
            this.#updateEdges();
        });
    }

    toggle() {
        this.#root ? this.close() : this.open();
    }

    open() {
        if (this.#root) {
            return;
        }

        addStyle(css, 'seraphim-panel-css');
        this.#root = this.#build();
        document.documentElement.append(this.#root);
        this.#render();
        this.#place();
        this.#updateEdges();
        // focus the panel itself so Esc works, without a focus ring on the first tab
        this.#root.focus({ preventScroll: true });
        this.#ctx.bus.emit('panel:opened', {});
    }

    close() {
        if (!this.#root) {
            return;
        }
        this.#root.remove();
        this.#root = null;
        this.#controls = [];
        this.#ctx.bus.emit('panel:closed', {});
    }

    #build(): HTMLElement {
        const header = h('header', { class: 'sx-header' },
            h('span', { class: 'sx-title' }, 'Seraphim'),
            h('span', { class: 'sx-header-spacer' }),
            h('button', { type: 'button', class: 'sx-icon-button', title: 'Close', 'aria-label': 'Close', onclick: () => this.close() }, icon('close')));
        this.#enableDrag(header);

        const tab = (id: TabId, label: string, iconName: IconName, iconOnly = false) => h('button', {
            type: 'button', role: 'tab', class: `sx-tab${iconOnly ? ' sx-tab-icon' : ''}`, 'data-tab': id,
            'aria-selected': String(id === this.#tab), title: label, 'aria-label': iconOnly ? label : undefined,
            onclick: () => this.#select(id),
        }, iconOnly ? icon(iconName) : label);

        this.#tabs = h('nav', { class: 'sx-tabs', role: 'tablist', 'aria-label': 'Settings' },
            ...SECTIONS.map(s => tab(s.id, s.id === 'stream' ? 'Stream' : s.title, s.icon)),
            tab('about', 'About', 'info', true));

        this.#content = h('div', { class: 'sx-scroll', role: 'tabpanel', onscroll: () => this.#updateEdges() });
        this.#footer = h('div', { class: 'sx-footer' });

        const root = h('div', {
            id: 'seraphim-panel', class: 'sx-flyout', role: 'dialog', 'aria-label': 'Seraphim settings', tabindex: -1,
            onkeydown: (e: Event) => {
                if ((e as KeyboardEvent).key === 'Escape') {
                    e.stopPropagation();
                    this.close();
                }
            },
        }, header, this.#tabs, this.#content, this.#footer);

        // don't let the wheel scroll the page behind us
        root.addEventListener('wheel', e => {
            e.stopPropagation();
            const list = this.#content;
            const inList = list.contains(e.target as Node);
            const canScroll = inList && (e.deltaY < 0
                ? list.scrollTop > 0
                : list.scrollTop + list.clientHeight < list.scrollHeight - 1);
            if (!canScroll) {
                e.preventDefault();
            }
        }, { passive: false });

        return root;
    }

    #enableDrag(handle: HTMLElement) {
        handle.addEventListener('pointerdown', e => {
            if (e.button !== 0 || (e.target as Element).closest('button') || !this.#root) {
                return;
            }

            e.preventDefault();
            handle.setPointerCapture(e.pointerId);
            const rect = this.#root.getBoundingClientRect();
            const offsetX = e.clientX - rect.left;
            const offsetY = e.clientY - rect.top;
            this.#root.classList.add('sx-dragging');

            const move = (ev: PointerEvent) => {
                this.#position = { x: ev.clientX - offsetX, y: ev.clientY - offsetY };
                this.#place();
            };
            const up = () => {
                handle.removeEventListener('pointermove', move);
                handle.removeEventListener('pointerup', up);
                handle.removeEventListener('pointercancel', up);
                this.#root?.classList.remove('sx-dragging');
                this.#position && localStorage.setItem(POSITION_KEY, JSON.stringify(this.#position));
            };

            handle.addEventListener('pointermove', move);
            handle.addEventListener('pointerup', up);
            handle.addEventListener('pointercancel', up);
        });
    }

    #place() {
        const root = this.#root;
        if (!root) {
            return;
        }

        const width = Math.min(WIDTH, window.innerWidth - MARGIN * 2);
        root.style.width = `${width}px`;

        const wanted = this.#position ?? { x: window.innerWidth - width - MARGIN * 2, y: 72 };
        const x = Math.min(Math.max(wanted.x, MARGIN), window.innerWidth - width - MARGIN);
        const y = Math.min(Math.max(wanted.y, MARGIN), Math.max(MARGIN, window.innerHeight - root.offsetHeight - MARGIN));
        root.style.left = `${x}px`;
        root.style.top = `${y}px`;
        if (this.#position) {
            this.#position = { x, y };
        }
    }

    #loadPosition(): Position | null {
        try {
            const saved = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null');
            return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? { x: saved.x, y: saved.y } : null;
        } catch {
            return null;
        }
    }

    #updateEdges() {
        const el = this.#content;
        if (!el) {
            return;
        }
        const more = (yes: boolean, name: string) => yes ? el.setAttribute(name, '') : el.removeAttribute(name);
        more(el.scrollTop > 1, 'data-more-above');
        more(el.scrollTop + el.clientHeight < el.scrollHeight - 1, 'data-more-below');
    }

    #select(tab: TabId) {
        this.#tab = tab;
        this.#tabs.querySelectorAll<HTMLElement>('.sx-tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
        this.#render();
        this.#content.scrollTop = 0;
        this.#place();
    }

    #render() {
        if (!this.#root) {
            return;
        }

        const scroll = this.#content.scrollTop;
        this.#controls = [];
        this.#content.replaceChildren(...(this.#tab === 'about' ? this.#about() : this.#settingsTab()));
        this.#footer.replaceChildren(...this.#footerActions());
        this.#content.scrollTop = scroll;
        this.#updateEdges();
    }

    #settingsTab(): Node[] {
        const section = SECTIONS.find(s => s.id === this.#tab)!;
        const nodes: Node[] = [];
        const info = this.#reloadNotice();
        info && nodes.push(info);

        const all = this.#ctx.settings.all();
        const groups = new Map<string, Field[]>();
        for (const field of section.fields.filter(f => !f.visible || f.visible(all))) {
            groups.set(field.group, [...(groups.get(field.group) ?? []), field]);
        }
        for (const [title, fields] of groups) {
            nodes.push(h('h3', { class: 'sx-group-title' }, title), h('div', { class: 'sx-group' }, ...fields.map(f => this.#row(f))));
        }

        return nodes;
    }

    #valueOf(key: keyof Settings, slot?: string): unknown {
        const value = this.#ctx.settings.get(key);
        return slot ? (value as Record<string, string>)[slot] : value;
    }

    #defaultOf(key: keyof Settings, slot?: string): unknown {
        return slot ? (DEFAULTS[key] as Record<string, string>)[slot] : DEFAULTS[key];
    }

    #row(field: Field): HTMLElement {
        const { settings, state } = this.#ctx;
        const slot = field.kind === 'keybind' ? field.slot : undefined;
        const id = `sx-${field.key}${slot ? `-${slot}` : ''}`;
        const value = this.#valueOf(field.key, slot);
        const set = (v: unknown) => settings.set(field.key, v as never);

        let control: Control<any>;
        switch (field.kind) {
            case 'select': control = comboBox(id, field.options(state, String(value)), String(value), set); break;
            case 'toggle': control = toggleSwitch(id, value as boolean, set); break;
            case 'range': control = slider(id, value as number, field, set); break;
            case 'multi': control = checkGroup(id, field.options, value as string[], set); break;
            case 'text': control = textInput(id, value as string, field.placeholder, set); break;
            case 'keybind': control = keyCapture(id, value as string, {
                mouse: field.mouse,
                onListening: listening => { state.capturingKey = listening; },
            }, code => this.#bind(field.key as 'keybinds' | 'mkbMapping', field.slot, code)); break;
        }
        this.#controls.push({ key: field.key, slot, control });

        return h('div', {
            class: 'sx-row', 'data-kind': field.kind, 'data-key': slot ? `${field.key}.${slot}` : field.key,
            'data-changed': !same(value, this.#defaultOf(field.key, slot)) || undefined,
        },
            field.icon ? icon(field.icon, 'sx-row-icon') : h('span', { class: 'sx-row-icon' }),
            h('label', { class: 'sx-row-label', for: field.kind === 'multi' ? undefined : id }, field.label),
            control.el,
            field.note && h('div', { class: 'sx-row-note' }, field.note));
    }

    // a key can only do one thing per map, so binding it takes it off whatever had it before
    #bind(key: 'keybinds' | 'mkbMapping', slot: string, code: string) {
        const map: Record<string, string> = { ...this.#ctx.settings.get(key) };
        if (code) {
            for (const other of Object.keys(map)) {
                map[other] === code && (map[other] = '');
            }
        }
        map[slot] = code;
        this.#ctx.settings.set(key, map as never);
    }

    #reloadNotice(): HTMLElement | null {
        const pending = SECTIONS.flatMap(s => s.fields)
            .filter(f => f.applies === 'reload' && !same(this.#ctx.settings.get(f.key), this.#initial[f.key]));
        if (!pending.length) {
            return null;
        }

        return h('div', { class: 'sx-infobar', role: 'status' },
            icon('warning', 'sx-infobar-icon'),
            h('span', { class: 'sx-infobar-text' }, `Reload the page to apply: ${pending.map(f => f.label.toLowerCase()).join(', ')}.`),
            button('Reload', () => location.reload(), 'accent'));
    }

    #footerActions(): Node[] {
        if (this.#tab === 'stats') {
            const key = this.#ctx.settings.get('keybinds').stats;
            return [button(key ? `Show / hide stats (${keyLabel(key)})` : 'Show / hide stats', () => this.#ctx.bus.emit('stats:toggle', {}))];
        }
        if (this.#tab !== 'about') {
            const hint = TAB_HINT[this.#tab];
            return hint ? [h('p', { class: 'sx-hint' }, hint)] : [];
        }

        const reset = button('Reset all settings', () => {
            if (reset.dataset.armed) {
                this.#ctx.settings.reset();
                this.#render();
                return;
            }
            reset.dataset.armed = 'true';
            reset.textContent = 'Click again to confirm';
            setTimeout(() => {
                delete reset.dataset.armed;
                reset.textContent = 'Reset all settings';
            }, 3000);
        });
        return [reset];
    }

    #about(): Node[] {
        const statuses = this.#registry.statuses();
        const failed = statuses.filter(s => s.state === 'failed');

        const binds = this.#ctx.settings.get('keybinds');
        const shortcut = (key: string, what: string) => h('div', { class: 'sx-row sx-row-plain' }, h('kbd', null, key), h('span', null, what));

        return [
            h('div', { class: 'sx-about-hero' },
                h('div', { class: 'sx-about-name' }, 'Seraphim xCloud'),
                h('div', { class: 'sx-row-note' }, `Version ${SERAPHIM_VERSION}`)),
            h('h3', { class: 'sx-group-title' }, 'Shortcuts'),
            h('div', { class: 'sx-group' },
                ...([
                    ['panel', 'Open or close this panel'],
                    ['stats', 'Show or hide stats'],
                    ['mkb', 'Mouse & keyboard on or off'],
                    ['screenshot', 'Take a screenshot'],
                    ['filters', 'Video filters on or off'],
                ] as const).filter(([action]) => binds[action]).map(([action, what]) => shortcut(keyLabel(binds[action]), what)),
                shortcut('Esc', 'Close this panel, or release the mouse in game')),
            h('h3', { class: 'sx-group-title' }, failed.length ? `Features (${failed.length} failed)` : `Features (${statuses.length} running)`),
            h('div', { class: 'sx-group' }, ...statuses.map(s => h('div', { class: 'sx-row sx-row-plain sx-feature', 'data-state': s.state },
                h('span', { class: 'sx-dot' }),
                h('span', null, s.name),
                s.state === 'failed' && h('span', { class: 'sx-feature-reason' }, s.reason)))),
        ];
    }

    #onSetting(key: keyof Settings) {
        if (!this.#root) {
            return;
        }

        const needsLayout = LAYOUT_KEYS.includes(key)
            || SECTIONS.some(s => s.fields.some(f => f.key === key && f.applies === 'reload'))
            || (key === 'keybinds' && this.#tab !== 'controls');
        if (needsLayout) {
            this.#render();
            return;
        }

        for (const bound of this.#controls.filter(b => b.key === key)) {
            const value = this.#valueOf(key, bound.slot);
            bound.control.sync(value);
            const row = this.#content.querySelector<HTMLElement>(`.sx-row[data-key="${bound.slot ? `${key}.${bound.slot}` : key}"]`);
            row?.toggleAttribute('data-changed', !same(value, this.#defaultOf(key, bound.slot)));
        }
    }
}

export function settingsPanel(registry: FeatureRegistry): Feature {
    return {
        id: 'panel',
        name: 'Settings panel',
        async install(ctx) {
            const { bus, log } = ctx;
            const flyout = new Flyout(ctx, registry);

            bus.on('panel:toggle', () => flyout.toggle());

            // has to wait for hydration, see hydrationCommitted()
            await domReady();
            if (!(window as any).__SERAPHIM_DEV__) {
                await hydrationCommitted();
            }
            addStyle(css, 'seraphim-panel-css');

            const panelKey = ctx.settings.get('keybinds').panel;
            const entry = h('button', {
                type: 'button', id: 'seraphim-entry', title: panelKey ? `Seraphim (${keyLabel(panelKey)})` : 'Seraphim', 'aria-label': 'Seraphim settings',
                onclick: () => bus.emit('panel:toggle', {}),
            }, seraphimMark());
            const inject = () => {
                if (!entry.isConnected) {
                    document.querySelector(TITLE_BAR_SLOT)?.prepend(entry);
                }
                injectGuideEntry(entry.title, () => bus.emit('panel:toggle', {}));
            };
            inject();
            new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
            log.info('ready');
        },
    };
}
