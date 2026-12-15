// play.xbox.com decides the catalog and allowed regions from a "territory". It lives in a cookie,
// the experimentation response, localStorage and the SSR page data, so the bypass rewrites all four.


const COOKIE = 'territory';
const COOKIE_SCOPE = 'path=/; domain=.play.xbox.com; secure; samesite=lax';
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const WRITTEN_KEY = 'Seraphim.Territory.Written';
const RELOADED_KEY = 'Seraphim.Territory.ReloadedFor';

export const EXPERIMENTATION_URLS = [
    'https://gears.xboxservices.com/Assignments/experimentation',
    'https://emerald.xboxservices.com/xboxcomfd/experimentation',
];

export type TerritorySync = 'ok' | 'reload' | 'stuck';

function readCookie(jar: { cookie: string }): string | null {
    for (const pair of jar.cookie.split(';')) {
        const [name, value] = pair.trim().split('=');
        if (name === COOKIE) {
            return value ?? '';
        }
    }
    return null;
}

export function syncTerritoryCookie(jar: { cookie: string }, local: Storage, session: Storage, bypass: string): TerritorySync {
    const current = readCookie(jar);

    if (bypass === 'off') {
        const written = local.getItem(WRITTEN_KEY);
        local.removeItem(WRITTEN_KEY);
        if (written === null || current !== written) {
            return 'ok';
        }

        // we wrote it earlier, drop it to get the real territory back
        jar.cookie = `${COOKIE}=; max-age=0; ${COOKIE_SCOPE}`;
        return 'reload';
    }

    const wanted = bypass.toUpperCase();
    if (current === wanted) {
        session.removeItem(RELOADED_KEY);
        return 'ok';
    }

    if (session.getItem(RELOADED_KEY) === wanted) {
        return 'stuck';
    }

    jar.cookie = `${COOKIE}=${wanted}; max-age=${MAX_AGE_SECONDS}; ${COOKIE_SCOPE}`;
    local.setItem(WRITTEN_KEY, wanted);
    session.setItem(RELOADED_KEY, wanted);
    return 'reload';
}

const IP_TERRITORY_QUERY_HASH = JSON.stringify(['system', 'experimentation', 'ipDerivedTerritory']);

export function withIpTerritory(json: string, territory: string): string {
    return JSON.stringify(JSON.parse(json, (key, value) => {
        if (key === 'trafficFilters' && value && typeof value === 'object') {
            return { ...value, territory };
        }

        if (value?.queryHash === IP_TERRITORY_QUERY_HASH) {
            return { ...value, state: { ...value.state, data: territory } };
        }

        return value;
    }));
}

export function rewriteStoredTerritory(local: Storage, territory: string) {
    const keys = Array.from({ length: local.length }, (_, i) => local.key(i)!)
        .filter(key => key.endsWith('experimentationInfo_user') || key.endsWith('experimentationInfo_anonymous'));

    for (const key of keys) {
        try {
            const stored = JSON.parse(local.getItem(key)!);
            local.setItem(key, JSON.stringify({ ...stored, data: withIpTerritory(stored.data, territory) }));
        } catch {
        }
    }
}

export function rewriteSsrTerritory(doc: Document, territory: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const tryRewrite = () => {
            const script = doc.getElementById('__SSR_LOADER_DATA__');
            if (!script) {
                return false;
            }
            try {
                // may still be streaming in
                script.textContent = withIpTerritory(script.textContent ?? '', territory);
                return true;
            } catch {
                return false;
            }
        };

        let done = false;
        const observer = new MutationObserver(() => {
            if (tryRewrite()) {
                done = true;
                observer.disconnect();
                resolve();
            }
        });
        observer.observe(doc, { childList: true, subtree: true });

        doc.addEventListener('DOMContentLoaded', () => {
            observer.disconnect();
            if (done || tryRewrite()) {
                resolve();
            } else {
                reject(new Error('__SSR_LOADER_DATA__ not found before DOMContentLoaded'));
            }
        }, { once: true });
    });
}
