import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
  Search,
  Table2,
  UploadCloud,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  buildAttendanceSheetRows,
  buildPayrollSheetRows,
  createSpreadsheetWithTabs,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  listDriveSpreadsheets,
  parseEmployeeRowsFromSheetValues,
  readSheetValues,
  writeSheetValues,
} from '../lib/googleSheets.ts';
import type {
  DriveSpreadsheetItem,
  ParsedSheetEmployeeRow,
  SpreadsheetMetadata,
} from '../lib/googleSheets.ts';
import {
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from '../lib/googleWorkspaceAuth.ts';
import {
  formatPeriode,
  formatRupiah,
  NAMA_BULAN_ID,
} from '../shared/payroll.ts';
import type {
  AttendanceRecord,
  Employee,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
} from '../shared/types.ts';
import GoogleSignInButton from './GoogleSignInButton.tsx';

interface GoogleSheetsPageProps {
  employees: Employee[];
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onChangePeriode: (bulan: number, tahun: number) => void;
  onEmployeesImported: () => Promise<void>;
}

const UNIT_FILTERS: Array<'Semua' | UnitKerja> = [
  'Semua',
  'SMPIT',
  'SDIT',
  'TKIT',
  'Yayasan',
];

type PendingAction =
  | {
      kind: 'create_export';
      title: string;
      slipCount: number;
      attCount: number;
    }
  | {
      kind: 'overwrite_export';
      spreadsheetId: string;
      spreadsheetTitle: string;
      spreadsheetUrl: string;
      sheetTitle: string;
      dataset: 'payroll' | 'attendance';
      rowCount: number;
    }
  | {
      kind: 'import_employees';
      validCount: number;
      duplicateCount: number;
      duplicateMode: 'skip' | 'update';
      spreadsheetTitle: string;
      sheetTitle: string;
    };

export default function GoogleSheetsPage({
  employees,
  settings,
  bulan,
  tahun,
  onChangePeriode,
  onEmployeesImported,
}: GoogleSheetsPageProps) {
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getGoogleAccessToken());
  const [loggingIn, setLoggingIn] = useState(false);

  const [modeTab, setModeTab] = useState<'export' | 'import'>('export');
  const [unitFilter, setUnitFilter] = useState<'Semua' | UnitKerja>('Semua');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // App data for export
  const [slips, setSlips] = useState<PayrollSlip[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [loadingAppData, setLoadingAppData] = useState(false);

  // Drive & Sheet selection state
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetItem[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [loadingDrive, setLoadingDrive] = useState(false);

  const [targetMode, setTargetMode] = useState<'new' | 'existing'>('new');
  const [newSpreadsheetTitle, setNewSpreadsheetTitle] = useState(
    () => `Rekap Gaji & Absensi ${settings.namaLembaga || 'SIT Al-Wahdah'} — ${formatPeriode(bulan, tahun)}`
  );
  const [existingDataset, setExistingDataset] = useState<'payroll' | 'attendance'>('payroll');

  const [manualSpreadsheetInput, setManualSpreadsheetInput] = useState('');
  const [selectedMeta, setSelectedMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState('');
  const [loadingMeta, setLoadingMeta] = useState(false);

  // Read / Preview / Import state
  const [sheetRawRows, setSheetRawRows] = useState<string[][]>([]);
  const [parsedEmployees, setParsedEmployees] = useState<ParsedSheetEmployeeRow[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [loadingRead, setLoadingRead] = useState(false);

  // Confirmation modal & execution
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [executing, setExecuting] = useState(false);
  const [lastSyncedLink, setLastSyncedLink] = useState<{
    title: string;
    url: string;
    detail: string;
  } | null>(null);

  useEffect(() => {
    setNewSpreadsheetTitle(
      `Rekap Gaji & Absensi ${settings.namaLembaga || 'SIT Al-Wahdah'} — ${formatPeriode(bulan, tahun)}`
    );
  }, [bulan, tahun, settings.namaLembaga]);

  const loadDriveList = useCallback(async (query = '') => {
    const token = getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLoadingDrive(true);
    try {
      const files = await listDriveSpreadsheets(token, query);
      setDriveFiles(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat daftar Google Sheets.';
      if (msg.includes('kedaluwarsa')) setNeedsAuth(true);
      setToast({ type: 'err', text: msg });
    } finally {
      setLoadingDrive(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initGoogleAuth(
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(false);
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!needsAuth && getGoogleAccessToken()) {
      void loadDriveList('');
    }
  }, [needsAuth, loadDriveList]);

  useEffect(() => {
    let active = true;
    async function loadAppPayrollAndAttendance() {
      setLoadingAppData(true);
      try {
        const [slipRes, attRes] = await Promise.all([
          api.getPayrollSlips({ bulan, tahun, unit: unitFilter }),
          api.getAttendance({ bulan, tahun, unit: unitFilter }),
        ]);
        if (active) {
          setSlips(slipRes.slips);
          setAttendanceRecords(attRes.records);
        }
      } catch {
        // handled silently
      } finally {
        if (active) setLoadingAppData(false);
      }
    }
    void loadAppPayrollAndAttendance();
    return () => {
      active = false;
    };
  }, [bulan, tahun, unitFilter]);

  async function handleGoogleSignIn() {
    setLoggingIn(true);
    setToast(null);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setNeedsAuth(false);
      setToast({
        type: 'ok',
        text: `Berhasil terhubung ke Google (${res.user.email || res.user.displayName || 'Akun Google'}).`,
      });
      await loadDriveList(driveSearch);
    } catch (err) {
      setToast({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menghubungkan akun Google. Pastikan pop-up browser tidak diblokir.',
      });
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleGoogleDisconnect() {
    await googleSignOut();
    setGoogleUser(null);
    setNeedsAuth(true);
    setDriveFiles([]);
    setSelectedMeta(null);
    setSelectedSheetTitle('');
    setSheetRawRows([]);
    setParsedEmployees([]);
  }

  async function handleSelectSpreadsheet(spreadsheetIdOrUrl: string) {
    const token = getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const id = extractSpreadsheetId(spreadsheetIdOrUrl);
    if (!id) return;
    setLoadingMeta(true);
    setToast(null);
    setSheetRawRows([]);
    setParsedEmployees([]);
    try {
      const meta = await getSpreadsheetMetadata(token, id);
      setSelectedMeta(meta);
      const firstTitle = meta.sheets[0]?.title || '';
      setSelectedSheetTitle(firstTitle);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca metadata spreadsheet.';
      if (msg.includes('kedaluwarsa')) setNeedsAuth(true);
      setToast({ type: 'err', text: msg });
    } finally {
      setLoadingMeta(false);
    }
  }

  async function handleReadSelectedSheet() {
    const token = getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    if (!selectedMeta || !selectedSheetTitle) {
      setToast({ type: 'err', text: 'Pilih spreadsheet dan tab sheet terlebih dahulu.' });
      return;
    }
    setLoadingRead(true);
    setToast(null);
    try {
      const values = await readSheetValues(token, selectedMeta.spreadsheetId, selectedSheetTitle);
      setSheetRawRows(values);
      if (modeTab === 'import') {
        const existingPhones = new Set(employees.map((e) => e.noHp));
        const parsed = parseEmployeeRowsFromSheetValues(values, existingPhones);
        setParsedEmployees(parsed);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca isi Google Sheet.';
      if (msg.includes('kedaluwarsa')) setNeedsAuth(true);
      setToast({ type: 'err', text: msg });
      setParsedEmployees([]);
    } finally {
      setLoadingRead(false);
    }
  }

  function requestExportConfirmation() {
    setToast(null);
    if (!getGoogleAccessToken()) {
      setNeedsAuth(true);
      return;
    }
    if (targetMode === 'new') {
      const title = newSpreadsheetTitle.trim();
      if (!title) {
        setToast({ type: 'err', text: 'Judul spreadsheet baru wajib diisi.' });
        return;
      }
      setPendingAction({
        kind: 'create_export',
        title,
        slipCount: slips.length,
        attCount: attendanceRecords.length,
      });
    } else {
      if (!selectedMeta || !selectedSheetTitle) {
        setToast({
          type: 'err',
          text: 'Pilih spreadsheet tujuan dan tab sheet terlebih dahulu.',
        });
        return;
      }
      setPendingAction({
        kind: 'overwrite_export',
        spreadsheetId: selectedMeta.spreadsheetId,
        spreadsheetTitle: selectedMeta.title,
        spreadsheetUrl: selectedMeta.spreadsheetUrl,
        sheetTitle: selectedSheetTitle,
        dataset: existingDataset,
        rowCount: existingDataset === 'payroll' ? slips.length : attendanceRecords.length,
      });
    }
  }

  function requestImportConfirmation() {
    setToast(null);
    const validRows = parsedEmployees.filter((r) => r.valid);
    if (validRows.length === 0 || !selectedMeta || !selectedSheetTitle) {
      setToast({ type: 'err', text: 'Tidak ada baris pegawai valid untuk diimpor.' });
      return;
    }
    setPendingAction({
      kind: 'import_employees',
      validCount: validRows.length,
      duplicateCount: validRows.filter((r) => r.isDuplicateExisting).length,
      duplicateMode,
      spreadsheetTitle: selectedMeta.title,
      sheetTitle: selectedSheetTitle,
    });
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setExecuting(true);
    setToast(null);
    try {
      if (pendingAction.kind === 'create_export') {
        const token = getGoogleAccessToken();
        if (!token) {
          setNeedsAuth(true);
          setPendingAction(null);
          return;
        }
        const meta = await createSpreadsheetWithTabs(token, pendingAction.title, [
          'Rekap Penggajian',
          'Log Absensi',
        ]);
        const payrollRows = buildPayrollSheetRows(slips, bulan, tahun, settings);
        const attRows = buildAttendanceSheetRows(
          attendanceRecords,
          employees,
          bulan,
          tahun,
          settings
        );
        await writeSheetValues(token, meta.spreadsheetId, 'Rekap Penggajian', payrollRows);
        await writeSheetValues(token, meta.spreadsheetId, 'Log Absensi', attRows);

        setLastSyncedLink({
          title: meta.title,
          url: meta.spreadsheetUrl,
          detail: `${slips.length} data slip gaji & ${attendanceRecords.length} baris absensi berhasil dibuat di Google Sheets.`,
        });
        setToast({
          type: 'ok',
          text: `Spreadsheet "${meta.title}" berhasil dibuat dan diisi data periode ${formatPeriode(bulan, tahun)}.`,
        });
        await loadDriveList(driveSearch);
      } else if (pendingAction.kind === 'overwrite_export') {
        const token = getGoogleAccessToken();
        if (!token) {
          setNeedsAuth(true);
          setPendingAction(null);
          return;
        }
        const rows =
          pendingAction.dataset === 'payroll'
            ? buildPayrollSheetRows(slips, bulan, tahun, settings)
            : buildAttendanceSheetRows(attendanceRecords, employees, bulan, tahun, settings);
        const result = await writeSheetValues(
          token,
          pendingAction.spreadsheetId,
          pendingAction.sheetTitle,
          rows
        );
        setLastSyncedLink({
          title: `${pendingAction.spreadsheetTitle} (${pendingAction.sheetTitle})`,
          url: pendingAction.spreadsheetUrl,
          detail: `${result.updatedRows} baris (${result.updatedCells} sel) berhasil diperbarui.`,
        });
        setToast({
          type: 'ok',
          text: `Tab "${pendingAction.sheetTitle}" pada "${pendingAction.spreadsheetTitle}" berhasil diperbarui.`,
        });
      } else if (pendingAction.kind === 'import_employees') {
        const validRows = parsedEmployees.filter((r) => r.valid);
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
          pendingAction.duplicateMode
        );
        await onEmployeesImported();
        setToast({
          type: 'ok',
          text: `Impor dari Google Sheets selesai: ${res.summary.imported} ditambahkan, ${res.summary.updated} diperbarui, ${res.summary.skipped} dilewati.`,
        });
      }
      setPendingAction(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operasi Google Sheets gagal.';
      if (msg.includes('kedaluwarsa')) setNeedsAuth(true);
      setToast({ type: 'err', text: msg });
      setPendingAction(null);
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Integrasi Google Sheets & Drive
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Sinkronkan rekap gaji & absensi ke Google Sheets atau baca & impor master data pegawai langsung dari Google Drive Anda.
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

      {/* Google Account Connection Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-800" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              {needsAuth
                ? 'Hubungkan Akun Google Anda'
                : `Terhubung: ${googleUser?.displayName || googleUser?.email || 'Akun Google'}`}
            </p>
            <p className="text-xs text-slate-500">
              {needsAuth
                ? 'Masuk dengan Google untuk mengakses daftar Google Sheets di Drive dan menyinkronkan data.'
                : googleUser?.email || 'Akses Google Sheets & Drive aktif di sesi ini.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {needsAuth ? (
            <GoogleSignInButton
              onClick={() => void handleGoogleSignIn()}
              disabled={loggingIn}
              label={loggingIn ? 'Menghubungkan...' : 'Sign in with Google'}
            />
          ) : (
            <>
              <button
                type="button"
                disabled={loadingDrive}
                onClick={() => void loadDriveList(driveSearch)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-spin' : ''}`} />
                Muat Ulang Drive
              </button>
              <button
                type="button"
                onClick={() => void handleGoogleDisconnect()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Putuskan
              </button>
            </>
          )}
        </div>
      </div>

      {lastSyncedLink && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">{lastSyncedLink.title}</p>
              <p className="text-emerald-800">{lastSyncedLink.detail}</p>
            </div>
          </div>
          <a
            href={lastSyncedLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
          >
            Buka di Google Sheets
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {!needsAuth && (
        <>
          {/* Sub-navigation Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setModeTab('export')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                modeTab === 'export'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ekspor & Sinkronkan Laporan
            </button>
            <button
              type="button"
              onClick={() => setModeTab('import')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                modeTab === 'import'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Baca & Impor Pegawai dari Sheet
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Drive Spreadsheet Picker */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                <FolderOpen className="w-4 h-4 text-emerald-800" />
                <h2 className="text-sm font-bold text-slate-900">
                  Pilih Spreadsheet dari Google Drive
                </h2>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void loadDriveList(driveSearch);
                      }
                    }}
                    placeholder="Cari nama Google Sheet..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadDriveList(driveSearch)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Cari
                </button>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {loadingDrive ? (
                  <p className="p-4 text-xs text-center text-slate-500">
                    Memuat daftar file Google Sheets...
                  </p>
                ) : driveFiles.length === 0 ? (
                  <p className="p-4 text-xs text-center text-slate-500">
                    Tidak ada file Google Sheets ditemukan. Anda dapat membuat spreadsheet baru atau menempel URL/ID sheet di bawah.
                  </p>
                ) : (
                  driveFiles.map((file) => {
                    const active = selectedMeta?.spreadsheetId === file.id;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => {
                          setTargetMode('existing');
                          void handleSelectSpreadsheet(file.id);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          active ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{file.name}</p>
                          <p className="text-[11px] text-slate-500 font-mono-num truncate">
                            ID: {file.id}
                          </p>
                        </div>
                        <Table2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Atau Masukkan URL / ID Google Sheet Manual
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualSpreadsheetInput}
                    onChange={(e) => setManualSpreadsheetInput(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                  <button
                    type="button"
                    disabled={loadingMeta || !manualSpreadsheetInput.trim()}
                    onClick={() => {
                      setTargetMode('existing');
                      void handleSelectSpreadsheet(manualSpreadsheetInput);
                    }}
                    className="px-3 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {loadingMeta ? 'Memuat...' : 'Muat'}
                  </button>
                </div>
              </div>

              {selectedMeta && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 truncate">
                      {selectedMeta.title}
                    </span>
                    <a
                      href={selectedMeta.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-800 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      Buka <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Pilih Tab Sheet (diambil dari metadata)
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={selectedSheetTitle}
                        onChange={(e) => setSelectedSheetTitle(e.target.value)}
                        className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        {selectedMeta.sheets.map((s) => (
                          <option key={s.sheetId} value={s.title}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={loadingRead}
                        onClick={() => void handleReadSelectedSheet()}
                        className="px-3 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold rounded-lg cursor-pointer"
                      >
                        {loadingRead ? 'Membaca...' : 'Baca Isi Tab'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Action Panel */}
            <div className="lg:col-span-7 space-y-6">
              {modeTab === 'export' ? (
                <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                  <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                    <UploadCloud className="w-5 h-5 text-emerald-800" />
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Kirim Rekap Penggajian & Log Absensi ke Google Sheets
                      </h2>
                      <p className="text-xs text-slate-500">
                        Periode {formatPeriode(bulan, tahun)} · Filter Unit: {unitFilter}
                      </p>
                    </div>
                  </div>

                  {/* Filter Unit */}
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit">
                    {UNIT_FILTERS.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setUnitFilter(u)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          unitFilter === u
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>

                  {/* Data Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="text-slate-500">Data Slip Gaji Siap Ekspor</p>
                      <p className="mt-1 text-base font-bold font-mono-num text-slate-900">
                        {loadingAppData ? '...' : `${slips.length} pegawai`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Total Tunai:{' '}
                        {formatRupiah(
                          slips.reduce((acc, s) => acc + s.gajiDiterimaUangTunai, 0)
                        )}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="text-slate-500">Log Absensi Siap Ekspor</p>
                      <p className="mt-1 text-base font-bold font-mono-num text-slate-900">
                        {loadingAppData ? '...' : `${attendanceRecords.length} catatan`}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Periode {formatPeriode(bulan, tahun)}
                      </p>
                    </div>
                  </div>

                  {/* Target mode */}
                  <div className="space-y-3 text-xs">
                    <label className="block font-bold text-slate-800">
                      Tujuan Penyimpanan Google Sheets
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setTargetMode('new')}
                        className={`p-3.5 rounded-lg border text-left cursor-pointer ${
                          targetMode === 'new'
                            ? 'border-emerald-700 bg-emerald-50/50 text-emerald-950'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <p className="font-bold">Buat Spreadsheet Baru</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Otomatis membuat tab Rekap Penggajian & Log Absensi
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTargetMode('existing')}
                        className={`p-3.5 rounded-lg border text-left cursor-pointer ${
                          targetMode === 'existing'
                            ? 'border-emerald-700 bg-emerald-50/50 text-emerald-950'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <p className="font-bold">Perbarui Spreadsheet Yang Ada</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Tulis ulang tab terpilih dari panel kiri
                        </p>
                      </button>
                    </div>

                    {targetMode === 'new' ? (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Judul File Google Spreadsheet Baru *
                        </label>
                        <input
                          type="text"
                          value={newSpreadsheetTitle}
                          onChange={(e) => setNewSpreadsheetTitle(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    ) : (
                      <div className="space-y-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            Data yang Ditulis ke Tab "{selectedSheetTitle || '-'}"
                          </label>
                          <select
                            value={existingDataset}
                            onChange={(e) =>
                              setExistingDataset(e.target.value as 'payroll' | 'attendance')
                            }
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="payroll">
                              Rekap Penggajian ({slips.length} pegawai)
                            </option>
                            <option value="attendance">
                              Log Absensi ({attendanceRecords.length} baris)
                            </option>
                          </select>
                        </div>
                        {!selectedMeta && (
                          <p className="text-[11px] text-amber-700">
                            Pilih spreadsheet di panel kiri terlebih dahulu.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end border-t border-slate-100">
                    <button
                      type="button"
                      disabled={loadingAppData || executing}
                      onClick={requestExportConfirmation}
                      className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      <UploadCloud className="w-4 h-4" />
                      {targetMode === 'new'
                        ? 'Buat & Ekspor ke Google Sheets'
                        : 'Sinkronkan ke Tab Terpilih'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Baca & Impor Data Pegawai dari Google Sheets
                      </h2>
                      <p className="text-xs text-slate-500">
                        Pilih file & tab pada panel kiri lalu klik "Baca Isi Tab" untuk validasi sebelum impor.
                      </p>
                    </div>
                  </div>

                  {parsedEmployees.length === 0 ? (
                    <div className="p-8 text-center border border-dashed border-slate-300 rounded-xl text-xs text-slate-500 space-y-2">
                      <p>
                        Belum ada data sheet yang dibaca. Pilih spreadsheet & tab pada panel kiri lalu klik{' '}
                        <strong className="text-slate-700">Baca Isi Tab</strong>.
                      </p>
                      <p className="text-[11px]">
                        Kolom yang dikenali otomatis: Nama Lengkap, No HP, Unit (SMPIT/SDIT/TKIT/Yayasan), Jabatan, Gaji Pokok, Tunj. Jabatan, Tunj. BTHQ, dll.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-4">
                          <span>
                            Total: <strong>{parsedEmployees.length}</strong>
                          </span>
                          <span className="text-emerald-700">
                            Valid:{' '}
                            <strong>{parsedEmployees.filter((r) => r.valid).length}</strong>
                          </span>
                          <span className="text-red-700">
                            Error:{' '}
                            <strong>{parsedEmployees.filter((r) => !r.valid).length}</strong>
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-slate-600">Jika No. HP sudah ada:</span>
                          <select
                            value={duplicateMode}
                            onChange={(e) =>
                              setDuplicateMode(e.target.value as 'skip' | 'update')
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white"
                          >
                            <option value="skip">Lewati (Skip)</option>
                            <option value="update">Perbarui Data Lama</option>
                          </select>
                        </div>
                      </div>

                      <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-72">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                            <tr>
                              <th className="py-2 px-3">Baris</th>
                              <th className="py-2 px-3">Nama Lengkap</th>
                              <th className="py-2 px-3">No HP</th>
                              <th className="py-2 px-3">Unit</th>
                              <th className="py-2 px-3 text-right">Gapok</th>
                              <th className="py-2 px-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {parsedEmployees.map((row) => (
                              <tr
                                key={row.rowIndex}
                                className={!row.valid ? 'bg-red-50/50' : ''}
                              >
                                <td className="py-2 px-3 font-mono-num">{row.rowIndex}</td>
                                <td className="py-2 px-3 font-medium text-slate-900">
                                  {row.namaLengkap || '-'}
                                </td>
                                <td className="py-2 px-3 font-mono-num">
                                  {row.noHp || '-'}
                                </td>
                                <td className="py-2 px-3">{row.unit || '-'}</td>
                                <td className="py-2 px-3 text-right font-mono-num">
                                  {formatRupiah(row.gajiPokok)}
                                </td>
                                <td className="py-2 px-3">
                                  {!row.valid ? (
                                    <span className="text-red-700 font-medium">
                                      {row.errors.join(', ')}
                                    </span>
                                  ) : row.isDuplicateExisting ? (
                                    <span className="text-amber-700 font-medium">
                                      Terdaftar (
                                      {duplicateMode === 'update'
                                        ? 'diperbarui'
                                        : 'dilewati'}
                                      )
                                    </span>
                                  ) : (
                                    <span className="text-emerald-700 font-medium">
                                      Siap impor
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex justify-end pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={
                            executing ||
                            parsedEmployees.filter((r) => r.valid).length === 0
                          }
                          onClick={requestImportConfirmation}
                          className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          Impor {parsedEmployees.filter((r) => r.valid).length} Pegawai ke Sistem
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Live Raw Preview of Read Sheet */}
              {sheetRawRows.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <h3 className="text-xs font-bold text-slate-800">
                    Pratinjau Isi Tab "{selectedSheetTitle}" ({sheetRawRows.length} baris)
                  </h3>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-60">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <tbody>
                        {sheetRawRows.slice(0, 15).map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-slate-50 font-semibold border-b border-slate-200'
                                : 'border-b border-slate-100'
                            }
                          >
                            {row.slice(0, 10).map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="py-1.5 px-2.5 whitespace-nowrap max-w-[180px] truncate"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Mandatory Confirmation Modal before Mutating Google Sheets / Importing */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Konfirmasi Perubahan Data
                </h3>
              </div>
              <button
                type="button"
                disabled={executing}
                onClick={() => setPendingAction(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700 leading-relaxed">
              {pendingAction.kind === 'create_export' && (
                <>
                  <p>
                    Apakah Anda yakin ingin membuat file Google Spreadsheet baru di Google Drive Anda?
                  </p>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <p>
                      <strong>Judul File:</strong> {pendingAction.title}
                    </p>
                    <p>
                      <strong>Tab yang dibuat:</strong> Rekap Penggajian ({pendingAction.slipCount}{' '}
                      pegawai) & Log Absensi ({pendingAction.attCount} baris)
                    </p>
                  </div>
                </>
              )}

              {pendingAction.kind === 'overwrite_export' && (
                <>
                  <p>
                    Operasi ini akan <strong>menghapus dan menulis ulang seluruh isi</strong> pada tab target di Google Sheets Anda:
                  </p>
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 space-y-1">
                    <p>
                      <strong>Spreadsheet:</strong> {pendingAction.spreadsheetTitle}
                    </p>
                    <p>
                      <strong>Tab Target:</strong> {pendingAction.sheetTitle}
                    </p>
                    <p>
                      <strong>Data Baru:</strong>{' '}
                      {pendingAction.dataset === 'payroll'
                        ? `Rekap Penggajian (${pendingAction.rowCount} pegawai)`
                        : `Log Absensi (${pendingAction.rowCount} baris)`}
                    </p>
                  </div>
                </>
              )}

              {pendingAction.kind === 'import_employees' && (
                <>
                  <p>
                    Apakah Anda yakin ingin mengimpor data pegawai dari Google Sheets ke database aplikasi?
                  </p>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <p>
                      <strong>Sumber:</strong> {pendingAction.spreadsheetTitle} · Tab{' '}
                      {pendingAction.sheetTitle}
                    </p>
                    <p>
                      <strong>Jumlah Baris Valid:</strong> {pendingAction.validCount} pegawai (
                      {pendingAction.duplicateCount} sudah terdaftar, mode:{' '}
                      {pendingAction.duplicateMode === 'update'
                        ? 'perbarui data lama'
                        : 'lewati'}
                      )
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={executing}
                onClick={() => setPendingAction(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={executing}
                onClick={() => void executePendingAction()}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {executing ? 'Memproses...' : 'Ya, Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
