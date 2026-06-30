export const config = {
    runtime: 'edge'
};

import { issueGuestKey } from '../../lib/uwu-request-signing-server.js';

const GUEST_TTL_MS = 10 * 60 * 1000;

export default async function handler(req) {
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });

    const origin = req.headers.get('origin');
    const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
    // Same-origin requests legitimately arrive with no Origin header — only reject when present and not allowed
    if (origin && allowed.length && !allowed.includes(origin)) {
        return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
            status: 403, headers: { 'Content-Type': 'application/json' },
        });
    }

    const SUPABASE_URL = process.env.SUPABASE_URL;
    const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
        return new Response(JSON.stringify({ error: 'Signing not configured' }), {
            status: 503, headers: { 'Content-Type': 'application/json' },
        });
    }

    const appId = new URL(req.url).searchParams.get('app') || 'unknown';

    try {
        const { key_id, signing_key, expires_at } = await issueGuestKey({
            supabaseUrl: SUPABASE_URL,
            supabaseKey: SUPABASE_SERVICE_KEY,
            appId,
            ttlMs: GUEST_TTL_MS,
        });
        return new Response(JSON.stringify({ key_id, signing_key, expires_at }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': origin || '*',
                'Cache-Control': 'no-store',
            },
        });
    } catch {
        return new Response(JSON.stringify({ error: 'Failed to issue key' }), {
            status: 500, headers: { 'Content-Type': 'application/json' },
        });
    }
}
