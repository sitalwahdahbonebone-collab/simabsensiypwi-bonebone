import QRCode from 'qrcode';
import { formatPeriode, formatRupiah } from '../shared/payroll.ts';
import type { PayrollSettings, PayrollSlip } from '../shared/types.ts';

export interface TreasurerDigitalSignature {
  verificationCode: string;
  qrPayload: string;
  qrDataUrl: string;
  signedAtLabel: string;
}

function fallbackHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`.slice(0, 12).toUpperCase();
}

async function computeVerificationHash(canonical: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(canonical);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 12)
        .toUpperCase();
      return hex;
    }
  } catch {
    // Fallback below if crypto.subtle is unavailable
  }
  return fallbackHashHex(canonical);
}

export async function generateTreasurerDigitalSignature(
  slip: PayrollSlip,
  settings: PayrollSettings
): Promise<TreasurerDigitalSignature> {
  const periode = formatPeriode(slip.bulan, slip.tahun);
  const namaBendahara = (settings.namaBendahara || 'Bendahara Yayasan').trim();
  const namaYayasan = (settings.namaYayasan || 'YPWI Luwu Utara').trim();
  const namaLembaga = (settings.namaLembaga || namaYayasan).trim();

  const canonical = [
    slip.id,
    slip.bulan,
    slip.tahun,
    slip.employee.id,
    slip.employee.niy || '-',
    slip.employee.namaLengkap,
    slip.tunjanganJamPengganti,
    slip.potonganJamMeninggalkan,
    slip.gajiDiterima,
    slip.gajiDiterimaUangTunai,
    namaBendahara,
    namaYayasan,
  ].join('|');

  const shortHash = await computeVerificationHash(canonical);
  const verificationCode = `TTE-AWB-${shortHash}`;

  const qrPayload = [
    'SAH - TANDA TANGAN DIGITAL SLIP GAJI',
    `Kode Verifikasi: ${verificationCode}`,
    `Lembaga: ${namaYayasan} (${namaLembaga})`,
    `Penandatangan: ${namaBendahara} (Bendahara Yayasan)`,
    `Periode: ${periode}`,
    `Penerima: ${slip.employee.namaLengkap}`,
    `NIY: ${slip.employee.niy || '-'} | Unit: ${slip.employee.unit}`,
    `Total Gaji (A-B): ${formatRupiah(slip.gajiDiterima)}`,
    `Gaji Diuangkan: ${formatRupiah(slip.gajiDiterimaUangTunai)}`,
    `ID Slip: ${slip.id}`,
  ].join('\n');

  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });

  const signedAtLabel = new Date(slip.generatedAt || Date.now()).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return {
    verificationCode,
    qrPayload,
    qrDataUrl,
    signedAtLabel,
  };
}
