const NATIVE_FETCH_SOURCE = 'function fetch() { [native code] }';

export type FetchLike = typeof fetch;

// Sentry grabs a clean fetch from an iframe when window.fetch doesn't look native,
// which would skip every wrapper we install.
export function wrapFetch(win: { fetch: FetchLike }, wrap: (inner: FetchLike) => FetchLike) {
    const wrapped = wrap(win.fetch);
    Object.defineProperty(wrapped, 'toString', { value: () => NATIVE_FETCH_SOURCE });
    win.fetch = wrapped;
}

export function urlOf(input: RequestInfo | URL): string {
    return input instanceof Request ? input.url : String(input);
}

export function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
    return (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
}

export function withJsonBody(response: Response, body: unknown): Response {
    return new Response(JSON.stringify(body), { status: response.status, statusText: response.statusText, headers: response.headers });
}
