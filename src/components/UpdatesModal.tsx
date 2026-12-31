import React from 'react';
import { Bell, CheckCheck, Clock, Sparkles, X } from 'lucide-react';
import { APP_UPDATES, isUpdateNew } from '../data/appUpdates';

interface UpdatesListContentProps {
  compact?: boolean;
}

export const UpdatesListContent: React.FC<UpdatesListContentProps> = ({
  compact = false,
}) => {
  const nowMs = Date.now();

  return (
    <ul className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {APP_UPDATES.map((item) => {
        const isNew = isUpdateNew(item.publishedAt, nowMs);
        return (
          <li
            key={item.id}
            className={`rounded-xl border transition-colors ${
              compact ? 'p-3.5' : 'p-4'
            } ${
              isNew
                ? 'bg-indigo-50/70 border-indigo-200'
                : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                <span className="text-sm font-extrabold text-slate-900">
                  {item.title}
                </span>
                {isNew && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tracking-wide uppercase shadow-xs">
                    <Sparkles className="w-2.5 h-2.5" />
                    YENİ
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-semibold text-slate-500 shrink-0">
                <Clock className="w-3 h-3" />
                {item.displayDateTime}
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed mt-1.5 pl-4">
              {item.description}
            </p>
          </li>
        );
      })}
    </ul>
  );
};

interface UpdatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMarkAsRead: () => void;
}

export const UpdatesModal: React.FC<UpdatesModalProps> = ({
  isOpen,
  onClose,
  onMarkAsRead,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="updates-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-700 via-blue-700 to-sky-600 px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2
                id="updates-modal-title"
                className="text-base sm:text-lg font-extrabold tracking-tight leading-tight"
              >
                Yeni Güncellemeler
              </h2>
              <p className="text-xs text-sky-100 mt-0.5 truncate">
                Bursa 112 ASHİ Nöbet uygulamasına eklenen son özellikler
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
            title="Pencereyi kapat"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1">
          <UpdatesListContent compact />
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Kapat
          </button>
          <button
            type="button"
            onClick={onMarkAsRead}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-sm transition-all cursor-pointer"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Okundu Olarak İşaretle</span>
          </button>
        </div>
      </div>
    </div>
  );
};
