import React, { useEffect, useState } from 'react';
import {
  Building2,
  ImagePlus,
  KeyRound,
  LocateFixed,
  MapPin,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  User,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  getSafeLogoSrc,
  getWorkHoursForUnit,
  UNIT_KERJA_LABELS,
  UNIT_KERJA_ORDER,
} from '../shared/payroll.ts';
import type {
  Employee,
  PayrollSettings,
  UnitKerja,
  UnitWorkHours,
} from '../shared/types.ts';

interface SettingsAndAccountPageProps {
  currentUser: Employee;
  settings: PayrollSettings;
  onSettingsUpdated: (next: PayrollSettings) => void;
}

const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

async function processLogoUploadFile(file: File): Promise<string> {
  if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
    throw new Error('Format logo harus PNG, JPG, atau WEBP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran file logo maksimal 5 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 480;
        const ratio = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const targetW = Math.max(1, Math.round((img.width || maxDim) * ratio));
        const targetH = Math.max(1, Math.round((img.height || maxDim) * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser gagal memproses gambar logo.'));
          return;
        }
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // Preserve PNG transparency for PNG/WEBP logos, otherwise JPEG for compact size
        const isTransparentType = file.type === 'image/png' || file.type === 'image/webp';
        const output = isTransparentType
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.88);
        resolve(output);
      };
      img.onerror = () => reject(new Error('Berkas gambar logo tidak dapat dibaca.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas logo.'));
    reader.readAsDataURL(file);
  });
}

export default function SettingsAndAccountPage({
  currentUser,
  settings,
  onSettingsUpdated,
}: SettingsAndAccountPageProps) {
  const isAdmin = currentUser.role === 'admin';

  // Change password state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Unified Admin settings state
  const [cfg, setCfg] = useState<PayrollSettings>(settings);
  const [yayasanSaving, setYayasanSaving] = useState(false);
  const [yayasanMsg, setYayasanMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [logoImgErr, setLogoImgErr] = useState(false);

  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgMsg, setCfgMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [locLoading, setLocLoading] = useState(false);

  useEffect(() => {
    setCfg(settings);
  }, [settings]);

  const logoPreviewSrc = getSafeLogoSrc(cfg.logoYayasan);
  useEffect(() => {
    setLogoImgErr(false);
  }, [logoPreviewSrc]);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 6) {
      setPwMsg({ type: 'err', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    setPwSaving(true);
    try {
      const res = await api.changePassword(oldPassword, newPassword, confirmPassword);
      setPwMsg({ type: 'ok', text: res.message });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah password.',
      });
    } finally {
      setPwSaving(false);
    }
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setYayasanMsg(null);
    try {
      const dataUrl = await processLogoUploadFile(file);
      setCfg((prev) => ({ ...prev, logoYayasan: dataUrl }));
      setYayasanMsg({
        type: 'ok',
        text: 'Logo yayasan siap disimpan. Klik "Simpan Data & Logo Yayasan" untuk menerapkan ke seluruh slip gaji.',
      });
    } catch (err) {
      setYayasanMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses file logo.',
      });
    }
  }

  async function handleSaveYayasan(e: React.FormEvent) {
    e.preventDefault();
    setYayasanSaving(true);
    setYayasanMsg(null);
    try {
      const res = await api.updatePayrollSettings(cfg);
      onSettingsUpdated(res.settings);
      setCfg(res.settings);
      setYayasanMsg({
        type: 'ok',
        text: 'Data yayasan dan logo resmi berhasil disimpan serta langsung terintegrasi ke Slip Gaji & PDF.',
      });
    } catch (err) {
      setYayasanMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data yayasan.',
      });
    } finally {
      setYayasanSaving(false);
    }
  }

  function handleUseCurrentLocation() {
    if (!navigator.geolocation) {
      setCfgMsg({ type: 'err', text: 'Browser tidak mendukung pembacaan GPS.' });
      return;
    }
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCfg((prev) => ({
          ...prev,
          lokasiLat: Number(pos.coords.latitude.toFixed(6)),
          lokasiLng: Number(pos.coords.longitude.toFixed(6)),
        }));
        setCfgMsg({
          type: 'ok',
          text: 'Koordinat lokasi saat ini berhasil diisi. Klik "Simpan Tarif & Aturan" untuk menerapkan.',
        });
        setLocLoading(false);
      },
      () => {
        setCfgMsg({
          type: 'err',
          text: 'Gagal membaca koordinat GPS. Pastikan izin lokasi diaktifkan.',
        });
        setLocLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function updateUnitWorkHour(
    unit: UnitKerja,
    field: keyof UnitWorkHours,
    value: string
  ) {
    setCfg((prev) => {
      const currentMap = { ...prev.jamKerjaPerUnit };
      const existing = getWorkHoursForUnit(prev, unit);
      currentMap[unit] = {
        ...existing,
        [field]: value,
      };
      const yayasanHours = currentMap.Yayasan || getWorkHoursForUnit(prev, 'Yayasan');
      return {
        ...prev,
        jamMasukBatas: yayasanHours.jamMasukBatas,
        jamKeluarMinSeninSabtu: yayasanHours.jamKeluarMinSeninSabtu,
        jamKeluarMinJumat: yayasanHours.jamKeluarMinJumat,
        jamKerjaPerUnit: currentMap,
      };
    });
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setCfgSaving(true);
    setCfgMsg(null);
    try {
      const res = await api.updatePayrollSettings(cfg);
      onSettingsUpdated(res.settings);
      setCfg(res.settings);
      setCfgMsg({
        type: 'ok',
        text: 'Aturan tarif gaji, batas jam kerja, dan titik lokasi absensi berhasil diperbarui.',
      });
    } catch (err) {
      setCfgMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      });
    } finally {
      setCfgSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          {isAdmin ? 'Data Yayasan, Tarif Gaji, Lokasi & Akun' : 'Profil & Keamanan Akun'}
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          {isAdmin
            ? 'Edit identitas & logo resmi yayasan untuk Kop Slip Gaji, atur tarif penggajian, aturan absensi, serta ubah password akun.'
            : 'Kelola identitas akun pegawai dan ubah password pribadi.'}
        </p>
      </div>

      {/* Admin: Edit Data Yayasan & Upload Logo */}
      {isAdmin && (
        <form
          onSubmit={handleSaveYayasan}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Building2 className="w-5 h-5 text-emerald-800" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Edit Data Yayasan & Upload Logo Resmi
              </h2>
              <p className="text-xs text-slate-500">
                Logo dan identitas yayasan terintegrasi langsung pada Kop Slip Gaji (pratinjau web & PDF cetak) serta sidebar sistem.
              </p>
            </div>
          </div>

          {yayasanMsg && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                yayasanMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {yayasanMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Logo Uploader + Kop Preview */}
            <div className="lg:col-span-5 space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-bold text-slate-800">Logo Yayasan</p>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-xl border border-slate-200 bg-white p-1.5 shrink-0 flex items-center justify-center overflow-hidden">
                    {!logoImgErr ? (
                      <img
                        src={logoPreviewSrc}
                        alt="Pratinjau Logo Yayasan"
                        referrerPolicy="no-referrer"
                        onError={() => setLogoImgErr(true)}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <ShieldCheck className="w-8 h-8 text-emerald-800" />
                    )}
                  </div>
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        Upload Logo
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void handleLogoFileChange(e)}
                          className="hidden"
                        />
                      </label>
                      {cfg.logoYayasan && (
                        <button
                          type="button"
                          onClick={() => {
                            setCfg((prev) => ({ ...prev, logoYayasan: '' }));
                            setYayasanMsg({
                              type: 'ok',
                              text: 'Logo dikembalikan ke emblem bawaan. Klik "Simpan Data & Logo Yayasan" untuk menerapkan.',
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Logo Default
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Format PNG (transparan), JPG, atau WEBP maksimal 5 MB.
                    </p>
                  </div>
                </div>
              </div>

              {/* Live Kop Slip Gaji Preview */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Pratinjau Kop Slip Gaji
                </p>
                <div className="flex items-center gap-3 pb-3 border-b-2 border-emerald-800">
                  <div className="w-12 h-12 shrink-0 rounded-lg border border-slate-200 p-1 bg-white flex items-center justify-center overflow-hidden">
                    {!logoImgErr ? (
                      <img
                        src={logoPreviewSrc}
                        alt="Pratinjau Kop Slip"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <ShieldCheck className="w-6 h-6 text-emerald-800" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-emerald-800 uppercase truncate">
                      {cfg.namaYayasan || 'Nama Yayasan'}
                    </p>
                    <p className="text-sm font-bold text-slate-900 uppercase truncate">
                      {cfg.namaLembaga || 'Nama Lembaga'}
                    </p>
                    <p className="text-[11px] text-slate-600 line-clamp-2">
                      {cfg.alamatYayasan}
                      {cfg.teleponYayasan ? ` · Telp: ${cfg.teleponYayasan}` : ''}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Editable Foundation Metadata */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Yayasan *
                </label>
                <input
                  type="text"
                  required
                  value={cfg.namaYayasan}
                  onChange={(e) => setCfg({ ...cfg, namaYayasan: e.target.value })}
                  placeholder="Contoh: Yayasan Pendidikan Wahdah Islamiyah (YPWI) Luwu Utara"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Lembaga / Sekolah (Judul Utama Kop Slip)
                </label>
                <input
                  type="text"
                  value={cfg.namaLembaga}
                  onChange={(e) => setCfg({ ...cfg, namaLembaga: e.target.value })}
                  placeholder="Contoh: SIT AL-WAHDAH BONE-BONE"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Alamat Lengkap Yayasan
                </label>
                <input
                  type="text"
                  value={cfg.alamatYayasan}
                  onChange={(e) => setCfg({ ...cfg, alamatYayasan: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Kota / Kecamatan (Tempat TTD Slip)
                </label>
                <input
                  type="text"
                  value={cfg.kotaYayasan}
                  onChange={(e) => setCfg({ ...cfg, kotaYayasan: e.target.value })}
                  placeholder="Contoh: Bone-Bone"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  No. Telepon / Kontak Yayasan
                </label>
                <input
                  type="text"
                  value={cfg.teleponYayasan}
                  onChange={(e) => setCfg({ ...cfg, teleponYayasan: e.target.value })}
                  placeholder="Contoh: 0811-4455-6677"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Email Yayasan
                </label>
                <input
                  type="email"
                  value={cfg.emailYayasan}
                  onChange={(e) => setCfg({ ...cfg, emailYayasan: e.target.value })}
                  placeholder="Contoh: sitalwahdahbonebone@gmail.com"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Ketua Yayasan
                </label>
                <input
                  type="text"
                  value={cfg.namaKetuaYayasan}
                  onChange={(e) => setCfg({ ...cfg, namaKetuaYayasan: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Bendahara (Penandatangan Slip)
                </label>
                <input
                  type="text"
                  value={cfg.namaBendahara}
                  onChange={(e) => setCfg({ ...cfg, namaBendahara: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end border-t border-slate-100">
            <button
              type="submit"
              disabled={yayasanSaving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {yayasanSaving ? 'Menyimpan...' : 'Simpan Data & Logo Yayasan'}
            </button>
          </div>
        </form>
      )}

      {/* Profile Summary & Change Password */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <User className="w-5 h-5 text-emerald-800" />
            <h2 className="text-sm font-bold text-slate-900">Informasi Akun Pegawai</h2>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Nama Lengkap</span>
              <span className="font-semibold text-slate-900 text-right">
                {currentUser.namaLengkap}
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Username (No. HP)</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {currentUser.noHp}
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">NIY</span>
              <span className="font-mono-num text-slate-900">
                {currentUser.niy || '-'}
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Unit Kerja</span>
              <span className="font-semibold text-slate-900">{currentUser.unit}</span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Jabatan</span>
              <span className="text-slate-900 text-right">{currentUser.jabatan}</span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">TMT / Masa Kerja</span>
              <span className="text-slate-900 text-right">
                {currentUser.tmt || '-'} ({currentUser.masaKerja || '-'})
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <span className="text-slate-500">Peran Sistem</span>
              <span className="font-semibold text-emerald-800">
                {isAdmin ? 'Admin / Bendahara / HRD' : 'Pegawai / Guru'}
              </span>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <KeyRound className="w-5 h-5 text-emerald-800" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Ubah Password Akun Sendiri
              </h2>
              <p className="text-xs text-slate-500">
                Validasi password lama diperlukan untuk keamanan akun Anda.
              </p>
            </div>
          </div>

          {pwMsg && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                pwMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {pwMsg.text}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Password Lama *
              </label>
              <input
                type="password"
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Password Baru (min. 6 karakter) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Konfirmasi Password Baru *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={pwSaving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {pwSaving ? 'Menyimpan...' : 'Perbarui Password'}
            </button>
          </div>
        </form>
      </div>

      {/* Admin Payroll Rules, Check-out Hours & Geofence Location */}
      {isAdmin && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Settings2 className="w-5 h-5 text-emerald-800" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pengaturan Tarif Gaji, Jam Kerja & Titik Lokasi Absensi
              </h2>
              <p className="text-xs text-slate-500">
                Perubahan berlaku langsung pada validasi absensi pegawai serta perhitungan slip gaji.
              </p>
            </div>
          </div>

          {cfgMsg && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                cfgMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {cfgMsg.text}
            </div>
          )}

          {/* Tariffs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tarif Tepat Waktu / Hari (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={cfg.tarifTepatWaktu}
                onChange={(e) =>
                  setCfg({ ...cfg, tarifTepatWaktu: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Potongan Terlambat / Kali (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={cfg.tarifTerlambat}
                onChange={(e) =>
                  setCfg({ ...cfg, tarifTerlambat: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Potongan Ketidakhadiran / Hari (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={cfg.tarifKetidakhadiran}
                onChange={(e) =>
                  setCfg({ ...cfg, tarifKetidakhadiran: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Harga Beras Default (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={cfg.defaultBerasUang}
                onChange={(e) =>
                  setCfg({ ...cfg, defaultBerasUang: Number(e.target.value) || 0 })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          </div>

          {/* Batas Jam Masuk & Batas Jam Keluar Paling Cepat per Tingkat Sekolah */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-slate-800">
                Pengaturan Jam Masuk & Jam Keluar per Tingkat Sekolah
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Setiap unit/tingkat sekolah (TKIT, SDIT, SMPIT, dan Yayasan) memiliki batas jam masuk tepat waktu serta batas jam keluar paling cepat (Senin–Sabtu dan khusus hari Jumat).
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                    <th className="py-2.5 px-4">Tingkat Sekolah / Unit</th>
                    <th className="py-2.5 px-3">Batas Jam Masuk Tepat Waktu</th>
                    <th className="py-2.5 px-3">Jam Keluar Min. (Senin – Sabtu)</th>
                    <th className="py-2.5 px-4">Jam Keluar Min. (Hari Jumat)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {UNIT_KERJA_ORDER.map((unit) => {
                    const hours = getWorkHoursForUnit(cfg, unit);
                    return (
                      <tr key={unit} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <p className="font-bold text-slate-900">{unit}</p>
                          <p className="text-[11px] text-slate-500">
                            {UNIT_KERJA_LABELS[unit]}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="time"
                            value={hours.jamMasukBatas}
                            onChange={(e) =>
                              updateUnitWorkHour(unit, 'jamMasukBatas', e.target.value)
                            }
                            aria-label={`Batas jam masuk ${unit}`}
                            className="w-full min-w-[120px] px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono-num"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="time"
                            value={hours.jamKeluarMinSeninSabtu}
                            onChange={(e) =>
                              updateUnitWorkHour(
                                unit,
                                'jamKeluarMinSeninSabtu',
                                e.target.value
                              )
                            }
                            aria-label={`Jam keluar minimal Senin-Sabtu ${unit}`}
                            className="w-full min-w-[120px] px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono-num"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <input
                            type="time"
                            value={hours.jamKeluarMinJumat}
                            onChange={(e) =>
                              updateUnitWorkHour(
                                unit,
                                'jamKeluarMinJumat',
                                e.target.value
                              )
                            }
                            aria-label={`Jam keluar minimal Jumat ${unit}`}
                            className="w-full min-w-[120px] px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono-num"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.potongIzinSebagaiAlpa}
                onChange={(e) =>
                  setCfg({ ...cfg, potongIzinSebagaiAlpa: e.target.checked })
                }
                className="w-4 h-4 accent-emerald-800"
              />
              <span className="text-xs text-slate-700">
                Hitung status Izin sebagai Ketidakhadiran yang dikenai potongan harian
              </span>
            </label>
          </div>

          {/* Titik Lokasi Absensi GPS */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-800" />
                <h3 className="text-xs font-bold text-slate-800">
                  Titik Lokasi Wajib Absensi Pegawai (GPS Geofencing)
                </h3>
              </div>
              <button
                type="button"
                disabled={locLoading}
                onClick={handleUseCurrentLocation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {locLoading ? 'Membaca GPS...' : 'Gunakan Lokasi GPS Saya Saat Ini'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Titik Lokasi
                </label>
                <input
                  type="text"
                  value={cfg.lokasiNama}
                  onChange={(e) => setCfg({ ...cfg, lokasiNama: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Latitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={cfg.lokasiLat}
                  onChange={(e) =>
                    setCfg({ ...cfg, lokasiLat: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Longitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={cfg.lokasiLng}
                  onChange={(e) =>
                    setCfg({ ...cfg, lokasiLng: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Radius Toleransi (Meter)
                </label>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  value={cfg.lokasiRadiusMeter}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      lokasiRadiusMeter: Number(e.target.value) || 150,
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.wajibLokasiAbsensi}
                onChange={(e) =>
                  setCfg({ ...cfg, wajibLokasiAbsensi: e.target.checked })
                }
                className="w-4 h-4 accent-emerald-800"
              />
              <span className="text-xs text-slate-700">
                Wajibkan pegawai berada di dalam radius titik lokasi sekolah saat Absen Masuk & Absen Keluar
              </span>
            </label>

            <label className="flex items-center gap-2.5 pt-1 text-slate-700">
              <input
                type="checkbox"
                checked={true}
                disabled
                className="w-4 h-4 accent-emerald-800 cursor-not-allowed"
              />
              <span className="text-xs text-slate-700">
                Wajib foto selfie langsung melalui kamera saat Absen Masuk & Absen Keluar (selalu aktif)
              </span>
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={cfgSaving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {cfgSaving ? 'Menyimpan...' : 'Simpan Tarif & Aturan'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
