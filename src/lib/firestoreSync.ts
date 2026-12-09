import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import blueprint from '../../firebase-blueprint.json';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import { normalizeWorkHoursByUnit } from '../shared/payroll.ts';
import type {
  AttendanceRecord,
  Employee,
  PayrollSettings,
  PayrollSlip,
  UnitKerja,
} from '../shared/types.ts';

const VALID_ID_REGEX = new RegExp(blueprint.entities.EmployeeDoc.properties.id.pattern);
const DATE_REGEX = new RegExp(blueprint.entities.AttendanceDoc.properties.tanggal.pattern);
const TIME_REGEX = new RegExp(
  blueprint.entities.YayasanSettings.properties.jamMasukBatas.pattern
);
const VALID_UNITS: ReadonlyArray<UnitKerja> = ['SMPIT', 'SDIT', 'TKIT', 'Yayasan'];

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  const effective = s.length > 0 ? s : fallback;
  return effective.slice(0, maxLen);
}

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  if (!cleaned || !VALID_ID_REGEX.test(cleaned)) {
    return `id_${Date.now()}`;
  }
  return cleaned;
}

function ensureTime(val: string, fallback: string): string {
  return TIME_REGEX.test(val) ? val : fallback;
}

function ensureDate(val: string): string {
  if (DATE_REGEX.test(val)) return val;
  return new Date().toISOString().slice(0, 10);
}

function ensureUnit(val: string): UnitKerja {
  return VALID_UNITS.includes(val as UnitKerja) ? (val as UnitKerja) : 'Yayasan';
}

function nonNegNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export interface FirestoreSyncSummary {
  settingsSynced: boolean;
  employeesSynced: number;
  attendanceSynced: number;
  slipsSynced: number;
}

export interface FirestoreLiveCounts {
  employees: number;
  attendance: number;
  payrollSlips: number;
}

export interface FirestorePreviewEmployee {
  id: string;
  namaLengkap: string;
  unit: UnitKerja;
  jabatan: string;
  aktif: boolean;
}

export interface FirestorePreviewSlip {
  id: string;
  bulan: number;
  tahun: number;
  employeeName: string;
  unit: UnitKerja;
  gajiDiterimaUangTunai: number;
  statusFinal: string;
}

export async function ensureVerifiedAdminDoc(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const adminPath = `admins/${user.uid}`;
  const adminRef = doc(db, 'admins', sanitizeId(user.uid));
  try {
    const snap = await getDoc(adminRef);
    if (!snap.exists() && user.email === 'sitalwahdahbonebone@gmail.com') {
      await setDoc(adminRef, {
        uid: sanitizeId(user.uid),
        email: clampStr(user.email, blueprint.entities.AdminDoc.properties.email.maxLength),
        role: 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, adminPath);
  }
}

export async function syncSettingsToFirestore(settings: PayrollSettings): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');

  const props = blueprint.entities.YayasanSettings.properties;
  const docPath = 'settings/yayasan';
  const ref = doc(db, 'settings', 'yayasan');

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const mutablePayload = {
    namaYayasan: clampStr(settings.namaYayasan, props.namaYayasan.maxLength, 'YPWI Luwu Utara'),
    namaLembaga: clampStr(
      settings.namaLembaga,
      props.namaLembaga.maxLength,
      'SIT Al-Wahdah Bone-Bone'
    ),
    alamatYayasan: clampStr(
      settings.alamatYayasan,
      props.alamatYayasan.maxLength,
      'Bone-Bone, Luwu Utara'
    ),
    kotaYayasan: clampStr(settings.kotaYayasan, props.kotaYayasan.maxLength, 'Bone-Bone'),
    teleponYayasan: clampStr(settings.teleponYayasan, props.teleponYayasan.maxLength),
    emailYayasan: clampStr(settings.emailYayasan, props.emailYayasan.maxLength),
    namaKetuaYayasan: clampStr(
      settings.namaKetuaYayasan,
      props.namaKetuaYayasan.maxLength
    ),
    namaBendahara: clampStr(settings.namaBendahara, props.namaBendahara.maxLength),
    tarifTepatWaktu: nonNegNum(settings.tarifTepatWaktu),
    tarifTerlambat: nonNegNum(settings.tarifTerlambat),
    tarifKetidakhadiran: nonNegNum(settings.tarifKetidakhadiran),
    defaultBerasUang: nonNegNum(settings.defaultBerasUang),
    potongIzinSebagaiAlpa: Boolean(settings.potongIzinSebagaiAlpa),
    jamMasukBatas: ensureTime(settings.jamMasukBatas, '07:15'),
    jamKeluarMinSeninSabtu: ensureTime(settings.jamKeluarMinSeninSabtu, '14:30'),
    jamKeluarMinJumat: ensureTime(settings.jamKeluarMinJumat, '11:30'),
    jamKerjaPerUnit: normalizeWorkHoursByUnit(settings.jamKerjaPerUnit, {
      jamMasukBatas: ensureTime(settings.jamMasukBatas, '07:15'),
      jamKeluarMinSeninSabtu: ensureTime(settings.jamKeluarMinSeninSabtu, '14:30'),
      jamKeluarMinJumat: ensureTime(settings.jamKeluarMinJumat, '11:30'),
    }),
    lokasiNama: clampStr(settings.lokasiNama, props.lokasiNama.maxLength),
    lokasiLat: Math.min(90, Math.max(-90, Number(settings.lokasiLat) || -2.5964)),
    lokasiLng: Math.min(180, Math.max(-180, Number(settings.lokasiLng) || 120.5228)),
    lokasiRadiusMeter: Math.min(
      5000,
      Math.max(20, Number(settings.lokasiRadiusMeter) || 150)
    ),
    wajibLokasiAbsensi: Boolean(settings.wajibLokasiAbsensi),
    wajibFotoSelfie: Boolean(settings.wajibFotoSelfie),
    updatedBy: sanitizeId(user.uid, props.updatedBy.maxLength),
  };

  try {
    if (!exists) {
      await setDoc(ref, {
        ...mutablePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...mutablePayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      docPath
    );
  }
}

async function fetchExistingDocIds(collectionName: string): Promise<Set<string>> {
  try {
    const q = query(collection(db, collectionName), limit(500));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function syncEmployeesToFirestore(employees: Employee[]): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  if (employees.length === 0) return 0;

  const props = blueprint.entities.EmployeeDoc.properties;
  const existingIds = await fetchExistingDocIds('employees');
  const ownerUid = sanitizeId(user.uid, props.ownerUid.maxLength);

  const CHUNK_SIZE = 350;
  for (let i = 0; i < employees.length; i += CHUNK_SIZE) {
    const slice = employees.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const emp of slice) {
      const id = sanitizeId(emp.id, props.id.maxLength);
      const ref = doc(db, 'employees', id);
      const pct = Math.min(1, Math.max(0, Number(emp.persentasePotonganSertifikasi) || 0));
      const noHpClean = clampStr(emp.noHp, props.noHp.maxLength, '0800000000');
      const noHpFinal = noHpClean.length >= 8 ? noHpClean : noHpClean.padEnd(8, '0');

      const mutablePayload = {
        noUrut: nonNegNum(emp.noUrut),
        namaLengkap: clampStr(emp.namaLengkap, props.namaLengkap.maxLength, 'Pegawai'),
        niy: clampStr(emp.niy, props.niy.maxLength),
        noHp: noHpFinal,
        role: emp.role === 'admin' ? ('admin' as const) : ('pegawai' as const),
        unit: ensureUnit(emp.unit),
        jabatan: clampStr(emp.jabatan, props.jabatan.maxLength),
        uraianTunjanganJabatan: clampStr(
          emp.uraianTunjanganJabatan,
          props.uraianTunjanganJabatan.maxLength
        ),
        tmt: clampStr(emp.tmt, props.tmt.maxLength),
        masaKerja: clampStr(emp.masaKerja, props.masaKerja.maxLength),
        pendidikan: clampStr(emp.pendidikan, props.pendidikan.maxLength),
        jpPerPekan: nonNegNum(emp.jpPerPekan),
        gajiPokok: nonNegNum(emp.gajiPokok),
        tunjanganJabatan: nonNegNum(emp.tunjanganJabatan),
        tunjanganBthq: nonNegNum(emp.tunjanganBthq),
        persentasePotonganSertifikasi: pct,
        tunjanganBerasUang: nonNegNum(emp.tunjanganBerasUang),
        statusBeras10Kg: Boolean(emp.statusBeras10Kg),
        jumlahJamPengganti: nonNegNum(emp.jumlahJamPengganti),
        tarifJamPengganti: nonNegNum(emp.tarifJamPengganti, 8000),
        jumlahJamMeninggalkan: nonNegNum(emp.jumlahJamMeninggalkan),
        tarifJamMeninggalkan: nonNegNum(emp.tarifJamMeninggalkan, 8000),
        aktif: Boolean(emp.aktif),
      };

      if (existingIds.has(id)) {
        batch.update(ref, {
          ...mutablePayload,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          id,
          ...mutablePayload,
          ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'employees');
    }
  }

  return employees.length;
}

export async function syncAttendanceToFirestore(
  records: AttendanceRecord[],
  employeesById: Map<string, Employee>
): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  if (records.length === 0) return 0;

  const props = blueprint.entities.AttendanceDoc.properties;
  const existingIds = await fetchExistingDocIds('attendance');
  const ownerUid = sanitizeId(user.uid, props.ownerUid.maxLength);

  const validRecords = records.filter((r) => employeesById.has(r.employeeId));
  const CHUNK_SIZE = 350;

  for (let i = 0; i < validRecords.length; i += CHUNK_SIZE) {
    const slice = validRecords.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const rec of slice) {
      const emp = employeesById.get(rec.employeeId)!;
      const id = sanitizeId(rec.id, props.id.maxLength);
      const employeeId = sanitizeId(rec.employeeId, props.employeeId.maxLength);
      const ref = doc(db, 'attendance', id);

      const mutablePayload: Record<string, unknown> = {
        employeeName: clampStr(emp.namaLengkap, props.employeeName.maxLength, 'Pegawai'),
        unit: ensureUnit(emp.unit),
        tanggal: ensureDate(rec.tanggal),
        jamMasuk: clampStr(rec.jamMasuk, props.jamMasuk.maxLength),
        jamPulang: clampStr(rec.jamPulang, props.jamPulang.maxLength),
        status: rec.status,
        catatan: clampStr(rec.catatan, props.catatan.maxLength),
        hasFotoMasuk: Boolean(rec.fotoMasuk),
        hasFotoPulang: Boolean(rec.fotoPulang),
        updatedAt: serverTimestamp(),
      };
      if (typeof rec.jarakMasukMeter === 'number' && rec.jarakMasukMeter >= 0) {
        mutablePayload.jarakMasukMeter = rec.jarakMasukMeter;
      }
      if (typeof rec.jarakPulangMeter === 'number' && rec.jarakPulangMeter >= 0) {
        mutablePayload.jarakPulangMeter = rec.jarakPulangMeter;
      }

      if (existingIds.has(id)) {
        batch.update(ref, mutablePayload);
      } else {
        batch.set(ref, {
          id,
          employeeId,
          ...mutablePayload,
          ownerUid,
          createdAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'attendance');
    }
  }

  return validRecords.length;
}

export async function syncPayrollSlipsToFirestore(slips: PayrollSlip[]): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
  if (slips.length === 0) return 0;

  const props = blueprint.entities.PayrollSlipDoc.properties;
  const existingIds = await fetchExistingDocIds('payrollSlips');
  const ownerUid = sanitizeId(user.uid, props.ownerUid.maxLength);

  const CHUNK_SIZE = 350;
  for (let i = 0; i < slips.length; i += CHUNK_SIZE) {
    const slice = slips.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const slip of slice) {
      const id = sanitizeId(slip.id, props.id.maxLength);
      const employeeId = sanitizeId(slip.employee.id, props.employeeId.maxLength);
      const ref = doc(db, 'payrollSlips', id);

      const mutablePayload = {
        bulan: Math.min(12, Math.max(1, Number(slip.bulan) || 1)),
        tahun: Math.min(2100, Math.max(2020, Number(slip.tahun) || 2026)),
        employeeName: clampStr(
          slip.employee.namaLengkap,
          props.employeeName.maxLength,
          'Pegawai'
        ),
        unit: ensureUnit(slip.employee.unit),
        jabatan: clampStr(slip.employee.jabatan, props.jabatan.maxLength),
        gajiPokok: nonNegNum(slip.gajiPokok),
        tunjanganJabatan: nonNegNum(slip.tunjanganJabatan),
        tunjanganBthq: nonNegNum(slip.tunjanganBthq),
        tunjanganKinerja: nonNegNum(slip.tunjanganKinerja),
        tunjanganJamPengganti: nonNegNum(slip.tunjanganJamPengganti),
        totalGajiKotor: nonNegNum(slip.totalGajiKotor),
        hargaBeras: nonNegNum(slip.hargaBeras),
        statusBeras10Kg: Boolean(slip.statusBeras10Kg),
        gajiKotorPlusBeras: nonNegNum(slip.gajiKotorPlusBeras),
        potonganKetidakhadiran: nonNegNum(slip.potonganKetidakhadiran),
        potonganKeterlambatan: nonNegNum(slip.potonganKeterlambatan),
        potonganSertifikasi: nonNegNum(slip.potonganSertifikasi),
        potonganJamMeninggalkan: nonNegNum(slip.potonganJamMeninggalkan),
        totalPotongan: nonNegNum(slip.totalPotongan),
        gajiDiterima: Number(slip.gajiDiterima) || 0,
        potonganKonversiBeras: nonNegNum(slip.potonganKonversiBeras),
        gajiDiterimaUangTunai: nonNegNum(slip.gajiDiterimaUangTunai),
        statusFinal: slip.statusFinal === 'final' ? ('final' as const) : ('draft' as const),
        whatsappStatus: slip.whatsappStatus,
        updatedAt: serverTimestamp(),
      };

      if (existingIds.has(id)) {
        batch.update(ref, mutablePayload);
      } else {
        batch.set(ref, {
          id,
          employeeId,
          ...mutablePayload,
          ownerUid,
          createdAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'payrollSlips');
    }
  }

  return slips.length;
}

export async function syncAllWorkspaceToFirestore(params: {
  settings: PayrollSettings;
  employees: Employee[];
  attendance: AttendanceRecord[];
  slips: PayrollSlip[];
}): Promise<FirestoreSyncSummary> {
  await ensureVerifiedAdminDoc();
  await syncSettingsToFirestore(params.settings);
  // Employees must commit before attendance & payrollSlips so exists() checks succeed
  const employeesSynced = await syncEmployeesToFirestore(params.employees);
  const empMap = new Map(params.employees.map((e) => [e.id, e]));
  const [attendanceSynced, slipsSynced] = await Promise.all([
    syncAttendanceToFirestore(params.attendance, empMap),
    syncPayrollSlipsToFirestore(params.slips),
  ]);
  return {
    settingsSynced: true,
    employeesSynced,
    attendanceSynced,
    slipsSynced,
  };
}

export async function fetchFirestoreCounts(): Promise<FirestoreLiveCounts> {
  if (!auth.currentUser) {
    return { employees: 0, attendance: 0, payrollSlips: 0 };
  }
  try {
    const [empSnap, attSnap, slipSnap] = await Promise.all([
      getCountFromServer(collection(db, 'employees')),
      getCountFromServer(collection(db, 'attendance')),
      getCountFromServer(collection(db, 'payrollSlips')),
    ]);
    return {
      employees: empSnap.data().count,
      attendance: attSnap.data().count,
      payrollSlips: slipSnap.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employees|attendance|payrollSlips');
  }
}

export function subscribeFirestorePreview(params: {
  onEmployees: (items: FirestorePreviewEmployee[]) => void;
  onSlips: (items: FirestorePreviewSlip[]) => void;
  onError: (err: unknown) => void;
}): () => void {
  const empQuery = query(collection(db, 'employees'), limit(30));
  const slipQuery = query(collection(db, 'payrollSlips'), limit(30));

  const unsubEmp = onSnapshot(
    empQuery,
    (snap) => {
      const rows: FirestorePreviewEmployee[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          namaLengkap: String(data.namaLengkap ?? '-'),
          unit: ensureUnit(String(data.unit ?? 'Yayasan')),
          jabatan: String(data.jabatan ?? '-'),
          aktif: Boolean(data.aktif),
        };
      });
      params.onEmployees(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'employees');
      } catch (wrapped) {
        params.onError(wrapped);
      }
    }
  );

  const unsubSlip = onSnapshot(
    slipQuery,
    (snap) => {
      const rows: FirestorePreviewSlip[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          bulan: Number(data.bulan ?? 0),
          tahun: Number(data.tahun ?? 0),
          employeeName: String(data.employeeName ?? '-'),
          unit: ensureUnit(String(data.unit ?? 'Yayasan')),
          gajiDiterimaUangTunai: Number(data.gajiDiterimaUangTunai ?? 0),
          statusFinal: String(data.statusFinal ?? 'draft'),
        };
      });
      params.onSlips(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'payrollSlips');
      } catch (wrapped) {
        params.onError(wrapped);
      }
    }
  );

  return () => {
    unsubEmp();
    unsubSlip();
  };
}
