import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, Phone, ShieldCheck } from 'lucide-react';
import { api, setAuthToken } from '../lib/api.ts';
import { getSafeLogoSrc } from '../shared/payroll.ts';
import type { Employee, PublicBranding } from '../shared/types.ts';

const DEFAULT_BRANDING: PublicBranding = {
  namaYayasan: 'Yayasan Pendidikan Wahdah Islamiyah (YPWI) Luwu Utara',
  namaLembaga: 'SIT AL-WAHDAH BONE-BONE',
  alamatYayasan: 'Jl. Teratai Desa Sidomukti Kec. Bone-Bone Kab. Luwu Utara',
  logoYayasan: '',
};

interface LoginViewProps {
  onSuccess: (user: Employee) => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Bendahara / Admin',
    sub: '081144556677 · Yayasan',
    username: '081144556677',
    pass: 'admin123',
  },
  {
    label: 'Kepsek SMPIT',
    sub: '081242001122 · SMPIT',
    username: '081242001122',
    pass: 'alwahdah123',
  },
  {
    label: 'Guru SDIT',
    sub: '082188776655 · SDIT',
    username: '082188776655',
    pass: 'alwahdah123',
  },
  {
    label: 'Kepala TKIT',
    sub: '081355667788 · TKIT',
    username: '081355667788',
    pass: 'alwahdah123',
  },
];

export default function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [branding, setBranding] = useState<PublicBranding>(DEFAULT_BRANDING);

  useEffect(() => {
    let active = true;
    api
      .getPublicBranding()
      .then((res) => {
        if (active && res.branding) {
          setBranding(res.branding);
          setImgFailed(false);
        }
      })
      .catch(() => {
        // Keep default fallback branding
      });
    return () => {
      active = false;
    };
  }, []);

  const logoSrc = getSafeLogoSrc(branding.logoYayasan);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(username, password);
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  }

  function applyDemo(acc: (typeof DEMO_ACCOUNTS)[number]) {
    setUsername(acc.username);
    setPassword(acc.pass);
    setError('');
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Institutional Identity Panel */}
        <div className="lg:col-span-5 bg-emerald-900 text-white p-8 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-4 mb-8">
              <div className="w-16 h-16 rounded-lg bg-white p-1.5 shrink-0 flex items-center justify-center overflow-hidden">
                {!imgFailed ? (
                  <img
                    src={logoSrc}
                    alt={`Logo ${branding.namaYayasan}`}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ShieldCheck className="w-8 h-8 text-emerald-800" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-emerald-200 line-clamp-2">
                  {branding.namaYayasan}
                </p>
                <h1 className="text-lg font-bold tracking-tight text-white leading-snug">
                  {branding.namaLembaga || branding.namaYayasan}
                </h1>
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
              Sistem Absensi & Penggajian Terintegrasi
            </h2>
            <p className="mt-3 text-sm text-emerald-100/90 leading-relaxed">
              Portal administrasi kehadiran guru, rekapitulasi absensi & lokasi, perhitungan gaji otomatis, slip PDF resmi, dan notifikasi WhatsApp untuk {branding.namaLembaga || 'lembaga Anda'}.
            </p>
          </div>

          <div className="mt-10 pt-6 border-t border-emerald-800/80 space-y-2 text-xs text-emerald-100/85">
            <p className="font-semibold text-white">{branding.namaLembaga}</p>
            <p>Unit: SMPIT · SDIT · TKIT · Pengurus Yayasan</p>
            <p>{branding.alamatYayasan}</p>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto">
            <h2 className="text-xl font-bold text-slate-900">Masuk ke Akun Pegawai</h2>
            <p className="mt-1 text-sm text-slate-600">
              Gunakan nomor HP terdaftar (format 08... atau 628...) sebagai username.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="login-username"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Username (Nomor HP)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: 081144556677"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password akun"
                    className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {loading ? 'Memverifikasi...' : 'Masuk ke Sistem'}
              </button>
            </form>

            {/* Quick Test Demo Accounts */}
            <div className="mt-8 pt-6 border-t border-slate-200">
              <p className="text-xs font-semibold text-slate-700 mb-2.5">
                Akun Uji Coba Cepat (Klik untuk mengisi form):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.username}
                    type="button"
                    onClick={() => applyDemo(acc)}
                    className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/40 transition-colors cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900">{acc.label}</p>
                    <p className="text-xs text-slate-500 font-mono-num mt-0.5">{acc.sub}</p>
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-xs text-slate-500">
                Password demo: <span className="font-mono-num text-slate-700">admin123</span> (Admin) ·{' '}
                <span className="font-mono-num text-slate-700">alwahdah123</span> (Pegawai/Guru)
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
