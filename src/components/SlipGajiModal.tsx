import React, { useEffect, useState } from 'react';
import { Download, MessageCircle, Printer, QrCode, ShieldCheck, X } from 'lucide-react';
import {
  generateTreasurerDigitalSignature,
  type TreasurerDigitalSignature,
} from '../lib/digitalSignature.ts';
import { downloadSlipGajiPdf } from '../lib/pdf.ts';
import {
  buildWhatsAppSlipMessage,
  formatPeriode,
  formatRupiah,
  getSafeLogoSrc,
  toWhatsAppNumber,
} from '../shared/payroll.ts';
import type { PayrollSettings, PayrollSlip } from '../shared/types.ts';

interface SlipGajiModalProps {
  slip: PayrollSlip;
  settings: PayrollSettings;
  isAdmin: boolean;
  onClose: () => void;
  onSendWhatsApp?: (slip: PayrollSlip) => void;
  sendingWa?: boolean;
}

export default function SlipGajiModal({
  slip,
  settings,
  isAdmin,
  onClose,
  onSendWhatsApp,
  sendingWa,
}: SlipGajiModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [signature, setSignature] = useState<TreasurerDigitalSignature | null>(null);
  const logoSrc = getSafeLogoSrc(settings.logoYayasan);
  useEffect(() => {
    setImgFailed(false);
  }, [logoSrc]);
  useEffect(() => {
    let active = true;
    void generateTreasurerDigitalSignature(slip, settings).then((res) => {
      if (active) setSignature(res);
    });
    return () => {
      active = false;
    };
  }, [slip, settings]);
  const periode = formatPeriode(slip.bulan, slip.tahun);

  const waUrl = `https://wa.me/${toWhatsAppNumber(slip.employee.noHp)}?text=${encodeURIComponent(
    buildWhatsAppSlipMessage(slip, settings)
  )}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-4 overflow-hidden print-only-sheet">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-slate-50 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Pratinjau Slip Gaji Resmi
            </h3>
            <p className="text-xs text-slate-500">
              {slip.employee.namaLengkap} · {periode}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void downloadSlipGajiPdf(slip, settings)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
            {isAdmin && onSendWhatsApp && (
              <button
                type="button"
                disabled={sendingWa}
                onClick={() => onSendWhatsApp(slip)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {sendingWa ? 'Mengirim...' : 'Kirim WA Otomatis'}
              </button>
            )}
            {isAdmin && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 underline whitespace-nowrap"
              >
                Buka di WA Web
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Official Sheet */}
        <div className="p-6 sm:p-8 text-slate-900 space-y-6">
          {/* Kop Yayasan */}
          <div className="flex items-center gap-4 pb-5 border-b-2 border-emerald-800">
            <div className="w-16 h-16 shrink-0 rounded-lg border border-slate-200 p-1 bg-white flex items-center justify-center overflow-hidden">
              {!imgFailed ? (
                <img
                  src={logoSrc}
                  alt={`Logo ${settings.namaYayasan}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <ShieldCheck className="w-8 h-8 text-emerald-800" />
              )}
            </div>
            <div className="flex-1 text-center sm:text-left">
              <p className="text-xs font-semibold text-emerald-800 tracking-wide uppercase">
                {settings.namaYayasan}
              </p>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 uppercase">
                {settings.namaLembaga || settings.namaYayasan}
              </h2>
              <p className="text-xs text-slate-600">
                Unit: SMPIT · SDIT · TKIT · Pengurus Yayasan — {settings.alamatYayasan}
              </p>
              {(settings.teleponYayasan || settings.emailYayasan) && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {[
                    settings.teleponYayasan ? `Telp: ${settings.teleponYayasan}` : '',
                    settings.emailYayasan ? `Email: ${settings.emailYayasan}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
            <div className="hidden sm:block text-right shrink-0">
              <p className="text-xs font-semibold text-slate-500">SLIP GAJI RESMI</p>
              <p className="text-sm font-bold text-slate-900">{periode}</p>
            </div>
          </div>

          {/* Identitas Pegawai */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Nama Lengkap</span>
              <span className="font-semibold text-slate-900 text-right">
                {slip.employee.namaLengkap}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">NIY</span>
              <span className="font-mono-num font-medium text-slate-900">
                {slip.employee.niy || '-'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Unit / Jabatan</span>
              <span className="font-medium text-slate-900 text-right">
                {slip.employee.unit} · {slip.employee.jabatan}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">TMT / Masa Kerja</span>
              <span className="font-medium text-slate-900 text-right">
                {slip.employee.tmt || '-'} ({slip.employee.masaKerja || '-'})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Pendidikan</span>
              <span className="font-medium text-slate-900 text-right">
                {slip.employee.pendidikan || '-'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Beban Mengajar</span>
              <span className="font-mono-num font-medium text-slate-900">
                {slip.employee.jpPerPekan} JP / Pekan
              </span>
            </div>
          </div>

          {/* Rekap Absensi Ringkas */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center border border-slate-200 rounded-lg p-3 bg-white">
            <div>
              <p className="text-[11px] text-slate-500">Tepat Waktu</p>
              <p className="text-sm font-bold font-mono-num text-emerald-700">
                {slip.attendance.jumlahAbsenTepatWaktu} hr
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Terlambat</p>
              <p className="text-sm font-bold font-mono-num text-amber-700">
                {slip.attendance.jumlahTerlambat}×
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Izin</p>
              <p className="text-sm font-bold font-mono-num text-slate-900">
                {slip.attendance.jumlahIzin} hr
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Sakit</p>
              <p className="text-sm font-bold font-mono-num text-slate-900">
                {slip.attendance.jumlahSakit} hr
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Ketidakhadiran</p>
              <p className="text-sm font-bold font-mono-num text-red-700">
                {slip.attendance.jumlahKetidakhadiran} hr
              </p>
            </div>
          </div>

          {/* Rincian Penghasilan & Potongan */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Penghasilan */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-emerald-800 text-white text-xs font-semibold">
                A. RINCIAN PENGHASILAN
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-600">1. Gaji Pokok</span>
                  <span className="font-mono-num font-medium text-slate-900">
                    {formatRupiah(slip.gajiPokok)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <div>
                    <p className="text-slate-600">2. Tunjangan Jabatan</p>
                    <p className="text-[11px] text-slate-400">
                      {slip.uraianTunjanganJabatan || '-'}
                    </p>
                  </div>
                  <span className="font-mono-num font-medium text-slate-900 shrink-0">
                    {formatRupiah(slip.tunjanganJabatan)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-600">3. Tunjangan Pengajar Al-Qur’an (BTHQ)</span>
                  <span className="font-mono-num font-medium text-slate-900 shrink-0">
                    {formatRupiah(slip.tunjanganBthq)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <div>
                    <p className="text-slate-600">4. Tunjangan Kinerja</p>
                    <p className="text-[11px] text-slate-400">{slip.rincianTunjanganKinerja}</p>
                  </div>
                  <span className="font-mono-num font-medium text-slate-900 shrink-0">
                    {formatRupiah(slip.tunjanganKinerja)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <div>
                    <p className="text-slate-600">5. Jam Pengganti (Penambah Gaji)</p>
                    <p className="text-[11px] text-slate-400">
                      {slip.jumlahJamPengganti} jam × {formatRupiah(slip.tarifJamPengganti)}
                    </p>
                  </div>
                  <span className="font-mono-num font-medium text-emerald-700 shrink-0">
                    {formatRupiah(slip.tunjanganJamPengganti)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2 bg-slate-50 font-semibold">
                  <span className="text-slate-800">Total Gaji Kotor</span>
                  <span className="font-mono-num text-slate-900">
                    {formatRupiah(slip.totalGajiKotor)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <div>
                    <p className="text-slate-600">6. Harga / Tunjangan Beras</p>
                    <p className="text-[11px] text-slate-400">{slip.keteranganBeras}</p>
                  </div>
                  <span className="font-mono-num font-medium text-slate-900 shrink-0">
                    {formatRupiah(slip.hargaBeras)}
                  </span>
                </div>
                <div className="px-4 py-3 flex justify-between gap-2 bg-emerald-50 font-bold">
                  <span className="text-emerald-950">Gaji Kotor + Beras (A)</span>
                  <span className="font-mono-num text-emerald-900">
                    {formatRupiah(slip.gajiKotorPlusBeras)}
                  </span>
                </div>
              </div>
            </div>

            {/* Potongan & Penerimaan Tunai */}
            <div className="border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between">
              <div>
                <div className="px-4 py-2.5 bg-amber-700 text-white text-xs font-semibold">
                  B. RINCIAN POTONGAN
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  <div className="px-4 py-2.5 flex justify-between gap-2">
                    <div>
                      <p className="text-slate-600">1. Potongan Ketidakhadiran</p>
                      <p className="text-[11px] text-slate-400">
                        {slip.attendance.jumlahKetidakhadiran} hari ×{' '}
                        {formatRupiah(settings.tarifKetidakhadiran)}
                      </p>
                    </div>
                    <span className="font-mono-num font-medium text-slate-900 shrink-0">
                      {formatRupiah(slip.potonganKetidakhadiran)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-2">
                    <div>
                      <p className="text-slate-600">2. Potongan Keterlambatan (Absen)</p>
                      <p className="text-[11px] text-slate-400">
                        {slip.attendance.jumlahTerlambat} kali ×{' '}
                        {formatRupiah(settings.tarifTerlambat)}
                      </p>
                    </div>
                    <span className="font-mono-num font-medium text-slate-900 shrink-0">
                      {formatRupiah(slip.potonganKeterlambatan)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-2">
                    <div>
                      <p className="text-slate-600">3. Potongan Sertifikasi (dari Gapok)</p>
                      <p className="text-[11px] text-slate-400">
                        {Math.round(slip.employee.persentasePotonganSertifikasi * 100)}% ×{' '}
                        {formatRupiah(slip.gajiPokok)}
                      </p>
                    </div>
                    <span className="font-mono-num font-medium text-slate-900 shrink-0">
                      {formatRupiah(slip.potonganSertifikasi)}
                    </span>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-2">
                    <div>
                      <p className="text-slate-600">4. Potongan Jam Meninggalkan</p>
                      <p className="text-[11px] text-slate-400">
                        {slip.jumlahJamMeninggalkan} jam ×{' '}
                        {formatRupiah(slip.tarifJamMeninggalkan)}
                      </p>
                    </div>
                    <span className="font-mono-num font-medium text-amber-800 shrink-0">
                      {formatRupiah(slip.potonganJamMeninggalkan)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs">
                <div className="px-4 py-2.5 flex justify-between gap-2 bg-amber-50 font-bold">
                  <span className="text-amber-950">Total Potongan (B)</span>
                  <span className="font-mono-num text-amber-900">
                    {formatRupiah(slip.totalPotongan)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2 bg-slate-50 font-semibold">
                  <span className="text-slate-700">Total Gaji (A - B)</span>
                  <span className="font-mono-num text-slate-900">
                    {formatRupiah(slip.gajiDiterima)}
                  </span>
                </div>
                {slip.statusBeras10Kg && (
                  <div className="px-4 py-2.5 flex justify-between gap-2 bg-amber-50/70">
                    <span className="text-amber-900">
                      Dikurangi Harga Beras (Dijadikan Beras 10 Kg)
                    </span>
                    <span className="font-mono-num font-semibold text-amber-900">
                      -{formatRupiah(slip.potonganKonversiBeras)}
                    </span>
                  </div>
                )}
                <div className="px-4 py-3 flex justify-between gap-2 bg-slate-900 text-white">
                  <div>
                    <p className="font-semibold">Total Gaji Yang Diuangkan</p>
                    <p className="text-[11px] text-slate-300">
                      {slip.statusBeras10Kg
                        ? 'Uang tunai + Beras dalam bentuk beras 10 Kg'
                        : 'Sudah termasuk konversi uang beras'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-bold font-mono-num">
                      {formatRupiah(slip.gajiDiterimaUangTunai)}
                    </p>
                    <p className="text-[11px] text-emerald-300">Uang Tunai</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {slip.catatanBendahara && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
              <span className="font-semibold text-slate-800">Catatan Bendahara: </span>
              {slip.catatanBendahara}
            </div>
          )}

          {/* Signatures */}
          <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-8 items-end text-xs text-slate-700">
            <div>
              <p>Penerima,</p>
              <div className="h-20" />
              <p className="font-semibold text-slate-900">{slip.employee.namaLengkap}</p>
              <p className="text-slate-500">NIY: {slip.employee.niy || '-'}</p>
            </div>
            <div className="sm:text-right flex flex-col sm:items-end">
              <p>
                {settings.kotaYayasan || 'Bone-Bone'},{' '}
                {new Date().toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
              <p className="mb-2">Bendahara Yayasan,</p>

              <div className="inline-flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-left mb-2">
                <div className="w-20 h-20 shrink-0 rounded bg-white border border-slate-200 p-1 flex items-center justify-center">
                  {signature?.qrDataUrl ? (
                    <img
                      src={signature.qrDataUrl}
                      alt={`Barcode Tanda Tangan Digital ${settings.namaBendahara}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QrCode className="w-8 h-8 text-slate-400" />
                  )}
                </div>
                <div className="space-y-0.5 max-w-[170px]">
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    Tanda Tangan Digital
                  </p>
                  <p className="text-[10px] text-slate-600 leading-snug">
                    Ditandatangani secara elektronik oleh Bendahara Yayasan.
                  </p>
                  <p className="text-[10px] font-mono-num font-semibold text-slate-800 pt-0.5 break-all">
                    {signature?.verificationCode || 'TTE-AWB-MEMUAT'}
                  </p>
                </div>
              </div>

              <p className="font-semibold text-slate-900">{settings.namaBendahara}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
