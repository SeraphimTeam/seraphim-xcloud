import { addStyle, h } from '../core/dom';

const CSS = `
#seraphim-toast {
    position: fixed;
    top: 24px;
    left: 50%;
    z-index: 2147483601;
    padding: 10px 16px;
    border: 1px solid rgba(255, 255, 255, 0.0837);
    border-radius: 8px;
    background: rgba(40, 40, 40, 0.86);
    backdrop-filter: blur(30px) saturate(140%);
    box-shadow: 0 8px 16px rgba(0, 0, 0, 0.26);
    color: #fff;
    font: 400 14px/20px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    transform: translateX(-50%);
    pointer-events: none;
    transition: opacity 0.2s, transform 0.2s cubic-bezier(0, 0, 0, 1);
}
#seraphim-toast[hidden] { display: block; opacity: 0; transform: translate(-50%, -8px); }
#seraphim-toast strong { font-weight: 600; }
`;

let box: HTMLElement | null = null;
let timer = 0;

export function toast(title: string, detail = '', ms = 2500) {
    if (!box) {
        addStyle(CSS, 'seraphim-toast-css');
        box = h('div', { id: 'seraphim-toast', role: 'status', hidden: true });
    }

    box.replaceChildren(h('strong', null, title), detail ? ` ${detail}` : '');
    document.documentElement.append(box);
    // next frame, so the fade-in runs
    requestAnimationFrame(() => box && (box.hidden = false));

    clearTimeout(timer);
    timer = window.setTimeout(() => box && (box.hidden = true), ms);
}
