// =====================================================================
// PLACEHOLDER - not deployed, not called by the app yet.
//
// Supabase Edge Function that sends one SMS through a Nepali SMS gateway.
// It runs on Supabase's servers, so the gateway API token never reaches
// the browser.
//
// To enable later:
//   1. Get an account + API token from your provider (Sparrow SMS, Aakash SMS…).
//   2. supabase secrets set SMS_PROVIDER=sparrow SMS_TOKEN=xxxx SMS_SENDER=HIMFIT
//   3. supabase functions deploy send-sms
//   4. In the app, call: supabase.functions.invoke('send-sms', { body: { to, text } })
//      and enable the SMS buttons (Settings -> Reminders).
//
// IMPORTANT: check the request format below against your provider's
// current API documentation before going live - providers change them.
// =====================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const PROVIDERS: Record<string, (to: string, text: string) => Promise<Response>> = {
  // Sparrow SMS (sparrowsms.com) - form POST with token, from, to, text
  sparrow: (to, text) =>
    fetch('https://api.sparrowsms.com/v2/sms/', {
      method: 'POST',
      body: new URLSearchParams({ token: Deno.env.get('SMS_TOKEN')!, from: Deno.env.get('SMS_SENDER')!, to, text }),
    }),
  // Aakash SMS (aakashsms.com) - form POST with auth_token, to, text
  aakash: (to, text) =>
    fetch('https://sms.aakashsms.com/sms/v3/send', {
      method: 'POST',
      body: new URLSearchParams({ auth_token: Deno.env.get('SMS_TOKEN')!, to, text }),
    }),
}

Deno.serve(async (req) => {
  // Only signed-in, active staff of the gym may send.
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: role } = await supabase.rpc('app_role')
  if (!role) return new Response(JSON.stringify({ error: 'Not allowed' }), { status: 403 })

  const { to, text } = await req.json().catch(() => ({}))
  if (!/^9[78]\d{8}$/.test(String(to)) || !text || String(text).length > 480) {
    return new Response(JSON.stringify({ error: 'Need a Nepali mobile number and a message up to 480 characters' }), { status: 400 })
  }

  const send = PROVIDERS[Deno.env.get('SMS_PROVIDER') ?? '']
  if (!send) return new Response(JSON.stringify({ error: 'SMS provider not configured' }), { status: 501 })

  const res = await send(String(to), String(text))
  const body = await res.text()
  return new Response(JSON.stringify({ ok: res.ok, provider_status: res.status, provider_response: body.slice(0, 500) }), {
    status: res.ok ? 200 : 502,
    headers: { 'Content-Type': 'application/json' },
  })
})
