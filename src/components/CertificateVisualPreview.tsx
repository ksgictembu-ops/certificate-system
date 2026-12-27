import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ShieldCheck } from 'lucide-react';

interface CertificateVisualPreviewProps {
  recipientName: string;
  programmeTitle: string;
  trainingDuration: string;
  completionDate: string;
  serialNumber: string;
  campusName?: string;
  certificateType?: string;
  headerTitle?: string;
  subtitle?: string;
  primaryColor?: string;
  accentColor?: string;
  // Dual Lower Kabete HQ Signatories
  sdaaName?: string | null;
  sdaaDesignation?: string | null;
  sdaaApprovedAt?: string | null;
  sdaaSignaturePreviewUrl?: string | null;
  dgName?: string | null;
  dgDesignation?: string | null;
  dgApprovedAt?: string | null;
  dgSignaturePreviewUrl?: string | null;
  // Legacy fallback aliases
  directorName?: string;
  directorDesignation?: string;
  approvedAt?: string | null;
  isSigned?: boolean;
  signaturePreviewUrl?: string | null;
  showQrCode?: boolean;
}

export function CertificateVisualPreview({
  recipientName,
  programmeTitle,
  trainingDuration,
  completionDate,
  serialNumber,
  campusName = 'KSG Embu Campus',
  certificateType = 'Certificate of Completion',
  headerTitle = 'KENYA SCHOOL OF GOVERNMENT',
  subtitle = 'Empowering the Public Service',
  primaryColor = '#0E5528',
  accentColor = '#C89B2B',
  sdaaName,
  sdaaDesignation,
  sdaaApprovedAt,
  sdaaSignaturePreviewUrl,
  dgName,
  dgDesignation,
  dgApprovedAt,
  dgSignaturePreviewUrl,
  directorName,
  directorDesignation,
  approvedAt = null,
  isSigned = false,
  signaturePreviewUrl = null,
  showQrCode = true,
}: CertificateVisualPreviewProps) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    if (!showQrCode) return;
    const verifyLink = `${window.location.origin}/verify/${encodeURIComponent(serialNumber || 'PREVIEW')}`;
    QRCode.toDataURL(verifyLink, { width: 120, margin: 1, color: { dark: '#0E5528', light: '#FFFFFF' } })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [serialNumber, showQrCode]);

  const effectiveSdaaName = sdaaName || 'Senior Director, Academic Affairs';
  const effectiveSdaaDesig = sdaaDesignation || 'Senior Director, Academic Affairs';
  const effectiveDgName = dgName || directorName || 'Director General, KSG';
  const effectiveDgDesig = dgDesignation || directorDesignation || 'Director General, Kenya School of Government';
  const effectiveDgSig = dgSignaturePreviewUrl || signaturePreviewUrl;
  const effectiveDgDate = dgApprovedAt || approvedAt;

  return (
    <div
      className="relative w-full aspect-[1.414/1] bg-[#FFFEFA] rounded-lg shadow-md overflow-hidden select-none p-5 sm:p-7 flex flex-col justify-between"
      style={{
        border: `4px solid ${primaryColor}`,
        boxShadow: `inset 0 0 0 6px #FFFEFA, inset 0 0 0 8px ${accentColor}`,
      }}
    >
      {/* Kenya National Accent Bar */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 flex w-36 h-1.5">
        <div className="flex-1 bg-black" />
        <div className="flex-1 bg-[#B42318]" />
        <div className="flex-1 bg-[#0F6E43]" />
      </div>

      {!isSigned ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="text-xl sm:text-3xl font-extrabold tracking-widest text-rose-700/12 -rotate-12 border-4 border-rose-700/15 px-5 py-2 rounded-lg text-center">
            {effectiveDgSig
              ? 'DIRECTOR GENERAL PREVIEW'
              : sdaaSignaturePreviewUrl
              ? 'SDAA SIGNATURE PREVIEW'
              : 'REVIEW COPY — NOT FINALIZED'}
          </span>
        </div>
      ) : null}

      {/* Header */}
      <div className="text-center pt-1">
        <img
          src="/images/ksg-logo.png"
          alt="Kenya School of Government"
          className="mx-auto h-10 sm:h-12 w-auto object-contain mb-1.5"
        />
        <h2 className="font-serif text-base sm:text-xl font-bold tracking-wide" style={{ color: primaryColor }}>
          {headerTitle}
        </h2>
        <p className="text-[10px] sm:text-xs font-bold uppercase tracking-[0.18em] mt-0.5" style={{ color: accentColor }}>
          {campusName} • {subtitle}
        </p>
        <div className="mx-auto my-2 h-px w-48" style={{ backgroundColor: accentColor }} />
        <p className="font-serif text-sm sm:text-lg font-bold uppercase tracking-wider" style={{ color: primaryColor }}>
          {certificateType}
        </p>
      </div>

      {/* Body */}
      <div className="text-center my-auto px-4">
        <p className="font-serif italic text-xs sm:text-sm text-slate-600">This is to certify that</p>
        <p
          className="font-serif text-lg sm:text-2xl font-bold uppercase tracking-wide mt-1 pb-1 border-b inline-block px-5"
          style={{ color: primaryColor, borderColor: accentColor }}
        >
          {recipientName || 'PARTICIPANT FULL NAME'}
        </p>
        <p className="text-[11px] sm:text-xs text-slate-600 mt-1.5">
          has successfully attended and fulfilled all academic and institutional requirements for the
        </p>
        <p className="text-sm sm:text-base font-bold mt-1" style={{ color: primaryColor }}>
          {programmeTitle || 'Training Programme Title'}
        </p>
        <p className="text-[10px] sm:text-xs text-slate-500 mt-1">
          Duration: <span className="font-medium text-slate-700">{trainingDuration || '—'}</span> &nbsp;|&nbsp; Completion Date:{' '}
          <span className="font-medium text-slate-700">{completionDate || '—'}</span>
        </p>
      </div>

      {/* Footer: Dual HQ Signatures (SDAA + Director General) + Gold Seal + QR */}
      <div className="grid grid-cols-12 items-end gap-2 sm:gap-3 pt-2">
        {/* Left: Senior Director, Academic Affairs */}
        <div className="col-span-4">
          <div className="h-10 sm:h-11 flex items-end justify-start pb-1">
            {sdaaSignaturePreviewUrl ? (
              <img src={sdaaSignaturePreviewUrl} alt="SDAA Signature" className="max-h-10 object-contain" />
            ) : sdaaApprovedAt || isSigned ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                <ShieldCheck className="w-3 h-3" /> SDAA Signed
              </span>
            ) : (
              <span className="text-[9px] font-semibold text-rose-600 uppercase">
                [Pending SDAA Signature]
              </span>
            )}
          </div>
          <div className="border-t pt-1" style={{ borderColor: primaryColor }}>
            <p className="text-[10px] sm:text-[11px] font-bold leading-tight truncate" style={{ color: primaryColor }}>
              {effectiveSdaaName}
            </p>
            <p className="text-[9px] text-slate-600 truncate">{effectiveSdaaDesig}</p>
            <p className="text-[8px] text-slate-400">
              {sdaaApprovedAt ? `Signed: ${sdaaApprovedAt.slice(0, 10)}` : 'Awaiting Academic Affairs'}
            </p>
          </div>
        </div>

        {/* Center Seal */}
        <div className="col-span-1 hidden sm:flex justify-center pb-2">
          {isSigned ? (
            <div
              className="flex flex-col items-center justify-center w-12 h-12 rounded-full border-2 text-center shrink-0"
              style={{ borderColor: accentColor, backgroundColor: '#FBF6E8' }}
            >
              <span className="text-[6.5px] font-bold" style={{ color: primaryColor }}>DUAL</span>
              <span className="text-[7px] font-extrabold text-emerald-700">SIGNED</span>
              <span className="text-[6px] text-slate-500">KSG HQ</span>
            </div>
          ) : null}
        </div>

        {/* Center-Right: Director General (Final Authority) */}
        <div className="col-span-5 sm:col-span-4">
          <div className="h-10 sm:h-11 flex items-end justify-start pb-1">
            {effectiveDgSig ? (
              <img src={effectiveDgSig} alt="Director General Signature" className="max-h-10 object-contain" />
            ) : isSigned ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                <ShieldCheck className="w-3 h-3" /> DG Signed
              </span>
            ) : (
              <span className="text-[9px] font-semibold text-rose-600 uppercase">
                [Pending Director General]
              </span>
            )}
          </div>
          <div className="border-t pt-1" style={{ borderColor: primaryColor }}>
            <p className="text-[10px] sm:text-[11px] font-bold leading-tight truncate" style={{ color: primaryColor }}>
              {effectiveDgName}
            </p>
            <p className="text-[9px] text-slate-600 truncate">{effectiveDgDesig}</p>
            <p className="text-[8px] text-slate-400">
              {isSigned && effectiveDgDate ? `Final Approval: ${effectiveDgDate.slice(0, 10)}` : 'Awaiting Director General'}
            </p>
          </div>
        </div>

        {/* Far-Right: QR Code */}
        <div className="col-span-3 text-right flex flex-col items-end">
          {showQrCode && qrUrl ? (
            <img
              src={qrUrl}
              alt="Verification QR Code"
              className="w-14 h-14 sm:w-16 sm:h-16 border rounded p-0.5 bg-white"
              style={{ borderColor: accentColor }}
            />
          ) : null}
          <p className="text-[8.5px] sm:text-[9.5px] font-bold mt-1 truncate max-w-full" style={{ color: primaryColor }}>
            {serialNumber || 'KSG-PREVIEW'}
          </p>
          <p className="text-[8px] text-slate-400">Verify online</p>
        </div>
      </div>
    </div>
  );
}
