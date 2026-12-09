import {
  calculateMasaKerja,
  formatPeriode,
  normalizePhone,
  normalizeTmtDate,
} from '../shared/payroll.ts';
import type {
  AttendanceRecord,
  Employee,
  PayrollSettings,
  PayrollSlip,
} from '../shared/types.ts';

export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  index: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabMeta[];
}

export interface ParsedSheetEmployeeRow {
  rowIndex: number;
  noUrut: number;
  namaLengkap: string;
  niy: string;
  noHp: string;
  passwordAwal: string;
  unit: string;
  jabatan: string;
  uraianTunjanganJabatan: string;
  tmt: string;
  masaKerja: string;
  pendidikan: string;
  jpPerPekan: number;
  gajiPokok: number;
  tunjanganJabatan: number;
  tunjanganBthq: number;
  persentasePotonganSertifikasi: number;
  tunjanganBerasUang: number;
  statusBeras10Kg: boolean;
  jumlahJamPengganti: number;
  tarifJamPengganti: number;
  jumlahJamMeninggalkan: number;
  tarifJamMeninggalkan: number;
  valid: boolean;
  errors: string[];
  isDuplicateExisting: boolean;
}

function escapeA1SheetName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const urlMatch = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(trimmed);
  if (urlMatch) return urlMatch[1];
  return trimmed;
}

async function googleApiFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...((options.headers as Record<string, string>) || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiErr = (data as { error?: { message?: string; status?: string } }).error;
    if (res.status === 401) {
      throw new Error(
        'Sesi izin Google telah kedaluwarsa. Silakan klik "Sign in with Google" kembali.'
      );
    }
    throw new Error(
      apiErr?.message || `Permintaan Google API gagal (HTTP ${res.status}).`
    );
  }
  return data as T;
}

export async function listDriveSpreadsheets(
  accessToken: string,
  searchQuery = ''
): Promise<DriveSpreadsheetItem[]> {
  const escapedSearch = searchQuery.trim().replace(/'/g, "\\'");
  const baseQ =
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const q = escapedSearch
    ? `${baseQ} and name contains '${escapedSearch}'`
    : baseQ;

  const qs = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '30',
  });

  const data = await googleApiFetch<{ files?: DriveSpreadsheetItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${qs.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const qs = new URLSearchParams({
    fields:
      'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,index)',
  });

  const data = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: { sheetId?: number; title?: string; index?: number };
    }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?${qs.toString()}`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet Tanpa Judul',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets || [])
      .map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || 'Sheet',
        index: s.properties?.index ?? 0,
      }))
      .sort((a, b) => a.index - b.index),
  };
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:Z500'
): Promise<string[][]> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const fullRange = `${escapeA1SheetName(sheetTitle)}!${cellRange}`;
  const data = await googleApiFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(fullRange)}`,
    accessToken
  );
  return data.values || [];
}

export async function createSpreadsheetWithTabs(
  accessToken: string,
  title: string,
  tabTitles: string[]
): Promise<SpreadsheetMetadata> {
  const data = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: { sheetId?: number; title?: string; index?: number };
    }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: tabTitles.map((t, index) => ({
        properties: { title: t, index },
      })),
    }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets || []).map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet',
      index: s.properties?.index ?? 0,
    })),
  };
}

export async function writeSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: Array<Array<string | number>>
): Promise<{ updatedCells: number; updatedRows: number }> {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const clearRange = `${escapeA1SheetName(sheetTitle)}!A:Z`;

  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const writeRange = `${escapeA1SheetName(sheetTitle)}!A1`;
  const resp = await googleApiFetch<{
    updatedCells?: number;
    updatedRows?: number;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: writeRange,
        majorDimension: 'ROWS',
        values,
      }),
    }
  );

  return {
    updatedCells: resp.updatedCells || 0,
    updatedRows: resp.updatedRows || values.length,
  };
}

export function buildPayrollSheetRows(
  slips: PayrollSlip[],
  bulan: number,
  tahun: number,
  settings: PayrollSettings
): Array<Array<string | number>> {
  const periode = formatPeriode(bulan, tahun);
  const rows: Array<Array<string | number>> = [
    [settings.namaYayasan],
    [settings.namaLembaga || settings.namaYayasan],
    [`REKAPITULASI PENGGAJIAN GURU & PEGAWAI — PERIODE ${periode.toUpperCase()}`],
    [
      'No',
      'NIY',
      'Nama Lengkap',
      'Unit',
      'Jabatan',
      'TMT',
      'Masa Kerja',
      'No HP',
      'JP/Pekan',
      'Tepat Waktu (Hr)',
      'Terlambat (Kali)',
      'Izin (Hr)',
      'Sakit (Hr)',
      'Ketidakhadiran (Hr)',
      'Gaji Pokok',
      'Tunj. Jabatan',
      'Tunj. BTHQ',
      'Tunj. Kinerja',
      'Jam Pengganti (Jam)',
      'Tunj. Jam Pengganti',
      'Total Gaji Kotor',
      'Harga Beras',
      'Pilihan Beras',
      'Gaji Kotor + Beras (A)',
      'Pot. Ketidakhadiran',
      'Pot. Keterlambatan',
      'Pot. Sertifikasi',
      'Jam Meninggalkan (Jam)',
      'Pot. Jam Meninggalkan',
      'Total Potongan (B)',
      'Total Gaji (A - B)',
      'Pot. Beras 10 Kg',
      'Diuangkan (Tunai)',
      'Status WA',
    ],
  ];

  slips.forEach((s, idx) => {
    rows.push([
      idx + 1,
      s.employee.niy || '-',
      s.employee.namaLengkap,
      s.employee.unit,
      s.employee.jabatan,
      s.employee.tmt || '-',
      s.employee.masaKerja || '-',
      s.employee.noHp,
      s.employee.jpPerPekan,
      s.attendance.jumlahAbsenTepatWaktu,
      s.attendance.jumlahTerlambat,
      s.attendance.jumlahIzin,
      s.attendance.jumlahSakit,
      s.attendance.jumlahKetidakhadiran,
      s.gajiPokok,
      s.tunjanganJabatan,
      s.tunjanganBthq,
      s.tunjanganKinerja,
      s.jumlahJamPengganti,
      s.tunjanganJamPengganti,
      s.totalGajiKotor,
      s.hargaBeras,
      s.statusBeras10Kg ? 'Beras 10 Kg' : 'Konversi Uang',
      s.gajiKotorPlusBeras,
      s.potonganKetidakhadiran,
      s.potonganKeterlambatan,
      s.potonganSertifikasi,
      s.jumlahJamMeninggalkan,
      s.potonganJamMeninggalkan,
      s.totalPotongan,
      s.gajiDiterima,
      s.potonganKonversiBeras,
      s.gajiDiterimaUangTunai,
      s.whatsappStatus === 'terkirim' ? 'Terkirim' : 'Belum Dikirim',
    ]);
  });

  return rows;
}

export function buildAttendanceSheetRows(
  records: AttendanceRecord[],
  employees: Employee[],
  bulan: number,
  tahun: number,
  settings: PayrollSettings
): Array<Array<string | number>> {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const periode = formatPeriode(bulan, tahun);

  const rows: Array<Array<string | number>> = [
    [settings.namaYayasan],
    [`LOG ABSENSI PEGAWAI & GURU — PERIODE ${periode.toUpperCase()}`],
    [
      'No',
      'Tanggal',
      'Nama Lengkap',
      'Unit',
      'Jabatan',
      'Jam Masuk',
      'Jam Pulang',
      'Status',
      'Jarak Masuk (m)',
      'Jarak Pulang (m)',
      'Catatan',
    ],
  ];

  const sorted = [...records].sort(
    (a, b) => b.tanggal.localeCompare(a.tanggal) || a.employeeId.localeCompare(b.employeeId)
  );

  sorted.forEach((rec, idx) => {
    const emp = empMap.get(rec.employeeId);
    rows.push([
      idx + 1,
      rec.tanggal,
      emp?.namaLengkap || rec.employeeId,
      emp?.unit || '-',
      emp?.jabatan || '-',
      rec.jamMasuk || '-',
      rec.jamPulang || '-',
      rec.status,
      rec.jarakMasukMeter ?? '-',
      rec.jarakPulangMeter ?? '-',
      rec.catatan || '',
    ]);
  });

  return rows;
}

function cleanHeaderKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseSheetNum(val: unknown): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const s = String(val || '').replace(/[^0-9.,-]/g, '');
  if (!s) return 0;
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    return Number(s.replace(/\./g, '')) || 0;
  }
  return Number(s.replace(',', '.')) || 0;
}

function parseYesNo(val: unknown): boolean {
  const s = String(val || '').trim().toLowerCase();
  return s === 'ya' || s === 'yes' || s === 'true' || s === '1' || s === 'beras' || s === 'beras 10 kg';
}

export function parseEmployeeRowsFromSheetValues(
  values: string[][],
  existingPhones: Set<string>
): ParsedSheetEmployeeRow[] {
  if (values.length < 2) {
    throw new Error('Sheet harus memiliki minimal baris header dan 1 baris data pegawai.');
  }

  // Locate header row (first row containing "nama" and ("hp" or "unit"))
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, values.length); i++) {
    const cleaned = values[i].map(cleanHeaderKey);
    const hasName = cleaned.some((c) => c.includes('nama'));
    const hasHpOrUnit = cleaned.some(
      (c) => c.includes('hp') || c.includes('username') || c.includes('unit')
    );
    if (hasName && hasHpOrUnit) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = values[headerRowIdx].map(cleanHeaderKey);
  const dataRows = values.slice(headerRowIdx + 1).filter((r) => r.some((c) => String(c || '').trim() !== ''));
  const seenPhones = new Set<string>();

  const getCell = (row: string[], candidates: string[]): string => {
    for (const c of candidates) {
      const target = cleanHeaderKey(c);
      const exactIdx = headers.findIndex((h) => h === target);
      if (exactIdx !== -1 && row[exactIdx] !== undefined) return String(row[exactIdx]).trim();
    }
    for (const c of candidates) {
      const target = cleanHeaderKey(c);
      const partialIdx = headers.findIndex((h) => h.includes(target));
      if (partialIdx !== -1 && row[partialIdx] !== undefined) return String(row[partialIdx]).trim();
    }
    return '';
  };

  return dataRows.map((row, idx) => {
    const noUrut = parseSheetNum(getCell(row, ['No', 'No Urut'])) || idx + 1;
    const namaLengkap = getCell(row, ['Nama Lengkap', 'Nama']);
    const niy = getCell(row, ['NIY', 'NIP']);
    const noHp = normalizePhone(
      getCell(row, ['No HP (Username)', 'No HP', 'Nomor HP', 'HP', 'Username'])
    );
    const passwordAwal = getCell(row, ['Password Awal', 'Password']) || 'alwahdah123';
    const unitRaw = getCell(row, ['Unit (SMPIT/SDIT/TKIT/Yayasan)', 'Unit', 'Jenjang']);
    const jabatan = getCell(row, ['Jabatan']) || 'Guru';
    const uraianTunjanganJabatan =
      getCell(row, ['Uraian Tunjangan Jabatan', 'Uraian Jabatan']) || jabatan;
    const tmt = normalizeTmtDate(getCell(row, ['TMT']));
    const rawMasaKerja = getCell(row, ['Masa Kerja']);
    const masaKerja = calculateMasaKerja(tmt) || rawMasaKerja;
    const pendidikan = getCell(row, ['Pendidikan']);
    const jpPerPekan = parseSheetNum(getCell(row, ['Jumlah JP/Pekan', 'JP/Pekan', 'JP']));
    const gajiPokok = parseSheetNum(getCell(row, ['Gaji Pokok', 'Gapok']));
    const tunjanganJabatan = parseSheetNum(getCell(row, ['Tunjangan Jabatan', 'Tunj Jabatan']));
    const tunjanganBthq = parseSheetNum(
      getCell(row, ["Tunjangan Pengajar Al-Qur'an (BTHQ)", 'Tunjangan BTHQ', 'BTHQ'])
    );
    let pctSertifikasi = parseSheetNum(
      getCell(row, ['Persentase Potongan Sertifikasi', 'Potongan Sertifikasi', 'Sertifikasi'])
    );
    if (pctSertifikasi > 1 && pctSertifikasi <= 100) pctSertifikasi /= 100;
    const tunjanganBerasUang = parseSheetNum(
      getCell(row, ['Harga / Tunjangan Beras', 'Tunjangan Beras', 'Harga Beras'])
    );
    const statusBeras10Kg = parseYesNo(
      getCell(row, ['Status Beras 10 Kg', 'Pilihan Beras', 'Beras 10 Kg'])
    );
    const jumlahJamPengganti = Math.max(
      0,
      parseSheetNum(getCell(row, ['Jumlah Jam Pengganti', 'Jam Pengganti']))
    );
    const rawTarifPengganti = getCell(row, ['Tarif Jam Pengganti']);
    const tarifJamPengganti = rawTarifPengganti
      ? Math.max(0, parseSheetNum(rawTarifPengganti))
      : 8000;
    const jumlahJamMeninggalkan = Math.max(
      0,
      parseSheetNum(getCell(row, ['Jumlah Jam Meninggalkan', 'Jam Meninggalkan']))
    );
    const rawTarifMeninggalkan = getCell(row, ['Tarif Jam Meninggalkan']);
    const tarifJamMeninggalkan = rawTarifMeninggalkan
      ? Math.max(0, parseSheetNum(rawTarifMeninggalkan))
      : 8000;

    const errors: string[] = [];
    if (!namaLengkap) errors.push('Nama wajib diisi');
    if (!noHp || noHp.length < 9) errors.push('No HP tidak valid');

    const unitUpper = unitRaw.toUpperCase();
    let unitNormalized = '';
    if (unitUpper === 'SMPIT') unitNormalized = 'SMPIT';
    else if (unitUpper === 'SDIT') unitNormalized = 'SDIT';
    else if (unitUpper === 'TKIT') unitNormalized = 'TKIT';
    else if (unitUpper === 'YAYASAN' || unitUpper === 'PENGURUS YAYASAN') {
      unitNormalized = 'Yayasan';
    } else {
      errors.push('Unit harus SMPIT/SDIT/TKIT/Yayasan');
    }

    if (noHp && seenPhones.has(noHp)) {
      errors.push(`Duplikat No HP ${noHp} di sheet`);
    }
    if (noHp) seenPhones.add(noHp);

    return {
      rowIndex: idx + 1,
      noUrut,
      namaLengkap,
      niy,
      noHp,
      passwordAwal,
      unit: unitNormalized || unitRaw,
      jabatan,
      uraianTunjanganJabatan,
      tmt,
      masaKerja,
      pendidikan,
      jpPerPekan,
      gajiPokok,
      tunjanganJabatan,
      tunjanganBthq,
      persentasePotonganSertifikasi: pctSertifikasi,
      tunjanganBerasUang,
      statusBeras10Kg,
      jumlahJamPengganti,
      tarifJamPengganti,
      jumlahJamMeninggalkan,
      tarifJamMeninggalkan,
      valid: errors.length === 0,
      errors,
      isDuplicateExisting: Boolean(noHp && existingPhones.has(noHp)),
    };
  });
}
