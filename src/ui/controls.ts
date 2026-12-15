import { h } from '../core/dom';
import { icon } from './icons';
import { codeOf, keyLabel, mouseCode, wheelCode } from './keys';

export type Control<T> = { el: HTMLElement, sync(value: T): void };

type Options = Array<[value: string, label: string]>;

export function comboBox(id: string, options: Options, value: string, onChange: (value: string) => void): Control<string> {
    const select = h('select', { id, class: 'sx-combo-input', onchange: () => onChange(select.value) },
        ...options.map(([v, label]) => h('option', { value: v }, label)));
    select.value = value;

    return {
        el: h('div', { class: 'sx-combo' }, select, icon('chevron', 'sx-combo-chevron')),
        sync: v => { select.value = v; },
    };
}

export function toggleSwitch(id: string, value: boolean, onChange: (value: boolean) => void): Control<boolean> {
    const state = h('span', { class: 'sx-toggle-state' }, value ? 'On' : 'Off');
    const input = h('input', {
        id, type: 'checkbox', role: 'switch', class: 'sx-toggle-input',
        onchange: () => {
            state.textContent = input.checked ? 'On' : 'Off';
            onChange(input.checked);
        },
    });
    input.checked = value;

    return {
        el: h('label', { class: 'sx-toggle' }, state, input),
        sync: v => {
            input.checked = v;
            state.textContent = v ? 'On' : 'Off';
        },
    };
}

type SliderOptions = {
    min: number, max: number, step: number,
    format: (value: number) => string,
    toSlider?: (value: number) => number,
    fromSlider?: (slider: number) => number,
};

export function slider(id: string, value: number, opts: SliderOptions, onChange: (value: number) => void): Control<number> {
    const toSlider = opts.toSlider ?? (v => v);
    const fromSlider = opts.fromSlider ?? (v => v);
    const output = h('output', { class: 'sx-slider-value', for: id });
    const input = h('input', { id, type: 'range', class: 'sx-slider-input', min: opts.min, max: opts.max, step: opts.step });

    const paint = () => {
        const fill = (Number(input.value) - opts.min) / (opts.max - opts.min) * 100;
        input.style.setProperty('--sx-fill', `${fill}%`);
        output.textContent = opts.format(fromSlider(Number(input.value)));
    };

    input.addEventListener('input', paint);
    input.addEventListener('change', () => onChange(fromSlider(Number(input.value))));

    const sync = (v: number) => {
        input.value = String(toSlider(v));
        paint();
    };
    sync(value);

    return { el: h('div', { class: 'sx-slider' }, input, output), sync };
}

export function checkGroup(name: string, options: Options, values: string[], onChange: (values: string[]) => void): Control<string[]> {
    const inputs = options.map(([v, label]) => {
        const input = h('input', { type: 'checkbox', class: 'sx-check-input', name, value: v });
        return { input, el: h('label', { class: 'sx-check' }, input, h('span', null, label)) };
    });

    const emit = () => onChange(inputs.filter(i => i.input.checked).map(i => i.input.value));
    inputs.forEach(i => i.input.addEventListener('change', emit));

    const sync = (vs: string[]) => inputs.forEach(i => { i.input.checked = vs.includes(i.input.value); });
    sync(values);

    return { el: h('div', { class: 'sx-checks', role: 'group' }, ...inputs.map(i => i.el)), sync };
}

export function button(label: string, onClick: () => void, variant: 'standard' | 'accent' = 'standard'): HTMLButtonElement {
    return h('button', { type: 'button', class: `sx-button sx-button-${variant}`, onclick: onClick }, label);
}

export function textInput(id: string, value: string, placeholder: string, onChange: (value: string) => void): Control<string> {
    const input = h('input', { id, type: 'text', class: 'sx-text', placeholder, spellcheck: false, onchange: () => onChange(input.value) });
    input.value = value;
    return { el: input, sync: v => { input.value = v; } };
}

type CaptureOptions = {
    mouse: boolean,
    // tells the rest of the script to ignore input while we listen
    onListening(listening: boolean): void,
};

export function keyCapture(id: string, value: string, opts: CaptureOptions, onChange: (code: string) => void): Control<string> {
    let current = value;
    let stop: (() => void) | null = null;

    const btn = h('button', { id, type: 'button', class: 'sx-keybind' });
    const show = () => {
        btn.textContent = stop ? 'Press a key...' : keyLabel(current);
        btn.toggleAttribute('data-unset', !current && !stop);
        btn.toggleAttribute('data-listening', !!stop);
    };

    const listen = () => {
        if (stop) {
            return;
        }

        const done = (code?: string) => {
            stop?.();
            code !== undefined && onChange(code);
        };

        const onKey = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.type !== 'keydown') {
                return;
            }
            const code = codeOf(e);
            if (code === 'Escape') {
                done();
            } else if (code === 'Backspace' || code === 'Delete') {
                done('');
            } else {
                done(code);
            }
        };

        const swallowClick = (e: Event) => {
            e.preventDefault();
            e.stopImmediatePropagation();
        };

        const onMouse = (e: MouseEvent) => {
            if (!opts.mouse) {
                done();
                return;
            }
            swallowClick(e);
            // the click that follows this mousedown shouldn't press whatever is under the cursor
            window.addEventListener('click', swallowClick, { capture: true, once: true });
            done(mouseCode(e.button));
        };

        const onWheel = (e: WheelEvent) => {
            const code = wheelCode(e);
            if (opts.mouse && code) {
                swallowClick(e);
                done(code);
            }
        };

        window.addEventListener('keydown', onKey, true);
        window.addEventListener('keyup', onKey, true);
        window.addEventListener('mousedown', onMouse, true);
        window.addEventListener('wheel', onWheel, { capture: true, passive: false });
        const timeout = setTimeout(() => done(), 10_000);

        stop = () => {
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('keyup', onKey, true);
            window.removeEventListener('mousedown', onMouse, true);
            window.removeEventListener('wheel', onWheel, true);
            clearTimeout(timeout);
            stop = null;
            opts.onListening(false);
            show();
        };

        opts.onListening(true);
        show();
    };

    btn.addEventListener('click', listen);
    show();

    return {
        el: btn,
        sync: v => {
            current = v;
            show();
        },
    };
}
