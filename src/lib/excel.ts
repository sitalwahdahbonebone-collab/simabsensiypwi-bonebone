import * as XLSX from 'xlsx';
import {
  calculateMasaKerja,
  formatPeriode,
  normalizePhone,
  normalizeTmtDate,
} from '../shared/payroll.ts';
import type { PayrollSettings, PayrollSlip } from '../shared/types.ts';

export interface ParsedImportRow {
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
  isDuplicateInFile: boolean;
}

export function downloadEmployeeTemplateXlsx(): void {
  const headers = [
    'No',
    'Nama Lengkap',
    'NIY',
    'No HP (Username)',
    'Password Awal',
    'Unit (SMPIT/SDIT/TKIT/Yayasan)',
    'Jabatan',
    'Uraian Tunjangan Jabatan',
    'TMT',
    'Masa Kerja',
    'Pendidikan',
    'Jumlah JP/Pekan',
    'Gaji Pokok',
    'Tunjangan Jabatan',
    "Tunjangan Pengajar Al-Qur'an (BTHQ)",
    'Persentase Potongan Sertifikasi (misal 0.15 atau 0.30)',
    'Harga / Tunjangan Beras (Rp)',
    'Status Beras 10 Kg (Ya/Tidak)',
    'Jumlah Jam Pengganti',
    'Tarif Jam Pengganti (Rp)',
    'Jumlah Jam Meninggalkan',
    'Tarif Jam Meninggalkan (Rp)',
  ];

  const sampleRows = [
    [
      1,
      'Ust. Salman Al-Farisi, S.Pd',
      '2024.02.031',
      '081234567890',
      'alwahdah123',
      'SMPIT',
      'Guru IPA Terpadu',
      'Wali Kelas VII Putra',
      '2024-07-01',
      calculateMasaKerja('2024-07-01'),
      'S1 Pendidikan IPA',
      24,
      1600000,
      250000,
      200000,
      0,
      140000,
      'Tidak',
      2,
      8000,
      0,
      8000,
    ],
    [
      2,
      'Ustadzah Mariam, S.Pd., Gr.',
      '2021.03.019',
      '085298765432',
      'alwahdah123',
      'SDIT',
      'Guru Kelas V',
      'Koordinator Kesiswaan SDIT',
      '2021-07-01',
      calculateMasaKerja('2021-07-01'),
      'S1 PGSD',
      24,
      1800000,
      350000,
      200000,
      0.15,
      140000,
      'Ya',
      0,
      8000,
      1,
      8000,
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows]);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 28 },
    { wch: 15 },
    { wch: 18 },
    { wch: 15 },
    { wch: 24 },
    { wch: 22 },
    { wch: 28 },
    { wch: 13 },
    { wch: 16 },
    { wch: 20 },
    { wch: 15 },
    { wch: 14 },
    { wch: 16 },
    { wch: 26 },
    { wch: 28 },
    { wch: 22 },
    { wch: 22 },
    { wch: 18 },
    { wch: 20 },
    { wch: 20 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Pegawai');
  XLSX.writeFile(wb, 'Template_Import_Pegawai_AlWahdah.xlsx');
}

function cleanHeaderKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function findCellValue(row: Record<string, unknown>, candidates: string[]): unknown {
  const mapped: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    mapped[cleanHeaderKey(k)] = v;
  }
  for (const c of candidates) {
    const key = cleanHeaderKey(c);
    if (mapped[key] !== undefined) return mapped[key];
  }
  for (const [mk, mv] of Object.entries(mapped)) {
    for (const c of candidates) {
      if (mk.includes(cleanHeaderKey(c))) return mv;
    }
  }
  return undefined;
}

function parseNumber(val: unknown): number {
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
  return s === 'ya' || s === 'yes' || s === 'true' || s === '1' || s === 'beras';
}

export async function parseEmployeeImportFile(
  file: File,
  existingPhones: Set<string>
): Promise<ParsedImportRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File tidak memiliki sheet data.');
  }
  const sheet = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  if (rawRows.length === 0) {
    throw new Error('File Excel/CSV kosong atau tidak memiliki baris data.');
  }

  const seenPhones = new Set<string>();

  return rawRows.map((row, index) => {
    const noUrut = parseNumber(findCellValue(row, ['No', 'No Urut'])) || index + 1;
    const namaLengkap = String(
      findCellValue(row, ['Nama Lengkap', 'Nama']) || ''
    ).trim();
    const niy = String(findCellValue(row, ['NIY', 'NIP']) || '').trim();
    const rawHp = String(
      findCellValue(row, ['No HP (Username)', 'No HP', 'Nomor HP', 'HP', 'Username']) || ''
    ).trim();
    const noHp = normalizePhone(rawHp);
    const passwordAwal = String(
      findCellValue(row, ['Password Awal', 'Password']) || 'alwahdah123'
    ).trim();
    const unitRaw = String(
      findCellValue(row, ['Unit (SMPIT/SDIT/TKIT/Yayasan)', 'Unit', 'Jenjang']) || ''
    ).trim();
    const jabatan = String(findCellValue(row, ['Jabatan']) || 'Guru').trim();
    const uraianTunjanganJabatan = String(
      findCellValue(row, ['Uraian Tunjangan Jabatan', 'Uraian Jabatan']) || jabatan
    ).trim();
    const tmt = normalizeTmtDate(findCellValue(row, ['TMT']));
    const rawMasaKerja = String(findCellValue(row, ['Masa Kerja']) || '').trim();
    const masaKerja = calculateMasaKerja(tmt) || rawMasaKerja;
    const pendidikan = String(findCellValue(row, ['Pendidikan']) || '').trim();
    const jpPerPekan = parseNumber(
      findCellValue(row, ['Jumlah JP/Pekan', 'JP/Pekan', 'JP'])
    );
    const gajiPokok = parseNumber(findCellValue(row, ['Gaji Pokok', 'Gapok']));
    const tunjanganJabatan = parseNumber(
      findCellValue(row, ['Tunjangan Jabatan', 'Tunj Jabatan'])
    );
    const tunjanganBthq = parseNumber(
      findCellValue(row, [
        "Tunjangan Pengajar Al-Qur'an (BTHQ)",
        'Tunjangan BTHQ',
        'BTHQ',
        'TAR',
      ])
    );

    let pctSertifikasi = parseNumber(
      findCellValue(row, [
        'Persentase Potongan Sertifikasi (misal 0.15 atau 0.30)',
        'Persentase Potongan Sertifikasi',
        'Potongan Sertifikasi',
      ])
    );
    if (pctSertifikasi > 1 && pctSertifikasi <= 100) {
      pctSertifikasi = pctSertifikasi / 100;
    }

    const statusBeras10Kg = parseYesNo(
      findCellValue(row, ['Status Beras 10 Kg (Ya/Tidak)', 'Status Beras 10 Kg', 'Beras 10 Kg'])
    );
    const tunjanganBerasUang = parseNumber(
      findCellValue(row, [
        'Harga / Tunjangan Beras (Rp)',
        'Tunjangan Beras Konversi Uang',
        'Tunjangan Beras',
      ])
    );
    const jumlahJamPengganti = Math.max(
      0,
      parseNumber(findCellValue(row, ['Jumlah Jam Pengganti', 'Jam Pengganti']))
    );
    const rawTarifPengganti = findCellValue(row, [
      'Tarif Jam Pengganti (Rp)',
      'Tarif Jam Pengganti',
    ]);
    const tarifJamPengganti =
      rawTarifPengganti !== undefined && String(rawTarifPengganti).trim() !== ''
        ? Math.max(0, parseNumber(rawTarifPengganti))
        : 8000;
    const jumlahJamMeninggalkan = Math.max(
      0,
      parseNumber(findCellValue(row, ['Jumlah Jam Meninggalkan', 'Jam Meninggalkan']))
    );
    const rawTarifMeninggalkan = findCellValue(row, [
      'Tarif Jam Meninggalkan (Rp)',
      'Tarif Jam Meninggalkan',
    ]);
    const tarifJamMeninggalkan =
      rawTarifMeninggalkan !== undefined && String(rawTarifMeninggalkan).trim() !== ''
        ? Math.max(0, parseNumber(rawTarifMeninggalkan))
        : 8000;

    const errors: string[] = [];
    if (!namaLengkap) errors.push('Nama Lengkap wajib diisi');
    if (!noHp || noHp.length < 9) errors.push('No. HP tidak valid');

    const unitUpper = unitRaw.toUpperCase();
    let unitNormalized = '';
    if (unitUpper === 'SMPIT') unitNormalized = 'SMPIT';
    else if (unitUpper === 'SDIT') unitNormalized = 'SDIT';
    else if (unitUpper === 'TKIT') unitNormalized = 'TKIT';
    else if (unitUpper === 'YAYASAN' || unitUpper === 'PENGURUS YAYASAN') {
      unitNormalized = 'Yayasan';
    } else {
      errors.push('Unit harus SMPIT, SDIT, TKIT, atau Yayasan');
    }

    const isDuplicateInFile = Boolean(noHp && seenPhones.has(noHp));
    if (noHp) seenPhones.add(noHp);
    if (isDuplicateInFile) errors.push(`Duplikat No. HP ${noHp} di file`);

    const isDuplicateExisting = Boolean(noHp && existingPhones.has(noHp));

    return {
      rowIndex: index + 1,
      noUrut,
      namaLengkap,
      niy,
      noHp,
      passwordAwal: passwordAwal || 'alwahdah123',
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
      isDuplicateExisting,
      isDuplicateInFile,
    };
  });
}

export function exportPayrollRekapXlsx(
  slips: PayrollSlip[],
  bulan: number,
  tahun: number,
  settings: PayrollSettings
): void {
  const periode = formatPeriode(bulan, tahun);

  const titleRows = [
    [settings.namaYayasan],
    [settings.alamatYayasan],
    [`REKAPITULASI PENGGAJIAN GURU & PEGAWAI — PERIODE ${periode.toUpperCase()}`],
    [],
  ];

  const headers = [
    'No',
    'NIY',
    'Nama Lengkap',
    'Unit',
    'Jabatan',
    'TMT',
    'Masa Kerja',
    'No. HP / WA',
    'JP/Pekan',
    'Hadir Tepat Waktu (Hr)',
    'Terlambat (Kali)',
    'Izin (Hr)',
    'Sakit (Hr)',
    'Ketidakhadiran (Hr)',
    'Gaji Pokok',
    'Tunjangan Jabatan',
    'Tunjangan BTHQ',
    'Tunjangan Kinerja',
    'Jam Pengganti (Jam)',
    'Tunj. Jam Pengganti',
    'Total Gaji Kotor',
    'Harga / Tunj. Beras',
    'Pilihan Beras',
    'Gaji Kotor + Beras (A)',
    'Pot. Ketidakhadiran',
    'Pot. Keterlambatan',
    'Pot. Sertifikasi',
    'Jam Meninggalkan (Jam)',
    'Pot. Jam Meninggalkan',
    'Total Potongan (B)',
    'Total Gaji (A - B)',
    'Pengurangan Beras 10 Kg',
    'Total Gaji Diuangkan (Tunai)',
    'Status Kirim WA',
  ];

  const dataRows = slips.map((s, idx) => [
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
    s.whatsappStatus === 'terkirim'
      ? 'Terkirim'
      : s.whatsappStatus === 'gagal'
      ? 'Gagal'
      : s.whatsappStatus === 'menunggu'
      ? 'Menunggu'
      : 'Belum Dikirim',
  ]);

  const sumCol = (fn: (s: PayrollSlip) => number) =>
    slips.reduce((acc, s) => acc + fn(s), 0);

  const totalRow = [
    '',
    '',
    'TOTAL KESELURUHAN',
    '',
    `${slips.length} Pegawai`,
    '',
    '',
    '',
    sumCol((s) => s.employee.jpPerPekan),
    sumCol((s) => s.attendance.jumlahAbsenTepatWaktu),
    sumCol((s) => s.attendance.jumlahTerlambat),
    sumCol((s) => s.attendance.jumlahIzin),
    sumCol((s) => s.attendance.jumlahSakit),
    sumCol((s) => s.attendance.jumlahKetidakhadiran),
    sumCol((s) => s.gajiPokok),
    sumCol((s) => s.tunjanganJabatan),
    sumCol((s) => s.tunjanganBthq),
    sumCol((s) => s.tunjanganKinerja),
    sumCol((s) => s.jumlahJamPengganti),
    sumCol((s) => s.tunjanganJamPengganti),
    sumCol((s) => s.totalGajiKotor),
    sumCol((s) => s.hargaBeras),
    `${slips.filter((s) => s.statusBeras10Kg).length} Karung (10 Kg)`,
    sumCol((s) => s.gajiKotorPlusBeras),
    sumCol((s) => s.potonganKetidakhadiran),
    sumCol((s) => s.potonganKeterlambatan),
    sumCol((s) => s.potonganSertifikasi),
    sumCol((s) => s.jumlahJamMeninggalkan),
    sumCol((s) => s.potonganJamMeninggalkan),
    sumCol((s) => s.totalPotongan),
    sumCol((s) => s.gajiDiterima),
    sumCol((s) => s.potonganKonversiBeras),
    sumCol((s) => s.gajiDiterimaUangTunai),
    '',
  ];

  const ws = XLSX.utils.aoa_to_sheet([...titleRows, headers, ...dataRows, totalRow]);
  ws['!cols'] = headers.map((h, i) => {
    if (i === 0) return { wch: 5 };
    if (i === 2) return { wch: 28 };
    if (i === 4) return { wch: 24 };
    if (i === 6) return { wch: 18 };
    if (i >= 14 && i <= 32) return { wch: 19 };
    return { wch: Math.max(14, h.length + 2) };
  });

  const startDataRow = titleRows.length + 1;
  const endDataRow = startDataRow + dataRows.length;
  for (let r = startDataRow; r <= endDataRow; r++) {
    for (let c = 14; c <= 32; c++) {
      if (c === 18 || c === 22 || c === 27) continue; // Hour count / Pilihan Beras columns
      const cellRef = XLSX.utils.encode_cell({ r, c });
      if (ws[cellRef] && typeof ws[cellRef].v === 'number') {
        ws[cellRef].z = '#,##0';
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Rekap ${periode}`);
  const safePeriod = periode.replace(/\s+/g, '_');
  XLSX.writeFile(wb, `Rekap_Gaji_AlWahdah_${safePeriod}.xlsx`);
}
