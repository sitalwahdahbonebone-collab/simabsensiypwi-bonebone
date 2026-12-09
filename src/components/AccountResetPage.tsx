import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserX,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { Employee, UnitKerja } from '../shared/types.ts';

interface AccountResetPageProps {
  employees: Employee[];
  currentUser: Employee;
  onRefresh: () => Promise<void>;
}

const UNIT_FILTERS: Array<'Semua' | UnitKerja> = [
  'Semua',
  'SMPIT',
  'SDIT',
  'TKIT',
  'Yayasan',
];

const DEFAULT_RESET_PASSWORD = 'alwahdah123';

export default function AccountResetPage({
  employees,
  currentUser,
  onRefresh,
}: AccountResetPageProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<'Semua' | UnitKerja>('Semua');
  const [statusFilter, setStatusFilter] = useState<'semua' | 'aktif' | 'nonaktif'>('semua');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Single account edit & reset modal
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  const [accNoHp, setAccNoHp] = useState('');
  const [accRole, setAccRole] = useState<'admin' | 'pegawai'>('pegawai');
  const [accAktif, setAccAktif] = useState(true);
  const [accNewPass, setAccNewPass] = useState('');
  const [accSaving, setAccSaving] = useState(false);

  // Quick single password reset modal
  const [pwTarget, setPwTarget] = useState<Employee | null>(null);
  const [pwValue, setPwValue] = useState(DEFAULT_RESET_PASSWORD);
  const [pwSaving, setPwSaving] = useState(false);

  // Bulk password reset modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkPassword, setBulkPassword] = useState(DEFAULT_RESET_PASSWORD);
  const [bulkSaving, setBulkSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (unitFilter !== 'Semua' && emp.unit !== unitFilter) return false;
      if (statusFilter === 'aktif' && !emp.aktif) return false;
      if (statusFilter === 'nonaktif' && emp.aktif) return false;
      if (!q) return true;
      return (
        emp.namaLengkap.toLowerCase().includes(q) ||
        emp.noHp.includes(q) ||
        emp.niy.toLowerCase().includes(q) ||
        emp.jabatan.toLowerCase().includes(q)
      );
    });
  }, [employees, search, unitFilter, statusFilter]);

  const stats = useMemo(() => {
    const aktif = employees.filter((e) => e.aktif).length;
    const nonaktif = employees.length - aktif;
    const admins = employees.filter((e) => e.role === 'admin').length;
    return { total: employees.length, aktif, nonaktif, admins };
  }, [employees]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((e) => selectedIds.includes(e.id));

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((e) => e.id)]);
      setSelectedIds(Array.from(merged));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function openAccountModal(emp: Employee) {
    setEditTarget(emp);
    setAccNoHp(emp.noHp);
    setAccRole(emp.role);
    setAccAktif(emp.aktif);
    setAccNewPass('');
  }

  function openQuickPasswordModal(emp: Employee) {
    setPwTarget(emp);
    setPwValue(DEFAULT_RESET_PASSWORD);
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setAccSaving(true);
    setToast(null);
    try {
      const res = await api.updateEmployeeAccount(editTarget.id, {
        noHp: accNoHp,
        role: accRole,
        aktif: accAktif,
        ...(accNewPass.trim() ? { newPassword: accNewPass.trim() } : {}),
      });
      setToast({ type: 'ok', text: res.message });
      setEditTarget(null);
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui akun pegawai.',
      });
    } finally {
      setAccSaving(false);
    }
  }

  async function handleQuickResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!pwTarget) return;
    setPwSaving(true);
    setToast(null);
    try {
      const res = await api.resetEmployeePassword(pwTarget.id, pwValue.trim());
      setToast({
        type: 'ok',
        text: `${res.message} Username: ${pwTarget.noHp} · Password baru: ${pwValue.trim()}`,
      });
      setPwTarget(null);
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mereset password pegawai.',
      });
    } finally {
      setPwSaving(false);
    }
  }

  async function handleToggleAktif(emp: Employee) {
    if (emp.id === currentUser.id) return;
    setToast(null);
    try {
      const res = await api.updateEmployeeAccount(emp.id, { aktif: !emp.aktif });
      setToast({
        type: 'ok',
        text: `${res.employee.namaLengkap} kini berstatus ${
          res.employee.aktif ? 'Aktif' : 'Nonaktif'
        }.`,
      });
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengubah status akun.',
      });
    }
  }

  async function handleBulkResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setBulkSaving(true);
    setToast(null);
    try {
      const res = await api.bulkResetEmployeePasswords(selectedIds, bulkPassword.trim());
      setToast({
        type: 'ok',
        text: `${res.message} Password baru: ${bulkPassword.trim()}`,
      });
      setShowBulkModal(false);
      setSelectedIds([]);
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mereset password massal.',
      });
    } finally {
      setBulkSaving(false);
    }
  }

  async function copyCredentials(noHp: string, pass: string) {
    try {
      await navigator.clipboard.writeText(`Username: ${noHp}\nPassword: ${pass}`);
      setToast({
        type: 'ok',
        text: `Kredensial (${noHp}) disalin ke clipboard.`,
      });
    } catch {
      setToast({
        type: 'err',
        text: 'Clipboard tidak tersedia pada browser ini.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Reset Akun & Password Guru / Pegawai
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Kelola username (No. HP), hak akses peran, status aktif akun, serta reset password satuan maupun massal.
          </p>
        </div>

        {selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setBulkPassword(DEFAULT_RESET_PASSWORD);
              setShowBulkModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Password ({selectedIds.length} Akun Terpilih)
          </button>
        )}
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs sm:text-sm flex items-center justify-between gap-4 ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Akun Terdaftar</p>
          <p className="mt-1 text-2xl font-bold font-mono-num text-slate-900">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Akun Aktif</p>
          <p className="mt-1 text-2xl font-bold font-mono-num text-emerald-700">
            {stats.aktif}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Akun Nonaktif</p>
          <p className="mt-1 text-2xl font-bold font-mono-num text-rose-700">
            {stats.nonaktif}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Super Admin / Admin Yayasan</p>
          <p className="mt-1 text-2xl font-bold font-mono-num text-slate-900">
            {stats.admins}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {UNIT_FILTERS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnitFilter(u)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  unitFilter === u
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'semua' | 'aktif' | 'nonaktif')
            }
            className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="semua">Semua Status</option>
            <option value="aktif">Akun Aktif</option>
            <option value="nonaktif">Akun Nonaktif</option>
          </select>
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, No. HP, NIY, jabatan..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
          />
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Pilih semua akun"
                    className="w-4 h-4 accent-emerald-800 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">Nama Lengkap & Jabatan</th>
                <th className="py-3 px-4">Unit</th>
                <th className="py-3 px-4">Username (No. HP)</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">Status Akun</th>
                <th className="py-3 px-4 text-right">Aksi Reset Akun & Password</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 text-sm">
                    Tidak ada akun pegawai yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                filtered.map((emp) => {
                  const isSelf = emp.id === currentUser.id;
                  const isChecked = selectedIds.includes(emp.id);
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectOne(emp.id)}
                          aria-label={`Pilih ${emp.namaLengkap}`}
                          className="w-4 h-4 accent-emerald-800 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">
                          {emp.namaLengkap}
                          {isSelf && (
                            <span className="ml-1.5 text-[11px] font-semibold text-emerald-700">
                              (Akun Anda)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          NIY {emp.niy || '-'} · {emp.jabatan}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {emp.unit}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {emp.noHp}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${
                            emp.role === 'admin'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {emp.role === 'admin' && <ShieldCheck className="w-3 h-3" />}
                          {emp.role === 'admin' ? 'Admin Yayasan' : 'Guru / Pegawai'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold ${
                            emp.aktif
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          {emp.aktif ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openQuickPasswordModal(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            onClick={() => openAccountModal(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <UserCog className="w-3.5 h-3.5" />
                            Reset Akun
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => void handleToggleAktif(emp)}
                              title={emp.aktif ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                              className={`p-1.5 rounded-md border cursor-pointer ${
                                emp.aktif
                                  ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {emp.aktif ? (
                                <UserX className="w-3.5 h-3.5" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Quick Password Reset */}
      {pwTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Reset Password Guru / Pegawai
              </h3>
              <button
                type="button"
                onClick={() => setPwTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickResetPassword} className="p-5 space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                <p className="font-bold text-slate-900">{pwTarget.namaLengkap}</p>
                <p className="text-slate-600">
                  {pwTarget.unit} · Username Login:{' '}
                  <span className="font-mono-num font-semibold text-slate-900">
                    {pwTarget.noHp}
                  </span>
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Password Baru (minimal 6 karakter) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setPwValue(DEFAULT_RESET_PASSWORD)}
                    className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer"
                  >
                    Pakai Default ({DEFAULT_RESET_PASSWORD})
                  </button>
                </div>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={pwValue}
                  onChange={(e) => setPwValue(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void copyCredentials(pwTarget.noHp, pwValue)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Info Login
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPwTarget(null)}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={pwSaving}
                    className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {pwSaving ? 'Menyimpan...' : 'Simpan Reset Password'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Reset & Edit Account (Username No. HP, Status, Peran, Password) */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Reset & Pengaturan Akun: {editTarget.namaLengkap}
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAccount} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Username Login (Nomor HP Aktif) *
                </label>
                <input
                  type="text"
                  required
                  value={accNoHp}
                  onChange={(e) => setAccNoHp(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Peran Akses Sistem
                  </label>
                  <select
                    value={accRole}
                    disabled={editTarget.id === currentUser.id}
                    onChange={(e) =>
                      setAccRole(e.target.value as 'admin' | 'pegawai')
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="pegawai">Guru / Pegawai</option>
                    <option value="admin">Super Admin / Admin Yayasan</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Status Login Akun
                  </label>
                  <select
                    value={accAktif ? 'aktif' : 'nonaktif'}
                    disabled={editTarget.id === currentUser.id}
                    onChange={(e) => setAccAktif(e.target.value === 'aktif')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="aktif">Aktif (Diizinkan Login)</option>
                    <option value="nonaktif">Nonaktif (Diblokir)</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Reset Password Sekaligus (Opsional, kosongkan jika tetap)
                  </label>
                  <button
                    type="button"
                    onClick={() => setAccNewPass(DEFAULT_RESET_PASSWORD)}
                    className="text-[11px] font-semibold text-emerald-800 hover:underline cursor-pointer"
                  >
                    Isi Default ({DEFAULT_RESET_PASSWORD})
                  </button>
                </div>
                <input
                  type="text"
                  minLength={6}
                  value={accNewPass}
                  onChange={(e) => setAccNewPass(e.target.value)}
                  placeholder="Kosongkan jika tidak ingin mengubah password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={accSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {accSaving ? 'Menyimpan...' : 'Simpan Perubahan Akun'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Bulk Password Reset */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Reset Password Massal ({selectedIds.length} Akun)
              </h3>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleBulkResetSubmit} className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Password baru di bawah ini akan diterapkan ke seluruh{' '}
                <strong>{selectedIds.length} akun guru/pegawai</strong> yang dipilih.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru Massal (min. 6 karakter) *
                </label>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={bulkPassword}
                  onChange={(e) => setBulkPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {bulkSaving ? 'Memproses...' : 'Jalankan Reset Massal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
