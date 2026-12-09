import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  calculateMasaKerja,
  DEFAULT_WHATSAPP_TEMPLATE,
  DEFAULT_WORK_HOURS_BY_UNIT,
  normalizePhone,
  normalizeTmtDate,
  normalizeWorkHoursByUnit,
} from '../src/shared/payroll.ts';
import type {
  AttendanceRecord,
  Employee,
  PayrollOverride,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
  WhatsAppLog,
  WhatsAppProvider,
  WhatsAppSettingsPublic,
} from '../src/shared/types.ts';

export interface StoredEmployee extends Employee {
  passwordHash: string;
}

export interface StoredWhatsAppSettings {
  provider: WhatsAppProvider;
  endpointUrl: string;
  apiToken: string;
  senderNumber: string;
  active: boolean;
  simulationMode: boolean;
  messageTemplate: string;
}

export interface DatabaseSchema {
  employees: StoredEmployee[];
  attendance: AttendanceRecord[];
  payrollSettings: PayrollSettings;
  payrollOverrides: PayrollOverride[];
  payrollSlips: PayrollSlip[];
  whatsappSettings: StoredWhatsAppSettings;
  whatsappLogs: WhatsAppLog[];
}

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const BUNDLED_DB_FILE = path.join(BUNDLED_DATA_DIR, 'ypwi_db.json');
const TMP_FALLBACK_DIR = path.join(os.tmpdir(), 'ypwi-alwahdah-data');

function canWriteDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const probe = path.join(dirPath, `.write-probe-${process.pid}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : '',
    BUNDLED_DATA_DIR,
    TMP_FALLBACK_DIR,
  ].filter(Boolean);

  for (const dir of candidates) {
    if (canWriteDir(dir)) {
      return dir;
    }
  }
  return TMP_FALLBACK_DIR;
}

let activeDataDir = resolveWritableDataDir();
const getDbFilePath = (dir: string = activeDataDir) => path.join(dir, 'ypwi_db.json');

const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = {
  namaYayasan: 'Yayasan Pendidikan Wahdah Islamiyah (YPWI) Luwu Utara',
  namaLembaga: 'SIT AL-WAHDAH BONE-BONE',
  alamatYayasan: 'Jl. Teratai Desa Sidomukti Kec. Bone-Bone Kab. Luwu Utara',
  kotaYayasan: 'Bone-Bone',
  teleponYayasan: '0811-4455-6677',
  emailYayasan: 'sitalwahdahbonebone@gmail.com',
  namaKetuaYayasan: 'Ust. H. Abdurrahman, Lc., M.Pd',
  namaBendahara: 'Ust. Muhammad Yusuf, S.Pd.I',
  logoYayasan: '',
  tarifTepatWaktu: 2500,
  tarifTerlambat: 5000,
  tarifKetidakhadiran: 25000,
  defaultBerasUang: 140000,
  potongIzinSebagaiAlpa: false,
  jamMasukBatas: '07:15',
  jamKeluarMinSeninSabtu: '14:30',
  jamKeluarMinJumat: '11:30',
  jamKerjaPerUnit: {
    TKIT: { ...DEFAULT_WORK_HOURS_BY_UNIT.TKIT },
    SDIT: { ...DEFAULT_WORK_HOURS_BY_UNIT.SDIT },
    SMPIT: { ...DEFAULT_WORK_HOURS_BY_UNIT.SMPIT },
    Yayasan: { ...DEFAULT_WORK_HOURS_BY_UNIT.Yayasan },
  },
  lokasiNama: 'Kompleks SIT Al-Wahdah Bone-Bone',
  lokasiLat: -2.5964,
  lokasiLng: 120.5228,
  lokasiRadiusMeter: 150,
  wajibLokasiAbsensi: true,
  wajibFotoSelfie: true,
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derived.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derived, originalBuf);
}

export function createSessionToken(employeeId: string, role: string): string {
  const payload = {
    sub: employeeId,
    role,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string
): { sub: string; role: string; exp: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as { sub: string; role: string; exp: number };
    if (!parsed.sub || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function stripPassword(emp: StoredEmployee): Employee {
  const { passwordHash: _ignored, ...rest } = emp;
  const tmt = normalizeTmtDate(rest.tmt) || rest.tmt;
  const masaKerja = calculateMasaKerja(tmt) || rest.masaKerja;
  return {
    ...rest,
    tmt,
    masaKerja,
    jumlahJamPengganti: Math.max(0, Number(rest.jumlahJamPengganti) || 0),
    tarifJamPengganti:
      rest.tarifJamPengganti !== undefined
        ? Math.max(0, Number(rest.tarifJamPengganti) || 0)
        : 8000,
    jumlahJamMeninggalkan: Math.max(0, Number(rest.jumlahJamMeninggalkan) || 0),
    tarifJamMeninggalkan:
      rest.tarifJamMeninggalkan !== undefined
        ? Math.max(0, Number(rest.tarifJamMeninggalkan) || 0)
        : 8000,
  };
}

export function maskWhatsAppSettings(
  wa: StoredWhatsAppSettings
): WhatsAppSettingsPublic {
  const token = wa.apiToken || '';
  const masked =
    token.length > 6
      ? `${token.slice(0, 3)}••••••${token.slice(-3)}`
      : token.length > 0
      ? '••••••'
      : '';
  return {
    provider: wa.provider,
    endpointUrl: wa.endpointUrl,
    hasApiToken: Boolean(token),
    maskedApiToken: masked,
    senderNumber: wa.senderNumber,
    active: wa.active,
    simulationMode: wa.simulationMode,
    messageTemplate: wa.messageTemplate,
  };
}

export function validateSafeExternalUrl(rawUrl: string): {
  ok: boolean;
  error?: string;
  url?: URL;
} {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: false, error: 'URL gateway WhatsApp tidak boleh kosong.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Format URL gateway tidak valid.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'URL hanya boleh menggunakan protokol http atau https.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('169.254.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return {
      ok: false,
      error: 'URL mengarah ke alamat jaringan internal/lokal yang tidak diizinkan.',
    };
  }

  return { ok: true, url: parsed };
}

function buildSeedAttendance(employees: StoredEmployee[]): AttendanceRecord[] {
  const records: AttendanceRecord[] = [];
  const nowIso = new Date().toISOString();

  const novDates = [
    '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
    '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13',
    '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20',
    '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27',
    '2026-11-30',
  ];
  const decDates = [
    '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
  ];

  const allDates = [...novDates, ...decDates];

  employees.forEach((emp, empIdx) => {
    allDates.forEach((tanggal, dayIdx) => {
      const d = new Date(`${tanggal}T08:00:00Z`);
      const isFriday = d.getUTCDay() === 5;
      let status: AttendanceRecord['status'] = 'tepat_waktu';
      let jamMasuk = '07:05';
      let jamPulang = isFriday ? '11:35' : '14:35';
      let catatan = '';

      if (empIdx === 1 && (dayIdx === 4 || dayIdx === 14)) {
        status = 'terlambat';
        jamMasuk = '07:28';
        catatan = 'Terlambat hadir apel pagi';
      } else if (empIdx === 2 && dayIdx === 8) {
        status = 'izin';
        jamMasuk = '';
        jamPulang = '';
        catatan = 'Izin urusan keluarga';
      } else if (empIdx === 3 && dayIdx === 11) {
        status = 'alpa';
        jamMasuk = '';
        jamPulang = '';
        catatan = 'Tidak hadir tanpa keterangan';
      } else if (empIdx === 4 && (dayIdx === 6 || dayIdx === 17)) {
        status = 'terlambat';
        jamMasuk = '07:24';
        catatan = 'Terlambat 9 menit';
      } else if (empIdx === 6 && dayIdx === 13) {
        status = 'sakit';
        jamMasuk = '';
        jamPulang = '';
        catatan = 'Sakit demam (surat dokter)';
      }

      records.push({
        id: `att_${emp.id}_${tanggal}`,
        employeeId: emp.id,
        tanggal,
        jamMasuk,
        jamPulang,
        status,
        catatan,
        ...(jamMasuk
          ? {
              lokasiMasukLat: DEFAULT_PAYROLL_SETTINGS.lokasiLat,
              lokasiMasukLng: DEFAULT_PAYROLL_SETTINGS.lokasiLng,
              jarakMasukMeter: 18,
            }
          : {}),
        ...(jamPulang
          ? {
              lokasiPulangLat: DEFAULT_PAYROLL_SETTINGS.lokasiLat,
              lokasiPulangLng: DEFAULT_PAYROLL_SETTINGS.lokasiLng,
              jarakPulangMeter: 22,
            }
          : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
  });

  return records;
}

function createInitialDatabase(): DatabaseSchema {
  const now = new Date().toISOString();
  const adminPass = hashPassword('admin123');
  const staffPass = hashPassword('alwahdah123');

  const seedEmployees: Array<{
    id: string;
    noUrut: number;
    namaLengkap: string;
    niy: string;
    noHp: string;
    role: 'admin' | 'pegawai';
    unit: UnitKerja;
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
    pass: string;
  }> = [
    {
      id: 'emp_01',
      noUrut: 1,
      namaLengkap: 'Ust. Muhammad Yusuf, S.Pd.I',
      niy: '2018.01.001',
      noHp: '081144556677',
      role: 'admin',
      unit: 'Yayasan',
      jabatan: 'Bendahara & HRD Yayasan',
      uraianTunjanganJabatan: 'Bendahara Umum YPWI Luwu Utara',
      tmt: '2018-07-01',
      masaKerja: '8 Tahun 5 Bulan',
      pendidikan: 'S1 Pendidikan Agama Islam',
      jpPerPekan: 6,
      gajiPokok: 2100000,
      tunjanganJabatan: 600000,
      tunjanganBthq: 200000,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: adminPass,
    },
    {
      id: 'emp_02',
      noUrut: 2,
      namaLengkap: 'Ust. Ahmad Fauzan, S.Pd., Gr.',
      niy: '2019.02.004',
      noHp: '081242001122',
      role: 'pegawai',
      unit: 'SMPIT',
      jabatan: 'Kepala Sekolah SMPIT',
      uraianTunjanganJabatan: 'Kepala Unit SMPIT Al-Wahdah',
      tmt: '2019-07-15',
      masaKerja: '7 Tahun 4 Bulan',
      pendidikan: 'S1 Pendidikan Matematika',
      jpPerPekan: 18,
      gajiPokok: 1950000,
      tunjanganJabatan: 750000,
      tunjanganBthq: 150000,
      persentasePotonganSertifikasi: 0.15,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: true,
      pass: staffPass,
    },
    {
      id: 'emp_03',
      noUrut: 3,
      namaLengkap: 'Ustadzah Nurul Hidayah, S.Pd',
      niy: '2020.02.011',
      noHp: '085299881101',
      role: 'pegawai',
      unit: 'SMPIT',
      jabatan: 'Guru Bahasa Arab & Wali Kelas VIII',
      uraianTunjanganJabatan: 'Wali Kelas VIII Putri',
      tmt: '2020-07-01',
      masaKerja: '6 Tahun 5 Bulan',
      pendidikan: 'S1 Pendidikan Bahasa Arab',
      jpPerPekan: 24,
      gajiPokok: 1650000,
      tunjanganJabatan: 250000,
      tunjanganBthq: 250000,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: staffPass,
    },
    {
      id: 'emp_04',
      noUrut: 4,
      namaLengkap: 'Ust. Rahmatullah, S.Pd.I',
      niy: '2021.02.017',
      noHp: '085341112233',
      role: 'pegawai',
      unit: 'SMPIT',
      jabatan: 'Guru Tahfidz & Pembina Putra',
      uraianTunjanganJabatan: 'Koordinator Tahfidz SMPIT',
      tmt: '2021-01-10',
      masaKerja: '5 Tahun 11 Bulan',
      pendidikan: 'S1 Ilmu Al-Qur’an & Tafsir',
      jpPerPekan: 26,
      gajiPokok: 1600000,
      tunjanganJabatan: 300000,
      tunjanganBthq: 350000,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: staffPass,
    },
    {
      id: 'emp_05',
      noUrut: 5,
      namaLengkap: 'Ustadzah Siti Aisyah, S.Pd., Gr.',
      niy: '2019.03.008',
      noHp: '082188776655',
      role: 'pegawai',
      unit: 'SDIT',
      jabatan: 'Wakil Kepala Kurikulum SDIT',
      uraianTunjanganJabatan: 'Waka Kurikulum SDIT Al-Wahdah',
      tmt: '2019-08-01',
      masaKerja: '7 Tahun 4 Bulan',
      pendidikan: 'S1 PGSD',
      jpPerPekan: 22,
      gajiPokok: 1850000,
      tunjanganJabatan: 450000,
      tunjanganBthq: 200000,
      persentasePotonganSertifikasi: 0.3,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: true,
      pass: staffPass,
    },
    {
      id: 'emp_06',
      noUrut: 6,
      namaLengkap: 'Ustadzah Fatimah Az-Zahra, S.Pd',
      niy: '2022.03.025',
      noHp: '085255443322',
      role: 'pegawai',
      unit: 'SDIT',
      jabatan: 'Guru Kelas III & Pengajar BTHQ',
      uraianTunjanganJabatan: 'Wali Kelas III A',
      tmt: '2022-07-01',
      masaKerja: '4 Tahun 5 Bulan',
      pendidikan: 'S1 PGMI',
      jpPerPekan: 24,
      gajiPokok: 1500000,
      tunjanganJabatan: 200000,
      tunjanganBthq: 225000,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: staffPass,
    },
    {
      id: 'emp_07',
      noUrut: 7,
      namaLengkap: 'Ustadzah Hasniar, S.Pd.AUD',
      niy: '2020.04.003',
      noHp: '081355667788',
      role: 'pegawai',
      unit: 'TKIT',
      jabatan: 'Kepala TKIT Al-Wahdah',
      uraianTunjanganJabatan: 'Kepala Unit TKIT Al-Wahdah',
      tmt: '2020-07-01',
      masaKerja: '6 Tahun 5 Bulan',
      pendidikan: 'S1 PG-PAUD',
      jpPerPekan: 20,
      gajiPokok: 1700000,
      tunjanganJabatan: 500000,
      tunjanganBthq: 150000,
      persentasePotonganSertifikasi: 0.15,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: staffPass,
    },
    {
      id: 'emp_08',
      noUrut: 8,
      namaLengkap: 'Ustadzah Khadijah, S.Pd',
      niy: '2023.04.012',
      noHp: '082344556611',
      role: 'pegawai',
      unit: 'TKIT',
      jabatan: 'Guru Sentra TKIT',
      uraianTunjanganJabatan: 'Wali Sentra Persiapan',
      tmt: '2023-07-10',
      masaKerja: '3 Tahun 5 Bulan',
      pendidikan: 'S1 PAUD',
      jpPerPekan: 20,
      gajiPokok: 1350000,
      tunjanganJabatan: 150000,
      tunjanganBthq: 150000,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: false,
      pass: staffPass,
    },
    {
      id: 'emp_09',
      noUrut: 9,
      namaLengkap: 'Abdullah Mansyur',
      niy: '2021.01.009',
      noHp: '085211223344',
      role: 'pegawai',
      unit: 'Yayasan',
      jabatan: 'Staf Sarpras & Keamanan Kompleks',
      uraianTunjanganJabatan: 'Penanggung Jawab Sarpras SIT',
      tmt: '2021-03-01',
      masaKerja: '5 Tahun 9 Bulan',
      pendidikan: 'SMA / Sederajat',
      jpPerPekan: 0,
      gajiPokok: 1400000,
      tunjanganJabatan: 250000,
      tunjanganBthq: 0,
      persentasePotonganSertifikasi: 0,
      tunjanganBerasUang: 140000,
      statusBeras10Kg: true,
      pass: staffPass,
    },
  ];

  const employees: StoredEmployee[] = seedEmployees.map((e, idx) => ({
    id: e.id,
    noUrut: e.noUrut,
    namaLengkap: e.namaLengkap,
    niy: e.niy,
    noHp: normalizePhone(e.noHp),
    role: e.role,
    unit: e.unit,
    jabatan: e.jabatan,
    uraianTunjanganJabatan: e.uraianTunjanganJabatan,
    tmt: e.tmt,
    masaKerja: e.masaKerja,
    pendidikan: e.pendidikan,
    jpPerPekan: e.jpPerPekan,
    gajiPokok: e.gajiPokok,
    tunjanganJabatan: e.tunjanganJabatan,
    tunjanganBthq: e.tunjanganBthq,
    persentasePotonganSertifikasi: e.persentasePotonganSertifikasi,
    tunjanganBerasUang: e.tunjanganBerasUang,
    statusBeras10Kg: e.statusBeras10Kg,
    jumlahJamPengganti: idx === 1 ? 2 : idx === 3 ? 4 : 0,
    tarifJamPengganti: 8000,
    jumlahJamMeninggalkan: idx === 3 ? 1 : idx === 5 ? 2 : 0,
    tarifJamMeninggalkan: 8000,
    aktif: true,
    passwordHash: e.pass,
    createdAt: now,
    updatedAt: now,
  }));

  return {
    employees,
    attendance: buildSeedAttendance(employees),
    payrollSettings: { ...DEFAULT_PAYROLL_SETTINGS },
    payrollOverrides: [],
    payrollSlips: [],
    whatsappSettings: {
      provider: 'fonnte',
      endpointUrl: 'https://api.fonnte.com/send',
      apiToken: '',
      senderNumber: '081144556677',
      active: false,
      simulationMode: true,
      messageTemplate: DEFAULT_WHATSAPP_TEMPLATE,
    },
    whatsappLogs: [],
  };
}

let dbCache: DatabaseSchema | null = null;

function migrateSchema(parsed: DatabaseSchema): DatabaseSchema {
  const prevSettings = parsed.payrollSettings || ({} as Partial<PayrollSettings>);
  const isLegacyCombinedName =
    !prevSettings.namaLembaga &&
    prevSettings.namaYayasan === 'YPWI Luwu Utara — SIT Al-Wahdah Bone-Bone';
  const fallbackMasuk = prevSettings.jamMasukBatas || DEFAULT_PAYROLL_SETTINGS.jamMasukBatas;
  const fallbackSeninSabtu =
    prevSettings.jamKeluarMinSeninSabtu || DEFAULT_PAYROLL_SETTINGS.jamKeluarMinSeninSabtu;
  const fallbackJumat =
    prevSettings.jamKeluarMinJumat || DEFAULT_PAYROLL_SETTINGS.jamKeluarMinJumat;
  const jamKerjaPerUnit = normalizeWorkHoursByUnit(prevSettings.jamKerjaPerUnit, {
    jamMasukBatas: fallbackMasuk,
    jamKeluarMinSeninSabtu: fallbackSeninSabtu,
    jamKeluarMinJumat: fallbackJumat,
  });

  const mergedSettings: PayrollSettings = {
    ...DEFAULT_PAYROLL_SETTINGS,
    ...prevSettings,
    jamMasukBatas: fallbackMasuk,
    jamKeluarMinSeninSabtu: fallbackSeninSabtu,
    jamKeluarMinJumat: fallbackJumat,
    jamKerjaPerUnit,
    ...(isLegacyCombinedName
      ? {
          namaYayasan: DEFAULT_PAYROLL_SETTINGS.namaYayasan,
          namaLembaga: DEFAULT_PAYROLL_SETTINGS.namaLembaga,
        }
      : {}),
  };
  const employees = parsed.employees.map((e) => ({
    ...e,
    tunjanganBerasUang:
      Number(e.tunjanganBerasUang) > 0
        ? Number(e.tunjanganBerasUang)
        : mergedSettings.defaultBerasUang,
    jumlahJamPengganti: Math.max(0, Number(e.jumlahJamPengganti) || 0),
    tarifJamPengganti:
      e.tarifJamPengganti !== undefined
        ? Math.max(0, Number(e.tarifJamPengganti) || 0)
        : 8000,
    jumlahJamMeninggalkan: Math.max(0, Number(e.jumlahJamMeninggalkan) || 0),
    tarifJamMeninggalkan:
      e.tarifJamMeninggalkan !== undefined
        ? Math.max(0, Number(e.tarifJamMeninggalkan) || 0)
        : 8000,
  }));
  const prevTpl = parsed.whatsappSettings?.messageTemplate || '';
  const messageTemplate =
    !prevTpl ||
    prevTpl.includes('kelebihan_jam') ||
    !prevTpl.includes('jam_pengganti')
      ? DEFAULT_WHATSAPP_TEMPLATE
      : prevTpl;

  return {
    ...parsed,
    employees,
    payrollSettings: mergedSettings,
    whatsappSettings: {
      ...parsed.whatsappSettings,
      messageTemplate,
    },
  };
}

export function loadDb(): DatabaseSchema {
  if (dbCache) return dbCache;

  const candidateFiles = Array.from(
    new Set([getDbFilePath(activeDataDir), BUNDLED_DB_FILE])
  );

  for (const filePath of candidateFiles) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (parsed && Array.isArray(parsed.employees)) {
          dbCache = migrateSchema(parsed);
          // Seed writable fallback dir if loaded from read-only bundled file
          const activeFile = getDbFilePath(activeDataDir);
          if (filePath !== activeFile && !fs.existsSync(activeFile)) {
            saveDb(dbCache);
          }
          return dbCache;
        }
      }
    } catch {
      // Try next source or fallback to initial seed
    }
  }

  const initial = createInitialDatabase();
  saveDb(initial);
  return initial;
}

function writeDbToDir(dir: string, nextDb: DatabaseSchema): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const targetFile = getDbFilePath(dir);
  const tmpFile = `${targetFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextDb, null, 2), 'utf8');
  fs.renameSync(tmpFile, targetFile);
}

export function saveDb(nextDb: DatabaseSchema): void {
  dbCache = nextDb;
  try {
    writeDbToDir(activeDataDir, nextDb);
  } catch (err) {
    if (activeDataDir !== TMP_FALLBACK_DIR) {
      try {
        activeDataDir = TMP_FALLBACK_DIR;
        writeDbToDir(activeDataDir, nextDb);
        return;
      } catch (fallbackErr) {
        console.warn('Warning: failed to persist DB to fallback dir:', fallbackErr);
        return;
      }
    }
    console.warn('Warning: failed to persist DB to disk:', err);
  }
}
