// ============================================================================
// KSG CRYPTOGRAPHIC PDF GENERATOR & PKCS#7 DIGITAL SIGNATURE ENGINE
// Uses pdf-lib, qrcode, and node-forge for genuine X.509 / PKCS#7 signing
// ============================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

// Lazy-load heavy PDF, QR, and X.509/PKCS#7 packages on demand so cold starts & auth/API routes boot in <50ms
let _pdfLibPromise = null;
let _qrCodePromise = null;
let _forgePromise = null;

async function loadPdfLib() {
  if (!_pdfLibPromise) _pdfLibPromise = import('pdf-lib');
  return _pdfLibPromise;
}

async function loadQrCode() {
  if (!_qrCodePromise) _qrCodePromise = import('qrcode').then((m) => m.default || m);
  return _qrCodePromise;
}

async function loadForge() {
  if (!_forgePromise) _forgePromise = import('node-forge').then((m) => m.default || m);
  return _forgePromise;
}

let cachedLogoBytes = undefined;
const signatureBufferCache = new Map();

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const SERVER_ROOT = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'ksg-certificate-system')
  : path.resolve(process.cwd(), 'server');
const KEYS_DIR = path.join(SERVER_ROOT, 'keys');
const SIG_DIR = path.join(SERVER_ROOT, 'storage', 'signatures');
const CERT_DIR = path.join(SERVER_ROOT, 'storage', 'certificates');

for (const dir of [KEYS_DIR, SIG_DIR, CERT_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const PILOT_KEY_FILE = path.join(KEYS_DIR, 'ksg-pilot-signing-cert.json');

let cachedIdentity = null;

const DEFAULT_ALGO = 'RSASSA-PKCS1-v1_5 / SHA-256 (PKCS#7 CMS Detached)';
const DEFAULT_PILOT_SUBJECT =
  'CN=KSG Embu Campus Pilot Digital Signing Authority [DEMO], O=Kenya School of Government, OU=Office of the Director - Embu Campus Pilot, L=Embu, C=KE';

/**
 * Fast zero-dependency signing identity summary for health checks and DB seeding
 * (avoids loading node-forge or running RSA keygen during cold start).
 */
export function getSigningIdentitySummaryFast() {
  if (cachedIdentity) {
    return {
      isDemoCertificate: cachedIdentity.isDemoCertificate,
      fingerprint: cachedIdentity.fingerprint,
      subject: cachedIdentity.subject,
      algorithm: cachedIdentity.algorithm,
      validFrom: cachedIdentity.validFrom,
      validTo: cachedIdentity.validTo,
    };
  }
  const hasProdEnv = Boolean(process.env.KSG_SIGNING_CERT_PEM && process.env.KSG_SIGNING_PRIVATE_KEY_PEM);
  if (!hasProdEnv && fs.existsSync(PILOT_KEY_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(PILOT_KEY_FILE, 'utf8'));
      return {
        isDemoCertificate: true,
        fingerprint: saved.fingerprint,
        subject: saved.subject,
        algorithm: DEFAULT_ALGO,
        validFrom: saved.validFrom,
        validTo: saved.validTo,
      };
    } catch {
      // fall through
    }
  }
  return {
    isDemoCertificate: !hasProdEnv,
    fingerprint: hasProdEnv ? 'INSTITUTIONAL-X509-CONFIGURED' : 'KSG-EMBU-PILOT-X509-ON-DEMAND',
    subject: DEFAULT_PILOT_SUBJECT,
    algorithm: DEFAULT_ALGO,
    validFrom: new Date().toISOString(),
    validTo: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365 * 3).toISOString(),
  };
}

/**
 * Loads institutional X.509 signing certificate & private key from environment,
 * or generates & persists a clearly-labeled KSG Embu Pilot Demo X.509 certificate
 * using native OpenSSL C/ASM keygen (~10x-100x faster than pure-JS forge RSA).
 */
export async function getInstitutionalSigningIdentity() {
  if (cachedIdentity) return cachedIdentity;
  const forge = await loadForge();

  const envCert = process.env.KSG_SIGNING_CERT_PEM;
  const envKey = process.env.KSG_SIGNING_PRIVATE_KEY_PEM;

  if (envCert && envKey) {
    const cert = forge.pki.certificateFromPem(envCert);
    const key = forge.pki.privateKeyFromPem(envKey);
    const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const fingerprint = crypto.createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex').toUpperCase();
    const subject = cert.subject.attributes.map((a) => `${a.shortName || a.name}=${a.value}`).join(', ');
    cachedIdentity = {
      cert,
      key,
      certPem: envCert,
      fingerprint,
      subject,
      issuer: cert.issuer.attributes.map((a) => `${a.shortName || a.name}=${a.value}`).join(', '),
      validFrom: cert.validity.notBefore.toISOString(),
      validTo: cert.validity.notAfter.toISOString(),
      algorithm: DEFAULT_ALGO,
      isDemoCertificate: false,
    };
    return cachedIdentity;
  }

  if (fs.existsSync(PILOT_KEY_FILE)) {
    const saved = JSON.parse(fs.readFileSync(PILOT_KEY_FILE, 'utf8'));
    const cert = forge.pki.certificateFromPem(saved.certPem);
    const key = forge.pki.privateKeyFromPem(saved.privateKeyPem);
    cachedIdentity = {
      cert,
      key,
      certPem: saved.certPem,
      fingerprint: saved.fingerprint,
      subject: saved.subject,
      issuer: saved.issuer,
      validFrom: saved.validFrom,
      validTo: saved.validTo,
      algorithm: DEFAULT_ALGO,
      isDemoCertificate: true,
    };
    return cachedIdentity;
  }

  // Use native OpenSSL 2048-bit RSA keygen (instant native speed vs slow pure-JS prime generation)
  const nativePair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const forgePublicKey = forge.pki.publicKeyFromPem(nativePair.publicKey);
  const forgePrivateKey = forge.pki.privateKeyFromPem(nativePair.privateKey);

  const cert = forge.pki.createCertificate();
  cert.publicKey = forgePublicKey;
  cert.serialNumber = '01' + crypto.randomBytes(8).toString('hex');
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 3);

  const attrs = [
    { shortName: 'CN', value: 'KSG Embu Campus Pilot Digital Signing Authority [DEMO]' },
    { shortName: 'O', value: 'Kenya School of Government' },
    { shortName: 'OU', value: 'Office of the Director - Embu Campus Pilot' },
    { shortName: 'L', value: 'Embu' },
    { shortName: 'C', value: 'KE' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
    { name: 'extKeyUsage', emailProtection: true, codeSigning: true },
  ]);
  cert.sign(forgePrivateKey, forge.md.sha256.create());

  const certPem = forge.pki.certificateToPem(cert);
  const privateKeyPem = nativePair.privateKey;
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const fingerprint = crypto.createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex').toUpperCase();
  const subject = attrs.map((a) => `${a.shortName}=${a.value}`).join(', ');

  const serialized = {
    certPem,
    privateKeyPem,
    fingerprint,
    subject,
    issuer: subject,
    validFrom: cert.validity.notBefore.toISOString(),
    validTo: cert.validity.notAfter.toISOString(),
  };
  fs.writeFileSync(PILOT_KEY_FILE, JSON.stringify(serialized, null, 2), { mode: 0o600 });

  cachedIdentity = {
    cert,
    key: forgePrivateKey,
    certPem,
    fingerprint,
    subject,
    issuer: subject,
    validFrom: serialized.validFrom,
    validTo: serialized.validTo,
    algorithm: DEFAULT_ALGO,
    isDemoCertificate: true,
  };
  return cachedIdentity;
}

/**
 * Generates a realistic demo signature PNG (pure Node minimal PNG generator)
 * so the pilot Director account has a clean handwritten-style vector signature
 * stored strictly in private server storage (replaceable anytime via Director portal).
 */
export function ensureDemoDirectorSignaturePng(filename = 'demo-director-embu-signature.png', variant = 'campus') {
  const fullPath = path.join(SIG_DIR, filename);
  if (fs.existsSync(fullPath)) {
    const buf = fs.readFileSync(fullPath);
    return {
      storagePath: filename,
      fullPath,
      mimeType: 'image/png',
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    };
  }

  // Render a crisp 360x110 RGBA PNG with a flowing calligraphic signature stroke
  const width = 360;
  const height = 110;
  const rgba = Buffer.alloc(width * height * 4, 0);

  function plotDisc(cx, cy, radius, r, g, b, a = 255) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          const idx = (y * width + x) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
          rgba[idx + 3] = a;
        }
      }
    }
  }

  function drawCubic(p0, p1, p2, p3, thickness = 2.0, ink = [14, 55, 36]) {
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
      const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
      const w = thickness * (0.75 + 0.45 * Math.sin(t * Math.PI));
      plotDisc(x, y, w, ink[0], ink[1], ink[2], 245);
    }
  }

  if (variant === 'sdaa') {
    // Distinct stylized calligraphic "N. M. Adan" demonstration signature for Senior Director, Academic Affairs
    const ink = [15, 42, 74];
    drawCubic([24, 78], [34, 18], [50, 20], [58, 74], 2.2, ink);
    drawCubic([58, 74], [74, 24], [88, 22], [96, 70], 2.0, ink);
    drawCubic([112, 68], [126, 22], [142, 26], [148, 68], 2.1, ink);
    drawCubic([148, 68], [160, 42], [174, 44], [186, 66], 1.8, ink);
    drawCubic([186, 66], [202, 20], [220, 22], [224, 68], 2.2, ink);
    drawCubic([224, 68], [240, 44], [260, 46], [274, 64], 1.8, ink);
    drawCubic([274, 64], [292, 48], [312, 54], [336, 50], 1.6, ink);
    drawCubic([36, 86], [145, 76], [245, 88], [334, 76], 1.3, ink);
  } else if (variant === 'dg') {
    // Distinct bold executive calligraphic "J. K. Mutai" demonstration signature for Director General
    const ink = [14, 64, 34];
    drawCubic([26, 36], [58, 20], [82, 24], [64, 76], 2.5, ink);
    drawCubic([64, 76], [46, 94], [26, 82], [44, 66], 2.0, ink);
    drawCubic([88, 24], [94, 62], [96, 76], [94, 78], 2.2, ink);
    drawCubic([122, 26], [104, 48], [94, 54], [128, 72], 2.0, ink);
    drawCubic([144, 72], [156, 20], [172, 22], [182, 68], 2.3, ink);
    drawCubic([182, 68], [194, 30], [210, 30], [220, 68], 2.1, ink);
    drawCubic([220, 68], [238, 44], [254, 44], [268, 66], 1.9, ink);
    drawCubic([268, 66], [286, 34], [306, 48], [338, 52], 1.8, ink);
    drawCubic([40, 90], [160, 82], [260, 74], [344, 80], 1.4, ink);
  } else {
    // Stylized calligraphic "M. W. Njoroge" demonstration signature stroke
    drawCubic([22, 80], [32, 18], [52, 16], [56, 72], 2.3);
    drawCubic([56, 72], [62, 26], [76, 26], [84, 70], 2.0);
    drawCubic([84, 70], [92, 42], [108, 42], [116, 68], 1.8);
    drawCubic([128, 30], [134, 78], [148, 78], [156, 40], 2.0);
    drawCubic([156, 40], [164, 78], [176, 76], [186, 36], 1.9);
    drawCubic([196, 66], [210, 22], [224, 24], [226, 68], 2.1);
    drawCubic([226, 68], [236, 44], [248, 46], [254, 66], 1.7);
    drawCubic([254, 66], [266, 42], [278, 86], [264, 92], 1.7);
    drawCubic([264, 92], [252, 84], [284, 52], [306, 60], 1.8);
    drawCubic([306, 60], [318, 48], [334, 56], [344, 54], 1.6);
    drawCubic([34, 88], [130, 80], [235, 78], [332, 82], 1.2);
  }

  // Encode raw RGBA as standard PNG using Node's built-in zlib
  const pngBuffer = encodeRgbaToPng(width, height, rgba);
  fs.writeFileSync(fullPath, pngBuffer);
  signatureBufferCache.set(filename, pngBuffer);
  return {
    storagePath: filename,
    fullPath,
    mimeType: 'image/png',
    sha256: crypto.createHash('sha256').update(pngBuffer).digest('hex'),
  };
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodeRgbaToPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hexToRgbTuple(hex, fallback = [11 / 255, 37 / 255, 69 / 255]) {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return fallback;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if ([r, g, b].some(Number.isNaN)) return fallback;
  return [r, g, b];
}

function wrapText(text, font, size, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates an official KSG certificate PDF with dual Lower Kabete HQ signatures:
 *   1. Senior Director, Academic Affairs (Left signature block)
 *   2. Director General (Center-Right final approval signature block)
 * mode: 'draft' | 'director_preview' | 'sdaa_preview' | 'dg_preview' | 'signed'
 */
export async function buildCertificatePdf({
  certificate,
  campus,
  template,
  signatureRecord = null,
  sdaaSignatureRecord = null,
  dgSignatureRecord = null,
  mode = 'draft',
  publicAppUrl = process.env.VITE_PUBLIC_APP_URL || 'http://localhost:5173',
}) {
  const [{ PDFDocument, rgb, StandardFonts }, QRCode, identity] = await Promise.all([
    loadPdfLib(),
    loadQrCode(),
    getInstitutionalSigningIdentity(),
  ]);
  const pdfDoc = await PDFDocument.create();

  pdfDoc.setTitle(`Kenya School of Government - ${certificate.serial_number}`);
  pdfDoc.setAuthor('Kenya School of Government');
  pdfDoc.setSubject(`${certificate.certificate_type} - ${certificate.recipient_name}`);
  pdfDoc.setCreator('KSG Online Certificate Management System (Embu Campus Pilot)');
  pdfDoc.setProducer('KSG Cryptographic Certificate Engine v1.0');
  pdfDoc.setKeywords([
    'Kenya School of Government',
    campus?.name || 'Embu Campus',
    certificate.serial_number,
    mode === 'signed' ? `X509-FP:${identity.fingerprint}` : 'DRAFT',
  ]);

  const page = pdfDoc.addPage([841.89, 595.28]); // A4 Landscape
  const { width, height } = page.getSize();

  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const serifReg = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const sansReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const [pr, pg, pb] = hexToRgbTuple(template?.primary_color || '#0E5528');
  const [ar, ag, ab] = hexToRgbTuple(template?.accent_color || '#C89B2B');

  const primary = rgb(pr, pg, pb);
  const accent = rgb(ar, ag, ab);
  const slate = rgb(51 / 255, 65 / 255, 85 / 255);
  const muted = rgb(100 / 255, 116 / 255, 139 / 255);
  const creamBg = rgb(0.996, 0.994, 0.988);
  const kenyaGreen = rgb(15 / 255, 110 / 255, 67 / 255);
  const kenyaRed = rgb(180 / 255, 35 / 255, 24 / 255);

  // Subtle parchment-white official paper background
  page.drawRectangle({ x: 0, y: 0, width, height, color: creamBg });

  // Outer institutional framing borders
  page.drawRectangle({ x: 22, y: 22, width: width - 44, height: height - 44, borderColor: primary, borderWidth: 3.5 });
  page.drawRectangle({ x: 30, y: 30, width: width - 60, height: height - 60, borderColor: accent, borderWidth: 1.5 });
  page.drawRectangle({ x: 35, y: 35, width: width - 70, height: height - 70, borderColor: primary, borderWidth: 0.5 });

  // Subtle Kenya national tricolour institutional top accent ribbon
  const ribbonW = 180;
  const ribbonX = (width - ribbonW) / 2;
  page.drawRectangle({ x: ribbonX, y: height - 30, width: ribbonW / 3, height: 4, color: rgb(0.08, 0.08, 0.08) });
  page.drawRectangle({ x: ribbonX + ribbonW / 3, y: height - 30, width: ribbonW / 3, height: 4, color: kenyaRed });
  page.drawRectangle({ x: ribbonX + (2 * ribbonW) / 3, y: height - 30, width: ribbonW / 3, height: 4, color: kenyaGreen });

  // Corner gold medallions
  const corners = [
    [42, 42],
    [width - 54, 42],
    [42, height - 54],
    [width - 54, height - 54],
  ];
  for (const [cx, cy] of corners) {
    page.drawRectangle({ x: cx, y: cy, width: 12, height: 12, borderColor: accent, borderWidth: 1.2 });
    page.drawRectangle({ x: cx + 3, y: cy + 3, width: 6, height: 6, color: primary });
  }

  // Official KSG Logo PNG at top center (cached in module memory to avoid repeated disk I/O)
  if (cachedLogoBytes === undefined) {
    const ksgLogoPath = path.resolve(process.cwd(), 'public', 'images', 'ksg-logo.png');
    cachedLogoBytes = fs.existsSync(ksgLogoPath) ? fs.readFileSync(ksgLogoPath) : null;
  }
  const sealCx = width / 2;
  let logoEmbedded = false;
  if (cachedLogoBytes) {
    try {
      const logoImg = await pdfDoc.embedPng(cachedLogoBytes);
      const dims = logoImg.scaleToFit(120, 52);
      page.drawImage(logoImg, {
        x: sealCx - dims.width / 2,
        y: height - 104,
        width: dims.width,
        height: dims.height,
      });
      logoEmbedded = true;
    } catch {
      logoEmbedded = false;
    }
  }
  if (!logoEmbedded) {
    const sealCy = height - 78;
    page.drawCircle({ x: sealCx, y: sealCy, size: 24, color: primary, borderColor: accent, borderWidth: 2 });
    page.drawCircle({ x: sealCx, y: sealCy, size: 18, borderColor: accent, borderWidth: 0.8 });
    const ksgMono = 'KSG';
    page.drawText(ksgMono, {
      x: sealCx - sansBold.widthOfTextAtSize(ksgMono, 11) / 2,
      y: sealCy - 4,
      size: 11,
      font: sansBold,
      color: rgb(1, 1, 1),
    });
  }

  // Header Typography
  const headerTitle = (template?.header_title || 'KENYA SCHOOL OF GOVERNMENT').toUpperCase();
  page.drawText(headerTitle, {
    x: (width - serifBold.widthOfTextAtSize(headerTitle, 23)) / 2,
    y: height - 130,
    size: 23,
    font: serifBold,
    color: primary,
  });

  const campusText = `${(campus?.name || 'EMBU CAMPUS').toUpperCase()}  •  ${(template?.subtitle || 'Empowering the Public Service')}`;
  page.drawText(campusText, {
    x: (width - sansBold.widthOfTextAtSize(campusText, 10.5)) / 2,
    y: height - 148,
    size: 10.5,
    font: sansBold,
    color: accent,
  });

  // Gold divider rule
  page.drawLine({ start: { x: width / 2 - 140, y: height - 160 }, end: { x: width / 2 + 140, y: height - 160 }, thickness: 1, color: accent });

  // Certificate Type Title
  const certType = (certificate.certificate_type || template?.certificate_type || 'CERTIFICATE OF COMPLETION').toUpperCase();
  page.drawText(certType, {
    x: (width - serifBold.widthOfTextAtSize(certType, 18)) / 2,
    y: height - 190,
    size: 18,
    font: serifBold,
    color: primary,
  });

  const leadIn = 'This is to certify that';
  page.drawText(leadIn, {
    x: (width - serifItalic.widthOfTextAtSize(leadIn, 13)) / 2,
    y: height - 218,
    size: 13,
    font: serifItalic,
    color: slate,
  });

  // Recipient Name
  const recipientName = String(certificate.recipient_name || '').toUpperCase();
  const nameSize = recipientName.length > 34 ? 22 : 26;
  page.drawText(recipientName, {
    x: (width - serifBold.widthOfTextAtSize(recipientName, nameSize)) / 2,
    y: height - 254,
    size: nameSize,
    font: serifBold,
    color: primary,
  });

  page.drawLine({ start: { x: width / 2 - 180, y: height - 262 }, end: { x: width / 2 + 180, y: height - 262 }, thickness: 0.8, color: accent });

  const completedText = 'has successfully attended and fulfilled all academic and institutional requirements for the';
  page.drawText(completedText, {
    x: (width - serifReg.widthOfTextAtSize(completedText, 12)) / 2,
    y: height - 286,
    size: 12,
    font: serifReg,
    color: slate,
  });

  // Programme Title (wrapped if long)
  const progLines = wrapText(certificate.programme_title, sansBold, 15.5, 620);
  let cursorY = height - 314;
  for (const line of progLines.slice(0, 2)) {
    page.drawText(line, {
      x: (width - sansBold.widthOfTextAtSize(line, 15.5)) / 2,
      y: cursorY,
      size: 15.5,
      font: sansBold,
      color: primary,
    });
    cursorY -= 21;
  }

  const metaLine = `Training Duration: ${certificate.training_duration}   |   Completion Date: ${certificate.completion_date}`;
  page.drawText(metaLine, {
    x: (width - sansReg.widthOfTextAtSize(metaLine, 10.5)) / 2,
    y: cursorY - 6,
    size: 10.5,
    font: sansReg,
    color: slate,
  });

  const campusPlace = `Awarded at ${campus?.name || 'KSG Embu Campus'}, ${campus?.location || 'Embu County, Kenya'}`;
  page.drawText(campusPlace, {
    x: (width - serifItalic.widthOfTextAtSize(campusPlace, 11)) / 2,
    y: cursorY - 26,
    size: 11,
    font: serifItalic,
    color: muted,
  });

  // Helper to embed a private signature image file onto the PDF (with memory cache & lazy demo materialization)
  async function drawSignatureGraphic(record, boxX, lineY) {
    if (!record?.storage_path) return false;
    const baseName = path.basename(record.storage_path);
    const sigFullPath = path.join(SIG_DIR, baseName);
    if (!fs.existsSync(sigFullPath)) {
      if (baseName === 'demo-sdaa-lower-kabete-signature.png') {
        ensureDemoDirectorSignaturePng(baseName, 'sdaa');
      } else if (baseName === 'demo-dg-lower-kabete-signature.png') {
        ensureDemoDirectorSignaturePng(baseName, 'dg');
      } else if (baseName === 'demo-director-embu-signature.png') {
        ensureDemoDirectorSignaturePng(baseName, 'campus');
      }
    }
    if (!fs.existsSync(sigFullPath)) return false;
    try {
      let sigBytes = signatureBufferCache.get(baseName);
      if (!sigBytes) {
        sigBytes = fs.readFileSync(sigFullPath);
        signatureBufferCache.set(baseName, sigBytes);
      }
      const embedded =
        record.file_mime_type?.includes('jpeg') || record.file_mime_type?.includes('jpg')
          ? await pdfDoc.embedJpg(sigBytes)
          : await pdfDoc.embedPng(sigBytes);
      const dims = embedded.scaleToFit(145, 46);
      page.drawImage(embedded, { x: boxX + 12, y: lineY + 4, width: dims.width, height: dims.height });
      return true;
    } catch {
      return false;
    }
  }

  // Dual HQ Signatures Layout:
  //   Left Block: Senior Director, Academic Affairs (Lower Kabete HQ)
  //   Center-Right Block: Director General (Lower Kabete HQ — Final Authority)
  const effectiveSdaaSig = sdaaSignatureRecord || (mode === 'sdaa_preview' ? signatureRecord : null);
  const effectiveDgSig = dgSignatureRecord || (mode === 'dg_preview' || mode === 'signed' ? signatureRecord : null);
  const sigLineY = 124;

  // --- BLOCK 1: SENIOR DIRECTOR, ACADEMIC AFFAIRS ---
  const sdaaX = 64;
  const showSdaaGraphic =
    Boolean(effectiveSdaaSig) &&
    (mode === 'signed' || mode === 'sdaa_preview' || mode === 'dg_preview' || Boolean(certificate.sdaa_approved_at));

  if (showSdaaGraphic) {
    await drawSignatureGraphic(effectiveSdaaSig, sdaaX, sigLineY);
  } else {
    page.drawText('[ AWAITING SDAA SIGNATURE ]', { x: sdaaX, y: sigLineY + 20, size: 7.5, font: sansBold, color: kenyaRed });
  }

  page.drawLine({ start: { x: sdaaX, y: sigLineY }, end: { x: sdaaX + 205, y: sigLineY }, thickness: 1, color: primary });
  const sdaaName =
    certificate.sdaa_name ||
    effectiveSdaaSig?.signatory_name ||
    'Senior Director, Academic Affairs';
  const sdaaDesig =
    certificate.sdaa_designation ||
    effectiveSdaaSig?.signatory_designation ||
    'Senior Director, Academic Affairs';
  page.drawText(sdaaName, { x: sdaaX, y: sigLineY - 14, size: 9.5, font: sansBold, color: primary });
  page.drawText(sdaaDesig, { x: sdaaX, y: sigLineY - 26, size: 8, font: sansReg, color: slate });
  const sdaaDateText = certificate.sdaa_approved_at
    ? `Signed: ${String(certificate.sdaa_approved_at).slice(0, 10)}`
    : mode === 'sdaa_preview'
    ? 'Signature Placement Preview'
    : 'Pending Academic Affairs Sign-off';
  page.drawText(sdaaDateText, { x: sdaaX, y: sigLineY - 38, size: 7.5, font: sansReg, color: muted });

  // --- OFFICIAL GOLD SEAL (Between SDAA & DG signatures when finally signed) ---
  const centerSealX = 322;
  if (mode === 'signed') {
    page.drawCircle({ x: centerSealX, y: 120, size: 29, borderColor: accent, borderWidth: 2, color: rgb(0.98, 0.96, 0.9) });
    page.drawCircle({ x: centerSealX, y: 120, size: 23, borderColor: kenyaGreen, borderWidth: 1 });
    const v1 = 'DUAL';
    const v2 = 'SIGNED';
    const v3 = 'KSG HQ';
    page.drawText(v1, { x: centerSealX - sansBold.widthOfTextAtSize(v1, 7) / 2, y: 128, size: 7, font: sansBold, color: primary });
    page.drawText(v2, { x: centerSealX - sansBold.widthOfTextAtSize(v2, 7.2) / 2, y: 118, size: 7.2, font: sansBold, color: kenyaGreen });
    page.drawText(v3, { x: centerSealX - sansReg.widthOfTextAtSize(v3, 6.5) / 2, y: 108, size: 6.5, font: sansReg, color: accent });
  }

  // --- BLOCK 2: DIRECTOR GENERAL (FINAL APPROVING AUTHORITY) ---
  const dgX = 376;
  const showDgGraphic = Boolean(effectiveDgSig) && (mode === 'signed' || mode === 'dg_preview' || Boolean(certificate.dg_approved_at));

  if (showDgGraphic) {
    await drawSignatureGraphic(effectiveDgSig, dgX, sigLineY);
  } else {
    page.drawText('[ AWAITING DIRECTOR GENERAL ]', { x: dgX, y: sigLineY + 20, size: 7.5, font: sansBold, color: kenyaRed });
  }

  page.drawLine({ start: { x: dgX, y: sigLineY }, end: { x: dgX + 215, y: sigLineY }, thickness: 1, color: primary });
  const dgName =
    certificate.dg_name ||
    certificate.director_name ||
    effectiveDgSig?.signatory_name ||
    'Director General, KSG';
  const dgDesig =
    certificate.dg_designation ||
    certificate.director_designation ||
    effectiveDgSig?.signatory_designation ||
    'Director General, Kenya School of Government';
  page.drawText(dgName, { x: dgX, y: sigLineY - 14, size: 9.5, font: sansBold, color: primary });
  page.drawText(dgDesig, { x: dgX, y: sigLineY - 26, size: 8, font: sansReg, color: slate });
  const dgDateText =
    mode === 'signed'
      ? `Final Approval: ${(certificate.dg_approved_at || certificate.approved_at || new Date().toISOString()).slice(0, 10)}`
      : mode === 'dg_preview'
      ? 'Final Signature Placement Preview'
      : 'Pending Director General Final Approval';
  page.drawText(dgDateText, { x: dgX, y: sigLineY - 38, size: 7.5, font: sansReg, color: muted });

  // Right Footer: QR Verification Code + Serial Number
  const verifyUrl = `${publicAppUrl.replace(/\/$/, '')}/verify/${encodeURIComponent(certificate.serial_number)}`;
  if (template?.show_qr_code !== 0 && template?.show_qr_code !== false) {
    const qrBuf = await QRCode.toBuffer(verifyUrl, { width: 170, margin: 1, color: { dark: '#0E5528', light: '#FFFFFF' } });
    const qrImg = await pdfDoc.embedPng(qrBuf);
    page.drawRectangle({ x: width - 160, y: 88, width: 88, height: 88, borderColor: accent, borderWidth: 1, color: rgb(1, 1, 1) });
    page.drawImage(qrImg, { x: width - 156, y: 92, width: 80, height: 80 });
  }

  const serialLabel = `Certificate No: ${certificate.serial_number}`;
  page.drawText(serialLabel, {
    x: width - 72 - sansBold.widthOfTextAtSize(serialLabel, 8.5),
    y: 72,
    size: 8.5,
    font: sansBold,
    color: primary,
  });
  const scanHint = 'Scan QR or visit KSG Portal to verify authenticity';
  page.drawText(scanHint, {
    x: width - 72 - sansReg.widthOfTextAtSize(scanHint, 7),
    y: 61,
    size: 7,
    font: sansReg,
    color: muted,
  });

  // Bottom Cryptographic Audit Footer
  const cryptoLine =
    mode === 'signed'
      ? `Cryptographic Integrity: ${identity.algorithm} | X.509 SHA-256 FP: ${identity.fingerprint.slice(0, 24)}... | Dual-Signed at KSG Lower Kabete HQ`
      : 'PRELIMINARY REVIEW DOCUMENT — NOT VALID FOR OFFICIAL ISSUE UNTIL APPROVED & DUAL-SIGNED AT LOWER KABETE HQ';

  page.drawText(cryptoLine, {
    x: (width - sansReg.widthOfTextAtSize(cryptoLine, 7)) / 2,
    y: 44,
    size: 7,
    font: sansReg,
    color: mode === 'signed' ? muted : kenyaRed,
  });

  // Watermark on Draft / Preview PDFs
  if (mode !== 'signed') {
    const wm =
      mode === 'dg_preview'
        ? 'DIRECTOR GENERAL FINAL APPROVAL PREVIEW'
        : mode === 'sdaa_preview'
        ? 'SENIOR DIRECTOR ACADEMIC AFFAIRS PREVIEW'
        : mode === 'director_preview'
        ? 'CAMPUS DIRECTOR APPROVAL PREVIEW'
        : 'DRAFT - NOT FOR OFFICIAL ISSUE';
    page.drawText(wm, {
      x: (width - sansBold.widthOfTextAtSize(wm, 22)) / 2,
      y: height / 2 - 12,
      size: 22,
      font: sansBold,
      color: rgb(0.75, 0.15, 0.12),
      opacity: 0.13,
    });
  }

  const pdfBytes = Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
  const pdfSha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');

  if (mode !== 'signed') {
    return { pdfBytes, pdfSha256, cryptographicSignature: null, identity };
  }

  // Create genuine PKCS#7 / CMS detached cryptographic signature over PDF bytes
  const forge = await loadForge();
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(pdfBytes.toString('binary'), 'raw');
  p7.addCertificate(identity.cert);
  p7.addSigner({
    key: identity.key,
    certificate: identity.cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: true });
  const pkcs7Der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  const pkcs7Hex = forge.util.bytesToHex(pkcs7Der);

  // Persist immutable finalized PDF to private certificate storage
  const safeFilename = `${certificate.serial_number.replace(/[^A-Za-z0-9-_]/g, '_')}.pdf`;
  const pdfFullPath = path.join(CERT_DIR, safeFilename);
  fs.writeFileSync(pdfFullPath, pdfBytes);

  return {
    pdfBytes,
    pdfStoragePath: safeFilename,
    pdfSha256,
    cryptographicSignature: pkcs7Hex,
    identity,
  };
}

export function getSignatureFilePath(storagePath) {
  return path.join(SIG_DIR, path.basename(storagePath));
}

export function getCertificateFilePath(storagePath) {
  return path.join(CERT_DIR, path.basename(storagePath));
}

export function saveDirectorSignatureFile(directorUserId, base64DataUrl) {
  const match = String(base64DataUrl || '').match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  if (!match) {
    throw new Error('Signature must be a valid PNG, JPEG, or WebP image.');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    throw new Error('Signature image exceeds 2MB maximum size.');
  }
  const filename = `sig-${directorUserId}-${Date.now()}.${ext}`;
  const fullPath = path.join(SIG_DIR, filename);
  fs.writeFileSync(fullPath, buf, { mode: 0o600 });
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { storagePath: filename, mimeType, sha256 };
}

export function verifyPdfSha256(pdfBuffer, expectedSha256) {
  const actual = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  return { actualSha256: actual, matches: actual.toLowerCase() === String(expectedSha256 || '').toLowerCase() };
}
