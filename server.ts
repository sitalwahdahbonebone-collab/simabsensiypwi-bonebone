import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildWhatsAppSlipMessage,
  calculateDistanceMeters,
  calculateEmployeePayroll,
  calculateMasaKerja,
  getMinCheckOutTimeForDate,
  getWorkHoursForUnit,
  isValidHHmm,
  normalizePhone,
  normalizeTmtDate,
  normalizeWorkHoursByUnit,
  toWhatsAppNumber,
  UNIT_KERJA_ORDER,
} from './src/shared/payroll.ts';
import type {
  AttendanceRecord,
  AttendanceStatus,
  PayrollSlip,
  UnitKerja,
  WhatsAppDeliveryStatus,
  WhatsAppLog,
  WorkHoursByUnit,
} from './src/shared/types.ts';
import {
  createSessionToken,
  hashPassword,
  loadDb,
  maskWhatsAppSettings,
  saveDb,
  stripPassword,
  validateSafeExternalUrl,
  verifyPassword,
  verifySessionToken,
} from './server/store.ts';
import type { StoredEmployee } from './server/store.ts';

dotenv.config();

interface AuthedRequest extends Request {
  authUser?: StoredEmployee;
}

const VALID_UNITS: UnitKerja[] = ['SMPIT', 'SDIT', 'TKIT', 'Yayasan'];
const VALID_STATUS: AttendanceStatus[] = [
  'tepat_waktu',
  'terlambat',
  'sakit',
  'izin',
  'alpa',
];

function parseUnit(raw: unknown): UnitKerja | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'SMPIT') return 'SMPIT';
  if (s === 'SDIT') return 'SDIT';
  if (s === 'TKIT') return 'TKIT';
  if (s === 'YAYASAN' || s === 'PENGURUS YAYASAN' || s === 'PENGURUS') return 'Yayasan';
  return null;
}

function validateImageDataUrl(
  raw: unknown,
  options: { maxChars: number; emptyError: string; label: string }
): {
  ok: boolean;
  value?: string;
  error?: string;
} {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      ok: false,
      error: options.emptyError,
    };
  }
  const trimmed = raw.trim();
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(
    trimmed
  );
  if (!match) {
    return {
      ok: false,
      error: `Format ${options.label} tidak valid. Gunakan gambar JPEG, PNG, atau WEBP.`,
    };
  }
  if (trimmed.length > options.maxChars) {
    return {
      ok: false,
      error: `Ukuran ${options.label} terlalu besar.`,
    };
  }
  return { ok: true, value: trimmed };
}

function validateSelfieDataUrl(raw: unknown) {
  return validateImageDataUrl(raw, {
    maxChars: 750_000,
    emptyError: 'Foto selfie wajib diambil sebelum melakukan absensi.',
    label: 'foto selfie',
  });
}

function getWitaDateAndTime(): { tanggal: string; waktu: string } {
  const now = new Date();
  const tanggal = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const waktu = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return { tanggal, waktu };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' });
    return;
  }
  const verified = verifySessionToken(match[1]);
  if (!verified) {
    res.status(401).json({ error: 'Sesi telah kedaluwarsa. Silakan login kembali.' });
    return;
  }
  const db = loadDb();
  const user = db.employees.find((e) => e.id === verified.sub && e.aktif);
  if (!user) {
    res.status(401).json({ error: 'Akun pegawai tidak ditemukan atau nonaktif.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({
      error: 'Akses ditolak. Fitur ini khusus Admin / Bendahara / HRD Yayasan.',
    });
    return;
  }
  next();
}

function buildSlipsForPeriod(
  bulan: number,
  tahun: number,
  unitFilter?: string,
  onlyEmployeeId?: string
): PayrollSlip[] {
  const db = loadDb();
  let employees = db.employees.filter((e) => e.aktif);
  if (onlyEmployeeId) {
    employees = employees.filter((e) => e.id === onlyEmployeeId);
  } else if (unitFilter && unitFilter !== 'Semua' && VALID_UNITS.includes(unitFilter as UnitKerja)) {
    employees = employees.filter((e) => e.unit === unitFilter);
  }

  return employees
    .sort((a, b) => a.noUrut - b.noUrut || a.namaLengkap.localeCompare(b.namaLengkap))
    .map((emp) => {
      const override = db.payrollOverrides.find(
        (o) => o.employeeId === emp.id && o.bulan === bulan && o.tahun === tahun
      );
      const saved = db.payrollSlips.find(
        (s) => s.employee.id === emp.id && s.bulan === bulan && s.tahun === tahun
      );
      return calculateEmployeePayroll({
        employee: stripPassword(emp),
        records: db.attendance,
        bulan,
        tahun,
        settings: db.payrollSettings,
        override,
        existingSlip: saved,
      });
    });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // --- HEALTHCHECK ROUTES ---
  app.get(['/healthz', '/api/health'], (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  // --- PUBLIC BRANDING ROUTE ---
  app.get('/api/public/branding', (_req: Request, res: Response) => {
    const db = loadDb();
    res.json({
      branding: {
        namaYayasan: db.payrollSettings.namaYayasan,
        namaLembaga: db.payrollSettings.namaLembaga,
        alamatYayasan: db.payrollSettings.alamatYayasan,
        logoYayasan: db.payrollSettings.logoYayasan,
      },
    });
  });

  // --- AUTH ROUTES ---
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const rawUsername = String(req.body?.username || req.body?.noHp || '');
    const password = String(req.body?.password || '');
    const normalized = normalizePhone(rawUsername);

    if (!normalized || !password) {
      res.status(400).json({ error: 'Nomor HP dan password wajib diisi.' });
      return;
    }

    const db = loadDb();
    const user = db.employees.find((e) => e.noHp === normalized);
    if (!user) {
      res.status(401).json({ error: 'Nomor HP atau password tidak sesuai.' });
      return;
    }
    if (!user.aktif) {
      res.status(403).json({ error: 'Akun pegawai berstatus nonaktif. Hubungi Bendahara.' });
      return;
    }

    const envAdminPass = process.env.ADMIN_PASSCODE?.trim();
    const matchesEnvAdmin =
      user.role === 'admin' && Boolean(envAdminPass) && password === envAdminPass;
    const matchesStored = verifyPassword(password, user.passwordHash);

    if (!matchesEnvAdmin && !matchesStored) {
      res.status(401).json({ error: 'Nomor HP atau password tidak sesuai.' });
      return;
    }

    const token = createSessionToken(user.id, user.role);
    res.json({ token, user: stripPassword(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: stripPassword(req.authUser!) });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const oldPassword = String(req.body?.oldPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!oldPassword || !newPassword || !confirmPassword) {
      res.status(400).json({ error: 'Semua kolom password wajib diisi.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'Konfirmasi password baru tidak cocok.' });
      return;
    }

    const db = loadDb();
    const idx = db.employees.findIndex((e) => e.id === req.authUser!.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
      return;
    }

    if (!verifyPassword(oldPassword, db.employees[idx].passwordHash)) {
      res.status(400).json({ error: 'Password lama tidak sesuai.' });
      return;
    }

    db.employees[idx].passwordHash = hashPassword(newPassword);
    db.employees[idx].updatedAt = new Date().toISOString();
    saveDb(db);

    res.json({ message: 'Password berhasil diperbarui.' });
  });

  // --- EMPLOYEE ROUTES ---
  app.get('/api/employees', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    if (req.authUser!.role === 'admin') {
      const sorted = [...db.employees]
        .sort((a, b) => a.noUrut - b.noUrut || a.namaLengkap.localeCompare(b.namaLengkap))
        .map(stripPassword);
      res.json({ employees: sorted });
      return;
    }
    res.json({ employees: [stripPassword(req.authUser!)] });
  });

  app.post('/api/employees', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const namaLengkap = String(b.namaLengkap || '').trim();
    const noHp = normalizePhone(String(b.noHp || ''));
    const unit = parseUnit(b.unit);
    const passwordAwal = String(b.passwordAwal || 'alwahdah123').trim();

    if (!namaLengkap || !noHp || !unit) {
      res.status(400).json({ error: 'Nama Lengkap, No. HP, dan Unit wajib diisi.' });
      return;
    }
    if (noHp.length < 9) {
      res.status(400).json({ error: 'Format Nomor HP tidak valid.' });
      return;
    }
    if (passwordAwal.length < 6) {
      res.status(400).json({ error: 'Password awal minimal 6 karakter.' });
      return;
    }

    const db = loadDb();
    if (db.employees.some((e) => e.noHp === noHp)) {
      res.status(409).json({ error: `Nomor HP ${noHp} sudah terdaftar sebagai username.` });
      return;
    }

    const now = new Date().toISOString();
    const nextNoUrut =
      Number(b.noUrut) ||
      (db.employees.length > 0 ? Math.max(...db.employees.map((e) => e.noUrut)) + 1 : 1);

    const statusBeras10Kg = Boolean(b.statusBeras10Kg);
    const tunjanganBerasUang =
      Number(b.tunjanganBerasUang) > 0
        ? Number(b.tunjanganBerasUang)
        : db.payrollSettings.defaultBerasUang;

    const tmtNorm = normalizeTmtDate(b.tmt);
    const autoMasaKerja = calculateMasaKerja(tmtNorm);

    const newEmployee: StoredEmployee = {
      id: `emp_${crypto.randomUUID().slice(0, 8)}`,
      noUrut: nextNoUrut,
      namaLengkap,
      niy: String(b.niy || '').trim(),
      noHp,
      role: b.role === 'admin' ? 'admin' : 'pegawai',
      unit,
      jabatan: String(b.jabatan || 'Guru').trim(),
      uraianTunjanganJabatan: String(b.uraianTunjanganJabatan || b.jabatan || '').trim(),
      tmt: tmtNorm,
      masaKerja: autoMasaKerja || String(b.masaKerja || '').trim(),
      pendidikan: String(b.pendidikan || '').trim(),
      jpPerPekan: Math.max(0, Number(b.jpPerPekan) || 0),
      gajiPokok: Math.max(0, Number(b.gajiPokok) || 0),
      tunjanganJabatan: Math.max(0, Number(b.tunjanganJabatan) || 0),
      tunjanganBthq: Math.max(0, Number(b.tunjanganBthq) || 0),
      persentasePotonganSertifikasi: Math.min(
        1,
        Math.max(0, Number(b.persentasePotonganSertifikasi) || 0)
      ),
      tunjanganBerasUang,
      statusBeras10Kg,
      jumlahJamPengganti: Math.max(0, Number(b.jumlahJamPengganti) || 0),
      tarifJamPengganti:
        b.tarifJamPengganti !== undefined
          ? Math.max(0, Number(b.tarifJamPengganti) || 0)
          : 8000,
      jumlahJamMeninggalkan: Math.max(0, Number(b.jumlahJamMeninggalkan) || 0),
      tarifJamMeninggalkan:
        b.tarifJamMeninggalkan !== undefined
          ? Math.max(0, Number(b.tarifJamMeninggalkan) || 0)
          : 8000,
      aktif: b.aktif !== false,
      passwordHash: hashPassword(passwordAwal),
      createdAt: now,
      updatedAt: now,
    };

    db.employees.push(newEmployee);
    saveDb(db);
    res.status(201).json({ employee: stripPassword(newEmployee) });
  });

  app.put('/api/employees/:id', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const idx = db.employees.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
      return;
    }

    const b = req.body || {};
    const existing = db.employees[idx];
    const noHp = b.noHp !== undefined ? normalizePhone(String(b.noHp)) : existing.noHp;
    const unit = b.unit !== undefined ? parseUnit(b.unit) : existing.unit;

    if (!noHp || noHp.length < 9) {
      res.status(400).json({ error: 'Nomor HP tidak valid.' });
      return;
    }
    if (!unit) {
      res.status(400).json({ error: 'Unit kerja tidak valid.' });
      return;
    }
    if (db.employees.some((e) => e.id !== existing.id && e.noHp === noHp)) {
      res.status(409).json({ error: `Nomor HP ${noHp} sudah digunakan pegawai lain.` });
      return;
    }

    const statusBeras10Kg =
      b.statusBeras10Kg !== undefined ? Boolean(b.statusBeras10Kg) : existing.statusBeras10Kg;
    const rawBeras =
      b.tunjanganBerasUang !== undefined
        ? Number(b.tunjanganBerasUang)
        : existing.tunjanganBerasUang;
    const tunjanganBerasUang =
      rawBeras > 0 ? rawBeras : db.payrollSettings.defaultBerasUang;

    const updated: StoredEmployee = {
      ...existing,
      noUrut: b.noUrut !== undefined ? Number(b.noUrut) || existing.noUrut : existing.noUrut,
      namaLengkap:
        b.namaLengkap !== undefined ? String(b.namaLengkap).trim() : existing.namaLengkap,
      niy: b.niy !== undefined ? String(b.niy).trim() : existing.niy,
      noHp,
      role:
        existing.id === req.authUser!.id
          ? existing.role
          : b.role === 'admin'
          ? 'admin'
          : b.role === 'pegawai'
          ? 'pegawai'
          : existing.role,
      unit,
      jabatan: b.jabatan !== undefined ? String(b.jabatan).trim() : existing.jabatan,
      uraianTunjanganJabatan:
        b.uraianTunjanganJabatan !== undefined
          ? String(b.uraianTunjanganJabatan).trim()
          : existing.uraianTunjanganJabatan,
      tmt: b.tmt !== undefined ? normalizeTmtDate(b.tmt) : existing.tmt,
      masaKerja:
        b.tmt !== undefined
          ? calculateMasaKerja(normalizeTmtDate(b.tmt)) ||
            String(b.masaKerja ?? existing.masaKerja).trim()
          : calculateMasaKerja(existing.tmt) ||
            (b.masaKerja !== undefined ? String(b.masaKerja).trim() : existing.masaKerja),
      pendidikan: b.pendidikan !== undefined ? String(b.pendidikan).trim() : existing.pendidikan,
      jpPerPekan:
        b.jpPerPekan !== undefined
          ? Math.max(0, Number(b.jpPerPekan) || 0)
          : existing.jpPerPekan,
      gajiPokok:
        b.gajiPokok !== undefined ? Math.max(0, Number(b.gajiPokok) || 0) : existing.gajiPokok,
      tunjanganJabatan:
        b.tunjanganJabatan !== undefined
          ? Math.max(0, Number(b.tunjanganJabatan) || 0)
          : existing.tunjanganJabatan,
      tunjanganBthq:
        b.tunjanganBthq !== undefined
          ? Math.max(0, Number(b.tunjanganBthq) || 0)
          : existing.tunjanganBthq,
      persentasePotonganSertifikasi:
        b.persentasePotonganSertifikasi !== undefined
          ? Math.min(1, Math.max(0, Number(b.persentasePotonganSertifikasi) || 0))
          : existing.persentasePotonganSertifikasi,
      tunjanganBerasUang,
      statusBeras10Kg,
      jumlahJamPengganti:
        b.jumlahJamPengganti !== undefined
          ? Math.max(0, Number(b.jumlahJamPengganti) || 0)
          : existing.jumlahJamPengganti,
      tarifJamPengganti:
        b.tarifJamPengganti !== undefined
          ? Math.max(0, Number(b.tarifJamPengganti) || 0)
          : existing.tarifJamPengganti,
      jumlahJamMeninggalkan:
        b.jumlahJamMeninggalkan !== undefined
          ? Math.max(0, Number(b.jumlahJamMeninggalkan) || 0)
          : existing.jumlahJamMeninggalkan,
      tarifJamMeninggalkan:
        b.tarifJamMeninggalkan !== undefined
          ? Math.max(0, Number(b.tarifJamMeninggalkan) || 0)
          : existing.tarifJamMeninggalkan,
      aktif: b.aktif !== undefined ? Boolean(b.aktif) : existing.aktif,
      updatedAt: new Date().toISOString(),
    };

    db.employees[idx] = updated;
    saveDb(db);
    res.json({ employee: stripPassword(updated) });
  });

  app.delete(
    '/api/employees/:id',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      if (req.params.id === req.authUser!.id) {
        res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang digunakan.' });
        return;
      }
      const db = loadDb();
      const idx = db.employees.findIndex((e) => e.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
        return;
      }
      db.employees.splice(idx, 1);
      db.attendance = db.attendance.filter((a) => a.employeeId !== req.params.id);
      saveDb(db);
      res.json({ message: 'Data pegawai berhasil dihapus.' });
    }
  );

  app.post(
    '/api/employees/:id/reset-password',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const newPassword = String(req.body?.newPassword || '').trim();
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      const db = loadDb();
      const idx = db.employees.findIndex((e) => e.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
        return;
      }
      db.employees[idx].passwordHash = hashPassword(newPassword);
      db.employees[idx].updatedAt = new Date().toISOString();
      saveDb(db);
      res.json({
        message: `Password ${db.employees[idx].namaLengkap} berhasil direset.`,
      });
    }
  );

  app.put(
    '/api/employees/:id/account',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const db = loadDb();
      const idx = db.employees.findIndex((e) => e.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Akun pegawai tidak ditemukan.' });
        return;
      }

      const existing = db.employees[idx];
      const b = req.body || {};
      const nextNoHp =
        b.noHp !== undefined ? normalizePhone(String(b.noHp)) : existing.noHp;
      if (!nextNoHp || nextNoHp.length < 9) {
        res.status(400).json({ error: 'Nomor HP (Username) tidak valid (minimal 9 digit).' });
        return;
      }
      if (db.employees.some((e) => e.id !== existing.id && e.noHp === nextNoHp)) {
        res.status(409).json({
          error: `Nomor HP ${nextNoHp} sudah digunakan oleh akun pegawai lain.`,
        });
        return;
      }

      const isSelf = existing.id === req.authUser!.id;
      const nextAktif =
        b.aktif !== undefined ? (isSelf ? true : Boolean(b.aktif)) : existing.aktif;
      if (isSelf && b.aktif === false) {
        res.status(400).json({ error: 'Tidak dapat menonaktifkan akun yang sedang dipakai.' });
        return;
      }

      const nextRole =
        isSelf
          ? existing.role
          : b.role === 'admin'
          ? 'admin'
          : b.role === 'pegawai'
          ? 'pegawai'
          : existing.role;

      let nextPasswordHash = existing.passwordHash;
      const newPassword =
        b.newPassword !== undefined ? String(b.newPassword).trim() : '';
      if (newPassword) {
        if (newPassword.length < 6) {
          res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
          return;
        }
        nextPasswordHash = hashPassword(newPassword);
      }

      db.employees[idx] = {
        ...existing,
        noHp: nextNoHp,
        aktif: nextAktif,
        role: nextRole,
        passwordHash: nextPasswordHash,
        updatedAt: new Date().toISOString(),
      };
      saveDb(db);
      res.json({
        employee: stripPassword(db.employees[idx]),
        message: `Akun ${db.employees[idx].namaLengkap} berhasil diperbarui${
          newPassword ? ' beserta password barunya' : ''
        }.`,
      });
    }
  );

  app.post(
    '/api/employees/bulk-reset-password',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const employeeIds = Array.isArray(req.body?.employeeIds)
        ? req.body.employeeIds.map((id: unknown) => String(id))
        : [];
      const newPassword = String(req.body?.newPassword || '').trim();
      if (employeeIds.length === 0) {
        res.status(400).json({ error: 'Pilih minimal satu akun pegawai terlebih dahulu.' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Password reset massal minimal 6 karakter.' });
        return;
      }

      const db = loadDb();
      const targetSet = new Set(employeeIds);
      const nowIso = new Date().toISOString();
      let updatedCount = 0;

      db.employees = db.employees.map((emp) => {
        if (!targetSet.has(emp.id)) return emp;
        updatedCount += 1;
        return {
          ...emp,
          passwordHash: hashPassword(newPassword),
          updatedAt: nowIso,
        };
      });

      if (updatedCount === 0) {
        res.status(404).json({ error: 'Tidak ada akun pegawai yang cocok untuk direset.' });
        return;
      }

      saveDb(db);
      res.json({
        updatedCount,
        message: `Berhasil mereset password untuk ${updatedCount} akun guru/pegawai.`,
      });
    }
  );

  app.post(
    '/api/employees/import',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
      const duplicateMode = req.body?.duplicateMode === 'update' ? 'update' : 'skip';

      if (rows.length === 0) {
        res.status(400).json({ error: 'Tidak ada baris data pegawai untuk diimpor.' });
        return;
      }

      const db = loadDb();
      const now = new Date().toISOString();
      let maxNoUrut =
        db.employees.length > 0 ? Math.max(...db.employees.map((e) => e.noUrut)) : 0;

      const results: Array<{
        rowIndex: number;
        namaLengkap: string;
        noHp: string;
        status: 'imported' | 'updated' | 'skipped' | 'error';
        message: string;
      }> = [];

      const seenPhonesInBatch = new Set<string>();

      rows.forEach((raw: Record<string, unknown>, idx: number) => {
        const rowNum = Number(raw.rowIndex) || idx + 1;
        const namaLengkap = String(raw.namaLengkap || '').trim();
        const noHp = normalizePhone(String(raw.noHp || ''));
        const unit = parseUnit(raw.unit);

        if (!namaLengkap || !noHp || !unit) {
          results.push({
            rowIndex: rowNum,
            namaLengkap: namaLengkap || '(Kosong)',
            noHp: noHp || '-',
            status: 'error',
            message: 'Kolom wajib (Nama Lengkap, No HP, Unit) tidak lengkap atau unit tidak valid.',
          });
          return;
        }

        if (noHp.length < 9) {
          results.push({
            rowIndex: rowNum,
            namaLengkap,
            noHp,
            status: 'error',
            message: 'Format No. HP tidak valid (minimal 9 digit).',
          });
          return;
        }

        if (seenPhonesInBatch.has(noHp)) {
          results.push({
            rowIndex: rowNum,
            namaLengkap,
            noHp,
            status: 'error',
            message: `Duplikat No. HP ${noHp} di dalam file import.`,
          });
          return;
        }
        seenPhonesInBatch.add(noHp);

        const existingIdx = db.employees.findIndex((e) => e.noHp === noHp);
        const statusBeras10Kg = Boolean(raw.statusBeras10Kg);
        const parsedBeras = Number(raw.tunjanganBerasUang);
        const tunjanganBerasUang =
          parsedBeras > 0 ? parsedBeras : db.payrollSettings.defaultBerasUang;
        const passwordAwal = String(raw.passwordAwal || 'alwahdah123').trim();

        if (existingIdx !== -1) {
          if (duplicateMode === 'skip') {
            results.push({
              rowIndex: rowNum,
              namaLengkap,
              noHp,
              status: 'skipped',
              message: `No. HP ${noHp} sudah terdaftar (dilewati).`,
            });
            return;
          }
          const prev = db.employees[existingIdx];
          const nextTmt = raw.tmt !== undefined && String(raw.tmt).trim() !== ''
            ? normalizeTmtDate(raw.tmt)
            : prev.tmt;
          const nextMasaKerja =
            calculateMasaKerja(nextTmt) || String(raw.masaKerja || prev.masaKerja).trim();
          db.employees[existingIdx] = {
            ...prev,
            noUrut: Number(raw.noUrut) || prev.noUrut,
            namaLengkap,
            niy: String(raw.niy || prev.niy).trim(),
            unit,
            jabatan: String(raw.jabatan || prev.jabatan).trim(),
            uraianTunjanganJabatan: String(
              raw.uraianTunjanganJabatan || prev.uraianTunjanganJabatan
            ).trim(),
            tmt: nextTmt,
            masaKerja: nextMasaKerja,
            pendidikan: String(raw.pendidikan || prev.pendidikan).trim(),
            jpPerPekan: Math.max(0, Number(raw.jpPerPekan ?? prev.jpPerPekan) || 0),
            gajiPokok: Math.max(0, Number(raw.gajiPokok ?? prev.gajiPokok) || 0),
            tunjanganJabatan: Math.max(
              0,
              Number(raw.tunjanganJabatan ?? prev.tunjanganJabatan) || 0
            ),
            tunjanganBthq: Math.max(0, Number(raw.tunjanganBthq ?? prev.tunjanganBthq) || 0),
            persentasePotonganSertifikasi: Math.min(
              1,
              Math.max(
                0,
                Number(
                  raw.persentasePotonganSertifikasi ?? prev.persentasePotonganSertifikasi
                ) || 0
              )
            ),
            tunjanganBerasUang,
            statusBeras10Kg,
            jumlahJamPengganti: Math.max(
              0,
              Number(raw.jumlahJamPengganti ?? prev.jumlahJamPengganti) || 0
            ),
            tarifJamPengganti:
              raw.tarifJamPengganti !== undefined && raw.tarifJamPengganti !== ''
                ? Math.max(0, Number(raw.tarifJamPengganti) || 0)
                : prev.tarifJamPengganti ?? 8000,
            jumlahJamMeninggalkan: Math.max(
              0,
              Number(raw.jumlahJamMeninggalkan ?? prev.jumlahJamMeninggalkan) || 0
            ),
            tarifJamMeninggalkan:
              raw.tarifJamMeninggalkan !== undefined && raw.tarifJamMeninggalkan !== ''
                ? Math.max(0, Number(raw.tarifJamMeninggalkan) || 0)
                : prev.tarifJamMeninggalkan ?? 8000,
            updatedAt: now,
          };
          results.push({
            rowIndex: rowNum,
            namaLengkap,
            noHp,
            status: 'updated',
            message: 'Data pegawai berhasil diperbarui.',
          });
          return;
        }

        maxNoUrut += 1;
        const createdTmt = normalizeTmtDate(raw.tmt);
        const createdMasaKerja =
          calculateMasaKerja(createdTmt) || String(raw.masaKerja || '').trim();
        const created: StoredEmployee = {
          id: `emp_${crypto.randomUUID().slice(0, 8)}`,
          noUrut: Number(raw.noUrut) || maxNoUrut,
          namaLengkap,
          niy: String(raw.niy || '').trim(),
          noHp,
          role: 'pegawai',
          unit,
          jabatan: String(raw.jabatan || 'Guru').trim(),
          uraianTunjanganJabatan: String(raw.uraianTunjanganJabatan || raw.jabatan || '').trim(),
          tmt: createdTmt,
          masaKerja: createdMasaKerja,
          pendidikan: String(raw.pendidikan || '').trim(),
          jpPerPekan: Math.max(0, Number(raw.jpPerPekan) || 0),
          gajiPokok: Math.max(0, Number(raw.gajiPokok) || 0),
          tunjanganJabatan: Math.max(0, Number(raw.tunjanganJabatan) || 0),
          tunjanganBthq: Math.max(0, Number(raw.tunjanganBthq) || 0),
          persentasePotonganSertifikasi: Math.min(
            1,
            Math.max(0, Number(raw.persentasePotonganSertifikasi) || 0)
          ),
          tunjanganBerasUang,
          statusBeras10Kg,
          jumlahJamPengganti: Math.max(0, Number(raw.jumlahJamPengganti) || 0),
          tarifJamPengganti:
            raw.tarifJamPengganti !== undefined && raw.tarifJamPengganti !== ''
              ? Math.max(0, Number(raw.tarifJamPengganti) || 0)
              : 8000,
          jumlahJamMeninggalkan: Math.max(0, Number(raw.jumlahJamMeninggalkan) || 0),
          tarifJamMeninggalkan:
            raw.tarifJamMeninggalkan !== undefined && raw.tarifJamMeninggalkan !== ''
              ? Math.max(0, Number(raw.tarifJamMeninggalkan) || 0)
              : 8000,
          aktif: true,
          passwordHash: hashPassword(passwordAwal.length >= 6 ? passwordAwal : 'alwahdah123'),
          createdAt: now,
          updatedAt: now,
        };
        db.employees.push(created);
        results.push({
          rowIndex: rowNum,
          namaLengkap,
          noHp,
          status: 'imported',
          message: 'Berhasil ditambahkan.',
        });
      });

      saveDb(db);
      res.json({
        summary: {
          imported: results.filter((r) => r.status === 'imported').length,
          updated: results.filter((r) => r.status === 'updated').length,
          skipped: results.filter((r) => r.status === 'skipped').length,
          error: results.filter((r) => r.status === 'error').length,
        },
        results,
      });
    }
  );

  // --- ATTENDANCE ROUTES ---
  app.get('/api/attendance', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const bulan = Number(req.query.bulan) || 0;
    const tahun = Number(req.query.tahun) || 0;
    const unit = String(req.query.unit || '');
    const filterEmployeeId = String(req.query.employeeId || '');

    let records = db.attendance;
    if (bulan >= 1 && bulan <= 12 && tahun >= 2000) {
      const prefix = `${tahun}-${String(bulan).padStart(2, '0')}-`;
      records = records.filter((r) => r.tanggal.startsWith(prefix));
    }

    if (req.authUser!.role !== 'admin') {
      records = records.filter((r) => r.employeeId === req.authUser!.id);
    } else {
      if (filterEmployeeId) {
        records = records.filter((r) => r.employeeId === filterEmployeeId);
      }
      if (unit && unit !== 'Semua') {
        const unitEmpIds = new Set(
          db.employees.filter((e) => e.unit === unit).map((e) => e.id)
        );
        records = records.filter((r) => unitEmpIds.has(r.employeeId));
      }
    }

    records = [...records].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
    res.json({ records });
  });

  app.post('/api/attendance', requireAuth, (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const db = loadDb();
    const settings = db.payrollSettings;
    const isAdmin = req.authUser!.role === 'admin';
    const action = String(b.action || '');
    const nowIso = new Date().toISOString();

    // 1. Pegawai / Self-Service Automatic Check-In / Check-Out (GPS + Auto Date/Time)
    if (action === 'checkin' || action === 'checkout') {
      const { tanggal, waktu } = getWitaDateAndTime();
      const targetEmployeeId = req.authUser!.id;
      const lat = Number(b.latitude);
      const lng = Number(b.longitude);

      let distanceMeter: number | undefined;
      if (settings.wajibLokasiAbsensi) {
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          res.status(400).json({
            error:
              'Titik lokasi GPS tidak terdeteksi. Aktifkan izin lokasi perangkat untuk melakukan absensi.',
          });
          return;
        }
        distanceMeter = calculateDistanceMeters(
          lat,
          lng,
          settings.lokasiLat,
          settings.lokasiLng
        );
        if (distanceMeter > settings.lokasiRadiusMeter) {
          res.status(400).json({
            error: `Anda berada di luar radius lokasi absensi (${settings.lokasiNama}). Jarak Anda: ${distanceMeter} m, batas maksimal: ${settings.lokasiRadiusMeter} m.`,
          });
          return;
        }
      }

      // Validasi foto selfie wajib untuk Absen Masuk dan Absen Keluar
      const selfieCheck = validateSelfieDataUrl(b.fotoSelfie);
      if (!selfieCheck.ok) {
        res.status(400).json({ error: selfieCheck.error });
        return;
      }
      const fotoSelfie = selfieCheck.value;

      const existingIdx = db.attendance.findIndex(
        (a) => a.employeeId === targetEmployeeId && a.tanggal === tanggal
      );

      if (action === 'checkin') {
        if (existingIdx !== -1 && db.attendance[existingIdx].jamMasuk) {
          res.status(400).json({
            error: `Anda sudah melakukan absen masuk hari ini (${tanggal}) pada pukul ${db.attendance[existingIdx].jamMasuk} WITA.`,
          });
          return;
        }
        if (
          existingIdx !== -1 &&
          (db.attendance[existingIdx].status === 'izin' ||
            db.attendance[existingIdx].status === 'sakit')
        ) {
          res.status(400).json({
            error: `Hari ini Anda sudah tercatat berstatus ${db.attendance[existingIdx].status.toUpperCase()}.`,
          });
          return;
        }

        const unitHours = getWorkHoursForUnit(settings, req.authUser!.unit);
        const autoStatus: AttendanceStatus =
          waktu > unitHours.jamMasukBatas ? 'terlambat' : 'tepat_waktu';

        const payload: AttendanceRecord = {
          id:
            existingIdx !== -1
              ? db.attendance[existingIdx].id
              : `att_${crypto.randomUUID().slice(0, 8)}`,
          employeeId: targetEmployeeId,
          tanggal,
          jamMasuk: waktu,
          jamPulang: existingIdx !== -1 ? db.attendance[existingIdx].jamPulang : '',
          status: autoStatus,
          catatan: String(b.catatan || '').trim(),
          ...(Number.isFinite(lat) && Number.isFinite(lng)
            ? {
                lokasiMasukLat: lat,
                lokasiMasukLng: lng,
                jarakMasukMeter: distanceMeter,
              }
            : {}),
          ...(fotoSelfie ? { fotoMasuk: fotoSelfie } : {}),
          createdAt: existingIdx !== -1 ? db.attendance[existingIdx].createdAt : nowIso,
          updatedAt: nowIso,
        };

        if (existingIdx !== -1) db.attendance[existingIdx] = payload;
        else db.attendance.push(payload);
        saveDb(db);
        res.status(201).json({
          record: payload,
          message: `Absen masuk tercatat pada ${tanggal} pukul ${waktu} WITA (${
            autoStatus === 'tepat_waktu' ? 'Tepat Waktu' : 'Terlambat'
          } · batas ${req.authUser!.unit}: ${unitHours.jamMasukBatas} WITA).`,
        });
        return;
      }

      // action === 'checkout'
      if (existingIdx === -1 || !db.attendance[existingIdx].jamMasuk) {
        res.status(400).json({
          error: 'Anda belum melakukan absen masuk hari ini.',
        });
        return;
      }
      if (db.attendance[existingIdx].jamPulang) {
        res.status(400).json({
          error: `Anda sudah melakukan absen keluar hari ini pada pukul ${db.attendance[existingIdx].jamPulang} WITA.`,
        });
        return;
      }

      const { minTime, dayLabel } = getMinCheckOutTimeForDate(
        tanggal,
        settings,
        req.authUser!.unit
      );
      if (waktu < minTime) {
        res.status(400).json({
          error: `Belum memasuki batas jam keluar paling cepat untuk unit ${req.authUser!.unit} pada hari ${dayLabel} (minimal pukul ${minTime} WITA, saat ini pukul ${waktu} WITA).`,
        });
        return;
      }

      const updated: AttendanceRecord = {
        ...db.attendance[existingIdx],
        jamPulang: waktu,
        ...(Number.isFinite(lat) && Number.isFinite(lng)
          ? {
              lokasiPulangLat: lat,
              lokasiPulangLng: lng,
              jarakPulangMeter: distanceMeter,
            }
          : {}),
        ...(fotoSelfie ? { fotoPulang: fotoSelfie } : {}),
        updatedAt: nowIso,
      };
      db.attendance[existingIdx] = updated;
      saveDb(db);
      res.json({
        record: updated,
        message: `Absen keluar berhasil dicatat pada pukul ${waktu} WITA.`,
      });
      return;
    }

    // 2. Pengajuan Izin / Sakit oleh Pegawai
    if (action === 'izin_sakit') {
      const tanggal = String(b.tanggal || '').trim();
      const status = String(b.status || '') as AttendanceStatus;
      const catatan = String(b.catatan || '').trim();

      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
        res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
        return;
      }
      if (status !== 'izin' && status !== 'sakit') {
        res.status(400).json({ error: 'Pilih jenis pengajuan Izin atau Sakit.' });
        return;
      }
      if (!catatan) {
        res.status(400).json({ error: 'Keterangan/alasan izin atau sakit wajib diisi.' });
        return;
      }

      const targetEmployeeId = req.authUser!.id;
      const existingIdx = db.attendance.findIndex(
        (a) => a.employeeId === targetEmployeeId && a.tanggal === tanggal
      );

      const payload: AttendanceRecord = {
        id:
          existingIdx !== -1
            ? db.attendance[existingIdx].id
            : `att_${crypto.randomUUID().slice(0, 8)}`,
        employeeId: targetEmployeeId,
        tanggal,
        jamMasuk: '',
        jamPulang: '',
        status,
        catatan,
        createdAt: existingIdx !== -1 ? db.attendance[existingIdx].createdAt : nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx !== -1) db.attendance[existingIdx] = payload;
      else db.attendance.push(payload);
      saveDb(db);
      res.status(201).json({
        record: payload,
        message: `Pengajuan ${status === 'izin' ? 'Izin' : 'Sakit'} tanggal ${tanggal} berhasil disimpan.`,
      });
      return;
    }

    // 3. Admin Manual Input / Koreksi
    if (!isAdmin) {
      res.status(403).json({
        error: 'Gunakan tombol Absen Masuk/Keluar otomatis atau menu Izin/Sakit.',
      });
      return;
    }

    const targetEmployeeId = String(b.employeeId || req.authUser!.id);
    const tanggal = String(b.tanggal || '').trim();
    const status = String(b.status || 'tepat_waktu') as AttendanceStatus;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
      res.status(400).json({ error: 'Format tanggal harus YYYY-MM-DD.' });
      return;
    }
    if (!VALID_STATUS.includes(status)) {
      res.status(400).json({ error: 'Status absensi tidak valid.' });
      return;
    }

    const empExists = db.employees.some((e) => e.id === targetEmployeeId && e.aktif);
    if (!empExists) {
      res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
      return;
    }

    const existingIdx = db.attendance.findIndex(
      (a) => a.employeeId === targetEmployeeId && a.tanggal === tanggal
    );

    const payload: AttendanceRecord = {
      id: existingIdx !== -1 ? db.attendance[existingIdx].id : `att_${crypto.randomUUID().slice(0, 8)}`,
      employeeId: targetEmployeeId,
      tanggal,
      jamMasuk: String(b.jamMasuk || '').trim(),
      jamPulang: String(b.jamPulang || '').trim(),
      status,
      catatan: String(b.catatan || '').trim(),
      createdAt: existingIdx !== -1 ? db.attendance[existingIdx].createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (existingIdx !== -1) db.attendance[existingIdx] = payload;
    else db.attendance.push(payload);

    saveDb(db);
    res.status(existingIdx !== -1 ? 200 : 201).json({ record: payload });
  });

  app.put('/api/attendance/:id', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = loadDb();
    const idx = db.attendance.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data absensi tidak ditemukan.' });
      return;
    }
    const existing = db.attendance[idx];
    const b = req.body || {};
    const status = (b.status || existing.status) as AttendanceStatus;
    if (!VALID_STATUS.includes(status)) {
      res.status(400).json({ error: 'Status absensi tidak valid.' });
      return;
    }

    const updated: AttendanceRecord = {
      ...existing,
      jamMasuk: b.jamMasuk !== undefined ? String(b.jamMasuk).trim() : existing.jamMasuk,
      jamPulang: b.jamPulang !== undefined ? String(b.jamPulang).trim() : existing.jamPulang,
      status,
      catatan: b.catatan !== undefined ? String(b.catatan).trim() : existing.catatan,
      updatedAt: new Date().toISOString(),
    };

    db.attendance[idx] = updated;
    saveDb(db);
    res.json({ record: updated });
  });

  app.delete(
    '/api/attendance/:id',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const db = loadDb();
      const idx = db.attendance.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Data absensi tidak ditemukan.' });
        return;
      }
      db.attendance.splice(idx, 1);
      saveDb(db);
      res.json({ message: 'Data absensi berhasil dihapus.' });
    }
  );

  // --- PAYROLL ROUTES ---
  app.get('/api/payroll/settings', requireAuth, (_req: AuthedRequest, res: Response) => {
    const db = loadDb();
    res.json({ settings: db.payrollSettings });
  });

  app.put(
    '/api/payroll/settings',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const db = loadDb();
      const b = req.body || {};
      const lat = Number(b.lokasiLat ?? db.payrollSettings.lokasiLat);
      const lng = Number(b.lokasiLng ?? db.payrollSettings.lokasiLng);

      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        res.status(400).json({ error: 'Latitude lokasi tidak valid (-90 s.d. 90).' });
        return;
      }
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
        res.status(400).json({ error: 'Longitude lokasi tidak valid (-180 s.d. 180).' });
        return;
      }

      const namaYayasan = String(
        b.namaYayasan !== undefined ? b.namaYayasan : db.payrollSettings.namaYayasan
      )
        .trim()
        .slice(0, 160);
      const namaLembaga = String(
        b.namaLembaga !== undefined ? b.namaLembaga : db.payrollSettings.namaLembaga
      )
        .trim()
        .slice(0, 160);
      const alamatYayasan = String(
        b.alamatYayasan !== undefined ? b.alamatYayasan : db.payrollSettings.alamatYayasan
      )
        .trim()
        .slice(0, 260);
      const kotaYayasan = String(
        b.kotaYayasan !== undefined ? b.kotaYayasan : db.payrollSettings.kotaYayasan
      )
        .trim()
        .slice(0, 80);
      const teleponYayasan = String(
        b.teleponYayasan !== undefined ? b.teleponYayasan : db.payrollSettings.teleponYayasan
      )
        .trim()
        .slice(0, 40);
      const emailYayasan = String(
        b.emailYayasan !== undefined ? b.emailYayasan : db.payrollSettings.emailYayasan
      )
        .trim()
        .slice(0, 120);

      if (!namaYayasan) {
        res.status(400).json({ error: 'Nama yayasan tidak boleh kosong.' });
        return;
      }

      let logoYayasan = db.payrollSettings.logoYayasan || '';
      if (b.logoYayasan !== undefined) {
        if (b.logoYayasan === '' || b.logoYayasan === null) {
          logoYayasan = '';
        } else {
          const logoCheck = validateImageDataUrl(b.logoYayasan, {
            maxChars: 1_500_000,
            emptyError: 'Logo yayasan tidak valid.',
            label: 'logo yayasan',
          });
          if (!logoCheck.ok) {
            res.status(400).json({ error: logoCheck.error });
            return;
          }
          logoYayasan = logoCheck.value || '';
        }
      }

      const nextPerUnit: WorkHoursByUnit = normalizeWorkHoursByUnit(
        b.jamKerjaPerUnit && typeof b.jamKerjaPerUnit === 'object'
          ? b.jamKerjaPerUnit
          : db.payrollSettings.jamKerjaPerUnit,
        {
          jamMasukBatas: String(b.jamMasukBatas || db.payrollSettings.jamMasukBatas).trim(),
          jamKeluarMinSeninSabtu: String(
            b.jamKeluarMinSeninSabtu || db.payrollSettings.jamKeluarMinSeninSabtu
          ).trim(),
          jamKeluarMinJumat: String(
            b.jamKeluarMinJumat || db.payrollSettings.jamKeluarMinJumat
          ).trim(),
        }
      );

      if (b.jamKerjaPerUnit && typeof b.jamKerjaPerUnit === 'object') {
        for (const unit of UNIT_KERJA_ORDER) {
          const rawUnit = (b.jamKerjaPerUnit as Record<string, Record<string, unknown>>)[unit];
          if (rawUnit) {
            if (
              (rawUnit.jamMasukBatas !== undefined && !isValidHHmm(rawUnit.jamMasukBatas)) ||
              (rawUnit.jamKeluarMinSeninSabtu !== undefined &&
                !isValidHHmm(rawUnit.jamKeluarMinSeninSabtu)) ||
              (rawUnit.jamKeluarMinJumat !== undefined &&
                !isValidHHmm(rawUnit.jamKeluarMinJumat))
            ) {
              res.status(400).json({
                error: `Format jam masuk / jam keluar unit ${unit} harus HH:mm yang valid.`,
              });
              return;
            }
          }
        }
      }

      const fallbackUnitHours = nextPerUnit.Yayasan;
      const jamMasukBatas = isValidHHmm(b.jamMasukBatas)
        ? b.jamMasukBatas.trim()
        : fallbackUnitHours.jamMasukBatas;
      const jamKeluarMinSeninSabtu = isValidHHmm(b.jamKeluarMinSeninSabtu)
        ? b.jamKeluarMinSeninSabtu.trim()
        : fallbackUnitHours.jamKeluarMinSeninSabtu;
      const jamKeluarMinJumat = isValidHHmm(b.jamKeluarMinJumat)
        ? b.jamKeluarMinJumat.trim()
        : fallbackUnitHours.jamKeluarMinJumat;

      db.payrollSettings = {
        namaYayasan,
        namaLembaga: namaLembaga || db.payrollSettings.namaLembaga,
        alamatYayasan: alamatYayasan || db.payrollSettings.alamatYayasan,
        kotaYayasan: kotaYayasan || db.payrollSettings.kotaYayasan,
        teleponYayasan,
        emailYayasan,
        namaKetuaYayasan: String(
          b.namaKetuaYayasan !== undefined
            ? b.namaKetuaYayasan
            : db.payrollSettings.namaKetuaYayasan
        )
          .trim()
          .slice(0, 120),
        namaBendahara: String(
          b.namaBendahara !== undefined ? b.namaBendahara : db.payrollSettings.namaBendahara
        )
          .trim()
          .slice(0, 120),
        logoYayasan,
        tarifTepatWaktu: Math.max(0, Number(b.tarifTepatWaktu ?? db.payrollSettings.tarifTepatWaktu)),
        tarifTerlambat: Math.max(0, Number(b.tarifTerlambat ?? db.payrollSettings.tarifTerlambat)),
        tarifKetidakhadiran: Math.max(
          0,
          Number(b.tarifKetidakhadiran ?? db.payrollSettings.tarifKetidakhadiran)
        ),
        defaultBerasUang: Math.max(
          0,
          Number(b.defaultBerasUang ?? db.payrollSettings.defaultBerasUang)
        ),
        potongIzinSebagaiAlpa: Boolean(
          b.potongIzinSebagaiAlpa ?? db.payrollSettings.potongIzinSebagaiAlpa
        ),
        jamMasukBatas,
        jamKeluarMinSeninSabtu,
        jamKeluarMinJumat,
        jamKerjaPerUnit: nextPerUnit,
        lokasiNama: String(b.lokasiNama || db.payrollSettings.lokasiNama).trim(),
        lokasiLat: lat,
        lokasiLng: lng,
        lokasiRadiusMeter: Math.max(
          20,
          Math.min(5000, Number(b.lokasiRadiusMeter ?? db.payrollSettings.lokasiRadiusMeter) || 150)
        ),
        wajibLokasiAbsensi: Boolean(
          b.wajibLokasiAbsensi ?? db.payrollSettings.wajibLokasiAbsensi
        ),
        wajibFotoSelfie: true,
      };
      saveDb(db);
      res.json({ settings: db.payrollSettings });
    }
  );

  app.get('/api/payroll/slips', requireAuth, (req: AuthedRequest, res: Response) => {
    const now = new Date();
    const bulan = Math.min(12, Math.max(1, Number(req.query.bulan) || now.getMonth() + 1));
    const tahun = Math.min(2100, Math.max(2020, Number(req.query.tahun) || now.getFullYear()));
    const unit = String(req.query.unit || 'Semua');

    if (req.authUser!.role !== 'admin') {
      const slips = buildSlipsForPeriod(bulan, tahun, undefined, req.authUser!.id);
      res.json({ slips, bulan, tahun });
      return;
    }

    const slips = buildSlipsForPeriod(bulan, tahun, unit);
    res.json({ slips, bulan, tahun });
  });

  app.put(
    '/api/payroll/override',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const b = req.body || {};
      const employeeId = String(b.employeeId || '');
      const bulan = Number(b.bulan);
      const tahun = Number(b.tahun);
      if (!employeeId || !bulan || !tahun) {
        res.status(400).json({ error: 'employeeId, bulan, dan tahun wajib diisi.' });
        return;
      }

      const db = loadDb();
      const idx = db.payrollOverrides.findIndex(
        (o) => o.employeeId === employeeId && o.bulan === bulan && o.tahun === tahun
      );
      const entry = {
        employeeId,
        bulan,
        tahun,
        catatanBendahara: String(b.catatanBendahara || '').trim(),
      };

      if (idx !== -1) db.payrollOverrides[idx] = entry;
      else db.payrollOverrides.push(entry);

      saveDb(db);
      const [slip] = buildSlipsForPeriod(bulan, tahun, undefined, employeeId);
      res.json({ slip });
    }
  );

  app.post(
    '/api/payroll/generate',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const now = new Date();
      const bulan = Math.min(12, Math.max(1, Number(req.body?.bulan) || now.getMonth() + 1));
      const tahun = Math.min(2100, Math.max(2020, Number(req.body?.tahun) || now.getFullYear()));
      const finalize = req.body?.finalize !== false;

      const db = loadDb();
      const computed = buildSlipsForPeriod(bulan, tahun, 'Semua');
      const nowIso = new Date().toISOString();

      computed.forEach((slip) => {
        const finalizedSlip: PayrollSlip = {
          ...slip,
          statusFinal: finalize ? 'final' : slip.statusFinal,
          generatedAt: nowIso,
        };
        const existingIdx = db.payrollSlips.findIndex(
          (s) =>
            s.employee.id === slip.employee.id &&
            s.bulan === bulan &&
            s.tahun === tahun
        );
        if (existingIdx !== -1) {
          db.payrollSlips[existingIdx] = {
            ...finalizedSlip,
            whatsappStatus: db.payrollSlips[existingIdx].whatsappStatus,
            whatsappSentAt: db.payrollSlips[existingIdx].whatsappSentAt,
            whatsappError: db.payrollSlips[existingIdx].whatsappError,
          };
        } else {
          db.payrollSlips.push(finalizedSlip);
        }
      });

      saveDb(db);
      const updatedSlips = buildSlipsForPeriod(bulan, tahun, 'Semua');
      res.json({
        message: `Penggajian periode ${bulan}/${tahun} berhasil diproses untuk ${updatedSlips.length} pegawai.`,
        slips: updatedSlips,
      });
    }
  );

  // --- WHATSAPP GATEWAY ROUTES ---
  app.get(
    '/api/whatsapp/settings',
    requireAuth,
    requireAdmin,
    (_req: AuthedRequest, res: Response) => {
      const db = loadDb();
      res.json({ settings: maskWhatsAppSettings(db.whatsappSettings) });
    }
  );

  app.put(
    '/api/whatsapp/settings',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const b = req.body || {};
      const db = loadDb();
      const endpointUrl = String(b.endpointUrl ?? db.whatsappSettings.endpointUrl).trim();
      const active = Boolean(b.active);
      const simulationMode = Boolean(b.simulationMode);

      if (active && !simulationMode && endpointUrl) {
        const check = validateSafeExternalUrl(endpointUrl);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
      }

      const incomingToken = typeof b.apiToken === 'string' ? b.apiToken.trim() : '';
      db.whatsappSettings = {
        provider: b.provider || db.whatsappSettings.provider,
        endpointUrl,
        apiToken: incomingToken ? incomingToken : db.whatsappSettings.apiToken,
        senderNumber: normalizePhone(
          String(b.senderNumber ?? db.whatsappSettings.senderNumber)
        ),
        active,
        simulationMode,
        messageTemplate:
          String(b.messageTemplate || '').trim() || db.whatsappSettings.messageTemplate,
      };
      saveDb(db);
      res.json({ settings: maskWhatsAppSettings(db.whatsappSettings) });
    }
  );

  app.get(
    '/api/whatsapp/logs',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const db = loadDb();
      const bulan = Number(req.query.bulan) || 0;
      const tahun = Number(req.query.tahun) || 0;
      let logs = db.whatsappLogs;
      if (bulan >= 1 && bulan <= 12 && tahun >= 2000) {
        logs = logs.filter((l) => l.bulan === bulan && l.tahun === tahun);
      }
      res.json({ logs: [...logs].sort((a, b) => b.sentAt.localeCompare(a.sentAt)) });
    }
  );

  app.post(
    '/api/whatsapp/send',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const bulan = Number(req.body?.bulan);
      const tahun = Number(req.body?.tahun);
      const employeeIds: string[] = Array.isArray(req.body?.employeeIds)
        ? req.body.employeeIds.map(String)
        : [];

      if (!bulan || !tahun) {
        res.status(400).json({ error: 'Periode bulan dan tahun wajib dipilih.' });
        return;
      }

      const db = loadDb();
      const allSlips = buildSlipsForPeriod(bulan, tahun, 'Semua');
      const targetSlips =
        employeeIds.length > 0
          ? allSlips.filter((s) => employeeIds.includes(s.employee.id))
          : allSlips;

      if (targetSlips.length === 0) {
        res.status(404).json({ error: 'Tidak ada data slip gaji yang dipilih untuk dikirim.' });
        return;
      }

      const waCfg = db.whatsappSettings;
      const results: WhatsAppLog[] = [];

      for (const slip of targetSlips) {
        const message = buildWhatsAppSlipMessage(
          slip,
          db.payrollSettings,
          waCfg.messageTemplate
        );
        const waNumber = toWhatsAppNumber(slip.employee.noHp);
        let status: WhatsAppDeliveryStatus = 'menunggu';
        let responseDetail = '';
        const sentAt = new Date().toISOString();

        if (!waNumber) {
          status = 'gagal';
          responseDetail = 'Nomor WhatsApp pegawai belum terdaftar.';
        } else if (waCfg.simulationMode || !waCfg.active) {
          if (waCfg.simulationMode) {
            status = 'terkirim';
            responseDetail = `Simulasi Gateway (${waCfg.provider}) berhasil dikirim ke ${waNumber}.`;
          } else {
            status = 'menunggu';
            responseDetail =
              'Gateway API belum diaktifkan. Gunakan tombol "Buka di WhatsApp" atau aktifkan Gateway API.';
          }
        } else {
          const urlCheck = validateSafeExternalUrl(waCfg.endpointUrl);
          if (!urlCheck.ok) {
            status = 'gagal';
            responseDetail = urlCheck.error || 'URL gateway tidak valid.';
          } else if (!waCfg.apiToken) {
            status = 'gagal';
            responseDetail = 'API Token gateway WhatsApp belum diisi.';
          } else {
            try {
              let headers: Record<string, string> = {
                'Content-Type': 'application/json',
              };
              let bodyPayload: Record<string, unknown> = {};

              if (waCfg.provider === 'fonnte') {
                headers = {
                  Authorization: waCfg.apiToken,
                  'Content-Type': 'application/json',
                };
                bodyPayload = { target: waNumber, message };
              } else if (waCfg.provider === 'wablas') {
                headers = {
                  Authorization: waCfg.apiToken,
                  'Content-Type': 'application/json',
                };
                bodyPayload = { phone: waNumber, message };
              } else if (waCfg.provider === 'cloud_api') {
                headers = {
                  Authorization: `Bearer ${waCfg.apiToken}`,
                  'Content-Type': 'application/json',
                };
                bodyPayload = {
                  messaging_product: 'whatsapp',
                  to: waNumber,
                  type: 'text',
                  text: { body: message },
                };
              } else {
                headers = {
                  Authorization: `Bearer ${waCfg.apiToken}`,
                  'Content-Type': 'application/json',
                };
                bodyPayload = {
                  to: waNumber,
                  employeeName: slip.employee.namaLengkap,
                  period: `${bulan}/${tahun}`,
                  message,
                };
              }

              const resp = await fetch(urlCheck.url!.toString(), {
                method: 'POST',
                headers,
                body: JSON.stringify(bodyPayload),
                signal: AbortSignal.timeout(10000),
              });
              const textResp = await resp.text();
              if (resp.ok) {
                status = 'terkirim';
                responseDetail = `HTTP ${resp.status}: ${textResp.slice(0, 140)}`;
              } else {
                status = 'gagal';
                responseDetail = `HTTP ${resp.status}: ${textResp.slice(0, 140)}`;
              }
            } catch (err) {
              status = 'gagal';
              responseDetail =
                err instanceof Error
                  ? `Gagal koneksi gateway: ${err.message}`
                  : 'Gagal terhubung ke gateway WhatsApp.';
            }
          }
        }

        const logEntry: WhatsAppLog = {
          id: `wa_${crypto.randomUUID().slice(0, 8)}`,
          bulan,
          tahun,
          employeeId: slip.employee.id,
          namaLengkap: slip.employee.namaLengkap,
          noHp: slip.employee.noHp,
          status,
          pesanRingkas: `Slip Gaji ${bulan}/${tahun} — Diuangkan: Rp ${slip.gajiDiterimaUangTunai.toLocaleString('id-ID')}`,
          responseDetail,
          sentAt,
        };
        db.whatsappLogs.push(logEntry);
        results.push(logEntry);

        const slipIdx = db.payrollSlips.findIndex(
          (s) =>
            s.employee.id === slip.employee.id &&
            s.bulan === bulan &&
            s.tahun === tahun
        );
        const updatedSlip: PayrollSlip = {
          ...slip,
          whatsappStatus: status,
          whatsappSentAt: status === 'terkirim' ? sentAt : slip.whatsappSentAt,
          whatsappError: status === 'gagal' ? responseDetail : null,
        };
        if (slipIdx !== -1) db.payrollSlips[slipIdx] = updatedSlip;
        else db.payrollSlips.push(updatedSlip);
      }

      saveDb(db);
      res.json({
        summary: {
          terkirim: results.filter((r) => r.status === 'terkirim').length,
          menunggu: results.filter((r) => r.status === 'menunggu').length,
          gagal: results.filter((r) => r.status === 'gagal').length,
        },
        logs: results,
      });
    }
  );

  // --- VITE / STATIC FRONTEND ---
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const cwdDistDir = path.resolve(process.cwd(), 'dist');
  const relDistDir = path.resolve(moduleDir, 'dist');
  const distDir = fs.existsSync(path.join(cwdDistDir, 'index.html'))
    ? cwdDistDir
    : relDistDir;
  const distIndex = path.join(distDir, 'index.html');

  const isProductionMode =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    (Boolean(process.env.K_SERVICE) && fs.existsSync(distIndex));

  const mountStaticFrontend = () => {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(distIndex)) {
        res.status(503).send('Build output not found.');
        return;
      }
      res.sendFile(distIndex);
    });
  };

  if (!isProductionMode) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (viteErr) {
      if (fs.existsSync(distIndex)) {
        console.warn('Vite dev server unavailable, falling back to static dist:', viteErr);
        mountStaticFrontend();
      } else {
        throw viteErr;
      }
    }
  } else {
    mountStaticFrontend();
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled express error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Terjadi kesalahan internal server.' });
  });

  const PORT = Number(process.env.PORT) || 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIPG Al-Wahdah server running on http://0.0.0.0:${PORT}`);
    setImmediate(() => {
      try {
        loadDb();
      } catch (dbErr) {
        console.error('Failed to warm database:', dbErr);
      }
    });
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
