import React, { useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, Save, Send } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  buildWhatsAppSlipMessage,
  DEFAULT_WHATSAPP_TEMPLATE,
  formatPeriode,
  NAMA_BULAN_ID,
  toWhatsAppNumber,
} from '../shared/payroll.ts';
import type {
  PayrollSettings,
  PayrollSlip,
  WhatsAppLog,
  WhatsAppProvider,
  WhatsAppSettingsPublic,
} from '../shared/types.ts';

interface WhatsAppSettingsPageProps {
  settings: PayrollSettings;
  bulan: number;
  tahun: number;
  onChangePeriode: (bulan: number, tahun: number) => void;
}

const PROVIDER_DEFAULTS: Record<WhatsAppProvider, string> = {
  fonnte: 'https://api.fonnte.com/send',
  wablas: 'https://solo.wablas.com/api/send-message',
  cloud_api: 'https://graph.facebook.com/v20.0/YOUR_PHONE_NUMBER_ID/messages',
  custom_webhook: 'https://gateway.sekolahanda.id/api/whatsapp/send',
};

export default function WhatsAppSettingsPage({
  settings,
  bulan,
  tahun,
  onChangePeriode,
}: WhatsAppSettingsPageProps) {
  const [waCfg, setWaCfg] = useState<WhatsAppSettingsPublic | null>(null);
  const [provider, setProvider] = useState<WhatsAppProvider>('fonnte');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [active, setActive] = useState(false);
  const [simulationMode, setSimulationMode] = useState(true);
  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_WHATSAPP_TEMPLATE);

  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [sampleSlip, setSampleSlip] = useState<PayrollSlip | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function loadAll() {
    try {
      const [cfgRes, logsRes, slipsRes] = await Promise.all([
        api.getWhatsAppSettings(),
        api.getWhatsAppLogs(bulan, tahun),
        api.getPayrollSlips({ bulan, tahun }),
      ]);
      const c = cfgRes.settings;
      setWaCfg(c);
      setProvider(c.provider);
      setEndpointUrl(c.endpointUrl);
      setSenderNumber(c.senderNumber);
      setActive(c.active);
      setSimulationMode(c.simulationMode);
      setMessageTemplate(c.messageTemplate || DEFAULT_WHATSAPP_TEMPLATE);
      setLogs(logsRes.logs);
      setSampleSlip(slipsRes.slips[0] || null);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat pengaturan WhatsApp.',
      });
    }
  }

  useEffect(() => {
    void loadAll();
  }, [bulan, tahun]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setToast(null);
    try {
      const res = await api.updateWhatsAppSettings({
        provider,
        endpointUrl,
        apiToken: apiToken.trim() || undefined,
        senderNumber,
        active,
        simulationMode,
        messageTemplate,
      });
      setWaCfg(res.settings);
      setApiToken('');
      setToast({
        type: 'ok',
        text: 'Konfigurasi WhatsApp Gateway berhasil disimpan dengan aman di server.',
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendBulk() {
    setSendingBulk(true);
    setToast(null);
    try {
      const res = await api.sendWhatsAppSlips(bulan, tahun);
      setToast({
        type: 'ok',
        text: `Pengiriman massal ${formatPeriode(bulan, tahun)}: ${res.summary.terkirim} terkirim, ${res.summary.menunggu} menunggu, ${res.summary.gagal} gagal.`,
      });
      await loadAll();
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim slip massal.',
      });
    } finally {
      setSendingBulk(false);
    }
  }

  const previewText = sampleSlip
    ? buildWhatsAppSlipMessage(sampleSlip, settings, messageTemplate)
    : 'Memuat pratinjau pesan...';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Pengiriman Slip Gaji & WhatsApp Gateway
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Konfigurasi API Gateway (Fonnte, Wablas, Cloud API, atau Webhook) dan riwayat kirim periode {formatPeriode(bulan, tahun)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <button
            type="button"
            disabled={sendingBulk}
            onClick={handleSendBulk}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {sendingBulk ? 'Mengirim Massal...' : 'Kirim Slip ke Semua Pegawai'}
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
            className="text-xs underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Gateway Configuration Form */}
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <MessageCircle className="w-5 h-5 text-emerald-800" />
            <h2 className="text-sm font-bold text-slate-900">
              Konfigurasi Gateway API WhatsApp
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Provider Gateway
              </label>
              <select
                value={provider}
                onChange={(e) => {
                  const p = e.target.value as WhatsAppProvider;
                  setProvider(p);
                  setEndpointUrl(PROVIDER_DEFAULTS[p]);
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="fonnte">Fonnte API</option>
                <option value="wablas">Wablas API</option>
                <option value="cloud_api">WhatsApp Cloud API (Meta)</option>
                <option value="custom_webhook">Custom Webhook HTTP POST</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nomor Pengirim (Opsional)
              </label>
              <input
                type="text"
                value={senderNumber}
                onChange={(e) => setSenderNumber(e.target.value)}
                placeholder="081144556677"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Endpoint URL Gateway
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://api.fonnte.com/send"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                API Token / Bearer Secret{' '}
                {waCfg?.hasApiToken && (
                  <span className="font-normal text-emerald-700">
                    (Tersimpan: {waCfg.maskedApiToken} — kosongkan jika tidak diubah)
                  </span>
                )}
              </label>
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                placeholder={
                  waCfg?.hasApiToken
                    ? 'Biarkan kosong untuk mempertahankan token tersimpan'
                    : 'Masukkan API Token gateway WhatsApp'
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={simulationMode}
                onChange={(e) => setSimulationMode(e.target.checked)}
                className="mt-0.5 accent-emerald-800"
              />
              <span>
                <strong className="block text-slate-900">Mode Simulasi Uji Coba</strong>
                <span className="text-slate-500">
                  Mencatat pengiriman berhasil tanpa memanggil API eksternal (cocok untuk uji coba sebelum token diisi).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="mt-0.5 accent-emerald-800"
              />
              <span>
                <strong className="block text-slate-900">Aktifkan Pengiriman Live API</strong>
                <span className="text-slate-500">
                  Kirim langsung ke server WhatsApp gateway saat Mode Simulasi dimatikan.
                </span>
              </span>
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">
                Template Pesan Slip Gaji WhatsApp
              </label>
              <button
                type="button"
                onClick={() => setMessageTemplate(DEFAULT_WHATSAPP_TEMPLATE)}
                className="text-xs text-emerald-800 hover:underline cursor-pointer"
              >
                Kembalikan Template Default
              </button>
            </div>
            <textarea
              rows={8}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg leading-relaxed"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Placeholder: {'{{nama_pegawai}}'}, {'{{periode}}'}, {'{{unit}}'},{' '}
              {'{{gaji_pokok}}'}, {'{{tunjangan_kinerja}}'}, {'{{harga_beras}}'},{' '}
              {'{{total_potongan}}'}, {'{{gaji_diterima}}'}, {'{{potongan_konversi_beras}}'},{' '}
              {'{{uang_tunai}}'}, {'{{keterangan_beras}}'}
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Gateway'}
            </button>
          </div>
        </form>

        {/* Live WhatsApp Message Preview */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col">
          <h2 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100">
            Pratinjau Pesan WhatsApp
          </h2>
          <p className="text-xs text-slate-500 mt-2 mb-3">
            Contoh isi pesan untuk{' '}
            <strong className="text-slate-800">
              {sampleSlip?.employee.namaLengkap || 'Pegawai'}
            </strong>
            :
          </p>
          <div className="flex-1 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed font-sans max-h-[460px] overflow-y-auto">
            {previewText}
          </div>
        </div>
      </div>

      {/* Delivery Log Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Riwayat Pengiriman WhatsApp — {formatPeriode(bulan, tahun)}
            </h3>
            <p className="text-xs text-slate-500">
              {logs.length} log pengiriman tercatat
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Waktu Kirim</th>
                <th className="py-2.5 px-4">Nama Pegawai</th>
                <th className="py-2.5 px-3">No. WA</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4">Ringkasan & Respons Gateway</th>
                <th className="py-2.5 px-4 text-right">Fallback Manual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Belum ada log pengiriman WhatsApp pada periode {formatPeriode(bulan, tahun)}.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                      {new Date(log.sentAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">
                      {log.namaLengkap}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-slate-700">
                      {log.noHp}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {log.status === 'terkirim' ? (
                        <span className="text-emerald-700 font-semibold">Terkirim</span>
                      ) : log.status === 'gagal' ? (
                        <span className="text-red-700 font-semibold">Gagal</span>
                      ) : (
                        <span className="text-amber-700 font-semibold">Menunggu</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      <p className="font-medium text-slate-800">{log.pesanRingkas}</p>
                      <p className="text-[11px] text-slate-500">{log.responseDetail}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <a
                        href={`https://wa.me/${toWhatsAppNumber(log.noHp)}?text=${encodeURIComponent(
                          log.pesanRingkas
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-800 hover:underline font-semibold"
                      >
                        Buka WA <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
