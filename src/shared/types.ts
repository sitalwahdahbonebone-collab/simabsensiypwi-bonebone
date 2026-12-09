export type UnitKerja = 'SMPIT' | 'SDIT' | 'TKIT' | 'Yayasan';
export type UserRole = 'admin' | 'pegawai';
export type AttendanceStatus = 'tepat_waktu' | 'terlambat' | 'sakit' | 'izin' | 'alpa';
export type WhatsAppProvider = 'fonnte' | 'wablas' | 'cloud_api' | 'custom_webhook';
export type WhatsAppDeliveryStatus = 'belum_dikirim' | 'terkirim' | 'menunggu' | 'gagal';

export interface Employee {
  id: string;
  noUrut: number;
  namaLengkap: string;
  niy: string;
  noHp: string;
  role: UserRole;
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
  jumlahJamPengganti: number;
  tarifJamPengganti: number;
  jumlahJamMeninggalkan: number;
  tarifJamMeninggalkan: number;
  aktif: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  tanggal: string; // YYYY-MM-DD
  jamMasuk: string; // HH:mm
  jamPulang: string; // HH:mm
  status: AttendanceStatus;
  catatan: string;
  lokasiMasukLat?: number;
  lokasiMasukLng?: number;
  jarakMasukMeter?: number;
  fotoMasuk?: string;
  lokasiPulangLat?: number;
  lokasiPulangLng?: number;
  jarakPulangMeter?: number;
  fotoPulang?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UnitWorkHours {
  jamMasukBatas: string; // HH:mm
  jamKeluarMinSeninSabtu: string; // HH:mm
  jamKeluarMinJumat: string; // HH:mm
}

export type WorkHoursByUnit = Record<UnitKerja, UnitWorkHours>;

export interface PayrollSettings {
  namaYayasan: string;
  namaLembaga: string;
  alamatYayasan: string;
  kotaYayasan: string;
  teleponYayasan: string;
  emailYayasan: string;
  namaKetuaYayasan: string;
  namaBendahara: string;
  logoYayasan: string; // Base64 image data URL or empty string for default emblem
  tarifTepatWaktu: number;
  tarifTerlambat: number;
  tarifKetidakhadiran: number;
  defaultBerasUang: number;
  potongIzinSebagaiAlpa: boolean;
  jamMasukBatas: string; // HH:mm (default / fallback)
  jamKeluarMinSeninSabtu: string; // HH:mm (default / fallback)
  jamKeluarMinJumat: string; // HH:mm (default / fallback)
  jamKerjaPerUnit: WorkHoursByUnit;
  lokasiNama: string;
  lokasiLat: number;
  lokasiLng: number;
  lokasiRadiusMeter: number;
  wajibLokasiAbsensi: boolean;
  wajibFotoSelfie: boolean;
}

export interface PublicBranding {
  namaYayasan: string;
  namaLembaga: string;
  alamatYayasan: string;
  logoYayasan: string;
}

export interface PayrollOverride {
  employeeId: string;
  bulan: number;
  tahun: number;
  catatanBendahara?: string;
}

export interface AttendanceMonthlySummary {
  jumlahAbsenTepatWaktu: number;
  jumlahTerlambat: number;
  jumlahSakit: number;
  jumlahIzin: number;
  jumlahAlpa: number;
  jumlahKetidakhadiran: number;
  totalHariTercatat: number;
}

export interface PayrollSlip {
  id: string;
  bulan: number;
  tahun: number;
  employee: Employee;
  attendance: AttendanceMonthlySummary;
  // Penghasilan
  gajiPokok: number;
  tunjanganJabatan: number;
  uraianTunjanganJabatan: string;
  tunjanganBthq: number;
  honorTepatWaktuBruto: number;
  penyesuaianKinerja: number;
  tunjanganKinerja: number;
  rincianTunjanganKinerja: string;
  jumlahJamPengganti: number;
  tarifJamPengganti: number;
  tunjanganJamPengganti: number;
  totalGajiKotor: number;
  hargaBeras: number; // Tetap dicantumkan pada slip gaji
  statusBeras10Kg: boolean;
  keteranganBeras: string;
  gajiKotorPlusBeras: number; // (A) = totalGajiKotor + hargaBeras
  // Potongan
  potonganKetidakhadiran: number;
  potonganKeterlambatan: number;
  potonganSertifikasi: number;
  jumlahJamMeninggalkan: number;
  tarifJamMeninggalkan: number;
  potonganJamMeninggalkan: number;
  totalPotongan: number; // (B)
  // Penerimaan Akhir
  gajiDiterima: number; // Total Gaji (A - B)
  potonganKonversiBeras: number; // hargaBeras jika statusBeras10Kg === true, else 0
  gajiDiterimaUangTunai: number; // Total gaji yang diuangkan = gajiDiterima - potonganKonversiBeras
  catatanBendahara: string;
  // Status & Pengiriman
  statusFinal: 'draft' | 'final';
  whatsappStatus: WhatsAppDeliveryStatus;
  whatsappSentAt: string | null;
  whatsappError: string | null;
  generatedAt: string;
}

export interface WhatsAppSettingsPublic {
  provider: WhatsAppProvider;
  endpointUrl: string;
  hasApiToken: boolean;
  maskedApiToken: string;
  senderNumber: string;
  active: boolean;
  simulationMode: boolean;
  messageTemplate: string;
}

export interface WhatsAppLog {
  id: string;
  bulan: number;
  tahun: number;
  employeeId: string;
  namaLengkap: string;
  noHp: string;
  status: WhatsAppDeliveryStatus;
  pesanRingkas: string;
  responseDetail: string;
  sentAt: string;
}

export interface AuthSession {
  token: string;
  user: Employee;
}
