// ============================================================================
// SUPABASE EDGE FUNCTION: verify-certificate
// Public certificate authenticity & optional PDF SHA-256 hash verification
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const client = createClient(supabaseUrl, supabaseAnon);

    const url = new URL(req.url);
    let serial = url.searchParams.get('serial') || '';
    let via = url.searchParams.get('via') || 'serial';
    let submittedPdfHash = '';

    if (req.method === 'POST') {
      const body = await req.json();
      serial = body.serial || serial;
      via = body.via || via;
      submittedPdfHash = (body.pdf_sha256_hash || '').toLowerCase().trim();
    }

    if (!serial.trim()) {
      return new Response(JSON.stringify({ error: 'Serial number is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data, error } = await client.rpc('verify_certificate_by_serial', {
      p_serial: serial,
      p_via: submittedPdfHash ? 'pdf_hash' : via,
    });
    if (error) throw error;

    const record = Array.isArray(data) ? data[0] : data;
    let hashMatches: boolean | null = null;
    if (submittedPdfHash && record?.is_valid && record?.pdf_sha256_hash) {
      hashMatches = record.pdf_sha256_hash.toLowerCase() === submittedPdfHash;
    }

    return new Response(
      JSON.stringify({
        ...record,
        pdf_hash_verified: hashMatches,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Verification error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
