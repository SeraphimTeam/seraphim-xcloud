import type { Feature } from '../../core/features';
import type { PadButton } from '../../core/settings';
import { codeOf, isTyping, mouseCode, wheelCode } from '../../ui/keys';
import { toast } from '../../ui/toast';
import { mouseToStick, VirtualPad, type Stick } from './pad';

const MOUSE_IDLE_MS = 50;
const WHEEL_HOLD_MS = 60;
// a game running at 30fps needs a press to last at least one frame
const MIN_HOLD_MS = 40;

// a real controller that is actually being used, not just plugged in
function inUse(gamepad: Gamepad): boolean {
    return gamepad.buttons.some(b => b.pressed) || gamepad.axes.some(a => Math.abs(a) > 0.5);
}

function padEvent(type: 'gamepadconnected' | 'gamepaddisconnected', gamepad: Gamepad) {
    // GamepadEvent won't take a fake Gamepad, so attach it by hand
    const event = new Event(type);
    Object.defineProperty(event, 'gamepad', { value: gamepad });
    window.dispatchEvent(event);
}

export const mkb: Feature = {
    id: 'mkb',
    name: 'Mouse & keyboard',
    install({ win, settings, bus, state, log }) {
        const pad = new VirtualPad();
        const pressedAt = new Map<PadButton, number>();
        const press = (button: PadButton, down: boolean) => {
            if (down) {
                pressedAt.set(button, performance.now());
                pad.press(button, true);
                return;
            }
            const left = MIN_HOLD_MS - (performance.now() - (pressedAt.get(button) ?? 0));
            left > 0 ? setTimeout(() => pad.press(button, false), left) : pad.press(button, false);
        };
        const nav = win.navigator;
        const nativeGetGamepads = nav.getGamepads.bind(nav);

        const realPads = () => Array.from(nativeGetGamepads()).filter((p): p is Gamepad => !!p?.connected);
        // set when a real controller took over, so the release toast says why
        let handedOver = false;

        // Patched for good at document-start, because the site may keep a reference to it.
        // While mouse & keyboard is active the virtual pad takes slot 0 (player 1), until a real
        // controller gets used, which hands control straight back to it.
        nav.getGamepads = function () {
            const list = Array.from(nativeGetGamepads());
            if (state.mkbActive) {
                if (list.some(p => p?.connected && inUse(p))) {
                    handedOver = true;
                    queueMicrotask(() => document.pointerLockElement && document.exitPointerLock());
                } else {
                    list[0] = pad.gamepad(0);
                }
            }
            return list;
        } as typeof nav.getGamepads;

        const usable = () => settings.get('mkbEnabled') && !!state.video && !state.nativeMkb;
        const buttonFor = (code: string) => {
            const mapping = settings.get('mkbMapping');
            return (Object.keys(mapping) as PadButton[]).find(button => mapping[button] === code);
        };
        const isShortcut = (code: string) => Object.values(settings.get('keybinds')).includes(code);
        const target = () => state.video?.closest<HTMLElement>('#game-stream') ?? document.body;

        const lock = async () => {
            const el = target();
            try {
                await el.requestPointerLock({ unadjustedMovement: true } as any);
            } catch {
                // unadjustedMovement isn't supported everywhere
                await (el.requestPointerLock() as unknown as Promise<void> | undefined);
            }
        };

        // set while the panel has the mouse, so closing it can hand the mouse back to the game
        let resumeAfterPanel = false;

        const setActive = (active: boolean) => {
            if (active === state.mkbActive) {
                return;
            }
            state.mkbActive = active;
            pad.reset();
            padEvent(active ? 'gamepadconnected' : 'gamepaddisconnected', pad.gamepad(0, active));
            if (!active) {
                // our disconnect was for slot 0, so remind the site about the real controllers
                for (const real of realPads()) {
                    window.dispatchEvent(new GamepadEvent('gamepadconnected', { gamepad: real }));
                }
            }
            log.info(active ? 'on' : 'off', handedOver ? '(controller took over)' : '');

            if (handedOver && !active) {
                handedOver = false;
                toast('Controller detected', 'Mouse & keyboard paused. Click the game to switch back.');
            } else if (!resumeAfterPanel) {
                active
                    ? toast('Mouse & keyboard on', 'Press Esc to release the mouse.')
                    : toast('Mouse & keyboard off', 'Click the game to turn it back on.');
            }
        };

        document.addEventListener('pointerlockchange', () => setActive(!!document.pointerLockElement && usable()));
        document.addEventListener('pointerlockerror', () => toast('Could not capture the mouse', 'Click the game and try again.'));

        const onStreamClick = (e: MouseEvent) => {
            if (usable() && !state.mkbActive && e.button === 0 && !(e.target as Element).closest('#seraphim-panel, #seraphim-guide-entry')) {
                lock().catch(err => log.warn('pointer lock failed', `${err?.name}: ${err?.message}`));
            }
        };

        bus.on('stream:playing', () => {
            document.addEventListener('mousedown', onStreamClick, true);
            if (usable()) {
                toast('Mouse & keyboard ready', 'Click the game to start.', 4000);
            } else if (settings.get('mkbEnabled') && state.nativeMkb) {
                log.info('game has native mouse & keyboard, emulation stays off');
            }
        });

        bus.on('stream:stopped', () => {
            document.removeEventListener('mousedown', onStreamClick, true);
            document.pointerLockElement && document.exitPointerLock();
            setActive(false);
        });

        bus.on('panel:opened', () => {
            if (state.mkbActive && document.pointerLockElement) {
                resumeAfterPanel = true;
                document.exitPointerLock();
            }
        });

        bus.on('panel:closed', () => {
            if (!resumeAfterPanel) {
                return;
            }
            // closing came from a click or key press, which still counts as a user gesture here
            lock()
                .catch(err => {
                    log.warn('could not recapture the mouse', `${err?.name}: ${err?.message}`);
                    toast('Click the game to keep playing');
                })
                .finally(() => { resumeAfterPanel = false; });
        });

        bus.on('mkb:toggle', () => {
            if (!settings.get('mkbEnabled')) {
                toast('Mouse & keyboard is off', 'Turn it on in Seraphim > Controls.');
            } else if (!state.video) {
                toast('Start a game first');
            } else if (state.nativeMkb) {
                toast('This game supports mouse & keyboard itself');
            } else if (state.mkbActive) {
                document.exitPointerLock();
            } else {
                lock().catch(err => log.warn('pointer lock failed', `${err?.name}: ${err?.message}`));
            }
        });

        settings.subscribe(key => {
            if (key === 'mkbEnabled' && !settings.get('mkbEnabled') && state.mkbActive) {
                document.exitPointerLock();
            }
        });

        const onKey = (e: KeyboardEvent) => {
            const code = codeOf(e);
            if (!state.mkbActive || state.capturingKey || isShortcut(code) || isTyping(e.target)) {
                return;
            }
            const button = buttonFor(code);
            if (!button) {
                return;
            }
            e.preventDefault();
            e.stopImmediatePropagation();
            !e.repeat && press(button, e.type === 'keydown');
        };
        win.addEventListener('keydown', onKey, true);
        win.addEventListener('keyup', onKey, true);

        const onMouseButton = (e: MouseEvent) => {
            if (!state.mkbActive) {
                return;
            }
            const button = buttonFor(mouseCode(e.button));
            if (button) {
                e.preventDefault();
                e.stopImmediatePropagation();
                press(button, e.type === 'mousedown');
            }
        };
        win.addEventListener('mousedown', onMouseButton, true);
        win.addEventListener('mouseup', onMouseButton, true);

        let idle = 0;
        win.addEventListener('mousemove', e => {
            const mode = settings.get('mkbMouse');
            if (!state.mkbActive || mode === 'off') {
                return;
            }
            const stick: Stick = mode === 'left' ? 0 : 1;
            const [x, y] = mouseToStick(e.movementX, e.movementY, settings.get('mkbSensitivity'), settings.get('mkbDeadzone'));
            pad.setMouse(stick, x, y);
            clearTimeout(idle);
            idle = window.setTimeout(() => pad.clearMouse(stick), MOUSE_IDLE_MS);
        }, true);

        win.addEventListener('wheel', e => {
            if (!state.mkbActive) {
                return;
            }
            const code = wheelCode(e);
            const button = code && buttonFor(code);
            if (!button) {
                return;
            }
            e.preventDefault();
            pad.press(button, true);
            setTimeout(() => pad.press(button, false), WHEEL_HOLD_MS);
            pressedAt.delete(button);
        }, { capture: true, passive: false });

        // alt-tab etc: don't leave keys stuck down
        win.addEventListener('blur', () => pad.reset());
    },
};
