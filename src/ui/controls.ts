import { h } from '../core/dom';
import { icon } from './icons';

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
