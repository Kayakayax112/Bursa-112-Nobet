import React, { useEffect, useState } from 'react';
import {
  MessageSquarePlus,
  Send,
  CheckCircle2,
  AlertCircle,
  Clock,
  Bell,
  Sparkles,
} from 'lucide-react';
import { UpdatesListContent } from './UpdatesModal';
import { getNewUpdatesCount } from '../data/appUpdates';

const FEEDBACK_ENDPOINT =
  'https://script.google.com/macros/s/AKfycbxl5qk1emaaFa4RbR5lF9wViAl07QViGL6yUdoqk7XgcrWy_6kaQ6RP-7JIpAB0FutzZg/exec';
const FEEDBACK_LAST_SENT_KEY = 'bursa_112_feedback_last_sent_at';
const COOLDOWN_MS = 30_000;
const MIN_MESSAGE_LENGTH = 5;

const FEEDBACK_TYPES = [
  'Hata Bildirimi',
  'Yeni Özellik İsteği',
  'Arayüz / Kullanım',
] as const;

type FeedbackType = (typeof FEEDBACK_TYPES)[number];

function getRemainingCooldownSeconds(): number {
  try {
    const raw = localStorage.getItem(FEEDBACK_LAST_SENT_KEY);
    if (!raw) return 0;
    const lastSent = Number(raw);
    if (!Number.isFinite(lastSent) || lastSent <= 0) return 0;
    const elapsed = Date.now() - lastSent;
    if (elapsed >= COOLDOWN_MS) return 0;
    return Math.ceil((COOLDOWN_MS - elapsed) / 1000);
  } catch {
    return 0;
  }
}

function saveLastSentTimestamp(timestamp: number): void {
  try {
    localStorage.setItem(FEEDBACK_LAST_SENT_KEY, String(timestamp));
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions)
  }
}

export const StepFeedback: React.FC = () => {
  const [sectionTab, setSectionTab] = useState<'UPDATES' | 'FEEDBACK'>('UPDATES');
  const [tur, setTur] = useState<FeedbackType>(FEEDBACK_TYPES[0]);
  const [adSoyad, setAdSoyad] = useState<string>('');
  const [mesaj, setMesaj] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() =>
    getRemainingCooldownSeconds()
  );

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const remaining = getRemainingCooldownSeconds();
      setCooldownSeconds(remaining);
      if (remaining <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSuccessMessage(null);
    setErrorMessage(null);

    const remaining = getRemainingCooldownSeconds();
    if (remaining > 0) {
      setCooldownSeconds(remaining);
      setErrorMessage(
        `Çok sık gönderim yaptınız. Lütfen yeni bir geri bildirim göndermek için ${remaining} saniye bekleyin.`
      );
      return;
    }

    const trimmedMessage = mesaj.trim();
    if (trimmedMessage.length < MIN_MESSAGE_LENGTH) {
      setErrorMessage(
        `Lütfen en az ${MIN_MESSAGE_LENGTH} karakterlik bir açıklama yazın.`
      );
      return;
    }

    const payload = {
      tur,
      adSoyad: adSoyad.trim(),
      mesaj: trimmedMessage,
      tarayici: navigator.userAgent,
      adres: window.location.href,
    };

    const body = JSON.stringify(payload);
    setIsSubmitting(true);

    try {
      // text/plain avoids CORS preflight OPTIONS failure on Google Apps Script while delivering the JSON body in e.postData.contents
      const response = await fetch(FEEDBACK_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body,
      });

      if (!response.ok) {
        throw new Error(`Sunucu isteği reddetti (HTTP ${response.status}).`);
      }

      const responseText = await response.text();
      if (responseText.trim()) {
        let parsed: Record<string, unknown> | null = null;
        try {
          const json = JSON.parse(responseText);
          if (json && typeof json === 'object') {
            parsed = json as Record<string, unknown>;
          }
        } catch {
          // Non-JSON plain text response (e.g. "OK")
        }

        if (parsed) {
          const failed =
            parsed.ok === false ||
            parsed.success === false ||
            parsed.status === 'error' ||
            (typeof parsed.error === 'string' && parsed.error.trim().length > 0);

          if (failed) {
            const detail =
              (typeof parsed.error === 'string' && parsed.error.trim()) ||
              (typeof parsed.message === 'string' && parsed.message.trim()) ||
              'Sunucu tarafında bir hata oluştu.';
            throw new Error(detail);
          }
        }
      }

      saveLastSentTimestamp(Date.now());
      setCooldownSeconds(Math.ceil(COOLDOWN_MS / 1000));
      setTur(FEEDBACK_TYPES[0]);
      setAdSoyad('');
      setMesaj('');
      setSuccessMessage('Geri bildiriminiz iletildi, teşekkürler.');
    } catch (err) {
      const detail =
        err instanceof Error && err.message && err.message !== 'Failed to fetch'
          ? err.message
          : 'Bağlantı veya CORS hatası oluştu. Lütfen internet bağlantınızı kontrol edip tekrar deneyin.';
      setErrorMessage(`Geri bildirim gönderilemedi: ${detail}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const trimmedLength = mesaj.trim().length;
  const newUpdatesCount = getNewUpdatesCount();

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Card Header */}
        <div className="bg-gradient-to-r from-sky-600 to-indigo-600 px-6 py-5 text-white flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            {sectionTab === 'UPDATES' ? (
              <Bell className="w-5 h-5 text-white" />
            ) : (
              <MessageSquarePlus className="w-5 h-5 text-white" />
            )}
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight">
              Güncelleme ve Geri Bildirim
            </h1>
            <p className="text-xs sm:text-sm text-sky-100 mt-0.5">
              {sectionTab === 'UPDATES'
                ? 'Uygulamaya eklenen son özellikleri ve güncelleme tarihlerini görüntüleyin.'
                : 'Karşılaştığınız sorunları veya yeni özellik önerilerinizi iletin.'}
            </p>
          </div>
        </div>

        {/* Sub-Tabs: Güncellemeler / Geri Bildirim */}
        <div className="px-6 pt-4 pb-0 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSectionTab('UPDATES')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold rounded-t-xl border border-b-0 transition-all cursor-pointer ${
              sectionTab === 'UPDATES'
                ? 'bg-white text-indigo-700 border-slate-200 shadow-xs -mb-px'
                : 'bg-transparent text-slate-600 border-transparent hover:text-indigo-700 hover:bg-white/60'
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>Güncellemeler</span>
            {newUpdatesCount > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
                <Sparkles className="w-2.5 h-2.5" />
                {newUpdatesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('FEEDBACK')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold rounded-t-xl border border-b-0 transition-all cursor-pointer ${
              sectionTab === 'FEEDBACK'
                ? 'bg-white text-indigo-700 border-slate-200 shadow-xs -mb-px'
                : 'bg-transparent text-slate-600 border-transparent hover:text-indigo-700 hover:bg-white/60'
            }`}
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>Geri Bildirim</span>
          </button>
        </div>

        {/* Sub-Tab Body */}
        {sectionTab === 'UPDATES' ? (
          <div className="p-6">
            <UpdatesListContent />
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="p-6 space-y-5" noValidate>
          {successMessage && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <span className="font-semibold">{successMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="feedback-type"
              className="block text-sm font-bold text-slate-800 mb-1.5"
            >
              Geri Bildirim Türü
            </label>
            <select
              id="feedback-type"
              value={tur}
              disabled={isSubmitting}
              onChange={(e) => setTur(e.target.value as FeedbackType)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 font-medium shadow-xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
            >
              {FEEDBACK_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="feedback-name"
              className="block text-sm font-bold text-slate-800 mb-1.5"
            >
              Ad Soyad{' '}
              <span className="text-xs font-normal text-slate-400">
                (İsteğe bağlı)
              </span>
            </label>
            <input
              id="feedback-name"
              type="text"
              value={adSoyad}
              disabled={isSubmitting}
              onChange={(e) => setAdSoyad(e.target.value)}
              placeholder="Adınız ve soyadınız"
              autoComplete="name"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="feedback-message"
                className="block text-sm font-bold text-slate-800"
              >
                Mesajınız <span className="text-red-500">*</span>
              </label>
              <span
                className={`text-xs font-mono tabular-nums ${
                  trimmedLength >= MIN_MESSAGE_LENGTH
                    ? 'text-emerald-600'
                    : 'text-slate-400'
                }`}
              >
                {trimmedLength}/{MIN_MESSAGE_LENGTH}+
              </span>
            </div>
            <textarea
              id="feedback-message"
              required
              minLength={MIN_MESSAGE_LENGTH}
              rows={5}
              value={mesaj}
              disabled={isSubmitting}
              onChange={(e) => {
                setMesaj(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Yaşadığınız sorunu, önerinizi veya arayüz ile ilgili düşüncelerinizi yazın..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none resize-y disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Lütfen bu alana hasta bilgisi, TC kimlik numarası veya kişisel veri yazmayınız.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <div className="text-xs text-slate-500 min-h-[1rem]">
              {cooldownSeconds > 0 && (
                <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  Yeni gönderim için {cooldownSeconds} sn bekleyiniz.
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting || cooldownSeconds > 0}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 shadow-md shadow-indigo-500/20 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:from-sky-600 disabled:hover:to-indigo-600"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? 'Gönderiliyor...' : 'Gönder'}</span>
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
};
