// ============================================================================
// SUPABASE EDGE FUNCTION: provision-participant-portal
// Allows Program Assistants, ICT, and Admins to register participants directly
// into the Student / Participant Portal (strictly 'participant' role only!)
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function generateTempPassword(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `Ksg#${new Date().getFullYear()}-${hex}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: authData } = await userClient.auth.getUser();
    if (!authData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verify caller holds program_assistant, ict, or admin role
    const { data: callerRoles } = await admin
      .from('user_roles')
      .select('campus_id, roles!inner(code)')
      .eq('user_id', authData.user.id)
      .eq('is_active', true);

    const allowedRoles = (callerRoles || []).map((r: { roles: { code: string } }) => r.roles?.code);
    const isAdmin = allowedRoles.includes('admin');
    if (!isAdmin && !allowedRoles.includes('program_assistant') && !allowedRoles.includes('ict')) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: Only Program Assistants, ICT, or Administrators can provision participant portal accounts.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: callerProfile } = await admin.from('users').select('campus_id, full_name').eq('id', authData.user.id).single();

    const body = await req.json();
    const { participant_id, portal_password, reset_password = false } = body;
    if (!participant_id) {
      return new Response(JSON.stringify({ error: 'participant_id is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: participant, error: partErr } = await admin
      .from('participants')
      .select('*')
      .eq('id', participant_id)
      .single();

    if (partErr || !participant) {
      return new Response(JSON.stringify({ error: 'Participant record not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!isAdmin && participant.campus_id !== callerProfile?.campus_id) {
      return new Response(JSON.stringify({ error: 'Campus isolation violation.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const cleanEmail = String(participant.email).trim().toLowerCase();
    const { data: existingProfile } = await admin
      .from('users')
      .select('id, email')
      .ilike('email', cleanEmail)
      .maybeSingle();

    const { data: roleRow } = await admin.from('roles').select('id').eq('code', 'participant').single();
    let userId = existingProfile?.id || null;
    let created = false;
    let issuedPassword: string | null = null;

    if (userId) {
      // Ensure we never hijack a staff account
      const { data: existingRoles } = await admin
        .from('user_roles')
        .select('roles!inner(code)')
        .eq('user_id', userId)
        .eq('is_active', true);

      const hasStaffRole = (existingRoles || []).some((r: { roles: { code: string } }) => r.roles?.code !== 'participant');
      if (hasStaffRole) {
        return new Response(
          JSON.stringify({ error: `Email ${cleanEmail} belongs to a staff user and cannot be assigned as a participant portal login.` }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (reset_password || (portal_password && String(portal_password).trim().length >= 8)) {
        issuedPassword = portal_password?.trim() || generateTempPassword();
        await admin.auth.admin.updateUserById(userId, { password: issuedPassword });
      }
    } else {
      issuedPassword = portal_password?.trim() || generateTempPassword();
      if (issuedPassword.length < 8) {
        return new Response(JSON.stringify({ error: 'Portal password must be at least 8 characters.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const { data: authCreated, error: authErr } = await admin.auth.admin.createUser({
        email: cleanEmail,
        password: issuedPassword,
        email_confirm: true,
        app_metadata: { role: 'participant', campus_id: participant.campus_id },
        user_metadata: { full_name: participant.full_name },
      });
      if (authErr || !authCreated.user) throw authErr || new Error('Failed to create Auth user');
      userId = authCreated.user.id;
      created = true;

      await admin.from('users').upsert({
        id: userId,
        email: cleanEmail,
        full_name: participant.full_name,
        phone: participant.phone,
        staff_number: participant.registration_number,
        campus_id: participant.campus_id,
        designation: 'Training Participant',
        department: participant.organization || 'Public Service Participant',
        is_active: true,
      });
    }

    if (roleRow && userId) {
      await admin.from('user_roles').upsert(
        {
          user_id: userId,
          role_id: roleRow.id,
          campus_id: participant.campus_id,
          assigned_by: authData.user.id,
          is_active: true,
        },
        { onConflict: 'user_id,role_id,campus_id' }
      );
      await admin.from('participants').update({ user_id: userId }).eq('id', participant.id);
    }

    await admin.from('notifications').insert({
      user_id: userId,
      campus_id: participant.campus_id,
      participant_id: participant.id,
      title: 'Your KSG Student Portal Account Is Active',
      message: `Dear ${participant.full_name}, you have been registered into the KSG Online Certificate Student Portal (${participant.registration_number} / ${cleanEmail}). Log in at /login to track clearances and download your signed certificate.`,
      event_type: 'portal_account_provisioned',
      channel: 'email',
      portal_link: '/participant',
      recipient_email: cleanEmail,
      recipient_phone: participant.phone,
    });

    await admin.from('audit_logs').insert({
      actor_user_id: authData.user.id,
      actor_name: callerProfile?.full_name || authData.user.email,
      actor_role: isAdmin ? 'admin' : allowedRoles.includes('program_assistant') ? 'program_assistant' : 'ict',
      campus_id: participant.campus_id,
      action: created ? 'PARTICIPANT_PORTAL_PROVISIONED' : 'PARTICIPANT_PORTAL_UPDATED',
      entity_type: 'users',
      entity_id: userId,
      new_values: { participant_id: participant.id, email: cleanEmail, registration_number: participant.registration_number },
    });

    return new Response(
      JSON.stringify({
        ok: true,
        portal_account: {
          created,
          linked_existing: !created,
          password_reset: !created && Boolean(issuedPassword),
          user_id: userId,
          email: cleanEmail,
          registration_number: participant.registration_number,
          temporary_password: issuedPassword,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Portal provisioning failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
