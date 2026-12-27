import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2, Lock, Phone, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import appLogo from '../assets/logo.png';

export type LicenseGateMode = 'CHECKING' | 'ENTER_CODE' | 'LOCKED' | 'DEVICE_FULL';

interface LicenseGateProps {
  mode: LicenseGateMode;
  currentCode: string;
  onSubmitCode: (code: string) => void;
  onRetry: () => void;
  onRequestChangeCode: () => void;
}

export const LicenseGate: React.FC<LicenseGateProps> = ({
  mode,
  currentCode,
  onSubmitCode,
  onRetry,
  onRequestChangeCode,
}) => {
  const [inputValue, setInputValue] = useState<string>(currentCode);
  const [emptyError, setEmptyError] = useState<boolean>(false);

  useEffect(() => {
    if (mode === 'ENTER_CODE') {
      setInputValue(currentCode);
      setEmptyError(false);
    }
  }, [mode, currentCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setEmptyError(true);
      return;
    }
    setEmptyError(false);
    onSubmitCode(trimmed);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-4 py-10 text-slate-900">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-indigo-200/40 overflow-hidden">
        {/* Top Brand Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-6 py-6 text-center border-b border-indigo-800/60">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-slate-950/80 p-1.5 flex items-center justify-center shadow-lg border border-indigo-400/30 mb-3">
            <img
              src={appLogo}
              alt="112 Nöbet Resmi Logosu"
              className="w-full h-full object-contain select-none"
              draggable={false}
            />
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-white">
            Ulus Nöbet Listesi
          </h1>
          <p className="text-xs font-semibold text-indigo-200 mt-1">
            Merkez 42 Nolu ASHİ · Lisans Doğrulama
          </p>
        </div>

        {/* Body */}
        <div className="px-6 py-7">
          {mode === 'CHECKING' && (
            <div className="flex flex-col items-center text-center py-6">
              <div className="w-12 h-12 rounded-full bg-indigo-50 border border-indigo-200 flex items-center justify-center mb-4">
                <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Lisans kodu doğrulanıyor...
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Lütfen bekleyin, bağlantınız kontrol ediliyor.
              </p>
            </div>
          )}

          {mode === 'ENTER_CODE' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-indigo-50 border border-indigo-100">
                <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                <p className="text-xs text-indigo-950 leading-relaxed font-medium">
                  Uygulamaya erişmek için size verilen <strong>Lisans Kodu</strong> bilgisini girin.
                </p>
              </div>

              <div>
                <label
                  htmlFor="license-code-input"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Lisans Kodu
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="license-code-input"
                    type="text"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={inputValue}
                    onChange={(e) => {
                      setInputValue(e.target.value);
                      if (emptyError && e.target.value.trim()) {
                        setEmptyError(false);
                      }
                    }}
                    placeholder="Lisans kodunuzu yazın"
                    className={`w-full pl-10 pr-4 py-3 text-sm font-mono font-semibold text-slate-900 bg-slate-50 rounded-xl border outline-none transition-all ${
                      emptyError
                        ? 'border-red-500 ring-2 ring-red-200'
                        : 'border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200 focus:bg-white'
                    }`}
                  />
                </div>
                {emptyError && (
                  <p className="text-xs font-semibold text-red-600 mt-1.5">
                    Lütfen geçerli bir lisans kodu girin.
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-xl shadow-md shadow-indigo-500/25 border border-indigo-700/30 transition-all cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>Giriş Yap</span>
              </button>
            </form>
          )}

          {(mode === 'LOCKED' || mode === 'DEVICE_FULL') && (
            <div className="text-center space-y-5">
              <div
                className={`mx-auto w-14 h-14 rounded-2xl border flex items-center justify-center ${
                  mode === 'DEVICE_FULL'
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-red-50 border-red-200'
                }`}
              >
                {mode === 'DEVICE_FULL' ? (
                  <Smartphone className="w-7 h-7 text-amber-600" />
                ) : (
                  <Lock className="w-7 h-7 text-red-600" />
                )}
              </div>

              <div className="space-y-2.5">
                <p className="text-base font-extrabold text-slate-900 leading-snug">
                  {mode === 'DEVICE_FULL'
                    ? 'Bu lisans kodu başka bir cihazda aktif. Yeni cihaz tanımlamak için iletişime geçin.'
                    : '3 günlük demo süreniz dolmuştur. Tam sürüm için iletişime geçin.'}
                </p>
                <div className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-sm font-bold text-slate-800">
                  <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                  <a
                    href="tel:05441129384"
                    className="hover:text-indigo-700 transition-colors"
                  >
                    İletişim: Muhammed KAYA - 0544 112 93 84
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-sm transition-all cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Tekrar Dene</span>
                </button>
                <button
                  type="button"
                  onClick={onRequestChangeCode}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl transition-all cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-slate-700" />
                  <span>Kodu Değiştir</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
