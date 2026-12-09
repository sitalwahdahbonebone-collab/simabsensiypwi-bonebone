import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  downloadEmployeeTemplateXlsx,
  parseEmployeeImportFile,
} from '../lib/excel.ts';
import type { ParsedImportRow } from '../lib/excel.ts';
import {
  calculateMasaKerja,
  formatRupiah,
  normalizeTmtDate,
} from '../shared/payroll.ts';
import type { Employee, PayrollSettings, UnitKerja } from '../shared/types.ts';

interface EmployeesPageProps {
  employees: Employee[];
  currentUser: Employee;
  settings: PayrollSettings;
  onRefresh: () => Promise<void>;
}

const UNIT_FILTERS: Array<'Semua' | UnitKerja> = [
  'Semua',
  'SMPIT',
  'SDIT',
  'TKIT',
  'Yayasan',
];

interface EmployeeFormState {
  noUrut: string;
  namaLengkap: string;
  niy: string;
  noHp: string;
  passwordAwal: string;
  role: 'admin' | 'pegawai';
  unit: UnitKerja;
  jabatan: string;
  uraianTunjanganJabatan: string;
  tmt: string;
  masaKerja: string;
  pendidikan: string;
  jpPerPekan: string;
  gajiPokok: string;
  tunjanganJabatan: string;
  tunjanganBthq: string;
  persentasePotonganSertifikasi: string;
  tunjanganBerasUang: string;
  statusBeras10Kg: boolean;
  jumlahJamPengganti: string;
  tarifJamPengganti: string;
  jumlahJamMeninggalkan: string;
  tarifJamMeninggalkan: string;
  aktif: boolean;
}

function emptyForm(defaultBeras: number, nextNo: number): EmployeeFormState {
  return {
    noUrut: String(nextNo),
    namaLengkap: '',
    niy: '',
    noHp: '',
    passwordAwal: 'alwahdah123',
    role: 'pegawai',
    unit: 'SMPIT',
    jabatan: '',
    uraianTunjanganJabatan: '',
    tmt: '2025-07-01',
    masaKerja: calculateMasaKerja('2025-07-01'),
    pendidikan: 'S1',
    jpPerPekan: '24',
    gajiPokok: '1500000',
    tunjanganJabatan: '200000',
    tunjanganBthq: '150000',
    persentasePotonganSertifikasi: '0',
    tunjanganBerasUang: String(defaultBeras),
    statusBeras10Kg: false,
    jumlahJamPengganti: '0',
    tarifJamPengganti: '8000',
    jumlahJamMeninggalkan: '0',
    tarifJamMeninggalkan: '8000',
    aktif: true,
  };
}

export default function EmployeesPage({
  employees,
  currentUser,
  settings,
  onRefresh,
}: EmployeesPageProps) {
  const [search, setSearch] = useState('');
  const [unitFilter, setUnitFilter] = useState<'Semua' | UnitKerja>('Semua');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / Edit Modal
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [form, setForm] = useState<EmployeeFormState>(() =>
    emptyForm(settings.defaultBerasUang, employees.length + 1)
  );
  const [saving, setSaving] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<Employee | null>(null);
  const [resetPass, setResetPass] = useState('alwahdah123');
  const [resetting, setResetting] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Import Excel Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    imported: number;
    updated: number;
    skipped: number;
    error: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (unitFilter !== 'Semua' && e.unit !== unitFilter) return false;
      if (!q) return true;
      return (
        e.namaLengkap.toLowerCase().includes(q) ||
        e.niy.toLowerCase().includes(q) ||
        e.noHp.includes(q) ||
        e.jabatan.toLowerCase().includes(q)
      );
    });
  }, [employees, search, unitFilter]);

  function openCreateModal() {
    setEditingEmp(null);
    const nextNo =
      employees.length > 0 ? Math.max(...employees.map((e) => e.noUrut)) + 1 : 1;
    setForm(emptyForm(settings.defaultBerasUang, nextNo));
    setShowFormModal(true);
  }

  function openEditModal(emp: Employee) {
    setEditingEmp(emp);
    setForm({
      noUrut: String(emp.noUrut),
      namaLengkap: emp.namaLengkap,
      niy: emp.niy,
      noHp: emp.noHp,
      passwordAwal: '',
      role: emp.role,
      unit: emp.unit,
      jabatan: emp.jabatan,
      uraianTunjanganJabatan: emp.uraianTunjanganJabatan,
      tmt: normalizeTmtDate(emp.tmt) || emp.tmt,
      masaKerja: calculateMasaKerja(emp.tmt) || emp.masaKerja,
      pendidikan: emp.pendidikan,
      jpPerPekan: String(emp.jpPerPekan),
      gajiPokok: String(emp.gajiPokok),
      tunjanganJabatan: String(emp.tunjanganJabatan),
      tunjanganBthq: String(emp.tunjanganBthq),
      persentasePotonganSertifikasi: String(emp.persentasePotonganSertifikasi),
      tunjanganBerasUang: String(emp.tunjanganBerasUang),
      statusBeras10Kg: emp.statusBeras10Kg,
      jumlahJamPengganti: String(emp.jumlahJamPengganti ?? 0),
      tarifJamPengganti: String(emp.tarifJamPengganti ?? 8000),
      jumlahJamMeninggalkan: String(emp.jumlahJamMeninggalkan ?? 0),
      tarifJamMeninggalkan: String(emp.tarifJamMeninggalkan ?? 8000),
      aktif: emp.aktif,
    });
    setShowFormModal(true);
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setToast(null);
    try {
      const payload = {
        noUrut: Number(form.noUrut) || 1,
        namaLengkap: form.namaLengkap,
        niy: form.niy,
        noHp: form.noHp,
        ...(editingEmp ? {} : { passwordAwal: form.passwordAwal }),
        role: form.role,
        unit: form.unit,
        jabatan: form.jabatan,
        uraianTunjanganJabatan: form.uraianTunjanganJabatan,
        tmt: form.tmt,
        masaKerja: form.masaKerja,
        pendidikan: form.pendidikan,
        jpPerPekan: Number(form.jpPerPekan) || 0,
        gajiPokok: Number(form.gajiPokok) || 0,
        tunjanganJabatan: Number(form.tunjanganJabatan) || 0,
        tunjanganBthq: Number(form.tunjanganBthq) || 0,
        persentasePotonganSertifikasi: Number(form.persentasePotonganSertifikasi) || 0,
        tunjanganBerasUang: Number(form.tunjanganBerasUang) || settings.defaultBerasUang,
        statusBeras10Kg: form.statusBeras10Kg,
        jumlahJamPengganti: Math.max(0, Number(form.jumlahJamPengganti) || 0),
        tarifJamPengganti: Math.max(0, Number(form.tarifJamPengganti) || 0),
        jumlahJamMeninggalkan: Math.max(0, Number(form.jumlahJamMeninggalkan) || 0),
        tarifJamMeninggalkan: Math.max(0, Number(form.tarifJamMeninggalkan) || 0),
        aktif: form.aktif,
      };

      if (editingEmp) {
        await api.updateEmployee(editingEmp.id, payload);
        setToast({ type: 'ok', text: `Data ${form.namaLengkap} berhasil diperbarui.` });
      } else {
        await api.createEmployee(payload);
        setToast({ type: 'ok', text: `Pegawai baru ${form.namaLengkap} berhasil ditambahkan.` });
      }
      setShowFormModal(false);
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data pegawai.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    try {
      const res = await api.resetEmployeePassword(resetTarget.id, resetPass);
      setToast({ type: 'ok', text: res.message });
      setResetTarget(null);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mereset password.',
      });
    } finally {
      setResetting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteEmployee(deleteTarget.id);
      setToast({ type: 'ok', text: `Pegawai ${deleteTarget.namaLengkap} telah dihapus.` });
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus pegawai.',
      });
    } finally {
      setDeleting(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportSummary(null);
    try {
      const existingPhones = new Set(employees.map((emp) => emp.noHp));
      const parsed = await parseEmployeeImportFile(file, existingPhones);
      setParsedRows(parsed);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.',
      });
    }
  }

  async function handleExecuteImport() {
    const validRows = parsedRows.filter((r) => r.valid);
    if (validRows.length === 0) return;
    setImporting(true);
    try {
      const res = await api.importEmployees(
        validRows.map((r) => ({
          rowIndex: r.rowIndex,
          noUrut: r.noUrut,
          namaLengkap: r.namaLengkap,
          niy: r.niy,
          noHp: r.noHp,
          passwordAwal: r.passwordAwal,
          unit: r.unit,
          jabatan: r.jabatan,
          uraianTunjanganJabatan: r.uraianTunjanganJabatan,
          tmt: r.tmt,
          masaKerja: r.masaKerja,
          pendidikan: r.pendidikan,
          jpPerPekan: r.jpPerPekan,
          gajiPokok: r.gajiPokok,
          tunjanganJabatan: r.tunjanganJabatan,
          tunjanganBthq: r.tunjanganBthq,
          persentasePotonganSertifikasi: r.persentasePotonganSertifikasi,
          tunjanganBerasUang: r.tunjanganBerasUang,
          statusBeras10Kg: r.statusBeras10Kg,
          jumlahJamPengganti: r.jumlahJamPengganti,
          tarifJamPengganti: r.tarifJamPengganti,
          jumlahJamMeninggalkan: r.jumlahJamMeninggalkan,
          tarifJamMeninggalkan: r.tarifJamMeninggalkan,
        })),
        duplicateMode
      );
      setImportSummary(res.summary);
      await onRefresh();
      setToast({
        type: 'ok',
        text: `Import selesai: ${res.summary.imported} ditambah, ${res.summary.updated} diperbarui, ${res.summary.skipped} dilewati.`,
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengimpor data pegawai.',
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Data Master Pegawai & Guru
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Total {employees.length} pegawai terdaftar · Username login menggunakan Nomor HP aktif
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadEmployeeTemplateXlsx}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Download Template Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setParsedRows([]);
              setImportSummary(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-emerald-700 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Tambah Pegawai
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
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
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
            placeholder="Cari nama, NIY, No. HP, atau jabatan..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700"
          />
        </div>
      </div>

      {/* Employee Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-4">Nama Lengkap & Jabatan</th>
                <th className="py-3 px-4">Unit</th>
                <th className="py-3 px-4">No. HP (Username)</th>
                <th className="py-3 px-4 text-right">JP</th>
                <th className="py-3 px-4 text-right">Gaji Pokok</th>
                <th className="py-3 px-4 text-right">Tunj. Jabatan + BTHQ</th>
                <th className="py-3 px-4">Jam Pengganti / Meninggalkan</th>
                <th className="py-3 px-4">Beras / Sertifikasi</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500">
                    Tidak ada pegawai yang sesuai dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                filtered.map((emp, idx) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{emp.namaLengkap}</p>
                      <p className="text-xs text-slate-500">
                        NIY {emp.niy || '-'} · {emp.jabatan}
                        {emp.role === 'admin' ? ' · Admin/Bendahara' : ''}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        TMT: {emp.tmt || '-'} · Masa Kerja: {emp.masaKerja || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {emp.unit}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {emp.noHp}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-700">
                      {emp.jpPerPekan}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatRupiah(emp.gajiPokok)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {formatRupiah(emp.tunjanganJabatan + emp.tunjanganBthq)}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <p className="font-mono-num text-emerald-700">
                        +{emp.jumlahJamPengganti || 0} jam ×{' '}
                        {formatRupiah(emp.tarifJamPengganti ?? 8000)}
                      </p>
                      <p className="font-mono-num text-[11px] text-amber-700">
                        -{emp.jumlahJamMeninggalkan || 0} jam ×{' '}
                        {formatRupiah(emp.tarifJamMeninggalkan ?? 8000)}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <p>
                        {emp.statusBeras10Kg
                          ? 'Beras 10 Kg'
                          : formatRupiah(emp.tunjanganBerasUang)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Pot. Sertifikasi:{' '}
                        {Math.round(emp.persentasePotonganSertifikasi * 100)}%
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(emp)}
                          title="Edit Pegawai"
                          className="p-1.5 text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(emp);
                            setResetPass('alwahdah123');
                          }}
                          title="Reset Password"
                          className="p-1.5 text-slate-600 hover:text-amber-700 hover:bg-amber-50 rounded-md transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        {emp.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(emp)}
                            title="Hapus Pegawai"
                            className="p-1.5 text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Employee Modal */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-4 overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingEmp ? 'Edit Data Pegawai' : 'Tambah Pegawai Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.namaLengkap}
                    onChange={(e) => setForm({ ...form, namaLengkap: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    No. HP / Username Login *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.noHp}
                    onChange={(e) => setForm({ ...form, noHp: e.target.value })}
                    placeholder="08xxxxxxxxxx"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                {!editingEmp && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Password Awal (min. 6 karakter) *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={form.passwordAwal}
                      onChange={(e) => setForm({ ...form, passwordAwal: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NIY</label>
                  <input
                    type="text"
                    value={form.niy}
                    onChange={(e) => setForm({ ...form, niy: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Kerja *
                  </label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as UnitKerja })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="SMPIT">SMPIT</option>
                    <option value="SDIT">SDIT</option>
                    <option value="TKIT">TKIT</option>
                    <option value="Yayasan">Yayasan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran Akun (RBAC)
                  </label>
                  <select
                    value={form.role}
                    disabled={editingEmp?.id === currentUser.id}
                    onChange={(e) =>
                      setForm({ ...form, role: e.target.value as 'admin' | 'pegawai' })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="pegawai">Pegawai / Guru</option>
                    <option value="admin">Admin / Bendahara / HRD</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jabatan
                  </label>
                  <input
                    type="text"
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Uraian Tunjangan Jabatan
                  </label>
                  <input
                    type="text"
                    value={form.uraianTunjanganJabatan}
                    onChange={(e) =>
                      setForm({ ...form, uraianTunjanganJabatan: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    TMT (Terhitung Mulai Tanggal)
                  </label>
                  <input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(form.tmt) ? form.tmt : ''}
                    onChange={(e) => {
                      const nextTmt = e.target.value;
                      setForm({
                        ...form,
                        tmt: nextTmt,
                        masaKerja: calculateMasaKerja(nextTmt),
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Masa Kerja (Otomatis dari TMT)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={
                      form.masaKerja ||
                      (form.tmt ? calculateMasaKerja(form.tmt) : '') ||
                      '-'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pendidikan Terakhir
                  </label>
                  <input
                    type="text"
                    value={form.pendidikan}
                    onChange={(e) => setForm({ ...form, pendidikan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah JP / Pekan
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.jpPerPekan}
                    onChange={(e) => setForm({ ...form, jpPerPekan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Gaji Pokok (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.gajiPokok}
                    onChange={(e) => setForm({ ...form, gajiPokok: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tunjangan Jabatan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.tunjanganJabatan}
                    onChange={(e) => setForm({ ...form, tunjanganJabatan: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tunjangan Pengajar Al-Qur’an / BTHQ (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.tunjanganBthq}
                    onChange={(e) => setForm({ ...form, tunjanganBthq: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Persentase Potongan Sertifikasi (0.15 = 15%, 0.30 = 30%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={form.persentasePotonganSertifikasi}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        persentasePotonganSertifikasi: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Harga / Tunjangan Beras (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.tunjanganBerasUang}
                    onChange={(e) => setForm({ ...form, tunjanganBerasUang: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div className="flex items-start gap-3 pt-4">
                  <input
                    id="chk-beras-10kg"
                    type="checkbox"
                    checked={form.statusBeras10Kg}
                    onChange={(e) => setForm({ ...form, statusBeras10Kg: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-emerald-800"
                  />
                  <label htmlFor="chk-beras-10kg" className="text-xs text-slate-700 leading-snug">
                    <strong>Dijadikan Beras 10 Kg</strong> (Harga beras tetap tampil di slip gaji, dan total gaji yang diuangkan dikurangi harga beras)
                  </label>
                </div>

                {/* Komponen Jam Pengganti & Jam Meninggalkan */}
                <div className="sm:col-span-2 pt-3 border-t border-slate-200 space-y-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800">
                      Jam Pengganti (Penambah Gaji) & Jam Meninggalkan (Potongan Gaji)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Jam pengganti otomatis menambah gaji kotor, sedangkan jam meninggalkan menjadi potongan pada slip gaji.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-3">
                      <p className="text-xs font-bold text-emerald-900">
                        Jam Pengganti (Penambah Gaji)
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Jumlah Jam Pengganti
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={form.jumlahJamPengganti}
                            onChange={(e) =>
                              setForm({ ...form, jumlahJamPengganti: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Tarif / Jam (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={form.tarifJamPengganti}
                            onChange={(e) =>
                              setForm({ ...form, tarifJamPengganti: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-emerald-800 font-mono-num">
                        Penambah gaji: +
                        {formatRupiah(
                          Math.round(
                            (Number(form.jumlahJamPengganti) || 0) *
                              (Number(form.tarifJamPengganti) || 0)
                          )
                        )}
                      </p>
                    </div>

                    <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 space-y-3">
                      <p className="text-xs font-bold text-amber-900">
                        Jam Meninggalkan (Potongan Gaji)
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Jumlah Jam Meninggalkan
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={form.jumlahJamMeninggalkan}
                            onChange={(e) =>
                              setForm({ ...form, jumlahJamMeninggalkan: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Tarif / Jam (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={form.tarifJamMeninggalkan}
                            onChange={(e) =>
                              setForm({ ...form, tarifJamMeninggalkan: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono-num"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-amber-800 font-mono-num">
                        Potongan gaji: -
                        {formatRupiah(
                          Math.round(
                            (Number(form.jumlahJamMeninggalkan) || 0) *
                              (Number(form.tarifJamMeninggalkan) || 0)
                          )
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Data Pegawai'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Reset Password Pegawai</h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Atur ulang password login untuk{' '}
                <span className="font-semibold text-slate-900">
                  {resetTarget.namaLengkap}
                </span>{' '}
                ({resetTarget.noHp}).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (minimal 6 karakter)
                </label>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
                >
                  {resetting ? 'Memproses...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Hapus Data Pegawai?</h3>
            <p className="text-sm text-slate-600">
              Data master dan riwayat absensi milik{' '}
              <span className="font-semibold text-slate-900">
                {deleteTarget.namaLengkap}
              </span>{' '}
              akan dihapus dari sistem.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Pegawai'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Excel / CSV Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl my-4 overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-emerald-800" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Import Data Pegawai dari Excel / CSV
                  </h3>
                  <p className="text-xs text-slate-500">
                    Unggah file .xlsx atau .csv sesuai template resmi yayasan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-800">
                    1. Pilih File Excel (.xlsx) atau CSV
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileSelected}
                    className="block text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white file:text-slate-700 hover:file:bg-slate-100 cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-slate-700">
                    Jika No. HP sudah ada:
                  </label>
                  <select
                    value={duplicateMode}
                    onChange={(e) =>
                      setDuplicateMode(e.target.value as 'skip' | 'update')
                    }
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="skip">Lewati (Skip)</option>
                    <option value="update">Perbarui Data Lama</option>
                  </select>
                </div>
              </div>

              {parsedRows.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-4">
                      <span className="text-slate-700">
                        Total baris: <strong>{parsedRows.length}</strong>
                      </span>
                      <span className="text-emerald-700">
                        Valid: <strong>{parsedRows.filter((r) => r.valid).length}</strong>
                      </span>
                      <span className="text-red-700">
                        Error: <strong>{parsedRows.filter((r) => !r.valid).length}</strong>
                      </span>
                      <span className="text-amber-700">
                        Duplikat Terdaftar:{' '}
                        <strong>
                          {parsedRows.filter((r) => r.isDuplicateExisting).length}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-80">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3">Baris</th>
                          <th className="py-2 px-3">Nama Lengkap</th>
                          <th className="py-2 px-3">No. HP</th>
                          <th className="py-2 px-3">Unit</th>
                          <th className="py-2 px-3">TMT / Masa Kerja</th>
                          <th className="py-2 px-3 text-right">Gapok</th>
                          <th className="py-2 px-3">Status Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedRows.map((row) => (
                          <tr
                            key={row.rowIndex}
                            className={!row.valid ? 'bg-red-50/50' : ''}
                          >
                            <td className="py-2 px-3 font-mono-num">{row.rowIndex}</td>
                            <td className="py-2 px-3 font-medium text-slate-900">
                              {row.namaLengkap || '-'}
                            </td>
                            <td className="py-2 px-3 font-mono-num">{row.noHp || '-'}</td>
                            <td className="py-2 px-3">{row.unit || '-'}</td>
                            <td className="py-2 px-3 text-slate-600">
                              {row.tmt || '-'} ({row.masaKerja || '-'})
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num">
                              {formatRupiah(row.gajiPokok)}
                            </td>
                            <td className="py-2 px-3">
                              {!row.valid ? (
                                <span className="text-red-700 font-medium">
                                  Error: {row.errors.join(', ')}
                                </span>
                              ) : row.isDuplicateExisting ? (
                                <span className="text-amber-700 font-medium">
                                  No. HP sudah terdaftar (
                                  {duplicateMode === 'update' ? 'akan diperbarui' : 'dilewati'})
                                </span>
                              ) : (
                                <span className="text-emerald-700 font-medium">
                                  Siap diimpor
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {importSummary && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    Import selesai: {importSummary.imported} ditambahkan,{' '}
                    {importSummary.updated} diperbarui, {importSummary.skipped} dilewati,{' '}
                    {importSummary.error} gagal.
                  </span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 flex justify-between items-center">
                <button
                  type="button"
                  onClick={downloadEmployeeTemplateXlsx}
                  className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
                >
                  Unduh Template Excel Standar
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    disabled={
                      importing || parsedRows.filter((r) => r.valid).length === 0
                    }
                    onClick={handleExecuteImport}
                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {importing ? 'Mengimpor...' : 'Jalankan Import'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
