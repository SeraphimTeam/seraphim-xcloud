const STYLE = 'color:#60cdff;font-weight:bold';

export type Logger = {
    info(...args: unknown[]): void,
    warn(...args: unknown[]): void,
    error(...args: unknown[]): void,
};

export function logger(tag: string): Logger {
    return {
        info: (...args) => console.info(`%c[Seraphim:${tag}]`, STYLE, ...args),
        warn: (...args) => console.warn(`%c[Seraphim:${tag}]`, STYLE, ...args),
        error: (...args) => console.error(`%c[Seraphim:${tag}]`, STYLE, ...args),
    };
}
