import { describe, expect, test } from 'bun:test';
import { DEFAULTS, sanitize } from '../src/core/settings';
import { mouseToStick, VirtualPad } from '../src/features/mkb/pad';
import { userAgentFor } from '../src/features/user-agent';
import { rewriteConfiguration } from '../src/net/session';
import { keyLabel } from '../src/ui/keys';

describe('mouse to stick', () => {
    test('scales by sensitivity', () => {
        const [x, y] = mouseToStick(5, 0, 100, 0);
        expect(x).toBeCloseTo(0.5);
        expect(y).toBe(0);
    });

    test('lifts small movements to the deadzone floor', () => {
        const [x, y] = mouseToStick(1, 0, 100, 20);
        expect(Math.hypot(x, y)).toBeCloseTo(0.2);
    });

    test('caps at full deflection', () => {
        const [x, y] = mouseToStick(100, 100, 100, 20);
        expect(Math.hypot(x, y)).toBeCloseTo(1);
    });

    test('no movement stays still', () => {
        expect(mouseToStick(0, 0, 100, 20)).toEqual([0, 0]);
    });
});

describe('virtual pad', () => {
    test('buttons press and release', () => {
        const pad = new VirtualPad();
        pad.press('A', true);
        pad.press('RT', true);
        let gp = pad.gamepad(0);
        expect(gp.buttons[0]).toMatchObject({ pressed: true, value: 1 });
        expect(gp.buttons[7].pressed).toBe(true);
        pad.press('A', false);
        gp = pad.gamepad(0);
        expect(gp.buttons[0].pressed).toBe(false);
    });

    test('keys drive the sticks, diagonals stay on the circle', () => {
        const pad = new VirtualPad();
        pad.press('LSUp', true);
        expect(pad.axes()).toEqual([0, -1, 0, 0]);
        pad.press('LSRight', true);
        const [x, y] = pad.axes();
        expect(Math.hypot(x, y)).toBeCloseTo(1);
        expect(x).toBeGreaterThan(0);
        expect(y).toBeLessThan(0);
    });

    test('mouse overrides the keys on its stick and clears back', () => {
        const pad = new VirtualPad();
        pad.press('RSLeft', true);
        pad.setMouse(1, 0.3, 0.4);
        expect(pad.axes().slice(2)).toEqual([0.3, 0.4]);
        pad.clearMouse(1);
        expect(pad.axes().slice(2)).toEqual([-1, 0]);
    });

    test('same state returns the same object, so the timestamp only moves on change', () => {
        const pad = new VirtualPad();
        const a = pad.gamepad(0);
        expect(pad.gamepad(0)).toBe(a);
        pad.press('B', true);
        expect(pad.gamepad(0)).not.toBe(a);
    });

    test('a tap shorter than one poll still shows up once', () => {
        const pad = new VirtualPad();
        pad.press('A', true);
        pad.press('A', false);
        expect(pad.gamepad(0).buttons[0].pressed).toBe(true);
        expect(pad.gamepad(0).buttons[0].pressed).toBe(false);
    });

    test('a press the site already saw releases straight away', () => {
        const pad = new VirtualPad();
        pad.press('LSUp', true);
        expect(pad.gamepad(0).axes[1]).toBe(-1);
        pad.press('LSUp', false);
        expect(pad.gamepad(0).axes[1]).toBe(0);
    });

    test('reset lets everything go', () => {
        const pad = new VirtualPad();
        pad.press('X', true);
        pad.press('LSDown', true);
        pad.setMouse(1, 1, 0);
        pad.reset();
        expect(pad.axes()).toEqual([0, 0, 0, 0]);
        expect(pad.gamepad(0).buttons.some(b => b.pressed)).toBe(false);
    });
});

describe('configuration rewrite', () => {
    test('moves gamepad polling to the main thread for the virtual controller', () => {
        const body = { clientStreamingConfigOverrides: JSON.stringify({ inputConfiguration: { offloadGamepadInputToWorker: true } }) };
        const result = rewriteConfiguration(body, { emulatedMkb: true, nativeMkb: 'default' });
        expect(result).toEqual({ changed: true, nativeMouse: false });
        expect(JSON.parse(body.clientStreamingConfigOverrides).inputConfiguration.offloadGamepadInputToWorker).toBe(false);
    });

    test('forces native mouse & keyboard on or off', () => {
        const on = { clientStreamingConfigOverrides: '' };
        expect(rewriteConfiguration(on, { emulatedMkb: false, nativeMkb: 'on' }).nativeMouse).toBe(true);
        expect(JSON.parse(on.clientStreamingConfigOverrides).inputConfiguration).toEqual({ enableMouseInput: true, enableKeyboardInput: true });

        const off = { clientStreamingConfigOverrides: JSON.stringify({ inputConfiguration: { enableMouseInput: true } }) };
        expect(rewriteConfiguration(off, { emulatedMkb: false, nativeMkb: 'off' }).nativeMouse).toBe(false);
    });

    test('sets the polling interval', () => {
        const body = { clientStreamingConfigOverrides: '{}' };
        rewriteConfiguration(body, { emulatedMkb: false, nativeMkb: 'default', pollMs: 4 });
        expect(JSON.parse(body.clientStreamingConfigOverrides).inputConfiguration.pollGamepadsIntervalMs).toBe(4);
    });

    test('reports what the game already asks for and leaves the body alone', () => {
        const body = { clientStreamingConfigOverrides: JSON.stringify({ inputConfiguration: { enableMouseInput: true } }) };
        const before = body.clientStreamingConfigOverrides;
        expect(rewriteConfiguration(body, { emulatedMkb: false, nativeMkb: 'default' })).toEqual({ changed: false, nativeMouse: true });
        expect(body.clientStreamingConfigOverrides).toBe(before);
    });
});

describe('key maps in settings', () => {
    test('keeps every slot, takes saved strings, drops junk', () => {
        const clean = sanitize('keybinds', { panel: 'Home', stats: 5, nope: 'KeyX', filters: '' });
        expect(clean).toEqual({ ...DEFAULTS.keybinds, panel: 'Home', filters: '' });
        expect(sanitize('mkbMapping', 'nonsense')).toEqual(DEFAULTS.mkbMapping);
    });
});

describe('user agent', () => {
    const real = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.1.2 Safari/537.36';

    test('presets reuse the real Chrome version', () => {
        expect(userAgentFor('windows-edge', '', real)).toContain('Edg/143.0.1.2');
        expect(userAgentFor('smart-tv', '', real)).toContain('Tizen');
        expect(userAgentFor('android', '', real)).toContain('Android');
    });

    test('custom falls back to the real one when empty', () => {
        expect(userAgentFor('custom', '  ', real)).toBe(real);
        expect(userAgentFor('custom', 'MyBrowser/1.0', real)).toBe('MyBrowser/1.0');
        expect(userAgentFor('default', 'x', real)).toBe(real);
    });
});

describe('key labels', () => {
    test('reads like a keyboard', () => {
        expect(keyLabel('KeyW')).toBe('W');
        expect(keyLabel('Digit3')).toBe('3');
        expect(keyLabel('Mouse0')).toBe('Left click');
        expect(keyLabel('')).toBe('Not set');
        expect(keyLabel('F9')).toBe('F9');
    });
});

describe('key codes', () => {
    const { codeOf } = require('../src/ui/keys');
    test('falls back to the key when code is missing', () => {
        expect(codeOf({ code: '', key: 'Insert' })).toBe('Insert');
        expect(codeOf({ code: '', key: 'w' })).toBe('KeyW');
        expect(codeOf({ code: '', key: '7' })).toBe('Digit7');
        expect(codeOf({ code: '', key: ' ' })).toBe('Space');
        expect(codeOf({ code: 'KeyQ', key: 'a' })).toBe('KeyQ');
    });
});
