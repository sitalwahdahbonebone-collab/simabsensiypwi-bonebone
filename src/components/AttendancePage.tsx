import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarCheck2,
  Camera,
  Clock,
  FileText,
  Image as ImageIcon,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  calculateDistanceMeters,
  formatPeriode,
  getMinCheckOutTimeForDate,
  getWorkHoursForUnit,
  NAMA_BULAN_ID,
  summarizeAttendanceForMonth,
  UNIT_KERJA_ORDER,
} from '../shared/payroll.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Employee,
  PayrollSettings,
  UnitKerja,
} from '../shared/types.ts';

interface AttendancePageProps {
  currentUser: Employee;
  employees: Employee[];
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onChangePeriode: (bulan: number, tahun: number) => void;
}

const STATUS_META: Record<
  AttendanceStatus,
  { label: string; textClass: string; bgClass: string }
> = {
  tepat_waktu: {
    label: 'Tepat Waktu',
    textClass: 'text-emerald-800',
    bgClass: 'bg-emerald-50 border-emerald-200',
  },
  terlambat: {
    label: 'Terlambat',
    textClass: 'text-amber-800',
    bgClass: 'bg-amber-50 border-amber-200',
  },
  sakit: {
    label: 'Sakit',
    textClass: 'text-sky-800',
    bgClass: 'bg-sky-50 border-sky-200',
  },
  izin: {
    label: 'Izin',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100 border-slate-300',
  },
  alpa: {
    label: 'Alpa / Tidak Hadir',
    textClass: 'text-red-800',
    bgClass: 'bg-red-50 border-red-200',
  },
};

function getCurrentWitaStrings(): { dateStr: string; timeStr: string; fullTimeStr: string } {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const fullTimeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  return { dateStr, timeStr, fullTimeStr };
}

export default function AttendancePage({
  currentUser,
  employees,
  settings,
  bulan,
  tahun,
  onChangePeriode,
}: AttendancePageProps) {
  const isAdmin = currentUser.role === 'admin';
  const [clock, setClock] = useState(getCurrentWitaStrings);

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [unitFilter, setUnitFilter] = useState<'Semua' | UnitKerja>('Semua');
  const [employeeFilter, setEmployeeFilter] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Pegawai tabs: 'absen' (GPS + Selfie auto) or 'izin_sakit'
  const [pegawaiTab, setPegawaiTab] = useState<'absen' | 'izin_sakit'>('absen');

  // Geolocation state
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [catatanAbsen, setCatatanAbsen] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Selfie camera state (live camera only)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [selfieDataUrl, setSelfieDataUrl] = useState<string>('');
  const [selfieCapturedAt, setSelfieCapturedAt] = useState<string>('');

  // Photo preview modal
  const [photoModalRecord, setPhotoModalRecord] = useState<AttendanceRecord | null>(null);

  // Izin / Sakit form state
  const [izinTanggal, setIzinTanggal] = useState(clock.dateStr);
  const [izinJenis, setIzinJenis] = useState<'izin' | 'sakit'>('izin');
  const [izinCatatan, setIzinCatatan] = useState('');

  // Admin manual form state
  const [targetEmpId, setTargetEmpId] = useState<string>(currentUser.id);
  const [adminTanggal, setAdminTanggal] = useState<string>(clock.dateStr);
  const [adminJamMasuk, setAdminJamMasuk] = useState<string>('07:05');
  const [adminJamPulang, setAdminJamPulang] = useState<string>('14:35');
  const [adminStatus, setAdminStatus] = useState<AttendanceStatus>('tepat_waktu');
  const [adminCatatan, setAdminCatatan] = useState<string>('');
  const [submittingAdmin, setSubmittingAdmin] = useState(false);

  // Live clock tick
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(getCurrentWitaStrings());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Browser tidak mendukung akses kamera langsung. Gunakan browser yang mendukung kamera untuk mengambil selfie.'
      );
      return;
    }
    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Kamera tidak dapat dibuka atau izin kamera ditolak. Mohon izinkan akses kamera pada browser untuk mengambil foto selfie.'
      );
    }
  }

  function captureSelfieFromVideo() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const maxWidth = 480;
    const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Mirror horizontally so selfie matches natural front-camera preview
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    setSelfieDataUrl(dataUrl);
    setSelfieCapturedAt(getCurrentWitaStrings().fullTimeStr);
    stopCameraStream();
  }

  function fetchGpsLocation() {
    if (!navigator.geolocation) {
      setGpsError('Perangkat/browser tidak mendukung deteksi lokasi GPS.');
      return;
    }
    setGpsLoading(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Izin lokasi ditolak. Aktifkan GPS / izin lokasi pada browser untuk melakukan absensi.'
            : 'Gagal mendeteksi lokasi GPS. Pastikan GPS aktif dan coba lagi.'
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }

  useEffect(() => {
    if (!isAdmin) {
      fetchGpsLocation();
    }
  }, [isAdmin]);

  async function loadAttendance() {
    setLoading(true);
    try {
      const res = await api.getAttendance({
        bulan,
        tahun,
        unit: isAdmin ? unitFilter : undefined,
        employeeId: isAdmin && employeeFilter ? employeeFilter : undefined,
      });
      setRecords(res.records);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat absensi.',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAttendance();
  }, [bulan, tahun, unitFilter, employeeFilter]);

  const employeeMap = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => map.set(e.id, e));
    return map;
  }, [employees]);

  const monthlySummary = useMemo(() => {
    const targetId = isAdmin && employeeFilter ? employeeFilter : currentUser.id;
    return summarizeAttendanceForMonth(records, targetId, bulan, tahun, settings);
  }, [records, isAdmin, employeeFilter, currentUser.id, bulan, tahun, settings]);

  const adminUnitSummaries = useMemo(() => {
    if (!isAdmin) return [];
    return employees
      .filter((e) => e.aktif && (unitFilter === 'Semua' || e.unit === unitFilter))
      .map((emp) => ({
        emp,
        sum: summarizeAttendanceForMonth(records, emp.id, bulan, tahun, settings),
      }));
  }, [isAdmin, employees, unitFilter, records, bulan, tahun, settings]);

  const todayRecord = useMemo(() => {
    return records.find(
      (r) => r.employeeId === currentUser.id && r.tanggal === clock.dateStr
    );
  }, [records, currentUser.id, clock.dateStr]);

  const distanceMeter = useMemo(() => {
    if (!gpsCoords) return null;
    return calculateDistanceMeters(
      gpsCoords.lat,
      gpsCoords.lng,
      settings.lokasiLat,
      settings.lokasiLng
    );
  }, [gpsCoords, settings.lokasiLat, settings.lokasiLng]);

  const withinRadius =
    !settings.wajibLokasiAbsensi ||
    (distanceMeter !== null && distanceMeter <= settings.lokasiRadiusMeter);

  const hasRequiredSelfie = Boolean(selfieDataUrl);

  const currentUnitHours = getWorkHoursForUnit(settings, currentUser.unit);
  const activeFilterUnitHours =
    unitFilter !== 'Semua' ? getWorkHoursForUnit(settings, unitFilter) : null;
  const selectedAdminEmp = employeeMap.get(targetEmpId);
  const selectedAdminUnitHours = selectedAdminEmp
    ? getWorkHoursForUnit(settings, selectedAdminEmp.unit)
    : null;

  const checkOutRule = getMinCheckOutTimeForDate(
    clock.dateStr,
    settings,
    currentUser.unit
  );
  const canCheckOutTime = clock.timeStr >= checkOutRule.minTime;

  async function handleAutoCheck(action: 'checkin' | 'checkout') {
    setToast(null);
    if (settings.wajibLokasiAbsensi && !gpsCoords) {
      setToast({
        type: 'err',
        text: 'Lokasi GPS belum terdeteksi. Klik "Perbarui Lokasi GPS" terlebih dahulu.',
      });
      return;
    }
    if (!selfieDataUrl) {
      setToast({
        type: 'err',
        text: 'Foto selfie langsung melalui kamera wajib diambil sebelum melakukan absen masuk maupun absen keluar.',
      });
      return;
    }
    setSubmittingAction(true);
    try {
      const res = (await api.saveAttendance({
        action,
        latitude: gpsCoords?.lat,
        longitude: gpsCoords?.lng,
        fotoSelfie: selfieDataUrl || undefined,
        catatan: catatanAbsen,
      })) as { record: AttendanceRecord; message?: string };
      setToast({
        type: 'ok',
        text: res.message || 'Absensi berhasil dicatat.',
      });
      setCatatanAbsen('');
      setSelfieDataUrl('');
      setSelfieCapturedAt('');
      stopCameraStream();
      await loadAttendance();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mencatat absensi.',
      });
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleSubmitIzinSakit(e: React.FormEvent) {
    e.preventDefault();
    setToast(null);
    setSubmittingAction(true);
    try {
      const res = (await api.saveAttendance({
        action: 'izin_sakit',
        tanggal: izinTanggal,
        status: izinJenis,
        catatan: izinCatatan,
      })) as { record: AttendanceRecord; message?: string };
      setToast({
        type: 'ok',
        text: res.message || 'Pengajuan izin/sakit berhasil disimpan.',
      });
      setIzinCatatan('');
      await loadAttendance();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan izin/sakit.',
      });
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleAdminSave(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingAdmin(true);
    setToast(null);
    try {
      await api.saveAttendance({
        employeeId: targetEmpId,
        tanggal: adminTanggal,
        jamMasuk:
          adminStatus === 'sakit' || adminStatus === 'izin' || adminStatus === 'alpa'
            ? ''
            : adminJamMasuk,
        jamPulang:
          adminStatus === 'sakit' || adminStatus === 'izin' || adminStatus === 'alpa'
            ? ''
            : adminJamPulang,
        status: adminStatus,
        catatan: adminCatatan,
      });
      setToast({
        type: 'ok',
        text: `Data absensi tanggal ${adminTanggal} berhasil disimpan.`,
      });
      setAdminCatatan('');
      await loadAttendance();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan absensi.',
      });
    } finally {
      setSubmittingAdmin(false);
    }
  }

  async function handleDeleteRecord(id: string) {
    try {
      await api.deleteAttendance(id);
      setToast({ type: 'ok', text: 'Catatan absensi berhasil dihapus.' });
      await loadAttendance();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus absensi.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Period Picker */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {isAdmin ? 'Monitoring & Rekap Absensi Pegawai' : 'Absensi Pegawai & Ijin / Sakit'}
          </h1>
          {!isAdmin ? (
            <p className="text-sm text-slate-600 mt-0.5">
              Periode {formatPeriode(bulan, tahun)} · Jadwal Unit{' '}
              <strong className="text-slate-800">{currentUser.unit}</strong>: Masuk ≤{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {currentUnitHours.jamMasukBatas}
              </span>{' '}
              · Keluar min.{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {currentUnitHours.jamKeluarMinSeninSabtu}
              </span>{' '}
              (Senin–Sabtu) /{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {currentUnitHours.jamKeluarMinJumat}
              </span>{' '}
              (Jumat)
            </p>
          ) : activeFilterUnitHours ? (
            <p className="text-sm text-slate-600 mt-0.5">
              Periode {formatPeriode(bulan, tahun)} · Jadwal Unit{' '}
              <strong className="text-slate-800">{unitFilter}</strong>: Masuk ≤{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {activeFilterUnitHours.jamMasukBatas}
              </span>{' '}
              · Keluar min.{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {activeFilterUnitHours.jamKeluarMinSeninSabtu}
              </span>{' '}
              (Senin–Sabtu) /{' '}
              <span className="font-mono-num font-semibold text-slate-800">
                {activeFilterUnitHours.jamKeluarMinJumat}
              </span>{' '}
              (Jumat)
            </p>
          ) : (
            <div className="mt-1 space-y-1">
              <p className="text-sm text-slate-600">
                Periode {formatPeriode(bulan, tahun)} · Jadwal Jam Masuk & Keluar per Tingkat Sekolah:
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                {UNIT_KERJA_ORDER.map((u) => {
                  const h = getWorkHoursForUnit(settings, u);
                  return (
                    <span key={u} className="font-mono-num">
                      <strong className="text-slate-800">{u}:</strong> ≤{h.jamMasukBatas} /{' '}
                      {h.jamKeluarMinSeninSabtu} (Jum {h.jamKeluarMinJumat})
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bulan}
            onChange={(e) => onChangePeriode(Number(e.target.value), tahun)}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-800"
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
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-800 font-mono-num"
          >
            {[2025, 2026, 2027].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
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

      {/* PEGAWAI SELF-SERVICE: GPS + SELFIE AUTO CHECK-IN/OUT + IZIN/SAKIT TAB */}
      {!isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setPegawaiTab('absen')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  pegawaiTab === 'absen'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                Absen Masuk / Keluar (GPS & Selfie)
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setPegawaiTab('izin_sakit');
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  pegawaiTab === 'izin_sakit'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Menu Ijin / Sakit
              </button>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1.5 font-mono-num font-semibold">
                <Clock className="w-3.5 h-3.5 text-emerald-800" />
                {clock.dateStr} · {clock.fullTimeStr} WITA
              </span>
            </div>
          </div>

          {pegawaiTab === 'absen' ? (
            <div className="p-5 sm:p-6 space-y-5">
              {/* Row 1: GPS Location + Today Status */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/70">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        Titik Lokasi Wajib: {settings.lokasiNama}
                      </p>
                      <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                        Koordinat Sekolah: {settings.lokasiLat}, {settings.lokasiLng} · Radius maks.{' '}
                        {settings.lokasiRadiusMeter} m
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={gpsLoading}
                      onClick={fetchGpsLocation}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer shrink-0"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {gpsLoading ? 'Mencari GPS...' : 'Perbarui Lokasi GPS'}
                    </button>
                  </div>

                  {gpsError ? (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                      {gpsError}
                    </div>
                  ) : gpsCoords ? (
                    <div
                      className={`text-xs rounded-md p-2.5 border ${
                        withinRadius
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      <p className="font-semibold">
                        {withinRadius
                          ? 'Posisi Anda berada di dalam radius titik lokasi sekolah'
                          : 'Posisi Anda berada di luar radius lokasi absensi'}
                      </p>
                      <p className="font-mono-num mt-0.5">
                        Lokasi Anda: {gpsCoords.lat}, {gpsCoords.lng} · Jarak ke titik:{' '}
                        <strong>{distanceMeter} meter</strong> (batas {settings.lokasiRadiusMeter} m)
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Menunggu pembacaan koordinat GPS perangkat...
                    </p>
                  )}
                </div>

                <div className="lg:col-span-5 border border-slate-200 rounded-lg p-4 space-y-2 bg-white">
                  <p className="text-xs font-semibold text-slate-800">
                    Status Absensi Hari Ini ({clock.dateStr})
                  </p>
                  <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="text-slate-500">Jam Masuk</p>
                      <p className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                        {todayRecord?.jamMasuk || '--:--'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="text-slate-500">Jam Keluar</p>
                      <p className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                        {todayRecord?.jamPulang || '--:--'}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 pt-1">
                    Jadwal Unit <strong className="text-slate-700">{currentUser.unit}</strong>: Masuk ≤{' '}
                    <strong className="font-mono-num text-slate-800">
                      {currentUnitHours.jamMasukBatas}
                    </strong>{' '}
                    · Keluar min. ({checkOutRule.dayLabel}):{' '}
                    <strong className="font-mono-num text-slate-800">
                      {checkOutRule.minTime} WITA
                    </strong>
                    {checkOutRule.isFriday ? ' (khusus Jumat)' : ''}
                  </p>
                </div>
              </div>

              {/* Row 2: Menu Foto Selfie Kamera Langsung (Wajib Masuk & Keluar) */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4 text-emerald-800" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Foto Selfie Kamera Langsung (Wajib Masuk & Keluar)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Ambil foto wajah langsung dari kamera aplikasi sebelum menekan tombol Absen Masuk maupun Absen Keluar.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!cameraOpen && !selfieDataUrl && (
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Buka Kamera Selfie
                      </button>
                    )}
                  </div>
                </div>

                {cameraError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                    {cameraError}
                  </div>
                )}

                {cameraOpen && (
                  <div className="flex flex-col items-center gap-3 pt-1">
                    <div className="w-full max-w-sm aspect-[4/3] bg-slate-900 rounded-lg overflow-hidden border border-slate-300">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover -scale-x-100"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={captureSelfieFromVideo}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Ambil Foto Sekarang
                      </button>
                      <button
                        type="button"
                        onClick={stopCameraStream}
                        className="px-3 py-2 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Tutup Kamera
                      </button>
                    </div>
                  </div>
                )}

                {selfieDataUrl && (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-1">
                    <div className="w-36 h-28 rounded-lg overflow-hidden border border-emerald-300 bg-white shrink-0">
                      <img
                        src={selfieDataUrl}
                        alt="Pratinjau foto selfie absensi"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-emerald-800">
                        Foto selfie siap dikirim
                      </p>
                      <p className="text-slate-500 font-mono-num">
                        Diambil pukul {selfieCapturedAt} WITA
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelfieDataUrl('');
                            setSelfieCapturedAt('');
                            void startCamera();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Foto Ulang
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 3: Note & Submit Buttons */}
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Kehadiran (Opsional)
                  </label>
                  <input
                    type="text"
                    value={catatanAbsen}
                    onChange={(e) => setCatatanAbsen(e.target.value)}
                    placeholder="Contoh: Hadir piket pagi / kegiatan pembelajaran..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      submittingAction ||
                      Boolean(todayRecord?.jamMasuk) ||
                      todayRecord?.status === 'izin' ||
                      todayRecord?.status === 'sakit' ||
                      !withinRadius ||
                      !hasRequiredSelfie
                    }
                    onClick={() => handleAutoCheck('checkin')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-4 h-4" />
                    Absen Masuk Sekarang
                  </button>
                  <button
                    type="button"
                    disabled={
                      submittingAction ||
                      !todayRecord?.jamMasuk ||
                      Boolean(todayRecord?.jamPulang) ||
                      !withinRadius ||
                      !canCheckOutTime ||
                      !hasRequiredSelfie
                    }
                    onClick={() => handleAutoCheck('checkout')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-4 h-4" />
                    Absen Keluar Sekarang
                  </button>
                </div>
              </div>

              {!selfieDataUrl && !(todayRecord?.jamMasuk && todayRecord?.jamPulang) && (
                <p className="text-xs text-amber-700">
                  {todayRecord?.jamMasuk
                    ? 'Ambil foto selfie langsung melalui kamera terlebih dahulu untuk mengaktifkan tombol Absen Keluar.'
                    : 'Ambil foto selfie langsung melalui kamera terlebih dahulu untuk mengaktifkan tombol Absen Masuk.'}
                </p>
              )}

              {todayRecord?.jamMasuk && !todayRecord?.jamPulang && !canCheckOutTime && (
                <p className="text-xs text-amber-700">
                  Tombol Absen Keluar aktif mulai pukul{' '}
                  <strong className="font-mono-num">{checkOutRule.minTime} WITA</strong> untuk hari{' '}
                  {checkOutRule.dayLabel}.
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmitIzinSakit} className="p-5 sm:p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Ijin / Sakit *
                  </label>
                  <input
                    type="date"
                    required
                    value={izinTanggal}
                    onChange={(e) => setIzinTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jenis Pengajuan *
                  </label>
                  <select
                    value={izinJenis}
                    onChange={(e) => setIzinJenis(e.target.value as 'izin' | 'sakit')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="izin">Ijin</option>
                    <option value="sakit">Sakit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Keterangan / Alasan *
                  </label>
                  <input
                    type="text"
                    required
                    value={izinCatatan}
                    onChange={(e) => setIzinCatatan(e.target.value)}
                    placeholder="Contoh: Sakit demam / izin keperluan keluarga..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingAction}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-4 h-4" />
                  {submittingAction ? 'Mengirim...' : 'Kirim Pengajuan Ijin / Sakit'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ADMIN MANUAL INPUT / CORRECTION FORM */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
            <CalendarCheck2 className="w-5 h-5 text-emerald-800" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Input / Koreksi Absensi Pegawai (Admin)
              </h2>
              <p className="text-xs text-slate-500">
                Data langsung terintegrasi ke perhitungan Tunjangan Kinerja & Potongan Gaji.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAdminSave}
            className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4"
          >
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pegawai
              </label>
              <select
                value={targetEmpId}
                onChange={(e) => setTargetEmpId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.namaLengkap} ({emp.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal
              </label>
              <input
                type="date"
                required
                value={adminTanggal}
                onChange={(e) => setAdminTanggal(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Status Kehadiran
              </label>
              <select
                value={adminStatus}
                onChange={(e) => setAdminStatus(e.target.value as AttendanceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="tepat_waktu">Hadir Tepat Waktu</option>
                <option value="terlambat">Hadir Terlambat</option>
                <option value="sakit">Sakit</option>
                <option value="izin">Izin</option>
                <option value="alpa">Alpa / Tidak Hadir</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jam Masuk
              </label>
              <input
                type="time"
                value={adminJamMasuk}
                disabled={
                  adminStatus === 'sakit' ||
                  adminStatus === 'izin' ||
                  adminStatus === 'alpa'
                }
                onChange={(e) => setAdminJamMasuk(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jam Keluar
              </label>
              <input
                type="time"
                value={adminJamPulang}
                disabled={
                  adminStatus === 'sakit' ||
                  adminStatus === 'izin' ||
                  adminStatus === 'alpa'
                }
                onChange={(e) => setAdminJamPulang(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num disabled:bg-slate-100"
              />
            </div>

            <div className="lg:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan / Keterangan
              </label>
              <input
                type="text"
                value={adminCatatan}
                onChange={(e) => setAdminCatatan(e.target.value)}
                placeholder="Contoh: Koreksi absen masuk / surat izin dokter..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={submittingAdmin}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                {submittingAdmin ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
            {selectedAdminEmp && selectedAdminUnitHours && (
              <p className="lg:col-span-6 text-[11px] text-slate-500">
                Acuan jadwal unit <strong className="text-slate-700">{selectedAdminEmp.unit}</strong>: batas masuk tepat waktu{' '}
                <strong className="font-mono-num text-slate-800">
                  {selectedAdminUnitHours.jamMasukBatas}
                </strong>{' '}
                · keluar min.{' '}
                <strong className="font-mono-num text-slate-800">
                  {selectedAdminUnitHours.jamKeluarMinSeninSabtu}
                </strong>{' '}
                (Senin–Sabtu) /{' '}
                <strong className="font-mono-num text-slate-800">
                  {selectedAdminUnitHours.jamKeluarMinJumat}
                </strong>{' '}
                (Jumat).
              </p>
            )}
          </form>
        </div>
      )}

      {/* Personal Summary Strip */}
      {(!isAdmin || employeeFilter) && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Hadir Tepat Waktu</p>
            <p className="mt-1 text-xl font-bold font-mono-num text-emerald-700">
              {monthlySummary.jumlahAbsenTepatWaktu} hr
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Terlambat</p>
            <p className="mt-1 text-xl font-bold font-mono-num text-amber-700">
              {monthlySummary.jumlahTerlambat} ×
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Izin</p>
            <p className="mt-1 text-xl font-bold font-mono-num text-slate-800">
              {monthlySummary.jumlahIzin} hr
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Sakit</p>
            <p className="mt-1 text-xl font-bold font-mono-num text-sky-800">
              {monthlySummary.jumlahSakit} hr
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Ketidakhadiran (Potong)</p>
            <p className="mt-1 text-xl font-bold font-mono-num text-red-700">
              {monthlySummary.jumlahKetidakhadiran} hr
            </p>
          </div>
        </div>
      )}

      {/* Admin Monthly Recap Matrix */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Rekapitulasi Kehadiran Bulanan (Terhubung ke Penggajian)
              </h2>
              <p className="text-xs text-slate-500">
                Periode {formatPeriode(bulan, tahun)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value as 'Semua' | UnitKerja)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Semua">Semua Unit</option>
                <option value="SMPIT">SMPIT</option>
                <option value="SDIT">SDIT</option>
                <option value="TKIT">TKIT</option>
                <option value="Yayasan">Yayasan</option>
              </select>
              <select
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Semua Pegawai</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.namaLengkap}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-3">Unit</th>
                  <th className="py-2.5 px-3 text-right">Tepat Waktu</th>
                  <th className="py-2.5 px-3 text-right">Terlambat</th>
                  <th className="py-2.5 px-3 text-right">Sakit</th>
                  <th className="py-2.5 px-3 text-right">Izin</th>
                  <th className="py-2.5 px-4 text-right">Alpa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminUnitSummaries.map(({ emp, sum }) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      {emp.namaLengkap}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{emp.unit}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-emerald-700 font-semibold">
                      {sum.jumlahAbsenTepatWaktu}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-amber-700 font-semibold">
                      {sum.jumlahTerlambat}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                      {sum.jumlahSakit}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                      {sum.jumlahIzin}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-red-700 font-semibold">
                      {sum.jumlahAlpa}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Daily Log Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Log Kehadiran Harian ({records.length} catatan)
          </h3>
        </div>
        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-600 font-semibold">
              <tr>
                <th className="py-2.5 px-4">Tanggal</th>
                {isAdmin && <th className="py-2.5 px-4">Pegawai</th>}
                <th className="py-2.5 px-3">Masuk / Keluar</th>
                <th className="py-2.5 px-3">Jarak Lokasi</th>
                <th className="py-2.5 px-3">Foto Selfie</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4">Catatan</th>
                {isAdmin && <th className="py-2.5 px-4 text-right">Hapus</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Memuat data absensi...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    Belum ada catatan absensi pada periode {formatPeriode(bulan, tahun)}.
                  </td>
                </tr>
              ) : (
                records.map((rec) => {
                  const emp = employeeMap.get(rec.employeeId);
                  const meta = STATUS_META[rec.status];
                  const hasPhoto = Boolean(rec.fotoMasuk || rec.fotoPulang);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-num text-slate-800 whitespace-nowrap">
                        {rec.tanggal}
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          {emp?.namaLengkap || rec.employeeId}
                          <span className="text-slate-400 ml-1">· {emp?.unit}</span>
                        </td>
                      )}
                      <td className="py-2.5 px-3 font-mono-num text-slate-700 whitespace-nowrap">
                        {rec.jamMasuk || '--:--'} – {rec.jamPulang || '--:--'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-500 whitespace-nowrap">
                        {rec.jarakMasukMeter !== undefined
                          ? `${rec.jarakMasukMeter} m`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {hasPhoto ? (
                          <button
                            type="button"
                            onClick={() => setPhotoModalRecord(rec)}
                            className="inline-flex items-center gap-1.5 text-emerald-800 hover:underline font-semibold cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            Lihat Foto
                          </button>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{rec.catatan || '-'}</td>
                      {isAdmin && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(rec.id)}
                            className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                            title="Hapus"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selfie Photo Inspection Modal */}
      {photoModalRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Bukti Foto Selfie Absensi ({photoModalRecord.tanggal})
                </h3>
                <p className="text-xs text-slate-500">
                  {employeeMap.get(photoModalRecord.employeeId)?.namaLengkap ||
                    currentUser.namaLengkap}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModalRecord(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                <p className="font-semibold text-slate-800">
                  Selfie Masuk ({photoModalRecord.jamMasuk || '--:--'} WITA)
                </p>
                {photoModalRecord.fotoMasuk ? (
                  <img
                    src={photoModalRecord.fotoMasuk}
                    alt="Foto selfie absen masuk"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover rounded-md border border-slate-200"
                  />
                ) : (
                  <div className="w-full aspect-[4/3] bg-slate-50 rounded-md flex items-center justify-center text-slate-400">
                    Tidak ada foto masuk
                  </div>
                )}
              </div>
              <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                <p className="font-semibold text-slate-800">
                  Selfie Keluar ({photoModalRecord.jamPulang || '--:--'} WITA)
                </p>
                {photoModalRecord.fotoPulang ? (
                  <img
                    src={photoModalRecord.fotoPulang}
                    alt="Foto selfie absen keluar"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover rounded-md border border-slate-200"
                  />
                ) : (
                  <div className="w-full aspect-[4/3] bg-slate-50 rounded-md flex items-center justify-center text-slate-400">
                    Belum ada foto keluar
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
