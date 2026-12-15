const NAMES: Record<string, string> = {
    Mouse0: 'Left click',
    Mouse1: 'Middle click',
    Mouse2: 'Right click',
    Mouse3: 'Mouse 4',
    Mouse4: 'Mouse 5',
    WheelUp: 'Wheel up',
    WheelDown: 'Wheel down',
    Space: 'Space',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ShiftLeft: 'Left Shift',
    ShiftRight: 'Right Shift',
    ControlLeft: 'Left Ctrl',
    ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt',
    AltRight: 'Right Alt',
    CapsLock: 'Caps Lock',
    PageUp: 'Page Up',
    PageDown: 'Page Down',
};

export function keyLabel(code: string): string {
    if (!code) {
        return 'Not set';
    }
    if (NAMES[code]) {
        return NAMES[code];
    }
    return code
        .replace(/^Key/, '')
        .replace(/^Digit/, '')
        .replace(/^Numpad(\w)/, 'Num $1');
}

export function mouseCode(button: number): string {
    return `Mouse${button}`;
}

export function wheelCode(e: WheelEvent): string | null {
    if (e.deltaY < 0) {
        return 'WheelUp';
    }
    return e.deltaY > 0 ? 'WheelDown' : null;
}

export function isTyping(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

// e.code is empty for some virtual keyboards and remote-desktop tools, so rebuild it from e.key
export function codeOf(e: KeyboardEvent): string {
    if (e.code) {
        return e.code;
    }
    const key = e.key;
    if (/^[a-z]$/i.test(key)) {
        return `Key${key.toUpperCase()}`;
    }
    if (/^\d$/.test(key)) {
        return `Digit${key}`;
    }
    return key === ' ' ? 'Space' : key;
}
