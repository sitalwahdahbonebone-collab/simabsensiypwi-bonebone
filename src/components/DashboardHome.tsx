import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck2,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { exportPayrollRekapXlsx } from '../lib/excel.ts';
import { downloadSlipGajiPdf } from '../lib/pdf.ts';
import { formatPeriode, formatRupiah } from '../shared/payroll.ts';
import type {
  Employee,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
} from '../shared/types.ts';

export type NavTab =
  | 'dashboard'
  | 'attendance'
  | 'payroll'
  | 'employees'
  | 'accounts'
  | 'sheets'
  | 'firebase'
  | 'whatsapp'
  | 'settings';

interface DashboardHomeProps {
  currentUser: Employee;
  employees: Employee[];
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onNavigate: (tab: NavTab) => void;
}

export default function DashboardHome({
  currentUser,
  employees,
  settings,
  bulan,
  tahun,
  onNavigate,
}: DashboardHomeProps) {
  const isAdmin = currentUser.role === 'admin';
  const [slips, setSlips] = useState<PayrollSlip[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.getPayrollSlips({ bulan, tahun });
        if (active) setSlips(res.slips);
      } catch {
        // handled silently
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [bulan, tahun]);

  const periode = formatPeriode(bulan, tahun);

  if (!isAdmin) {
    const mySlip = slips[0];
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-800">
              {settings.namaYayasan}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
              Ahlan wa Sahlan, {currentUser.namaLengkap}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {currentUser.unit} · {currentUser.jabatan} · NIY {currentUser.niy || '-'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <CalendarCheck2 className="w-4 h-4" />
              Isi Absensi Hari Ini
            </button>
            {mySlip && (
              <button
                type="button"
                onClick={() => downloadSlipGajiPdf(mySlip, settings)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Unduh Slip PDF ({periode})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Kehadiran Tepat Waktu ({periode})</p>
            <p className="mt-1 text-2xl font-bold font-mono-num text-emerald-700">
              {loading ? '...' : `${mySlip?.attendance.jumlahAbsenTepatWaktu ?? 0} hari`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Terlambat: {mySlip?.attendance.jumlahTerlambat ?? 0}× · Ketidakhadiran:{' '}
              {mySlip?.attendance.jumlahKetidakhadiran ?? 0} hr
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Ijin / Sakit ({periode})</p>
            <p className="mt-1 text-2xl font-bold font-mono-num text-slate-900">
              {loading
                ? '...'
                : `${(mySlip?.attendance.jumlahIzin ?? 0) + (mySlip?.attendance.jumlahSakit ?? 0)} hari`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Izin: {mySlip?.attendance.jumlahIzin ?? 0} hr · Sakit:{' '}
              {mySlip?.attendance.jumlahSakit ?? 0} hr
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Total Gaji Diuangkan ({periode})</p>
            <p className="mt-1 text-2xl font-bold font-mono-num text-emerald-800">
              {loading ? '...' : formatRupiah(mySlip?.gajiDiterimaUangTunai ?? 0)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {mySlip?.keteranganBeras || '-'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ADMIN DASHBOARD
  const totalTunai = slips.reduce((a, s) => a + s.gajiDiterimaUangTunai, 0);
  const totalTepatWaktu = slips.reduce(
    (a, s) => a + s.attendance.jumlahAbsenTepatWaktu,
    0
  );
  const totalTerlambat = slips.reduce((a, s) => a + s.attendance.jumlahTerlambat, 0);
  const totalWaTerkirim = slips.filter((s) => s.whatsappStatus === 'terkirim').length;

  const units: UnitKerja[] = ['SMPIT', 'SDIT', 'TKIT', 'Yayasan'];
  const unitRows = units.map((u) => {
    const unitSlips = slips.filter((s) => s.employee.unit === u);
    const unitEmpCount = employees.filter((e) => e.unit === u).length;
    const sumGaji = unitSlips.reduce((a, s) => a + s.gajiDiterimaUangTunai, 0);
    const sumBerasKarung = unitSlips.filter((s) => s.statusBeras10Kg).length;
    return { unit: u, count: unitEmpCount, sumGaji, sumBerasKarung };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-emerald-800">
            {settings.namaYayasan}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
            Ringkasan Absensi & Penggajian — {periode}
          </h1>
          <p className="text-sm text-slate-600">
            {settings.alamatYayasan}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={slips.length === 0}
            onClick={() => exportPayrollRekapXlsx(slips, bulan, tahun, settings)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-800" />
            Download Rekap Excel
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payroll')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Kelola Penggajian
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Pegawai Aktif</span>
            <Users className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-num text-slate-900">
            {employees.filter((e) => e.aktif).length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            SMPIT, SDIT, TKIT & Pengurus Yayasan
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Absensi Tercatat ({periode})</span>
            <CalendarCheck2 className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-num text-emerald-700">
            {loading ? '...' : `${totalTepatWaktu} hr`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tepat waktu · {totalTerlambat}× keterlambatan
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Gaji Tunai ({periode})</span>
            <Wallet className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-num text-slate-900">
            {loading ? '...' : formatRupiah(totalTunai)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            + {slips.filter((s) => s.statusBeras10Kg).length} karung beras 10 Kg
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Slip Terkirim via WhatsApp</span>
            <MessageCircle className="w-4 h-4" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-num text-slate-900">
            {totalWaTerkirim} / {slips.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Siap kirim massal dari panel Penggajian
          </p>
        </div>
      </div>

      {/* Unit Breakdown Table + Quick Shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Distribusi Pegawai & Pengeluaran Gaji per Unit ({periode})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3 px-4">Unit Kerja</th>
                  <th className="py-3 px-4 text-right">Jumlah Pegawai</th>
                  <th className="py-3 px-4 text-right">Penerima Beras 10 Kg</th>
                  <th className="py-3 px-4 text-right">Total Gaji Tunai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unitRows.map((row) => (
                  <tr key={row.unit} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {row.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                      {row.count} orang
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                      {row.sumBerasKarung} karung
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-emerald-800">
                      {formatRupiah(row.sumGaji)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
            Alur Cepat Administrasi
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/30 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-slate-900">
              01. Data Master & Import Excel Pegawai
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Unduh template resmi, impor data guru, atau reset password akun.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/30 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-slate-900">
              02. Pantau & Koreksi Absensi Harian
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Rekap tepat waktu, terlambat, alpa, jam tambahan, dan jam mengganti.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('whatsapp')}
            className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/30 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-slate-900">
              03. Gateway & Log Pengiriman WhatsApp
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Atur API gateway & kirim ringkasan slip gaji ke seluruh guru.
            </p>
          </button>
        </div>
      </div>
    </div>
  );
}
