import type { PadButton } from '../../core/settings';

type StickDir = 'LSUp' | 'LSDown' | 'LSLeft' | 'LSRight' | 'RSUp' | 'RSDown' | 'RSLeft' | 'RSRight';
type Button = Exclude<PadButton, StickDir>;
export type Stick = 0 | 1;

// standard gamepad layout
export const BUTTON_INDEX: Record<Button, number> = {
    A: 0, B: 1, X: 2, Y: 3,
    LB: 4, RB: 5, LT: 6, RT: 7,
    View: 8, Menu: 9, LS: 10, RS: 11,
    Up: 12, Down: 13, Left: 14, Right: 15,
    Nexus: 16,
};

const STICK_DIRS: Record<StickDir, [Stick, 'x' | 'y', 1 | -1]> = {
    LSUp: [0, 'y', -1], LSDown: [0, 'y', 1], LSLeft: [0, 'x', -1], LSRight: [0, 'x', 1],
    RSUp: [1, 'y', -1], RSDown: [1, 'y', 1], RSLeft: [1, 'x', -1], RSRight: [1, 'x', 1],
};

// Same scale as Better xCloud: sensitivity 100 is 0.1 stick per pixel, deadzone 20 lifts tiny
// movements to 0.2 so they get past the game's own stick deadzone.
export function mouseToStick(dx: number, dy: number, sensitivity: number, deadzone: number): [number, number] {
    let x = dx * sensitivity * 0.001;
    let y = dy * sensitivity * 0.001;
    const length = Math.hypot(x, y);
    const floor = deadzone * 0.01;

    if (length > 0 && length < floor) {
        x *= floor / length;
        y *= floor / length;
    } else if (length > 1) {
        x /= length;
        y /= length;
    }
    return [x, y];
}

export class VirtualPad {
    readonly id = 'Seraphim virtual controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)';
    #buttons: number[] = new Array(17).fill(0);
    #held = new Set<StickDir>();
    #mouse: [[number, number] | null, [number, number] | null] = [null, null];
    #snapshot: Gamepad | null = null;
    // presses the site hasn't read yet; releasing them waits for one read
    #unseen = new Set<PadButton>();
    #pendingRelease = new Set<PadButton>();

    press(button: PadButton, down: boolean) {
        if (down) {
            this.#unseen.add(button);
            this.#pendingRelease.delete(button);
        } else if (this.#unseen.has(button)) {
            this.#pendingRelease.add(button);
            return;
        }
        this.#apply(button, down);
    }

    #apply(button: PadButton, down: boolean) {
        if (button in STICK_DIRS) {
            const dir = button as StickDir;
            down ? this.#held.add(dir) : this.#held.delete(dir);
        } else {
            this.#buttons[BUTTON_INDEX[button as Button]] = down ? 1 : 0;
        }
        this.#snapshot = null;
    }

    setMouse(stick: Stick, x: number, y: number) {
        this.#mouse[stick] = [x, y];
        this.#snapshot = null;
    }

    clearMouse(stick: Stick) {
        if (this.#mouse[stick]) {
            this.#mouse[stick] = null;
            this.#snapshot = null;
        }
    }

    reset() {
        this.#unseen.clear();
        this.#pendingRelease.clear();
        this.#buttons.fill(0);
        this.#held.clear();
        this.#mouse = [null, null];
        this.#snapshot = null;
    }

    axes(): number[] {
        const axes = [0, 0, 0, 0];
        for (const dir of this.#held) {
            const [stick, axis, sign] = STICK_DIRS[dir];
            axes[stick * 2 + (axis === 'x' ? 0 : 1)] += sign;
        }

        for (const stick of [0, 1] as Stick[]) {
            const mouse = this.#mouse[stick];
            if (mouse) {
                [axes[stick * 2], axes[stick * 2 + 1]] = mouse;
                continue;
            }
            // keep diagonals on the unit circle
            const length = Math.hypot(axes[stick * 2], axes[stick * 2 + 1]);
            if (length > 1) {
                axes[stick * 2] /= length;
                axes[stick * 2 + 1] /= length;
            }
        }
        return axes;
    }

    // The site polls this every frame, so only build a new object (and timestamp) on change.
    gamepad(index: number, connected = true): Gamepad {
        if (!this.#snapshot || this.#snapshot.index !== index || this.#snapshot.connected !== connected) {
            this.#snapshot = {
                id: this.id,
                index,
                connected,
                mapping: 'standard',
                timestamp: performance.now(),
                axes: this.axes(),
                buttons: this.#buttons.map(value => ({ pressed: value > 0, touched: value > 0, value })),
                vibrationActuator: null,
                hapticActuators: [],
            } as unknown as Gamepad;
        }

        const snapshot = this.#snapshot;
        this.#unseen.clear();
        if (this.#pendingRelease.size) {
            // the site has now seen these presses, so the next read can show them released
            for (const button of this.#pendingRelease) {
                this.#apply(button, false);
            }
            this.#pendingRelease.clear();
        }
        return snapshot;
    }
}
