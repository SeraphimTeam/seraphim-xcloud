type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;
type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs ?? {})) {
        if (value === undefined || value === null || value === false) {
            continue;
        }

        if (name.startsWith('on') && typeof value === 'function') {
            el.addEventListener(name.slice(2), value);
        } else if (name in el && typeof value !== 'string') {
            (el as any)[name] = value;
        } else {
            el.setAttribute(name, value === true ? '' : String(value));
        }
    }

    for (const child of children) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        el.append(child instanceof Node ? child : String(child));
    }

    return el;
}

export function addStyle(css: string, id: string) {
    let style = document.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
        style = h('style', { id });
        (document.head ?? document.documentElement).append(style);
    }
    style.textContent = css;
}

export function domReady(): Promise<void> {
    if (document.readyState !== 'loading') {
        return Promise.resolve();
    }
    return new Promise(resolve => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
}

// React hydrates all of <html>. Adding nodes before that finishes causes a hydration mismatch.
export function hydrationCommitted(timeoutMs = 20_000): Promise<void> {
    const committed = () => {
        const key = Object.keys(document.documentElement).find(k => k.startsWith('__reactContainer$'));
        if (!key) {
            return false;
        }
        const root = (document.documentElement as any)[key];
        return root?.stateNode?.current?.memoizedState?.isDehydrated === false;
    };

    return new Promise((resolve, reject) => {
        const started = Date.now();
        const poll = setInterval(() => {
            if (committed()) {
                clearInterval(poll);
                resolve();
            } else if (Date.now() - started > timeoutMs && document.readyState === 'complete') {
                clearInterval(poll);
                reject(new Error('React hydration not detected'));
            }
        }, 100);
    });
}
