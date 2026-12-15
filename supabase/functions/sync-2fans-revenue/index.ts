// Copies the last 7 days of 2Fans net revenue into daily_stats.
// Secrets (set in Supabase, never in this file): TWOFANS_API_KEY, CRON_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with "Verify JWT" off; the x-cron-secret header protects it instead.

const MODEL = 'caty';
const TIMEZONE = 'Australia/Sydney';

Deno.serve(async (req) => {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) {
        return new Response('Unauthorized', { status: 401 });
    }

    const day = (daysAgo) => new Date(Date.now() - daysAgo * 86400000)
        .toLocaleDateString('en-CA', { timeZone: TIMEZONE });
    const query = new URLSearchParams({ startDate: day(6), endDate: day(0), tz: TIMEZONE });

    const source = await fetch(`https://2fans.io/api/external/v1/earnings/summary?${query}`, {
        headers: { Authorization: `Bearer ${Deno.env.get('TWOFANS_API_KEY')}` }
    });
    if (!source.ok) return new Response(`2Fans returned ${source.status}`, { status: 502 });
    const { series } = await source.json();
    if (!Array.isArray(series)) return new Response('Unexpected reply from 2Fans', { status: 502 });

    // Days with no sales are skipped, so they never overwrite a figure typed by hand
    const rows = series
        .filter(d => d.count > 0)
        .map(d => ({ model: MODEL, date: d.date, revenue: d.netCents / 100 }));

    if (rows.length) {
        const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        const saved = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/daily_stats?on_conflict=model,date`, {
            method: 'POST',
            headers: {
                apikey: key,
                Authorization: `Bearer ${key}`,
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates,return=minimal'
            },
            // Only revenue is sent, so spend, views and subscribers are left alone
            body: JSON.stringify(rows)
        });
        if (!saved.ok) return new Response(`Save failed: ${saved.status}`, { status: 500 });
    }

    return Response.json({ checked: series.length, saved: rows.length });
});
