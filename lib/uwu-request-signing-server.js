// Server-side request signing verification for UwU Apps PWAs.
// Uses Web Crypto (not node:crypto) because these API routes run on the Vercel Edge runtime.

const TOKEN_FRESHNESS_MS = 30 * 1000;

function toHex(bytes) {
    return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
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

function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

async function getBodyText(req) {
    if (req.method === 'GET' || req.method === 'DELETE') return '';
    try {
        return await req.clone().text();
    } catch {
        return '';
    }
}

function bodyHashFor(keyHex, bodyText) {
    // Treat missing body and the empty-object placeholder the same — client never signs '{}'
    if (!bodyText || bodyText === '{}') return Promise.resolve('empty');
    return hmacHex(keyHex, bodyText);
}

async function supaSelect(supabaseUrl, supabaseKey, query) {
    const res = await fetch(`${supabaseUrl}/rest/v1/${query}`, {
        headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    });
    if (!res.ok) return null;
    return res.json();
}

export async function verifySignedRequest(req, { supabaseUrl, supabaseKey }) {
    const token = req.headers.get('x-request-token');
    const ts = req.headers.get('x-request-ts');
    const keyId = req.headers.get('x-key-id');

    if (!token || !ts || !keyId) return { valid: false, reason: 'missing_headers' };

    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > TOKEN_FRESHNESS_MS) {
        return { valid: false, reason: 'stale_timestamp' };
    }

    const rows = await supaSelect(
        supabaseUrl, supabaseKey,
        `uwu_signing_keys?session_token=eq.${encodeURIComponent(keyId)}&select=signing_key,expires_at`
    );
    const row = rows && rows[0];
    if (!row) return { valid: false, reason: 'unknown_key' };
    if (new Date(row.expires_at).getTime() < Date.now()) return { valid: false, reason: 'expired_key' };

    const bodyText = await getBodyText(req);
    const bodyHash = await bodyHashFor(row.signing_key, bodyText);
    const path = new URL(req.url).pathname;
    const message = `${ts}:${req.method}:${path}:${bodyHash}`;
    const expectedToken = await hmacHex(row.signing_key, message);

    if (!constantTimeEqual(token, expectedToken)) return { valid: false, reason: 'bad_signature' };

    const usedRows = await supaSelect(
        supabaseUrl, supabaseKey,
        `uwu_used_request_tokens?token=eq.${encodeURIComponent(token)}&select=token`
    );
    if (usedRows && usedRows.length) return { valid: false, reason: 'replayed' };

    await fetch(`${supabaseUrl}/rest/v1/uwu_used_request_tokens`, {
        method: 'POST',
        headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
        },
        body: JSON.stringify({ token, session_token: keyId, used_at: new Date().toISOString() }),
    });

    return { valid: true, reason: 'ok' };
}

export async function issueGuestKey({ supabaseUrl, supabaseKey, appId, ttlMs }) {
    const keyId = crypto.randomUUID();
    const signingKey = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();

    const res = await fetch(`${supabaseUrl}/rest/v1/uwu_signing_keys`, {
        method: 'POST',
        headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
        },
        body: JSON.stringify({
            session_token: keyId,
            signing_key: signingKey,
            is_guest: true,
            app_id: appId,
            expires_at: expiresAt,
        }),
    });
    if (!res.ok) throw new Error('Failed to issue guest key');

    return { key_id: keyId, signing_key: signingKey, expires_at: expiresAt };
}
