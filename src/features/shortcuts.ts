import type { EventMap } from '../core/events';
import type { Feature } from '../core/features';
import type { Action } from '../core/settings';
import { codeOf, isTyping } from '../ui/keys';

const EVENTS: Record<Action, keyof EventMap> = {
    panel: 'panel:toggle',
    stats: 'stats:toggle',
    mkb: 'mkb:toggle',
    screenshot: 'screenshot:take',
    filters: 'video:toggle',
};

export const shortcuts: Feature = {
    id: 'shortcuts',
    name: 'Keyboard shortcuts',
    install({ win, settings, bus, state }) {
        win.addEventListener('keydown', e => {
            if (state.capturingKey || e.repeat || e.ctrlKey || e.altKey || e.metaKey) {
                return;
            }

            const binds = settings.get('keybinds');
            const action = (Object.keys(binds) as Action[]).find(a => binds[a] && binds[a] === codeOf(e));
            if (!action) {
                return;
            }
            // let people type in the site's search box etc, but the panel key always works
            if (action !== 'panel' && isTyping(e.target)) {
                return;
            }

            e.preventDefault();
            e.stopImmediatePropagation();
            bus.emit(EVENTS[action], {});
        }, true);
    },
};
