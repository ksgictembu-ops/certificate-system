// ============================================================================
// SUPABASE EDGE FUNCTION: send-notification
// Dispatches Email (Resend) & SMS (Africa's Talking) and logs to notifications
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceKey);

    const payload = await req.json();
    const {
      user_id,
      campus_id,
      participant_id,
      title,
      message,
      event_type,
      channel = 'email',
      portal_link = '/',
      recipient_email,
      recipient_phone,
    } = payload;

    let deliveryStatus = 'logged';
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const fromEmail = Deno.env.get('NOTIFICATION_FROM_EMAIL') || 'KSG Embu Campus <certificates@embu.ksg.ac.ke>';

    if ((channel === 'email' || channel === 'email_sms') && recipient_email && resendKey) {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient_email],
          subject: `[KSG Certificates] ${title}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
            <div style="background:#0B2545;color:#fff;padding:20px 24px;">
              <h2 style="margin:0;font-size:18px;">Kenya School of Government</h2>
              <p style="margin:4px 0 0;font-size:12px;color:#D4A534;">Online Certificate Management System</p>
            </div>
            <div style="padding:24px;color:#1e293b;">
              <h3 style="margin-top:0;color:#0B2545;">${title}</h3>
              <p style="line-height:1.6;">${message}</p>
              <a href="${portal_link}" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#0B2545;color:#fff;text-decoration:none;border-radius:6px;font-weight:600;">Open KSG Certificate Portal</a>
            </div>
          </div>`,
        }),
      });
      deliveryStatus = resp.ok ? 'sent' : 'failed';
    }

    const atKey = Deno.env.get('AFRICASTALKING_API_KEY');
    const atUser = Deno.env.get('AFRICASTALKING_USERNAME');
    if ((channel === 'sms' || channel === 'email_sms') && recipient_phone && atKey && atUser) {
      const form = new URLSearchParams({
        username: atUser,
        to: recipient_phone,
        message: `KSG: ${title} - ${message}`.slice(0, 160),
      });
      const smsResp = await fetch('https://api.africastalking.com/version1/messaging', {
        method: 'POST',
        headers: { apiKey: atKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (smsResp.ok) deliveryStatus = 'sent';
    }

    const { data, error } = await admin
      .from('notifications')
      .insert({
        user_id: user_id || null,
        campus_id: campus_id || null,
        participant_id: participant_id || null,
        title,
        message,
        event_type: event_type || 'system_notice',
        channel,
        delivery_status: deliveryStatus,
        portal_link,
        recipient_email: recipient_email || null,
        recipient_phone: recipient_phone || null,
      })
      .select()
      .single();

    if (error) throw error;

    return new Response(JSON.stringify({ ok: true, notification: data }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Notification error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
