import React from 'react';
import {
  formatDateTR,
  formatMonthYearTR,
  getDaysInMonth,
  StationWorkspaceData,
  ValidationIssue,
} from '../types/models';
import { CheckCircle2, AlertTriangle, ShieldCheck, Play } from 'lucide-react';

interface StepValidationAndGenerateProps {
  data: StationWorkspaceData;
  hasCheckedRules: boolean;
  validationIssues: ValidationIssue[];
  generationFailedIssues: ValidationIssue[];
  onRunRuleCheck: () => void;
  onGenerateSchedule: () => void;
  onPrevStep: () => void;
  onJumpToStep: (stepIndex: number) => void;
}

export const StepValidationAndGenerate: React.FC<StepValidationAndGenerateProps> = ({
  data,
  hasCheckedRules,
  validationIssues,
  generationFailedIssues,
  onRunRuleCheck,
  onGenerateSchedule,
  onPrevStep,
  onJumpToStep,
}) => {
  const { year, month, requiredHours } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const allErrors = [...validationIssues, ...generationFailedIssues];
  const canGenerate = hasCheckedRules && allErrors.length === 0;

  return (
    <div className="space-y-6">
      {/* Main Control Panel */}
      <section className="bg-white border-2 border-emerald-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/25 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                Kuralları Kontrol Et ve Aylık Nöbet Listesini Oluştur
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Liste oluşturulmadan önce bütün veriler ve özel istekler kesin kurallara karşı kontrol edilir. Çözülmesi gereken kırmızı hata varsa düzeltilene kadar liste oluşturulamaz.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onRunRuleCheck}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-extrabold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 rounded-xl shadow-md shadow-amber-500/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              1. Kuralları Kontrol Et
            </button>

            <button
              type="button"
              disabled={!canGenerate}
              onClick={onGenerateSchedule}
              className={`inline-flex items-center gap-2 px-6 py-3 text-sm font-extrabold rounded-xl transition-all whitespace-nowrap ${
                canGenerate
                  ? 'bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 text-white shadow-lg shadow-emerald-600/30 cursor-pointer'
                  : 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
              }`}
            >
              <Play className="w-4 h-4 fill-current" />
              2. Listeyi Oluştur
            </button>
          </div>
        </div>

        {/* Status Feedback Box (Section 34, 46, 47) */}
        <div className="mt-6">
          {!hasCheckedRules && allErrors.length === 0 && (
            <div className="p-6 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-400 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="text-base font-extrabold text-amber-950">
                  Adım 1: Önce "Kuralları Kontrol Et" Butonuna Tıklayın
                </div>
                <p className="text-xs sm:text-sm text-amber-900 mt-1">
                  "Listeyi Oluştur" butonunu aktif hale getirmek için tüm personel, izin, eğitim, sabit SRC ve özel istek verilerini doğrulayın.
                </p>
              </div>
              <button
                type="button"
                onClick={onRunRuleCheck}
                className="px-5 py-3 text-xs sm:text-sm font-extrabold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 rounded-xl shadow-md cursor-pointer whitespace-nowrap"
              >
                Şimdi Kuralları Kontrol Et →
              </button>
            </div>
          )}

          {hasCheckedRules && allErrors.length === 0 && (
            <div className="p-6 bg-gradient-to-r from-emerald-50 via-green-50 to-teal-50 border-2 border-emerald-500 rounded-2xl shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-base sm:text-lg font-extrabold text-emerald-950">
                      YEŞİL: Sorun Yok — Tüm Kesin Kurallar Doğrulandı!
                    </div>
                    <p className="text-xs sm:text-sm text-emerald-900 mt-1">
                      {formatMonthYearTR(year, month)} ({daysInMonth} gün) için personel yetkinlikleri, dinlenme süreleri, günaşırı kuralları, izinler, eğitimler, sabit SRC görevleri ve özel nöbet istekleri arasında hiçbir çakışma bulunmadı.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onGenerateSchedule}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-extrabold text-white bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 rounded-xl shadow-lg shadow-emerald-600/30 transition-all cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Şimdi Nöbet Listesini Oluştur →
                </button>
              </div>
            </div>
          )}

          {allErrors.length > 0 && (
            <div className="p-6 bg-red-50 border-2 border-red-600 rounded-2xl space-y-4 shadow-sm">
              <div className="flex items-start gap-3.5">
                <AlertTriangle className="w-7 h-7 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-base sm:text-lg font-extrabold text-red-950">
                    KIRMIZI HATA — LİSTE OLUŞTURULAMADI ({allErrors.length} Çakışma Tespit Edildi)
                  </div>
                  <p className="text-xs sm:text-sm text-red-900 mt-1">
                    Sistem kesin kuralları veya özel istekleri kendi kendine değiştirmez. Lütfen aşağıdaki çakışmaları inceleyip ilgili isteği değiştirin veya kısıtı kaldırın:
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {allErrors.map((issue, idx) => (
                  <div
                    key={idx}
                    className="p-4 bg-white border-2 border-red-300 rounded-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shadow-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-red-700 font-extrabold">
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-900 border border-red-300">
                          KIRMIZI HATA #{idx + 1}
                        </span>
                        {issue.person && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-900">
                            Personel: {issue.person}
                          </span>
                        )}
                        {issue.date && (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-950">
                            Tarih: {formatDateTR(issue.date, true)}
                          </span>
                        )}
                        {issue.role && (
                          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-950">
                            Görev: {issue.role}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-slate-900 mt-1">
                        {issue.message}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onJumpToStep(4)}
                        className="px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Özel İstekleri Düzenle
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpToStep(2)}
                        className="px-3 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Sabit SRC / Önceki Ay
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpToStep(3)}
                        className="px-3 py-2 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        İzin & Eğitim
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Input Summary Grid */}
        <div className="mt-6 pt-6 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums">
          <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl">
            <div className="text-xs font-bold text-indigo-800 font-sans uppercase">Seçilen Dönem & Saat</div>
            <div className="text-sm font-extrabold text-indigo-950 mt-1">
              {formatMonthYearTR(year, month)} · {requiredHours} s
            </div>
          </div>
          <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-xl">
            <div className="text-xs font-bold text-purple-800 font-sans uppercase">Personel Havuzları</div>
            <div className="text-sm font-extrabold text-purple-950 mt-1">
              {data.personnel.filter((p) => p.primaryPool === 'ES_YSP').length} E.S./YSP ·{' '}
              {data.personnel.filter((p) => p.primaryPool === 'SRC').length} SRC
            </div>
          </div>
          <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-xl">
            <div className="text-xs font-bold text-teal-800 font-sans uppercase">İzin & Eğitim Kayıtları</div>
            <div className="text-sm font-extrabold text-teal-950 mt-1">
              {data.leaves.length} İzin · {data.trainings.length} Eğitim
            </div>
          </div>
          <div className="p-4 bg-rose-50/70 border border-rose-200 rounded-xl">
            <div className="text-xs font-bold text-rose-800 font-sans uppercase">Sabit SRC & Özel İstek</div>
            <div className="text-sm font-extrabold text-rose-950 mt-1">
              {data.fixedSRC.length} Sabit SRC · {data.preferences.length} İstek
            </div>
          </div>
        </div>
      </section>

      {/* Section 24: Rule Priority Hierarchy */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
        <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide mb-3">
          Kural Önceliği ve Çözüm Hiyerarşisi (Seviye 1 – Seviye 9)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 bg-red-50/70 border border-red-200 rounded-xl">
            <div className="font-extrabold text-red-900 text-sm">Seviye 1–3 (Kesin Kısıtlar)</div>
            <p className="text-red-950/80 mt-1 leading-relaxed">
              Dinlenme süreleri (24s→24s, 16s→24s, 12s→12s, 8s→16s), yıllık izin, eğitim (ve eğitim öncesi 24s yasağı), sabit SRC görevleri ve özel nöbet istekleri.
            </p>
          </div>
          <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl">
            <div className="font-extrabold text-indigo-900 text-sm">Seviye 4–5 (Havuz & Günaşırı)</div>
            <p className="text-indigo-950/80 mt-1 leading-relaxed">
              ATT E.S. yasağı, havuz sırası (24s → 12+12 → 8+16 → min. 12s destek), maksimum 3 günaşırı, günaşırı sonrası 2 gün kesin boşluk ve maks. 9 boş gün.
            </p>
          </div>
          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl">
            <div className="font-extrabold text-emerald-900 text-sm">Seviye 6–9 (Optimizasyonlar)</div>
            <p className="text-emerald-950/80 mt-1 leading-relaxed">
              Fazla mesai dengesi ve ekstra FM önceliği, AABT E.S./YSP dengesi, ekip çeşitliliği ve anlaşamayan personellerin ayrılması.
            </p>
          </div>
        </div>
      </section>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onPrevStep}
          className="px-5 py-3 text-sm font-bold text-slate-700 bg-white border-2 border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          ← 5. Adım: Özel İstek & Çalışma Modelleri
        </button>
      </div>
    </div>
  );
};
