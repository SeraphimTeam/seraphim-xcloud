const PATHS = {
    logo: '<path d="M7 5.2c1.4-1 3.1-1.5 5-1.5s3.6.5 5 1.5"/><path d="M12 8.5c-.9 3.6-3.4 6.4-8 7.6 2.6 2 5.6 2.4 8 .9 2.4 1.5 5.4 1.1 8-.9-4.6-1.2-7.1-4-8-7.6z"/><path d="M12 17v3.5"/>',
    stream: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/><path d="M10.5 8.3v4.4l3.8-2.2z"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5S9.7 5.9 12 3.5z"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4 17l4.5-4.2 3.2 3 3.3-3.3L20 17.5"/>',
    chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="6" width="3" height="11.5" rx="1"/><rect x="15.5" y="13" width="3" height="4.5" rx="1"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7" fill="currentColor"/>',
    resolution: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10V8h2.5M17 10V8h-2.5M7 14v2h2.5M17 14v2h-2.5"/>',
    layers: '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.2L12 20.5l8.5-4.3"/>',
    gauge: '<path d="M4.6 17.5a8.5 8.5 0 1 1 14.8 0"/><path d="M12 13.5l3.6-4.1"/><circle cx="12" cy="13.8" r="1.3"/>',
    language: '<path d="M5 5.5h14A1.5 1.5 0 0 1 20.5 7v8a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z"/><path d="M8 9.5h8M8 12.5h5"/>',
    network: '<circle cx="12" cy="5.5" r="2"/><circle cx="5.5" cy="18" r="2"/><circle cx="18.5" cy="18" r="2"/><path d="M11 7.3l-4.5 8.9M13 7.3l4.5 8.9M7.5 18h9"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    shield: '<path d="M12 3.5l7 2.6v5.3c0 4.4-3 7.9-7 9.1-4-1.2-7-4.7-7-9.1V6.1z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
    sparkle: '<path d="M11 3.5c.6 4.3 2.2 5.9 6.5 6.5-4.3.6-5.9 2.2-6.5 6.5-.6-4.3-2.2-5.9-6.5-6.5 4.3-.6 5.9-2.2 6.5-6.5z"/><path d="M18.5 15.5v4.5M16.25 17.75h4.5"/>',
    focus: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
    diamond: '<path d="M7 4.5h10l3.5 4.5L12 20 3.5 9z"/><path d="M3.5 9h17M9.5 4.5L8 9l4 11 4-11-1.5-4.5"/>',
    drop: '<path d="M12 3.5s6 6.3 6 10.7a6 6 0 0 1-12 0C6 9.8 12 3.5 12 3.5z"/><path d="M9.2 14.5a2.8 2.8 0 0 0 2.3 2.6"/>',
    contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/>',
    timer: '<circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V10M10 3.5h4M18.3 7.2l1.2-1.2"/>',
    bolt: '<path d="M13 3.5L5.5 13.5H12l-1 7 7.5-10H12z"/>',
    play: '<circle cx="12" cy="12" r="8.5"/><path d="M10.3 8.8v6.4l5.2-3.2z"/>',
    list: '<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="5" cy="7" r=".9" fill="currentColor"/><circle cx="5" cy="12" r=".9" fill="currentColor"/><circle cx="5" cy="17" r=".9" fill="currentColor"/>',
    layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><rect x="13" y="7" width="5" height="3" rx=".8"/>',
    text: '<path d="M4 7V5.5h10V7M9 5.5v13M7 18.5h4"/><path d="M14 12v-1h6v1M17 11v7.5M15.8 18.5h2.4"/>',
    opacity: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M6 4h6v8H4V6a2 2 0 0 1 2-2zM12 12h8v6a2 2 0 0 1-2 2h-6z" fill="currentColor" stroke="none" opacity=".45"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.1 0 1.6-.8 1.3-1.7-.4-1.1.3-2.3 1.5-2.3h1.7a4 4 0 0 0 4-4c0-5-3.8-9-8.5-9z"/><circle cx="8" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="14.5" cy="7.8" r="1"/>',
    gamepad: '<path d="M7.5 7h9a4.5 4.5 0 0 1 4.4 3.6l1 5a2.6 2.6 0 0 1-4.6 2.1L15.5 15h-7l-1.8 2.7a2.6 2.6 0 0 1-4.6-2.1l1-5A4.5 4.5 0 0 1 7.5 7z"/><path d="M8 9.8v3M6.5 11.3h3"/><circle cx="15.5" cy="10.3" r=".8" fill="currentColor"/><circle cx="17" cy="12.3" r=".8" fill="currentColor"/>',
    mouse: '<rect x="6.5" y="3.5" width="11" height="17" rx="5.5"/><path d="M12 3.5v6M6.5 9.5h11"/>',
    browser: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 8.5h17"/><circle cx="6.3" cy="6.5" r=".6" fill="currentColor"/><circle cx="8.3" cy="6.5" r=".6" fill="currentColor"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8"/>',
    reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
    puzzle: '<path d="M9 4.5h3.5v2a1.75 1.75 0 1 0 3.5 0v-2h2.5a1.5 1.5 0 0 1 1.5 1.5v3.5h-2a1.75 1.75 0 1 0 0 3.5h2V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5z"/>',
    warning: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4"/><circle cx="12" cy="16.8" r=".7" fill="currentColor"/>',
    chevron: '<path d="M6.5 9.5l5.5 5.5 5.5-5.5"/>',
    chevronUp: '<path d="M6.5 14.5L12 9l5.5 5.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    minimize: '<path d="M6 12h12"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function seraphimMark(): SVGSVGElement {
    const template = document.createElement('template');
    template.innerHTML = '<svg viewBox="0 0 32 32" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
        + '<path fill="none" d="M22.2 9.3C21 7.3 18.8 6 16 6c-3.6 0-6.2 2-6.2 4.9 0 3 2.6 4.1 6.2 4.9 3.8.8 6.4 2.1 6.4 5.3 0 3-2.7 4.9-6.4 4.9-3 0-5.4-1.4-6.4-3.5"/>'
        + '</svg>';
    return template.content.firstElementChild as SVGSVGElement;
}

export function icon(name: IconName, className = 'sx-icon'): HTMLElement {
    const span = document.createElement('span');
    span.className = className;
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
    return span;
}
