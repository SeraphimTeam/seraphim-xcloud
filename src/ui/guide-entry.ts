import { seraphimMark } from './icons';

export const GUIDE_ENTRY_CLASS = 'seraphim-guide-entry';

// The bottom bar of the in-game guide: bell, mic | fullscreen, controller | settings.
// It has no stable id, and the guide keeps a hidden copy of it too, so return every match.
function findBars(): HTMLElement[] {
    if (!document.getElementById('guide-jump-landing-page')) {
        return [];
    }
    return [...document.querySelectorAll<HTMLElement>('div.flex.min-w-full.items-center')]
        .filter(bar => bar.querySelectorAll(':scope > .shrink-0 button').length >= 3);
}

// Copy the settings button so ours looks and behaves exactly like the others. A cloned node
// carries none of React's handlers, so only our click listener runs.
function build(template: HTMLElement, title: string, onClick: () => void): HTMLElement {
    const wrapper = template.cloneNode(true) as HTMLElement;
    wrapper.classList.add(GUIDE_ENTRY_CLASS);

    const button = wrapper.querySelector('button')!;
    button.setAttribute('aria-label', 'Seraphim');
    button.title = title;
    button.removeAttribute('aria-pressed');
    button.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
    });

    const oldIcon = button.querySelector('svg');
    const mark = seraphimMark();
    oldIcon?.getAttribute('class') && mark.setAttribute('class', oldIcon.getAttribute('class')!);
    oldIcon ? oldIcon.replaceWith(mark) : button.append(mark);
    return wrapper;
}

export function injectGuideEntry(title: string, onClick: () => void) {
    for (const bar of findBars()) {
        if (bar.querySelector(`.${GUIDE_ENTRY_CLASS}`)) {
            continue;
        }
        const template = [...bar.children].reverse().find(c => c.querySelector('button')) as HTMLElement | undefined;
        template?.after(build(template, title, onClick));
    }
}
