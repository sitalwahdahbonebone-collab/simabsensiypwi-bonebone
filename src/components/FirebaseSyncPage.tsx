import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth, firebaseProjectMeta } from '../firebase.ts';
import type { FirestoreErrorInfo } from '../firebase.ts';
import { api } from '../lib/api.ts';
import {
  fetchFirestoreCounts,
  subscribeFirestorePreview,
  syncAllWorkspaceToFirestore,
} from '../lib/firestoreSync.ts';
import type {
  FirestoreLiveCounts,
  FirestorePreviewEmployee,
  FirestorePreviewSlip,
} from '../lib/firestoreSync.ts';
import { firebaseGoogleSignIn, googleSignOut } from '../lib/googleWorkspaceAuth.ts';
import { formatPeriode, formatRupiah, NAMA_BULAN_ID } from '../shared/payroll.ts';
import type { Employee, PayrollSettings } from '../shared/types.ts';
import GoogleSignInButton from './GoogleSignInButton.tsx';

interface FirebaseSyncPageProps {
  employees: Employee[];
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onChangePeriode: (bulan: number, tahun: number) => void;
}

function parseFirestoreErrorMessage(err: unknown): {
  title: string;
  detail: string;
  upgradeUrl?: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  let info: Partial<FirestoreErrorInfo> | null = null;
  try {
    info = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
  } catch {
    info = null;
  }

  const msg = info?.error || raw;
  if (msg.includes('Quota exceeded') || msg.includes('Free daily')) {
    return {
      title: 'Kuota Harian Firestore Tercapai',
      detail:
        'Batas gratis harian Cloud Firestore telah tercapai dan akan direset pada pergantian hari (midnight Pacific).',
      upgradeUrl: `https://console.firebase.google.com/project/${firebaseProjectMeta.projectId}/firestore/databases/${firebaseProjectMeta.firestoreDatabaseId}/data?openUpgradeDialog=true`,
    };
  }
  if (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED')
  ) {
    return {
      title: 'Akses Firestore Ditolak',
      detail:
        'Pastikan Anda masuk menggunakan akun Google admin terverifikasi (sitalwahdahbonebone@gmail.com) sesuai aturan keamanan Cloud Firestore.',
    };
  }
  return {
    title: 'Gagal Memproses Operasi Firestore',
    detail: msg,
  };
}

export default function FirebaseSyncPage({
  employees,
  settings,
  bulan,
  tahun,
  onChangePeriode,
}: FirebaseSyncPageProps) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [refreshingCounts, setRefreshingCounts] = useState(false);
  const [counts, setCounts] = useState<FirestoreLiveCounts>({
    employees: 0,
    attendance: 0,
    payrollSlips: 0,
  });
  const [previewEmployees, setPreviewEmployees] = useState<FirestorePreviewEmployee[]>([]);
  const [previewSlips, setPreviewSlips] = useState<FirestorePreviewSlip[]>([]);

  const [notice, setNotice] = useState<{
    type: 'ok' | 'err';
    title: string;
    detail: string;
    upgradeUrl?: string;
  } | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const refreshCounts = useCallback(async () => {
    if (!auth.currentUser) return;
    setRefreshingCounts(true);
    try {
      const next = await fetchFirestoreCounts();
      setCounts(next);
    } catch (err) {
      const parsed = parseFirestoreErrorMessage(err);
      setNotice({ type: 'err', ...parsed });
    } finally {
      setRefreshingCounts(false);
    }
  }, []);

  // Auth-gated live Firestore subscription with proper cleanup
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setPreviewEmployees([]);
      setPreviewSlips([]);
      setCounts({ employees: 0, attendance: 0, payrollSlips: 0 });
      return;
    }

    void refreshCounts();
    const unsubscribe = subscribeFirestorePreview({
      onEmployees: (rows) => setPreviewEmployees(rows),
      onSlips: (rows) => setPreviewSlips(rows),
      onError: (err) => {
        const parsed = parseFirestoreErrorMessage(err);
        setNotice({ type: 'err', ...parsed });
      },
    });
    return unsubscribe;
  }, [authReady, firebaseUser, refreshCounts]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setNotice(null);
    try {
      await firebaseGoogleSignIn();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      setNotice({
        type: 'err',
        title: 'Autentikasi Google Gagal',
        detail: msg,
      });
    } finally {
      setSigningIn(false);
    }
  }

  async function handleGoogleSignOut() {
    setNotice(null);
    await googleSignOut();
  }

  async function handleSyncAll() {
    if (!firebaseUser) return;
    setSyncing(true);
    setNotice(null);
    try {
      const [attRes, slipRes] = await Promise.all([
        api.getAttendance({ bulan, tahun }),
        api.getPayrollSlips({ bulan, tahun }),
      ]);

      const summary = await syncAllWorkspaceToFirestore({
        settings,
        employees,
        attendance: attRes.records,
        slips: slipRes.slips,
      });

      await refreshCounts();
      setNotice({
        type: 'ok',
        title: `Sinkronisasi Cloud Firestore Berhasil (${formatPeriode(bulan, tahun)})`,
        detail: `${summary.employeesSynced} data pegawai, ${summary.attendanceSynced} catatan absensi, ${summary.slipsSynced} slip gaji, dan pengaturan yayasan berhasil disimpan ke Cloud Firestore.`,
      });
    } catch (err) {
      const parsed = parseFirestoreErrorMessage(err);
      setNotice({ type: 'err', ...parsed });
    } finally {
      setSyncing(false);
    }
  }

  const tahunOptions = [tahun - 1, tahun, tahun + 1];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800">
            <Database className="w-4 h-4" />
            <span>Cloud Firestore Backup & Sinkronisasi Real-Time</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            Integrasi Firebase Cloud Firestore — {settings.namaLembaga}
          </h1>
          <p className="text-xs text-slate-600">
            Proyek: <span className="font-mono font-semibold">{firebaseProjectMeta.projectId}</span>{' '}
            · Wilayah: <span className="font-semibold">asia-southeast1</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bulan}
            onChange={(e) => onChangePeriode(Number(e.target.value), tahun)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
          >
            {NAMA_BULAN_ID.map((nama, idx) => (
              <option key={nama} value={idx + 1}>
                {nama}
              </option>
            ))}
          </select>
          <select
            value={tahun}
            onChange={(e) => onChangePeriode(bulan, Number(e.target.value))}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
          >
            {tahunOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`rounded-xl border p-4 flex items-start gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          )}
          <div className="text-xs space-y-1 flex-1">
            <p className="font-bold">{notice.title}</p>
            <p>{notice.detail}</p>
            {notice.upgradeUrl && (
              <a
                href={notice.upgradeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block font-semibold underline"
              >
                Buka Konsol Firebase Firestore
              </a>
            )}
          </div>
        </div>
      )}

      {/* Auth Gate Card */}
      {!authReady ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Memeriksa sesi autentikasi Firebase...
        </div>
      ) : !firebaseUser ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-4 h-4" />
              <span>Autentikasi Google Diperlukan</span>
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Masuk dengan Akun Google Admin Yayasan
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Untuk menjaga keamanan data pegawai dan penggajian, sinkronisasi ke Cloud Firestore
              hanya diizinkan bagi akun Google admin terverifikasi (
              <span className="font-semibold">sitalwahdahbonebone@gmail.com</span>). File foto selfie
              dan logo base64 tetap disimpan aman di server lokal tanpa membebani kuota dokumen
              Firestore.
            </p>
          </div>
          <div className="shrink-0">
            <GoogleSignInButton
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              label={signingIn ? 'Menghubungkan...' : 'Masuk dengan Google'}
            />
          </div>
        </div>
      ) : (
        <>
          {/* Connected Action Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 font-bold text-sm flex items-center justify-center shrink-0">
                {(firebaseUser.displayName || firebaseUser.email || 'A').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">
                  {firebaseUser.displayName || 'Admin Google'}
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {firebaseUser.email} · Terhubung ke Cloud Firestore
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={refreshCounts}
                disabled={refreshingCounts}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingCounts ? 'animate-spin' : ''}`} />
                Segarkan
              </button>
              <button
                type="button"
                onClick={handleSyncAll}
                disabled={syncing}
                className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <CloudUpload className="w-4 h-4" />
                {syncing
                  ? 'Menyinkronkan...'
                  : `Sinkronkan Periode ${formatPeriode(bulan, tahun)}`}
              </button>
              <button
                type="button"
                onClick={handleGoogleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Google
              </button>
            </div>
          </div>

          {/* 3 Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Dokumen Pegawai di Cloud</p>
              <p className="mt-1 text-2xl font-bold font-mono-num text-slate-900">
                {counts.employees}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Data lokal siap sinkron: {employees.length} pegawai
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Dokumen Absensi di Cloud</p>
              <p className="mt-1 text-2xl font-bold font-mono-num text-emerald-700">
                {counts.attendance}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Metadata hadir, jarak GPS & status foto selfie
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Slip Gaji di Cloud</p>
              <p className="mt-1 text-2xl font-bold font-mono-num text-slate-900">
                {counts.payrollSlips}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Sinkron real-time periode {formatPeriode(bulan, tahun)}
              </p>
            </div>
          </div>

          {/* Live Preview Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Pratinjau Cloud: Master Pegawai (Maks. 30)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4">Nama Lengkap</th>
                      <th className="py-2.5 px-4">Unit</th>
                      <th className="py-2.5 px-4">Jabatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-6 px-4 text-center text-slate-400">
                          Belum ada data pegawai di Cloud Firestore. Klik Sinkronkan untuk mengunggah.
                        </td>
                      </tr>
                    ) : (
                      previewEmployees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {emp.namaLengkap}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{emp.unit}</td>
                          <td className="py-2.5 px-4 text-slate-600">{emp.jabatan || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Pratinjau Cloud: Slip Gaji (Maks. 30)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4">Pegawai</th>
                      <th className="py-2.5 px-4">Periode</th>
                      <th className="py-2.5 px-4 text-right">Diterima Tunai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewSlips.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-6 px-4 text-center text-slate-400">
                          Belum ada slip gaji di Cloud Firestore. Klik Sinkronkan untuk mengunggah.
                        </td>
                      </tr>
                    ) : (
                      previewSlips.map((slip) => (
                        <tr key={slip.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {slip.employeeName}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">
                            {formatPeriode(slip.bulan, slip.tahun)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-emerald-800">
                            {formatRupiah(slip.gajiDiterimaUangTunai)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
