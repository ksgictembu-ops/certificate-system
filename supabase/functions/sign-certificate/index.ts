// ============================================================================
// SUPABASE EDGE FUNCTION: sign-certificate
// Exclusive Director approval & cryptographic PKCS#7 PDF signing pipeline
// ============================================================================
// Deploy with: supabase functions deploy sign-certificate
// Secrets required:
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   Optional production institutional signing cert:
//     KSG_SIGNING_CERT_PEM, KSG_SIGNING_PRIVATE_KEY_PEM
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { PDFDocument, rgb, StandardFonts, PDFName, PDFString, PDFHexString, PDFArray, PDFNumber } from 'https://esm.sh/pdf-lib@1.17.1';
import QRCode from 'https://esm.sh/qrcode@1.5.4';
import forge from 'https://esm.sh/node-forge@1.3.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function getOrCreateSigningIdentity() {
  const envCert = Deno.env.get('KSG_SIGNING_CERT_PEM');
  const envKey = Deno.env.get('KSG_SIGNING_PRIVATE_KEY_PEM');
  if (envCert && envKey) {
    const cert = forge.pki.certificateFromPem(envCert);
    const key = forge.pki.privateKeyFromPem(envKey);
    const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const md = forge.md.sha256.create();
    md.update(der);
    return {
      cert,
      key,
      fingerprint: md.digest().toHex().toUpperCase(),
      subject: cert.subject.attributes.map((a: { shortName?: string; value?: string }) => `${a.shortName}=${a.value}`).join(', '),
      isDemo: false,
    };
  }

  // Clearly marked pilot demonstration X.509 institutional signing certificate
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 3);
  const attrs = [
    { name: 'commonName', value: 'KSG Embu Campus Pilot Digital Signer [DEMO]' },
    { name: 'organizationName', value: 'Kenya School of Government' },
    { shortName: 'OU', value: 'Office of the Director - Embu Campus' },
    { name: 'localityName', value: 'Embu' },
    { name: 'countryName', value: 'KE' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const md = forge.md.sha256.create();
  md.update(der);
  return {
    cert,
    key: keys.privateKey,
    fingerprint: md.digest().toHex().toUpperCase(),
    subject: attrs.map((a) => `${a.shortName || a.name}=${a.value}`).join(', '),
    isDemo: true,
  };
}

function createPkcs7DetachedSignature(pdfBytes: Uint8Array, cert: forge.pki.Certificate, privateKey: forge.pki.PrivateKey): string {
  const p7 = forge.pkcs7.createSignedData();
  const binaryStr = Array.from(pdfBytes, (b) => String.fromCharCode(b)).join('');
  p7.content = forge.util.createBuffer(binaryStr, 'raw');
  p7.addCertificate(cert);
  p7.addSigner({
    key: privateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.bytesToHex(der);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const directorUser = authData.user;

    // Verify authenticated user has active Director role
    const { data: roleRows } = await adminClient
      .from('user_roles')
      .select('campus_id, roles!inner(code)')
      .eq('user_id', directorUser.id)
      .eq('is_active', true);

    const directorRole = (roleRows || []).find((r: { roles: { code: string } }) => r.roles?.code === 'director');
    if (!directorRole) {
      return new Response(JSON.stringify({ error: 'Forbidden: Only an authorized Director can approve or digitally sign certificates.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const certificateIds: string[] = Array.isArray(body.certificate_ids)
      ? body.certificate_ids
      : body.certificate_id
      ? [body.certificate_id]
      : [];
    const action: 'approve' | 'reject' = body.action || 'approve';
    const comments: string = body.comments || '';
    const publicAppUrl: string = body.public_app_url || Deno.env.get('PUBLIC_APP_URL') || 'https://certificates.ksg.ac.ke';

    if (certificateIds.length === 0) {
      return new Response(JSON.stringify({ error: 'certificate_id or certificate_ids required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { data: directorProfile } = await adminClient
      .from('users')
      .select('full_name, designation, campus_id')
      .eq('id', directorUser.id)
      .single();

    const { data: sigRecord } = await adminClient
      .from('digital_signatures')
      .select('*')
      .eq('director_user_id', directorUser.id)
      .eq('is_active', true)
      .order('uploaded_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let signatureImageBytes: Uint8Array | null = null;
    if (action === 'approve') {
      if (!sigRecord) {
        return new Response(JSON.stringify({ error: 'Director authorized digital signature has not been uploaded yet.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: sigBlob } = await adminClient.storage.from('director-signatures').download(sigRecord.storage_path);
      if (sigBlob) {
        signatureImageBytes = new Uint8Array(await sigBlob.arrayBuffer());
      }
    }

    const identity = action === 'approve' ? getOrCreateSigningIdentity() : null;
    const results = [];

    for (const certId of certificateIds) {
      const { data: cert, error: certErr } = await adminClient
        .from('certificates')
        .select('*, campuses(name, location), participants(email, phone, user_id, registration_number), certificate_templates(*)')
        .eq('id', certId)
        .single();

      if (certErr || !cert) {
        results.push({ id: certId, ok: false, error: 'Certificate not found' });
        continue;
      }

      if (cert.campus_id !== directorRole.campus_id && cert.campus_id !== directorProfile?.campus_id) {
        results.push({ id: certId, ok: false, error: 'Campus isolation violation' });
        continue;
      }

      if (cert.status !== 'Awaiting Director Approval') {
        results.push({ id: certId, ok: false, error: `Certificate is not awaiting approval (status: ${cert.status})` });
        continue;
      }

      if (action === 'reject') {
        if (!comments.trim()) {
          results.push({ id: certId, ok: false, error: 'Rejection comment is required' });
          continue;
        }
        const now = new Date().toISOString();
        await adminClient.from('certificates').update({
          status: 'Director Rejected',
          director_user_id: directorUser.id,
          rejection_comments: comments.trim(),
        }).eq('id', certId);

        await adminClient.from('director_approvals').insert({
          certificate_id: certId,
          campus_id: cert.campus_id,
          director_user_id: directorUser.id,
          action: 'rejected',
          comments: comments.trim(),
          signature_applied: false,
          acted_at: now,
        });

        await adminClient.from('audit_logs').insert({
          actor_user_id: directorUser.id,
          actor_name: directorProfile?.full_name || directorUser.email,
          actor_role: 'director',
          campus_id: cert.campus_id,
          action: 'DIRECTOR_REJECTED_CERTIFICATE',
          entity_type: 'certificates',
          entity_id: certId,
          new_values: { status: 'Director Rejected', comments: comments.trim() },
        });

        await adminClient.from('notifications').insert({
          user_id: cert.generated_by,
          campus_id: cert.campus_id,
          participant_id: cert.participant_id,
          title: 'Certificate Rejected by Director',
          message: `Certificate ${cert.serial_number} for ${cert.recipient_name} was rejected by the Director. Reason: ${comments.trim()}`,
          event_type: 'director_rejected',
          channel: 'email',
          portal_link: '/certificates/history',
        });

        results.push({ id: certId, ok: true, status: 'Director Rejected' });
        continue;
      }

      // APPROVE & CRYPTOGRAPHICALLY SIGN
      const now = new Date();
      const approvalIso = now.toISOString();
      const pdfDoc = await PDFDocument.create();
      pdfDoc.setTitle(`KSG Certificate - ${cert.serial_number}`);
      pdfDoc.setAuthor('Kenya School of Government');
      pdfDoc.setSubject(`${cert.programme_title} - ${cert.recipient_name}`);
      pdfDoc.setCreator('KSG Online Certificate Management System');

      const page = pdfDoc.addPage([841.89, 595.28]); // A4 Landscape
      const { width, height } = page.getSize();
      const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
      const serifReg = await pdfDoc.embedFont(StandardFonts.TimesRoman);
      const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const sansReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

      const navy = rgb(11 / 255, 37 / 255, 69 / 255);
      const gold = rgb(184 / 255, 137 / 255, 30 / 255);
      const slate = rgb(51 / 255, 65 / 255, 85 / 255);

      page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1) });
      page.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: navy, borderWidth: 3 });
      page.drawRectangle({ x: 32, y: 32, width: width - 64, height: height - 64, borderColor: gold, borderWidth: 1.5 });

      const header = 'KENYA SCHOOL OF GOVERNMENT';
      page.drawText(header, { x: (width - serifBold.widthOfTextAtSize(header, 24)) / 2, y: height - 92, size: 24, font: serifBold, color: navy });

      const campusLine = (cert.campuses?.name || 'EMBU CAMPUS').toUpperCase();
      page.drawText(campusLine, { x: (width - sansBold.widthOfTextAtSize(campusLine, 12)) / 2, y: height - 114, size: 12, font: sansBold, color: gold });

      const certTypeLine = (cert.certificate_type || 'CERTIFICATE OF COMPLETION').toUpperCase();
      page.drawText(certTypeLine, { x: (width - serifBold.widthOfTextAtSize(certTypeLine, 19)) / 2, y: height - 158, size: 19, font: serifBold, color: navy });

      const certifyStr = 'This is to certify that';
      page.drawText(certifyStr, { x: (width - serifReg.widthOfTextAtSize(certifyStr, 13)) / 2, y: height - 196, size: 13, font: serifReg, color: slate });

      const recipient = cert.recipient_name.toUpperCase();
      page.drawText(recipient, { x: (width - serifBold.widthOfTextAtSize(recipient, 26)) / 2, y: height - 234, size: 26, font: serifBold, color: navy });

      const bodyLine1 = 'has successfully completed the institutional training programme in';
      page.drawText(bodyLine1, { x: (width - serifReg.widthOfTextAtSize(bodyLine1, 12.5)) / 2, y: height - 270, size: 12.5, font: serifReg, color: slate });

      const progTitle = cert.programme_title;
      page.drawText(progTitle, { x: (width - sansBold.widthOfTextAtSize(progTitle, 16)) / 2, y: height - 298, size: 16, font: sansBold, color: navy });

      const durationStr = `Training Duration: ${cert.training_duration}   |   Completion Date: ${cert.completion_date}`;
      page.drawText(durationStr, { x: (width - sansReg.widthOfTextAtSize(durationStr, 11)) / 2, y: height - 328, size: 11, font: sansReg, color: slate });

      // Director signature & details
      if (signatureImageBytes) {
        try {
          const img = sigRecord.file_mime_type.includes('jpeg') || sigRecord.file_mime_type.includes('jpg')
            ? await pdfDoc.embedJpg(signatureImageBytes)
            : await pdfDoc.embedPng(signatureImageBytes);
          const dims = img.scaleToFit(150, 56);
          page.drawImage(img, { x: 96, y: 126, width: dims.width, height: dims.height });
        } catch {
          // Signature metadata still cryptographically signed
        }
      }

      const dirName = sigRecord.signatory_name || directorProfile?.full_name || 'Campus Director';
      const dirDesig = sigRecord.signatory_designation || directorProfile?.designation || 'Director, Embu Campus';
      page.drawLine({ start: { x: 86, y: 122 }, end: { x: 290, y: 122 }, thickness: 1, color: navy });
      page.drawText(dirName, { x: 86, y: 106, size: 11, font: sansBold, color: navy });
      page.drawText(dirDesig, { x: 86, y: 92, size: 9.5, font: sansReg, color: slate });
      page.drawText(`Approved & Signed: ${approvalIso.slice(0, 10)}`, { x: 86, y: 78, size: 8.5, font: sansReg, color: slate });

      // QR Code for public verification
      const verifyUrl = `${publicAppUrl.replace(/\/$/, '')}/verify/${encodeURIComponent(cert.serial_number)}`;
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 160, margin: 1 });
      const qrBase64 = qrDataUrl.split(',')[1];
      const qrBytes = Uint8Array.from(atob(qrBase64), (c) => c.charCodeAt(0));
      const qrImg = await pdfDoc.embedPng(qrBytes);
      page.drawImage(qrImg, { x: width - 165, y: 82, width: 88, height: 88 });
      page.drawText(`Serial: ${cert.serial_number}`, { x: width - 250, y: 66, size: 8.5, font: sansBold, color: navy });
      page.drawText(`SHA-256 X.509 FP: ${identity!.fingerprint.slice(0, 20)}...`, { x: 86, y: 54, size: 7.5, font: sansReg, color: slate });

      const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
      const hashBuffer = await crypto.subtle.digest('SHA-256', pdfBytes);
      const pdfSha256 = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
      const pkcs7Hex = createPkcs7DetachedSignature(pdfBytes, identity!.cert, identity!.key);

      const storagePath = `${cert.campus_id}/${cert.serial_number}.pdf`;
      await adminClient.storage.from('certificates').upload(storagePath, pdfBytes, {
        contentType: 'application/pdf',
        upsert: true,
      });

      await adminClient.from('certificates').update({
        status: 'Certificate Available for Download',
        director_user_id: directorUser.id,
        director_name: dirName,
        director_designation: dirDesig,
        digital_signature_id: sigRecord.id,
        approved_at: approvalIso,
        signed_at: approvalIso,
        delivered_at: approvalIso,
        pdf_storage_path: storagePath,
        pdf_sha256_hash: pdfSha256,
        cryptographic_signature: pkcs7Hex.slice(0, 4096),
        signing_cert_fingerprint: identity!.fingerprint,
        signing_algorithm: 'RSASSA-PKCS1-v1_5 / SHA-256 (PKCS#7 CMS Detached)',
        signing_cert_subject: identity!.subject,
      }).eq('id', certId);

      await adminClient.from('director_approvals').insert({
        certificate_id: certId,
        campus_id: cert.campus_id,
        director_user_id: directorUser.id,
        action: 'approved',
        comments: comments || 'Approved and digitally signed',
        digital_signature_id: sigRecord.id,
        signature_applied: true,
        pdf_sha256_hash: pdfSha256,
        cryptographic_signature: pkcs7Hex.slice(0, 2048),
        acted_at: approvalIso,
      });

      await adminClient.from('audit_logs').insert({
        actor_user_id: directorUser.id,
        actor_name: dirName,
        actor_role: 'director',
        campus_id: cert.campus_id,
        action: 'DIRECTOR_APPROVED_AND_SIGNED_CERTIFICATE',
        entity_type: 'certificates',
        entity_id: certId,
        new_values: {
          serial_number: cert.serial_number,
          status: 'Certificate Available for Download',
          pdf_sha256_hash: pdfSha256,
          signing_cert_fingerprint: identity!.fingerprint,
        },
      });

      await adminClient.from('notifications').insert({
        user_id: cert.participants?.user_id || null,
        campus_id: cert.campus_id,
        participant_id: cert.participant_id,
        title: 'Your KSG Certificate Is Ready for Download',
        message: `Congratulations ${cert.recipient_name}! Your official certificate (${cert.serial_number}) for ${cert.programme_title} has been approved and digitally signed by the Director.`,
        event_type: 'certificate_available',
        channel: 'email_sms',
        recipient_email: cert.participants?.email || null,
        recipient_phone: cert.participants?.phone || null,
        portal_link: '/certificates/download',
      });

      results.push({ id: certId, ok: true, status: 'Certificate Available for Download', pdf_sha256_hash: pdfSha256 });
    }

    return new Response(JSON.stringify({ results }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Signing error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
