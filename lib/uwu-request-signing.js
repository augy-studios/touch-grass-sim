// Client-side request signing for UwU Apps PWAs (HMAC-SHA256 via Web Crypto)

const LS_KEY = 'uwu_signing_key';
const SS_KEY = 'uwu_signing_key';

function readStore(storage) {
    try {
        const raw = storage.getItem(LS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
            storage.removeItem(LS_KEY);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function storeSigningKey(signingKey, keyId, persistent = false, expiresAt = null) {
    const payload = JSON.stringify({ signingKey, keyId, expiresAt });
    if (persistent) {
        localStorage.setItem(LS_KEY, payload);
        sessionStorage.removeItem(SS_KEY);
    } else {
        sessionStorage.setItem(SS_KEY, payload);
        localStorage.removeItem(LS_KEY);
    }
}

export function getSigningKey() {
    // localStorage first — a remembered user reloading after closing the browser is not a guest
    const persisted = readStore(localStorage);
    if (persisted) return { signingKey: persisted.signingKey, keyId: persisted.keyId };
    const sessioned = readStore(sessionStorage);
    if (sessioned) return { signingKey: sessioned.signingKey, keyId: sessioned.keyId };
    return null;
}

export function clearSigningKey() {
    localStorage.removeItem(LS_KEY);
    sessionStorage.removeItem(SS_KEY);
}

export async function initGuestKey(appId) {
    if (getSigningKey()) return;
    const res = await fetch(`/api/auth/guest-key?app=${encodeURIComponent(appId)}`);
    if (!res.ok) throw new Error('uwu-request-signing: failed to obtain guest signing key');
    const { key_id, signing_key, expires_at } = await res.json();
    storeSigningKey(signing_key, key_id, false, expires_at ? new Date(expires_at).getTime() : null);
}

function toHex(buffer) {
    return [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
    return new Uint8Array(hex.match(/.{1,2}/g).map(b => parseInt(b, 16)));
}

async function hmacHex(keyHex, message) {
    const key = await crypto.subtle.importKey(
        'raw', hexToBytes(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    return toHex(sig);
}

export async function signedFetch(url, options = {}) {
    const key = getSigningKey();
    if (!key) {
        throw new Error('uwu-request-signing: no signing key available — call initGuestKey() or log in first');
    }

    const method = (options.method || 'GET').toUpperCase();
    const path = new URL(url, location.origin).pathname;
    const bodyText = options.body
        ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body))
        : '';
    const bodyHash = (!bodyText || bodyText === '{}') ? 'empty' : await hmacHex(key.signingKey, bodyText);
    const ts = Date.now().toString();
    const message = `${ts}:${method}:${path}:${bodyHash}`;
    const token = await hmacHex(key.signingKey, message);

    const headers = new Headers(options.headers || {});
    headers.set('X-Request-Token', token);
    headers.set('X-Request-TS', ts);
    headers.set('X-Key-ID', key.keyId);

    return fetch(url, { ...options, headers, body: bodyText || options.body });
}
