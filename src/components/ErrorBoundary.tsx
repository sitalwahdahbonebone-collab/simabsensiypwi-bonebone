import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { FirestoreErrorInfo } from '../firebase.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  firestoreInfo: FirestoreErrorInfo | null;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      firestoreInfo: null,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMessage =
      error instanceof Error ? error.message : 'Terjadi kesalahan sistem yang tidak terduga.';
    let firestoreInfo: FirestoreErrorInfo | null = null;
    try {
      const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string' && parsed.operationType) {
        firestoreInfo = parsed as FirestoreErrorInfo;
      }
    } catch {
      // Not a JSON-formatted Firestore error
    }

    return {
      hasError: true,
      message: firestoreInfo ? firestoreInfo.error : rawMessage,
      firestoreInfo,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { message, firestoreInfo } = this.state;
    const isQuotaError =
      message.includes('Quota exceeded') || message.includes('Free daily');
    const isPermissionError =
      message.includes('Missing or insufficient permissions') ||
      message.includes('PERMISSION_DENIED');

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Gangguan Operasi Aplikasi
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {isQuotaError
                  ? 'Batas kuota harian Cloud Firestore tercapai.'
                  : isPermissionError
                  ? 'Akses Cloud Firestore ditolak oleh aturan keamanan.'
                  : 'Terjadi kendala saat memproses permintaan.'}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1.5">
            <p className="font-medium text-slate-900 break-words">{message}</p>
            {firestoreInfo && (
              <p className="text-[11px] text-slate-500">
                Operasi: <span className="font-semibold">{firestoreInfo.operationType}</span>{' '}
                · Jalur: <span className="font-mono">{firestoreInfo.path || '-'}</span>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={this.handleReload}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Muat Ulang Aplikasi
          </button>
        </div>
      </div>
    );
  }
}
