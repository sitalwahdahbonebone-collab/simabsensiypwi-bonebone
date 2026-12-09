import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  MessageCircle,
  Search,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { exportPayrollRekapXlsx } from '../lib/excel.ts';
import { downloadSlipGajiPdf } from '../lib/pdf.ts';
import {
  formatPeriode,
  formatRupiah,
  NAMA_BULAN_ID,
} from '../shared/payroll.ts';
import type {
  Employee,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
} from '../shared/types.ts';
import SlipGajiModal from './SlipGajiModal.tsx';

interface PayrollPageProps {
  currentUser: Employee;
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onChangePeriode: (bulan: number, tahun: number) => void;
}

const UNIT_FILTERS: Array<'Semua' | UnitKerja> = [
  'Semua',
  'SMPIT',
  'SDIT',
  'TKIT',
  'Yayasan',
];

export default function PayrollPage({
  currentUser,
  settings,
  bulan,
  tahun,
  onChangePeriode,
}: PayrollPageProps) {
  const isAdmin = currentUser.role === 'admin';
  const [slips, setSlips] = useState<PayrollSlip[]>([]);
  const [loading, setLoading] = useState(true);
  const [unitFilter, setUnitFilter] = useState<'Semua' | UnitKerja>('Semua');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [sendingSingleId, setSendingSingleId] = useState<string | null>(null);
  const [selectedSlip, setSelectedSlip] = useState<PayrollSlip | null>(null);

  // Override modal for Admin (Catatan Bendahara)
  const [overrideTarget, setOverrideTarget] = useState<PayrollSlip | null>(null);
  const [catatanBendahara, setCatatanBendahara] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  async function loadSlips() {
    setLoading(true);
    try {
      const res = await api.getPayrollSlips({
        bulan,
        tahun,
        unit: isAdmin ? unitFilter : undefined,
      });
      setSlips(res.slips);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data penggajian.',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSlips();
  }, [bulan, tahun, unitFilter]);

  const filteredSlips = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return slips;
    return slips.filter(
      (s) =>
        s.employee.namaLengkap.toLowerCase().includes(q) ||
        s.employee.niy.toLowerCase().includes(q) ||
        s.employee.jabatan.toLowerCase().includes(q)
    );
  }, [slips, search]);

  const totals = useMemo(() => {
    return filteredSlips.reduce(
      (acc, s) => {
        acc.gajiKotorBeras += s.gajiKotorPlusBeras;
        acc.totalPotongan += s.totalPotongan;
        acc.totalTunai += s.gajiDiterimaUangTunai;
        acc.beras10KgCount += s.statusBeras10Kg ? 1 : 0;
        acc.waSentCount += s.whatsappStatus === 'terkirim' ? 1 : 0;
        return acc;
      },
      {
        gajiKotorBeras: 0,
        totalPotongan: 0,
        totalTunai: 0,
        beras10KgCount: 0,
        waSentCount: 0,
      }
    );
  }, [filteredSlips]);

  async function handleGeneratePayroll() {
    setGenerating(true);
    setToast(null);
    try {
      const res = await api.generatePayroll(bulan, tahun, true);
      setToast({ type: 'ok', text: res.message });
      await loadSlips();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses penggajian.',
      });
    } finally {
      setGenerating(false);
    }
  }

  async function handleSendBulkWhatsApp() {
    if (filteredSlips.length === 0) return;
    setSendingBulk(true);
    setToast(null);
    try {
      const ids = filteredSlips.map((s) => s.employee.id);
      const res = await api.sendWhatsAppSlips(bulan, tahun, ids);
      setToast({
        type: 'ok',
        text: `Pengiriman WhatsApp selesai: ${res.summary.terkirim} terkirim, ${res.summary.menunggu} menunggu konfigurasi, ${res.summary.gagal} gagal.`,
      });
      await loadSlips();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim slip gaji via WhatsApp.',
      });
    } finally {
      setSendingBulk(false);
    }
  }

  async function handleSendSingleWhatsApp(slip: PayrollSlip) {
    setSendingSingleId(slip.employee.id);
    setToast(null);
    try {
      const res = await api.sendWhatsAppSlips(bulan, tahun, [slip.employee.id]);
      const log = res.logs[0];
      setToast({
        type: log?.status === 'gagal' ? 'err' : 'ok',
        text: `${slip.employee.namaLengkap}: ${log?.responseDetail || 'Diproses'}`,
      });
      await loadSlips();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim WhatsApp.',
      });
    } finally {
      setSendingSingleId(null);
    }
  }

  function openOverrideModal(slip: PayrollSlip) {
    setOverrideTarget(slip);
    setCatatanBendahara(slip.catatanBendahara || '');
  }

  async function handleSaveOverride(e: React.FormEvent) {
    e.preventDefault();
    if (!overrideTarget) return;
    setSavingOverride(true);
    try {
      await api.savePayrollOverride({
        employeeId: overrideTarget.employee.id,
        bulan,
        tahun,
        catatanBendahara,
      });
      setToast({
        type: 'ok',
        text: `Catatan bendahara untuk ${overrideTarget.employee.namaLengkap} disimpan.`,
      });
      setOverrideTarget(null);
      await loadSlips();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan catatan.',
      });
    } finally {
      setSavingOverride(false);
    }
  }

  // --- EMPLOYEE SELF-SERVICE VIEW ---
  if (!isAdmin) {
    const mySlip = slips[0];
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              Slip Gaji Saya
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Periode {formatPeriode(bulan, tahun)} · {currentUser.namaLengkap}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={bulan}
              onChange={(e) => onChangePeriode(Number(e.target.value), tahun)}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
            >
              {NAMA_BULAN_ID.map((n, i) => (
                <option key={n} value={i + 1}>
                  {n}
                </option>
              ))}
            </select>
            <select
              value={tahun}
              onChange={(e) => onChangePeriode(bulan, Number(e.target.value))}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white font-mono-num"
            >
              {[2025, 2026, 2027].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading || !mySlip ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Memuat rincian slip gaji...
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Gaji Kotor + Beras (A)</p>
                <p className="mt-1 text-xl font-bold font-mono-num text-slate-900">
                  {formatRupiah(mySlip.gajiKotorPlusBeras)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Harga Beras: {formatRupiah(mySlip.hargaBeras)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Total Potongan (B)</p>
                <p className="mt-1 text-xl font-bold font-mono-num text-amber-700">
                  {formatRupiah(mySlip.totalPotongan)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {mySlip.statusBeras10Kg
                    ? `Pot. Konversi Beras 10 Kg: -${formatRupiah(mySlip.potonganKonversiBeras)}`
                    : 'Tidak hadir, telat, sertifikasi, jam meninggalkan'}
                </p>
              </div>
              <div className="bg-emerald-900 text-white rounded-xl p-5">
                <p className="text-xs text-emerald-200">Total Gaji Yang Diuangkan</p>
                <p className="mt-1 text-2xl font-bold font-mono-num">
                  {formatRupiah(mySlip.gajiDiterimaUangTunai)}
                </p>
                <p className="text-xs text-emerald-200 mt-1">
                  {mySlip.statusBeras10Kg
                    ? 'Sudah dikurangi harga beras (plus Beras 10 Kg)'
                    : 'Sudah termasuk konversi uang beras'}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Dokumen Slip Gaji Resmi ({formatPeriode(bulan, tahun)})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Status:{' '}
                  {mySlip.statusFinal === 'final'
                    ? 'Sudah Difinalisasi Bendahara'
                    : 'Estimasi Berjalan (Otomatis dari Absensi)'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSlip(mySlip)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  Lihat & Cetak Slip
                </button>
                <button
                  type="button"
                  onClick={() => downloadSlipGajiPdf(mySlip, settings)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Unduh Slip PDF
                </button>
              </div>
            </div>
          </div>
        )}

        {selectedSlip && (
          <SlipGajiModal
            slip={selectedSlip}
            settings={settings}
            isAdmin={false}
            onClose={() => setSelectedSlip(null)}
          />
        )}
      </div>
    );
  }

  // --- ADMIN / BENDAHARA VIEW ---
  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Penggajian, Rekap Excel & Slip PDF
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Periode {formatPeriode(bulan, tahun)} · Perhitungan otomatis dari rekap absensi bulanan
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bulan}
            onChange={(e) => onChangePeriode(Number(e.target.value), tahun)}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
          >
            {NAMA_BULAN_ID.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
          <select
            value={tahun}
            onChange={(e) => onChangePeriode(bulan, Number(e.target.value))}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white font-mono-num"
          >
            {[2025, 2026, 2027].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={generating}
            onClick={handleGeneratePayroll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Calculator className="w-4 h-4 text-emerald-800" />
            {generating ? 'Memproses...' : 'Proses & Finalisasi Gaji'}
          </button>
          <button
            type="button"
            disabled={filteredSlips.length === 0}
            onClick={() => exportPayrollRekapXlsx(filteredSlips, bulan, tahun, settings)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Download Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={sendingBulk || filteredSlips.length === 0}
            onClick={handleSendBulkWhatsApp}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {sendingBulk ? 'Mengirim Massal...' : 'Kirim Semua ke WhatsApp'}
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm flex items-center justify-between gap-4 ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Gaji Kotor + Beras (A)</p>
          <p className="mt-1 text-lg font-bold font-mono-num text-slate-900">
            {formatRupiah(totals.gajiKotorBeras)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{filteredSlips.length} pegawai</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Potongan (B)</p>
          <p className="mt-1 text-lg font-bold font-mono-num text-amber-700">
            {formatRupiah(totals.totalPotongan)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Tidak hadir, telat, sertifikasi, jam meninggalkan
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Gaji Diuangkan (Tunai)</p>
          <p className="mt-1 text-lg font-bold font-mono-num text-emerald-800">
            {formatRupiah(totals.totalTunai)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            + {totals.beras10KgCount} karung beras 10 Kg
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Status Pengiriman WhatsApp</p>
          <p className="mt-1 text-lg font-bold font-mono-num text-slate-900">
            {totals.waSentCount} / {filteredSlips.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Slip gaji terkirim ke WA pegawai</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {UNIT_FILTERS.map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => setUnitFilter(u)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                unitFilter === u
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {u}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pegawai atau NIY..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Payroll Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">Pegawai & Unit</th>
                <th className="py-3 px-3 text-center">Absen (TW/Tlb/Abs)</th>
                <th className="py-3 px-3 text-right">Gaji Kotor + Beras (A)</th>
                <th className="py-3 px-3 text-right">Potongan (B)</th>
                <th className="py-3 px-3 text-right">Pot. Beras 10 Kg</th>
                <th className="py-3 px-3 text-right">Diuangkan (Tunai)</th>
                <th className="py-3 px-3">Status WA</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Menghitung rekap gaji...
                  </td>
                </tr>
              ) : filteredSlips.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Tidak ada data penggajian pada filter ini.
                  </td>
                </tr>
              ) : (
                filteredSlips.map((slip) => (
                  <tr key={slip.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 text-sm">
                        {slip.employee.namaLengkap}
                      </p>
                      <p className="text-slate-500">
                        {slip.employee.unit} · {slip.employee.jabatan}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-center font-mono-num whitespace-nowrap">
                      <span className="text-emerald-700 font-semibold">
                        {slip.attendance.jumlahAbsenTepatWaktu}
                      </span>{' '}
                      /{' '}
                      <span className="text-amber-700 font-semibold">
                        {slip.attendance.jumlahTerlambat}
                      </span>{' '}
                      /{' '}
                      <span className="text-red-700 font-semibold">
                        {slip.attendance.jumlahKetidakhadiran}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <p className="font-mono-num font-semibold text-slate-900">
                        {formatRupiah(slip.gajiKotorPlusBeras)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Harga Beras: {formatRupiah(slip.hargaBeras)}
                        {slip.tunjanganJamPengganti > 0
                          ? ` · Pengganti: +${formatRupiah(slip.tunjanganJamPengganti)}`
                          : ''}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <p className="font-mono-num text-amber-700 font-semibold">
                        {formatRupiah(slip.totalPotongan)}
                      </p>
                      {slip.potonganJamMeninggalkan > 0 && (
                        <p className="text-[11px] text-slate-400">
                          Meninggalkan: -{formatRupiah(slip.potonganJamMeninggalkan)}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      {slip.statusBeras10Kg ? (
                        <span className="text-amber-800 font-semibold">
                          -{formatRupiah(slip.potonganKonversiBeras)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Rp 0 (Uang)</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <p className="font-mono-num text-sm font-bold text-emerald-800">
                        {formatRupiah(slip.gajiDiterimaUangTunai)}
                      </p>
                      {slip.statusFinal === 'final' && (
                        <p className="text-[11px] text-emerald-700 inline-flex items-center gap-0.5">
                          <CheckCircle2 className="w-3 h-3" /> Final
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {slip.whatsappStatus === 'terkirim' ? (
                        <span className="text-emerald-700 font-semibold">Terkirim</span>
                      ) : slip.whatsappStatus === 'gagal' ? (
                        <span className="text-red-700 font-semibold">Gagal</span>
                      ) : slip.whatsappStatus === 'menunggu' ? (
                        <span className="text-amber-700 font-semibold">Menunggu</span>
                      ) : (
                        <span className="text-slate-400">Belum dikirim</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openOverrideModal(slip)}
                          title="Catatan Bendahara"
                          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                        >
                          <SlidersHorizontal className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedSlip(slip)}
                          title="Lihat Slip Gaji"
                          className="p-1.5 text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-md cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadSlipGajiPdf(slip, settings)}
                          title="Unduh Slip PDF"
                          className="p-1.5 text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-md cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={sendingSingleId === slip.employee.id}
                          onClick={() => handleSendSingleWhatsApp(slip)}
                          title="Kirim ke WhatsApp"
                          className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Catatan Bendahara Modal */}
      {overrideTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Catatan Bendahara Slip Gaji
              </h3>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOverride} className="p-5 space-y-4 text-xs">
              <p className="text-slate-600">
                Pegawai:{' '}
                <strong className="text-slate-900">
                  {overrideTarget.employee.namaLengkap}
                </strong>
              </p>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Catatan Bendahara (tampil di slip gaji)
                </label>
                <textarea
                  rows={3}
                  value={catatanBendahara}
                  onChange={(e) => setCatatanBendahara(e.target.value)}
                  placeholder="Catatan tambahan opsional..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOverrideTarget(null)}
                  className="px-3.5 py-2 font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingOverride}
                  className="px-4 py-2 font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
                >
                  {savingOverride ? 'Menyimpan...' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Slip Gaji Modal */}
      {selectedSlip && (
        <SlipGajiModal
          slip={selectedSlip}
          settings={settings}
          isAdmin={isAdmin}
          sendingWa={sendingSingleId === selectedSlip.employee.id}
          onSendWhatsApp={handleSendSingleWhatsApp}
          onClose={() => setSelectedSlip(null)}
        />
      )}
    </div>
  );
}
