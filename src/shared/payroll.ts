import type {
  AttendanceMonthlySummary,
  AttendanceRecord,
  Employee,
  PayrollOverride,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
  UnitWorkHours,
  WorkHoursByUnit,
} from './types.ts';

export const DEFAULT_EMBLEM_SRC =
  '/src/assets/images/yayasan_al_wahdah_emblem_1796553667117.jpg';

export function getSafeLogoSrc(logoYayasan?: string): string {
  if (
    typeof logoYayasan === 'string' &&
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(logoYayasan.trim())
  ) {
    return logoYayasan.trim();
  }
  return DEFAULT_EMBLEM_SRC;
}

export const NAMA_BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) {
    return '0' + digits.slice(2);
  }
  if (digits.startsWith('8')) {
    return '0' + digits;
  }
  return digits;
}

export function toWhatsAppNumber(raw: string): string {
  const normalized = normalizePhone(raw);
  if (!normalized) return '';
  if (normalized.startsWith('0')) {
    return '62' + normalized.slice(1);
  }
  return normalized;
}

export function formatRupiah(value: number): string {
  const rounded = Math.round(Number(value) || 0);
  const abs = Math.abs(rounded);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatPeriode(bulan: number, tahun: number): string {
  const namaBulan = NAMA_BULAN_ID[bulan - 1] || `Bulan ${bulan}`;
  return `${namaBulan} ${tahun}`;
}

function getWitaTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Normalizes TMT date values from YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD-MM-YYYY,
 * or Excel serial date numbers into YYYY-MM-DD.
 */
export function normalizeTmtDate(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 10000 && raw < 100000) {
    const ms = Math.round((raw - 25569) * 86400 * 1000);
    return new Date(ms).toISOString().slice(0, 10);
  }
  const s = String(raw ?? '').trim();
  if (!s) return '';

  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 10000 && serial < 100000) {
      const ms = Math.round((serial - 25569) * 86400 * 1000);
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(
        2,
        '0'
      )}`;
    }
  }

  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(
        2,
        '0'
      )}`;
    }
  }

  return s;
}

/**
 * Automatically computes Masa Kerja ("X Tahun Y Bulan") from TMT date.
 */
export function calculateMasaKerja(tmt: string, refDate?: Date | string): string {
  const normalizedTmt = normalizeTmtDate(tmt);
  const tmtMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizedTmt);
  if (!tmtMatch) return '';

  const tY = Number(tmtMatch[1]);
  const tM = Number(tmtMatch[2]);
  const tD = Number(tmtMatch[3]);

  let refIso = '';
  if (typeof refDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(refDate)) {
    refIso = refDate;
  } else if (refDate instanceof Date && !Number.isNaN(refDate.getTime())) {
    refIso = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}-${String(
      refDate.getDate()
    ).padStart(2, '0')}`;
  } else {
    refIso = getWitaTodayIso();
  }

  const [rY, rM, rD] = refIso.split('-').map(Number);
  if (rY < tY || (rY === tY && (rM < tM || (rM === tM && rD < tD)))) {
    return '0 Tahun 0 Bulan';
  }

  let years = rY - tY;
  let months = rM - tM;
  if (rD < tD) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return `${Math.max(0, years)} Tahun ${Math.max(0, months)} Bulan`;
}

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export const UNIT_KERJA_ORDER: UnitKerja[] = ['TKIT', 'SDIT', 'SMPIT', 'Yayasan'];

export const UNIT_KERJA_LABELS: Record<UnitKerja, string> = {
  TKIT: 'TKIT (Taman Kanak-Kanak)',
  SDIT: 'SDIT (Sekolah Dasar)',
  SMPIT: 'SMPIT (Sekolah Menengah Pertama)',
  Yayasan: 'Yayasan / Staf Kantor',
};

export const DEFAULT_WORK_HOURS_BY_UNIT: WorkHoursByUnit = {
  TKIT: {
    jamMasukBatas: '07:30',
    jamKeluarMinSeninSabtu: '12:00',
    jamKeluarMinJumat: '11:00',
  },
  SDIT: {
    jamMasukBatas: '07:15',
    jamKeluarMinSeninSabtu: '14:00',
    jamKeluarMinJumat: '11:30',
  },
  SMPIT: {
    jamMasukBatas: '07:15',
    jamKeluarMinSeninSabtu: '14:30',
    jamKeluarMinJumat: '11:30',
  },
  Yayasan: {
    jamMasukBatas: '07:30',
    jamKeluarMinSeninSabtu: '15:00',
    jamKeluarMinJumat: '11:30',
  },
};

export function isValidHHmm(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function normalizeWorkHoursByUnit(
  raw: Partial<Record<UnitKerja, Partial<UnitWorkHours>>> | undefined,
  fallback?: Partial<UnitWorkHours>
): WorkHoursByUnit {
  const fbMasuk = isValidHHmm(fallback?.jamMasukBatas)
    ? fallback.jamMasukBatas.trim()
    : '07:15';
  const fbSeninSabtu = isValidHHmm(fallback?.jamKeluarMinSeninSabtu)
    ? fallback.jamKeluarMinSeninSabtu.trim()
    : '14:30';
  const fbJumat = isValidHHmm(fallback?.jamKeluarMinJumat)
    ? fallback.jamKeluarMinJumat.trim()
    : '11:30';

  const result = {} as WorkHoursByUnit;
  for (const unit of UNIT_KERJA_ORDER) {
    const src = raw?.[unit];
    const def = DEFAULT_WORK_HOURS_BY_UNIT[unit];
    result[unit] = {
      jamMasukBatas: isValidHHmm(src?.jamMasukBatas)
        ? src.jamMasukBatas.trim()
        : fallback
        ? fbMasuk
        : def.jamMasukBatas,
      jamKeluarMinSeninSabtu: isValidHHmm(src?.jamKeluarMinSeninSabtu)
        ? src.jamKeluarMinSeninSabtu.trim()
        : fallback
        ? fbSeninSabtu
        : def.jamKeluarMinSeninSabtu,
      jamKeluarMinJumat: isValidHHmm(src?.jamKeluarMinJumat)
        ? src.jamKeluarMinJumat.trim()
        : fallback
        ? fbJumat
        : def.jamKeluarMinJumat,
    };
  }
  return result;
}

export function getWorkHoursForUnit(
  settings: PayrollSettings,
  unit?: UnitKerja | string
): UnitWorkHours {
  const fallback: UnitWorkHours = {
    jamMasukBatas: isValidHHmm(settings.jamMasukBatas) ? settings.jamMasukBatas : '07:15',
    jamKeluarMinSeninSabtu: isValidHHmm(settings.jamKeluarMinSeninSabtu)
      ? settings.jamKeluarMinSeninSabtu
      : '14:30',
    jamKeluarMinJumat: isValidHHmm(settings.jamKeluarMinJumat)
      ? settings.jamKeluarMinJumat
      : '11:30',
  };
  if (!unit || !settings.jamKerjaPerUnit) return fallback;
  const unitCfg = settings.jamKerjaPerUnit[unit as UnitKerja];
  if (!unitCfg) return fallback;
  return {
    jamMasukBatas: isValidHHmm(unitCfg.jamMasukBatas)
      ? unitCfg.jamMasukBatas
      : fallback.jamMasukBatas,
    jamKeluarMinSeninSabtu: isValidHHmm(unitCfg.jamKeluarMinSeninSabtu)
      ? unitCfg.jamKeluarMinSeninSabtu
      : fallback.jamKeluarMinSeninSabtu,
    jamKeluarMinJumat: isValidHHmm(unitCfg.jamKeluarMinJumat)
      ? unitCfg.jamKeluarMinJumat
      : fallback.jamKeluarMinJumat,
  };
}

/**
 * Returns minimum allowed check-out time (HH:mm) for a given YYYY-MM-DD date and optional school unit.
 * Friday (day 5) uses jamKeluarMinJumat; Monday-Saturday (and others) uses jamKeluarMinSeninSabtu.
 */
export function getMinCheckOutTimeForDate(
  dateStr: string,
  settings: PayrollSettings,
  unit?: UnitKerja | string
): { minTime: string; isFriday: boolean; dayLabel: string } {
  const parts = dateStr.split('-').map(Number);
  const d =
    parts.length === 3
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  const day = d.getDay(); // 0=Min, 1=Sen, ..., 5=Jum, 6=Sab
  const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const isFriday = day === 5;
  const hours = getWorkHoursForUnit(settings, unit);
  return {
    minTime: isFriday ? hours.jamKeluarMinJumat : hours.jamKeluarMinSeninSabtu,
    isFriday,
    dayLabel: dayNames[day] || 'Hari Kerja',
  };
}

export function summarizeAttendanceForMonth(
  records: AttendanceRecord[],
  employeeId: string,
  bulan: number,
  tahun: number,
  settings: PayrollSettings
): AttendanceMonthlySummary {
  const prefix = `${tahun}-${String(bulan).padStart(2, '0')}-`;
  const empRecords = records.filter(
    (r) => r.employeeId === employeeId && r.tanggal.startsWith(prefix)
  );

  let jumlahAbsenTepatWaktu = 0;
  let jumlahTerlambat = 0;
  let jumlahSakit = 0;
  let jumlahIzin = 0;
  let jumlahAlpa = 0;

  for (const r of empRecords) {
    if (r.status === 'tepat_waktu') jumlahAbsenTepatWaktu += 1;
    else if (r.status === 'terlambat') jumlahTerlambat += 1;
    else if (r.status === 'sakit') jumlahSakit += 1;
    else if (r.status === 'izin') jumlahIzin += 1;
    else if (r.status === 'alpa') jumlahAlpa += 1;
  }

  const jumlahKetidakhadiran = settings.potongIzinSebagaiAlpa
    ? jumlahAlpa + jumlahIzin
    : jumlahAlpa;

  return {
    jumlahAbsenTepatWaktu,
    jumlahTerlambat,
    jumlahSakit,
    jumlahIzin,
    jumlahAlpa,
    jumlahKetidakhadiran,
    totalHariTercatat: empRecords.length,
  };
}

export function calculateEmployeePayroll(params: {
  employee: Employee;
  records: AttendanceRecord[];
  bulan: number;
  tahun: number;
  settings: PayrollSettings;
  override?: PayrollOverride;
  existingSlip?: Partial<PayrollSlip>;
}): PayrollSlip {
  const { employee, records, bulan, tahun, settings, override, existingSlip } = params;
  const normalizedTmt = normalizeTmtDate(employee.tmt) || employee.tmt;
  const todayIso = getWitaTodayIso();
  const [curY, curM] = todayIso.split('-').map(Number);
  const periodRefDate =
    tahun < curY || (tahun === curY && bulan < curM)
      ? `${tahun}-${String(bulan).padStart(2, '0')}-${String(
          new Date(tahun, bulan, 0).getDate()
        ).padStart(2, '0')}`
      : todayIso;
  const autoMasaKerja = calculateMasaKerja(normalizedTmt, periodRefDate);
  const syncedEmployee: Employee = {
    ...employee,
    tmt: normalizedTmt,
    masaKerja: autoMasaKerja || employee.masaKerja,
  };

  const attendance = summarizeAttendanceForMonth(
    records,
    syncedEmployee.id,
    bulan,
    tahun,
    settings
  );

  const gajiPokok = Number(syncedEmployee.gajiPokok) || 0;
  const tunjanganJabatan = Number(syncedEmployee.tunjanganJabatan) || 0;
  const tunjanganBthq = Number(syncedEmployee.tunjanganBthq) || 0;

  const honorTepatWaktuBruto =
    attendance.jumlahAbsenTepatWaktu * (Number(settings.tarifTepatWaktu) || 0);
  const penyesuaianKinerja = 0;
  const tunjanganKinerja = Math.max(0, honorTepatWaktuBruto - penyesuaianKinerja);
  const rincianTunjanganKinerja = `${attendance.jumlahAbsenTepatWaktu} hari tepat waktu × ${formatRupiah(
    settings.tarifTepatWaktu
  )} (Terlambat: ${attendance.jumlahTerlambat}×, Tidak hadir: ${
    attendance.jumlahKetidakhadiran
  } hr)`;

  const jumlahJamPengganti = Math.max(0, Number(syncedEmployee.jumlahJamPengganti) || 0);
  const tarifJamPengganti = Math.max(0, Number(syncedEmployee.tarifJamPengganti) || 0);
  const tunjanganJamPengganti = Math.round(jumlahJamPengganti * tarifJamPengganti);

  const totalGajiKotor =
    gajiPokok +
    tunjanganJabatan +
    tunjanganBthq +
    tunjanganKinerja +
    tunjanganJamPengganti;

  // Harga beras selalu dicantumkan pada slip gaji
  const statusBeras10Kg = Boolean(syncedEmployee.statusBeras10Kg);
  const hargaBeras =
    Number(syncedEmployee.tunjanganBerasUang) > 0
      ? Number(syncedEmployee.tunjanganBerasUang)
      : Number(settings.defaultBerasUang) || 0;

  const keteranganBeras = statusBeras10Kg
    ? `Dijadikan Beras 10 Kg (harga ${formatRupiah(hargaBeras)} dikurangi dari uang tunai)`
    : `Konversi Uang Tunai (${formatRupiah(hargaBeras)})`;

  const gajiKotorPlusBeras = totalGajiKotor + hargaBeras;

  // Potongan (B)
  const potonganKetidakhadiran =
    attendance.jumlahKetidakhadiran * (Number(settings.tarifKetidakhadiran) || 0);
  const potonganKeterlambatan =
    attendance.jumlahTerlambat * (Number(settings.tarifTerlambat) || 0);
  const potonganSertifikasi = Math.round(
    gajiPokok * (Number(syncedEmployee.persentasePotonganSertifikasi) || 0)
  );
  const jumlahJamMeninggalkan = Math.max(
    0,
    Number(syncedEmployee.jumlahJamMeninggalkan) || 0
  );
  const tarifJamMeninggalkan = Math.max(
    0,
    Number(syncedEmployee.tarifJamMeninggalkan) || 0
  );
  const potonganJamMeninggalkan = Math.round(
    jumlahJamMeninggalkan * tarifJamMeninggalkan
  );

  const totalPotongan =
    potonganKetidakhadiran +
    potonganKeterlambatan +
    potonganSertifikasi +
    potonganJamMeninggalkan;

  const gajiDiterima = gajiKotorPlusBeras - totalPotongan;
  // Jika dijadikan beras, total gaji yang diuangkan adalah total gaji dikurangi harga beras
  const potonganKonversiBeras = statusBeras10Kg ? hargaBeras : 0;
  const gajiDiterimaUangTunai = Math.max(0, gajiDiterima - potonganKonversiBeras);

  return {
    id: `${syncedEmployee.id}_${tahun}_${String(bulan).padStart(2, '0')}`,
    bulan,
    tahun,
    employee: syncedEmployee,
    attendance,
    gajiPokok,
    tunjanganJabatan,
    uraianTunjanganJabatan:
      syncedEmployee.uraianTunjanganJabatan || syncedEmployee.jabatan,
    tunjanganBthq,
    honorTepatWaktuBruto,
    penyesuaianKinerja,
    tunjanganKinerja,
    rincianTunjanganKinerja,
    jumlahJamPengganti,
    tarifJamPengganti,
    tunjanganJamPengganti,
    totalGajiKotor,
    hargaBeras,
    statusBeras10Kg,
    keteranganBeras,
    gajiKotorPlusBeras,
    potonganKetidakhadiran,
    potonganKeterlambatan,
    potonganSertifikasi,
    jumlahJamMeninggalkan,
    tarifJamMeninggalkan,
    potonganJamMeninggalkan,
    totalPotongan,
    gajiDiterima,
    potonganKonversiBeras,
    gajiDiterimaUangTunai,
    catatanBendahara: override?.catatanBendahara || existingSlip?.catatanBendahara || '',
    statusFinal: existingSlip?.statusFinal || 'draft',
    whatsappStatus: existingSlip?.whatsappStatus || 'belum_dikirim',
    whatsappSentAt: existingSlip?.whatsappSentAt || null,
    whatsappError: existingSlip?.whatsappError || null,
    generatedAt: existingSlip?.generatedAt || new Date().toISOString(),
  };
}

export const DEFAULT_WHATSAPP_TEMPLATE = `Assalamu'alaikum Warahmatullahi Wabarakatuh.

Berikut ringkasan *SLIP GAJI PEGAWAI*
*{{nama_yayasan}}*
Periode: *{{periode}}*

Nama: *{{nama_pegawai}}*
NIY: {{niy}}
Unit / Jabatan: {{unit}} — {{jabatan}}

*Rincian Penghasilan:*
• Gaji Pokok: {{gaji_pokok}}
• Tunj. Jabatan: {{tunjangan_jabatan}}
• Tunj. BTHQ: {{tunjangan_bthq}}
• Tunj. Kinerja ({{absen_tepat_waktu}} hr): {{tunjangan_kinerja}}
• Jam Pengganti ({{jam_pengganti}} jam): {{tunjangan_jam_pengganti}}
• Harga / Tunj. Beras: {{harga_beras}}
*Total Gaji + Beras (A): {{gaji_kotor_beras}}*

*Rincian Potongan:*
• Ketidakhadiran ({{ketidakhadiran}} hr): {{potongan_ketidakhadiran}}
• Keterlambatan ({{terlambat}}×): {{potongan_terlambat}}
• Pot. Sertifikasi: {{potongan_sertifikasi}}
• Jam Meninggalkan ({{jam_meninggalkan}} jam): {{potongan_jam_meninggalkan}}
*Total Potongan (B): {{total_potongan}}*

*TOTAL GAJI (A - B): {{gaji_diterima}}*
• Pengambilan Beras 10 Kg: {{potongan_konversi_beras}}
*GAJI DIUANGKAN (TUNAI): {{uang_tunai}}*
Keterangan Beras: {{keterangan_beras}}

Silakan login ke portal pegawai untuk mengunduh Slip Gaji PDF resmi. Jazakumullahu khairan.`;

export function buildWhatsAppSlipMessage(
  slip: PayrollSlip,
  settings: PayrollSettings,
  template?: string
): string {
  const tpl = template?.trim() || DEFAULT_WHATSAPP_TEMPLATE;
  const periode = formatPeriode(slip.bulan, slip.tahun);

  const replacements: Record<string, string> = {
    '{{nama_yayasan}}': settings.namaYayasan,
    '{{periode}}': periode,
    '{{nama_pegawai}}': slip.employee.namaLengkap,
    '{{niy}}': slip.employee.niy || '-',
    '{{tmt}}': slip.employee.tmt || '-',
    '{{masa_kerja}}': slip.employee.masaKerja || '-',
    '{{unit}}': slip.employee.unit,
    '{{jabatan}}': slip.employee.jabatan,
    '{{gaji_pokok}}': formatRupiah(slip.gajiPokok),
    '{{tunjangan_jabatan}}': formatRupiah(slip.tunjanganJabatan),
    '{{tunjangan_bthq}}': formatRupiah(slip.tunjanganBthq),
    '{{absen_tepat_waktu}}': String(slip.attendance.jumlahAbsenTepatWaktu),
    '{{tunjangan_kinerja}}': formatRupiah(slip.tunjanganKinerja),
    '{{jam_pengganti}}': String(slip.jumlahJamPengganti),
    '{{tarif_jam_pengganti}}': formatRupiah(slip.tarifJamPengganti),
    '{{tunjangan_jam_pengganti}}': formatRupiah(slip.tunjanganJamPengganti),
    '{{harga_beras}}': formatRupiah(slip.hargaBeras),
    '{{tunjangan_beras}}': formatRupiah(slip.hargaBeras),
    '{{gaji_kotor_beras}}': formatRupiah(slip.gajiKotorPlusBeras),
    '{{ketidakhadiran}}': String(slip.attendance.jumlahKetidakhadiran),
    '{{potongan_ketidakhadiran}}': formatRupiah(slip.potonganKetidakhadiran),
    '{{terlambat}}': String(slip.attendance.jumlahTerlambat),
    '{{potongan_terlambat}}': formatRupiah(slip.potonganKeterlambatan),
    '{{potongan_sertifikasi}}': formatRupiah(slip.potonganSertifikasi),
    '{{jam_meninggalkan}}': String(slip.jumlahJamMeninggalkan),
    '{{tarif_jam_meninggalkan}}': formatRupiah(slip.tarifJamMeninggalkan),
    '{{potongan_jam_meninggalkan}}': formatRupiah(slip.potonganJamMeninggalkan),
    '{{total_potongan}}': formatRupiah(slip.totalPotongan),
    '{{gaji_diterima}}': formatRupiah(slip.gajiDiterima),
    '{{potongan_konversi_beras}}': slip.statusBeras10Kg
      ? `-${formatRupiah(slip.potonganKonversiBeras)}`
      : 'Rp 0 (Diambil Uang)',
    '{{uang_tunai}}': formatRupiah(slip.gajiDiterimaUangTunai),
    '{{keterangan_beras}}': slip.keteranganBeras,
  };

  let msg = tpl;
  for (const [key, val] of Object.entries(replacements)) {
    msg = msg.split(key).join(val);
  }
  return msg;
}
