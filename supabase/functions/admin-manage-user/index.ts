// ============================================================================
// SUPABASE EDGE FUNCTION: admin-manage-user
// Allows System Administrators to provision Auth accounts + role assignments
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
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders });

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, supabaseAnon, { global: { headers: { Authorization: authHeader } } });
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: authData } = await userClient.auth.getUser();
    if (!authData.user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders });

    const { data: adminRole } = await admin
      .from('user_roles')
      .select('id, roles!inner(code)')
      .eq('user_id', authData.user.id)
      .eq('is_active', true)
      .eq('roles.code', 'admin')
      .maybeSingle();

    if (!adminRole) {
      return new Response(JSON.stringify({ error: 'Forbidden: Administrator role required' }), { status: 403, headers: corsHeaders });
    }

    const body = await req.json();
    const { email, password, full_name, phone, staff_number, campus_id, designation, department, role_code } = body;

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { role: role_code, campus_id },
      user_metadata: { full_name },
    });
    if (createErr || !created.user) throw createErr || new Error('Failed to create auth user');

    await admin.from('users').upsert({
      id: created.user.id,
      email,
      full_name,
      phone,
      staff_number,
      campus_id,
      designation,
      department,
      is_active: true,
    });

    const { data: roleRow } = await admin.from('roles').select('id').eq('code', role_code).single();
    if (roleRow) {
      await admin.from('user_roles').insert({
        user_id: created.user.id,
        role_id: roleRow.id,
        campus_id,
        assigned_by: authData.user.id,
        is_active: true,
      });
    }

    await admin.from('audit_logs').insert({
      actor_user_id: authData.user.id,
      actor_role: 'admin',
      campus_id,
      action: 'ADMIN_CREATED_USER',
      entity_type: 'users',
      entity_id: created.user.id,
      new_values: { email, full_name, role_code, campus_id },
    });

    return new Response(JSON.stringify({ ok: true, user_id: created.user.id }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'User creation failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
