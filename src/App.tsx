import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck2,
  Database,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import AccountResetPage from './components/AccountResetPage.tsx';
import AttendancePage from './components/AttendancePage.tsx';
import DashboardHome from './components/DashboardHome.tsx';
import type { NavTab } from './components/DashboardHome.tsx';
import EmployeesPage from './components/EmployeesPage.tsx';
import FirebaseSyncPage from './components/FirebaseSyncPage.tsx';
import GoogleSheetsPage from './components/GoogleSheetsPage.tsx';
import LoginView from './components/LoginView.tsx';
import PayrollPage from './components/PayrollPage.tsx';
import SettingsAndAccountPage from './components/SettingsAndAccountPage.tsx';
import WhatsAppSettingsPage from './components/WhatsAppSettingsPage.tsx';
import { api, setAuthToken } from './lib/api.ts';
import { clearGoogleAccessToken } from './lib/googleWorkspaceAuth.ts';
import {
  DEFAULT_WORK_HOURS_BY_UNIT,
  formatPeriode,
  getSafeLogoSrc,
} from './shared/payroll.ts';
import type { Employee, PayrollSettings } from './shared/types.ts';

const FALLBACK_SETTINGS: PayrollSettings = {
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

export default function App() {
  const now = new Date();
  const [currentUser, setCurrentUser] = useState<Employee | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [settings, setSettings] = useState<PayrollSettings>(FALLBACK_SETTINGS);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [bulan, setBulan] = useState<number>(now.getMonth() + 1);
  const [tahun, setTahun] = useState<number>(now.getFullYear());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [emblemErr, setEmblemErr] = useState(false);
  const logoSrc = getSafeLogoSrc(settings.logoYayasan);

  useEffect(() => {
    setEmblemErr(false);
  }, [logoSrc]);

  const loadWorkspaceData = useCallback(async () => {
    const [empRes, setRes] = await Promise.all([
      api.getEmployees(),
      api.getPayrollSettings(),
    ]);
    setEmployees(empRes.employees);
    setSettings(setRes.settings);
  }, []);

  useEffect(() => {
    if (currentUser) {
      void loadWorkspaceData();
    }
  }, [currentUser, loadWorkspaceData]);

  function handleLogout() {
    setAuthToken(null);
    clearGoogleAccessToken();
    setCurrentUser(null);
    setEmployees([]);
    setActiveTab('dashboard');
    setMobileMenuOpen(false);
  }

  if (!currentUser) {
    return (
      <LoginView
        onSuccess={(user) => {
          setCurrentUser(user);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const isAdmin = currentUser.role === 'admin';

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = isAdmin
    ? [
        { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
        { id: 'employees', label: 'Data Pegawai', icon: Users },
        { id: 'accounts', label: 'Reset Akun & Password', icon: KeyRound },
        { id: 'attendance', label: 'Absensi', icon: CalendarCheck2 },
        { id: 'payroll', label: 'Penggajian & Laporan', icon: Wallet },
        { id: 'sheets', label: 'Google Sheets', icon: FileSpreadsheet },
        { id: 'firebase', label: 'Cloud Firestore', icon: Database },
        { id: 'whatsapp', label: 'WhatsApp Gateway', icon: MessageCircle },
        { id: 'settings', label: 'Yayasan, Tarif & Akun', icon: Settings },
      ]
    : [
        { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard },
        { id: 'attendance', label: 'Absensi Saya', icon: CalendarCheck2 },
        { id: 'payroll', label: 'Slip Gaji Saya', icon: Wallet },
        { id: 'settings', label: 'Akun & Password', icon: Settings },
      ];

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label || 'Beranda';

  function selectTab(tab: NavTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Brand */}
      <div className="p-5 border-b border-slate-200 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg border border-slate-200 p-1 bg-white shrink-0 flex items-center justify-center overflow-hidden">
          {!emblemErr ? (
            <img
              src={logoSrc}
              alt={`Logo ${settings.namaYayasan}`}
              referrerPolicy="no-referrer"
              onError={() => setEmblemErr(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <ShieldCheck className="w-5 h-5 text-emerald-800" />
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900 truncate">
            {settings.namaLembaga || 'SIT Al-Wahdah'}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {settings.namaYayasan}
          </p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-emerald-800 text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Current User Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="text-xs">
          <p className="font-semibold text-slate-900 truncate">
            {currentUser.namaLengkap}
          </p>
          <p className="text-slate-500 truncate">
            {currentUser.unit} · {isAdmin ? 'Admin / Bendahara' : 'Pegawai'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Keluar
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Tutup menu"
              className="absolute top-4 right-4 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap truncate max-w-xs">
                {settings.namaLembaga || 'SIT Al-Wahdah'}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 hidden sm:inline whitespace-nowrap">
              Periode: <strong className="text-slate-800">{formatPeriode(bulan, tahun)}</strong>
            </span>
          </div>
        </header>

        {/* Workspace Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardHome
              currentUser={currentUser}
              employees={employees}
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onNavigate={selectTab}
            />
          )}

          {activeTab === 'employees' && isAdmin && (
            <EmployeesPage
              employees={employees}
              currentUser={currentUser}
              settings={settings}
              onRefresh={loadWorkspaceData}
            />
          )}

          {activeTab === 'accounts' && isAdmin && (
            <AccountResetPage
              employees={employees}
              currentUser={currentUser}
              onRefresh={loadWorkspaceData}
            />
          )}

          {activeTab === 'attendance' && (
            <AttendancePage
              currentUser={currentUser}
              employees={employees}
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onChangePeriode={(b, t) => {
                setBulan(b);
                setTahun(t);
              }}
            />
          )}

          {activeTab === 'payroll' && (
            <PayrollPage
              currentUser={currentUser}
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onChangePeriode={(b, t) => {
                setBulan(b);
                setTahun(t);
              }}
            />
          )}

          {activeTab === 'sheets' && isAdmin && (
            <GoogleSheetsPage
              employees={employees}
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onChangePeriode={(b, t) => {
                setBulan(b);
                setTahun(t);
              }}
              onEmployeesImported={loadWorkspaceData}
            />
          )}

          {activeTab === 'firebase' && isAdmin && (
            <FirebaseSyncPage
              employees={employees}
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onChangePeriode={(b, t) => {
                setBulan(b);
                setTahun(t);
              }}
            />
          )}

          {activeTab === 'whatsapp' && isAdmin && (
            <WhatsAppSettingsPage
              settings={settings}
              bulan={bulan}
              tahun={tahun}
              onChangePeriode={(b, t) => {
                setBulan(b);
                setTahun(t);
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsAndAccountPage
              currentUser={currentUser}
              settings={settings}
              onSettingsUpdated={(next) => setSettings(next)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
