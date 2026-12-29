import React, { useState } from 'react';
import {
  canTitleBeES,
  isDualWorkerDriverMode,
  MonthlySettings,
  Person,
  PersonTitle,
  PrimaryPool,
  sanitizePersonEveryOtherFlags,
  sanitizePersonSupportFlags,
} from '../types/models';
import {
  UserPlus,
  Trash2,
  AlertCircle,
  Users,
  Star,
  Check,
  X,
  Ban,
  Minimize2,
  ChevronUp,
  ChevronDown,
  ChevronsUp,
  ChevronsDown,
  GripVertical,
  ArrowUpDown,
  Award,
} from 'lucide-react';

interface StepPersonnelProps {
  settings?: MonthlySettings;
  personnel: Person[];
  onUpdatePersonnel: (next: Person[]) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const StepPersonnel: React.FC<StepPersonnelProps> = ({
  settings,
  personnel,
  onUpdatePersonnel,
  onPrevStep,
  onNextStep,
}) => {
  const hideWorker8h16hColumn = isDualWorkerDriverMode(settings);
  const [newName, setNewName] = useState('');
  const [newTitle, setNewTitle] = useState<PersonTitle>('AABT');
  const [newPool, setNewPool] = useState<PrimaryPool>('ES_YSP');
  const [newCanES, setNewCanES] = useState(true);
  const [newCanYSP, setNewCanYSP] = useState(true);
  const [newCanSRC, setNewCanSRC] = useState(false);
  const [newWantsOT, setNewWantsOT] = useState(true);
  const [newOTPriority, setNewOTPriority] = useState(false);
  const [newAvoidEveryOther, setNewAvoidEveryOther] = useState(false);
  const [newMinimizeEveryOther, setNewMinimizeEveryOther] = useState(false);
  const [newWantsEveryOther, setNewWantsEveryOther] = useState(false);
  const [newWantsDriverSupport, setNewWantsDriverSupport] = useState(false);
  const [newWantsHealthSupport, setNewWantsHealthSupport] = useState(false);
  const [newSupportPriority, setNewSupportPriority] = useState(false);
  const [newTargetHours, setNewTargetHours] = useState<string>('');
  const [newTargetOvertimeHours, setNewTargetOvertimeHours] = useState<string>('');
  const [newMax8HourTrimCount, setNewMax8HourTrimCount] = useState<string>('');
  const [newDriverMin16Hours, setNewDriverMin16Hours] = useState(false);
  const [addPosition, setAddPosition] = useState<'END' | 'START'>('END');
  const [attWarning, setAttWarning] = useState<string | null>(null);

  // Drag & drop state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const handleTitleChangeNew = (t: PersonTitle) => {
    setNewTitle(t);
    if (!canTitleBeES(t)) {
      setNewCanES(false);
    } else if (newPool === 'ES_YSP') {
      setNewCanES(true);
    }
  };

  const handleToggleNewES = (checked: boolean) => {
    if (!canTitleBeES(newTitle) && checked) {
      setAttWarning(
        'KESİN KURAL ENGELİ: Standart ATT unvanlı personel E.S. (Ekip Sorumlusu) olamaz! E.S. yetkisi için unvanı AABT veya ATT (4 Modül) seçin.'
      );
      setNewCanES(false);
      return;
    }
    setAttWarning(null);
    setNewCanES(checked);
  };

  const handleToggleNewAvoidEveryOther = () => {
    setNewAvoidEveryOther((prev) => {
      const next = !prev;
      if (next) {
        setNewMinimizeEveryOther(false);
        setNewWantsEveryOther(false);
      }
      return next;
    });
  };

  const handleToggleNewMinimizeEveryOther = () => {
    setNewMinimizeEveryOther((prev) => {
      const next = !prev;
      if (next) {
        setNewAvoidEveryOther(false);
        setNewWantsEveryOther(false);
      }
      return next;
    });
  };

  const handleToggleNewWantsEveryOther = () => {
    setNewWantsEveryOther((prev) => {
      const next = !prev;
      if (next) {
        setNewAvoidEveryOther(false);
        setNewMinimizeEveryOther(false);
      }
      return next;
    });
  };

  const handleAddPerson = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;

    const finalCanES = !canTitleBeES(newTitle) ? false : newCanES;
    const finalCanYSP = newCanYSP;
    const finalCanSRC = !finalCanES && !finalCanYSP ? true : newCanSRC;
    const inferredPool: PrimaryPool =
      !finalCanES && !finalCanYSP && finalCanSRC ? 'SRC' : newPool;

    const parsedTarget =
      newTargetHours.trim() !== '' && Number(newTargetHours) > 0
        ? Math.round(Number(newTargetHours))
        : null;

    const parsedTargetOT =
      newTargetOvertimeHours.trim() !== '' && Number(newTargetOvertimeHours) >= 0
        ? Math.round(Number(newTargetOvertimeHours))
        : null;

    const parsedMaxTrim =
      inferredPool === 'ES_YSP' &&
      newMax8HourTrimCount.trim() !== '' &&
      Number(newMax8HourTrimCount) >= 0
        ? Math.floor(Number(newMax8HourTrimCount))
        : null;

    const effectiveDriverMin16 = inferredPool === 'SRC' && newDriverMin16Hours;
    const effectiveWantsOT = effectiveDriverMin16
      ? false
      : parsedTargetOT !== null && parsedTargetOT > 0
      ? true
      : newWantsOT;

    const rawPerson: Person = {
      id: `p-${Date.now()}`,
      name: trimmed,
      title: newTitle,
      primaryPool: inferredPool,
      canES: finalCanES,
      canYSP: finalCanYSP,
      canSRC: finalCanSRC,
      wantsOvertime: effectiveWantsOT,
      overtimePriority: effectiveWantsOT ? newOTPriority : false,
      avoidEveryOtherDay: newAvoidEveryOther,
      minimizeEveryOtherDay: newMinimizeEveryOther,
      wantsEveryOtherDay: newWantsEveryOther,
      wantsDriverSupport: inferredPool === 'ES_YSP' ? newWantsDriverSupport : false,
      wantsHealthSupport: inferredPool === 'SRC' ? newWantsHealthSupport : false,
      supportPriority: newSupportPriority,
      targetHours: parsedTarget,
      targetOvertimeHours: effectiveDriverMin16 ? null : parsedTargetOT,
      max8HourTrimCount: parsedMaxTrim,
      driverMin16Hours: effectiveDriverMin16,
    };

    const newPerson = sanitizePersonSupportFlags(sanitizePersonEveryOtherFlags(rawPerson));

    if (addPosition === 'START') {
      onUpdatePersonnel([newPerson, ...personnel]);
    } else {
      onUpdatePersonnel([...personnel, newPerson]);
    }

    setNewName('');
    setNewTargetHours('');
    setNewTargetOvertimeHours('');
    setNewMax8HourTrimCount('');
    setNewDriverMin16Hours(false);
    setNewAvoidEveryOther(false);
    setNewMinimizeEveryOther(false);
    setNewWantsEveryOther(false);
    setNewWantsDriverSupport(false);
    setNewWantsHealthSupport(false);
    setNewSupportPriority(false);
    setAttWarning(null);
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const next = [...personnel];
    const temp = next[index - 1];
    next[index - 1] = next[index];
    next[index] = temp;
    onUpdatePersonnel(next);
  };

  const handleMoveDown = (index: number) => {
    if (index >= personnel.length - 1) return;
    const next = [...personnel];
    const temp = next[index + 1];
    next[index + 1] = next[index];
    next[index] = temp;
    onUpdatePersonnel(next);
  };

  const handleMoveToTop = (index: number) => {
    if (index <= 0) return;
    const item = personnel[index];
    const remaining = personnel.filter((_, i) => i !== index);
    onUpdatePersonnel([item, ...remaining]);
  };

  const handleMoveToBottom = (index: number) => {
    if (index >= personnel.length - 1) return;
    const item = personnel[index];
    const remaining = personnel.filter((_, i) => i !== index);
    onUpdatePersonnel([...remaining, item]);
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= personnel.length ||
      toIndex >= personnel.length
    ) {
      return;
    }
    const updated = [...personnel];
    const [movedItem] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, movedItem);
    onUpdatePersonnel(updated);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `${index}`);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    if (draggedIndex !== null && draggedIndex !== toIndex) {
      handleReorder(draggedIndex, toIndex);
    }
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleUpdateRow = (
    id: string,
    patch: Partial<Person>,
    preferredEveryOther?: 'AVOID' | 'MINIMIZE' | 'WANT'
  ) => {
    const next = personnel.map((p) => {
      if (p.id !== id) return p;
      let updated: Person = { ...p, ...patch };

      // Hard rule: plain ATT (without 4 Modül) can NEVER be E.S.
      if (!canTitleBeES(updated.title) && updated.canES) {
        setAttWarning(
          `KESİN KURAL ENGELİ: ${updated.name} standart ATT unvanına sahip olduğu için E.S. (Ekip Sorumlusu) olamaz! 4 modül eğitimi aldıysa unvanını "ATT (4 Modül)" olarak değiştirin.`
        );
        updated.canES = false;
      }

      // If user explicitly turned ON wantsOvertime or targetOvertimeHours > 0, turn off driverMin16Hours
      if (
        (patch.wantsOvertime === true ||
          (typeof patch.targetOvertimeHours === 'number' && patch.targetOvertimeHours > 0)) &&
        patch.driverMin16Hours === undefined
      ) {
        updated.driverMin16Hours = false;
      }

      if (updated.driverMin16Hours && updated.primaryPool === 'SRC') {
        updated.wantsOvertime = false;
        updated.overtimePriority = false;
        updated.targetOvertimeHours = null;
      }

      if (!updated.wantsOvertime) {
        updated.overtimePriority = false;
      }

      // If person only has SRC competency, their primary pool is SRC
      if (!updated.canES && !updated.canYSP && updated.canSRC) {
        updated.primaryPool = 'SRC';
      }

      // Enforce mutual exclusion between avoidEveryOtherDay, minimizeEveryOtherDay, and wantsEveryOtherDay
      updated = sanitizePersonEveryOtherFlags(updated, preferredEveryOther);
      // Enforce consistent cross-pool support preferences & priority
      updated = sanitizePersonSupportFlags(updated);

      return updated;
    });
    onUpdatePersonnel(next);
  };

  const handleTogglePersonAvoidEveryOther = (p: Person) => {
    const nextAvoid = !p.avoidEveryOtherDay;
    handleUpdateRow(
      p.id,
      {
        avoidEveryOtherDay: nextAvoid,
        minimizeEveryOtherDay: nextAvoid ? false : p.minimizeEveryOtherDay,
        wantsEveryOtherDay: nextAvoid ? false : Boolean(p.wantsEveryOtherDay),
      },
      'AVOID'
    );
  };

  const handleTogglePersonMinimizeEveryOther = (p: Person) => {
    const nextMin = !p.minimizeEveryOtherDay;
    handleUpdateRow(
      p.id,
      {
        minimizeEveryOtherDay: nextMin,
        avoidEveryOtherDay: nextMin ? false : p.avoidEveryOtherDay,
        wantsEveryOtherDay: nextMin ? false : Boolean(p.wantsEveryOtherDay),
      },
      'MINIMIZE'
    );
  };

  const handleTogglePersonWantsEveryOther = (p: Person) => {
    const nextWants = !p.wantsEveryOtherDay;
    handleUpdateRow(
      p.id,
      {
        wantsEveryOtherDay: nextWants,
        avoidEveryOtherDay: nextWants ? false : p.avoidEveryOtherDay,
        minimizeEveryOtherDay: nextWants ? false : p.minimizeEveryOtherDay,
      },
      'WANT'
    );
  };

  const handleDeletePerson = (id: string) => {
    onUpdatePersonnel(personnel.filter((p) => p.id !== id));
  };

  const handleSortByName = () => {
    const sorted = [...personnel].sort((a, b) =>
      a.name.localeCompare(b.name, 'tr-TR')
    );
    onUpdatePersonnel(sorted);
  };

  const handleSortByTitle = () => {
    const titleRank: Record<PersonTitle, number> = {
      AABT: 0,
      ATT_4_MODUL: 1,
      ATT: 2,
    };
    const sorted = [...personnel].sort((a, b) => {
      if (a.title !== b.title) return titleRank[a.title] - titleRank[b.title];
      return a.name.localeCompare(b.name, 'tr-TR');
    });
    onUpdatePersonnel(sorted);
  };

  const handleSortByPool = () => {
    const sorted = [...personnel].sort((a, b) => {
      if (a.primaryPool !== b.primaryPool) return a.primaryPool === 'ES_YSP' ? -1 : 1;
      return a.name.localeCompare(b.name, 'tr-TR');
    });
    onUpdatePersonnel(sorted);
  };

  const esYspPoolCount = personnel.filter((p) => p.primaryPool === 'ES_YSP').length;
  const srcPoolCount = personnel.filter((p) => p.primaryPool === 'SRC').length;
  const aabtEsCount = personnel.filter((p) => canTitleBeES(p.title) && p.canES).length;
  const avoidCount = personnel.filter((p) => p.avoidEveryOtherDay).length;
  const minimizeCount = personnel.filter((p) => p.minimizeEveryOtherDay).length;
  const wantsEoCount = personnel.filter((p) => p.wantsEveryOtherDay).length;

  return (
    <div className="space-y-6">
      {/* Summary Header & Pool Stats */}
      <section className="bg-white border-2 border-purple-100 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-600 to-purple-600 text-white flex items-center justify-center shadow-md shadow-purple-500/20 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Personel Havuzu, Görev Yetkinlikleri, Günaşırı ve Fazla Mesai Tercihleri
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Personellerin unvanlarını (AABT / ATT (4 Modül) / ATT), yetkinliklerini (<span className="font-bold text-sky-700">E.S.</span>, <span className="font-bold text-emerald-700">YSP</span>, <span className="font-bold text-orange-700">SRC</span>), <span className="font-bold text-red-700">Günaşırı Çalışmasın</span> / <span className="font-bold text-amber-700">Minimum Günaşırı</span> / <span className="font-bold text-emerald-700">Günaşırı İstiyor</span> ve fazla mesai tercihlerini tek tıkla düzenleyin.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-center shrink-0">
            <div className="px-3 py-2 rounded-xl bg-sky-50 border border-sky-200">
              <div className="text-[10px] font-bold text-sky-800 uppercase">E.S./YSP HAVUZU</div>
              <div className="text-sm font-extrabold text-sky-950">{esYspPoolCount} Kişi</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-orange-50 border border-orange-200">
              <div className="text-[10px] font-bold text-orange-800 uppercase">SRC HAVUZU</div>
              <div className="text-sm font-extrabold text-orange-950">{srcPoolCount} Kişi</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-purple-50 border border-purple-200">
              <div className="text-[10px] font-bold text-purple-800 uppercase">E.S. YETKİLİ</div>
              <div className="text-sm font-extrabold text-purple-950">{aabtEsCount} Kişi</div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-[10px] font-bold text-amber-900 uppercase">GÜNAŞIRI TERCİHİ</div>
              <div className="text-xs font-extrabold text-amber-950">
                {avoidCount} Yasak · {minimizeCount} Min · {wantsEoCount} İstiyor
              </div>
            </div>
          </div>
        </div>

        {/* ATT Warning Banner */}
        {attWarning && (
          <div className="mt-4 p-4 bg-red-50 border-2 border-red-500 rounded-xl flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-sm text-red-900 font-bold">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span>{attWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setAttWarning(null)}
              className="px-3 py-1 text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer whitespace-nowrap"
            >
              Anlaşıldı
            </button>
          </div>
        )}

        {/* Add New Person Form */}
        <form
          onSubmit={handleAddPerson}
          className="mt-6 p-5 bg-gradient-to-r from-violet-50/80 via-indigo-50/60 to-slate-50 border border-violet-200 rounded-xl"
        >
          <div className="text-xs font-extrabold uppercase tracking-wider text-violet-900 mb-3 flex items-center gap-1.5">
            <UserPlus className="w-4 h-4 text-violet-600" />
            Yeni Personel Ekle
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-3">
              <label className="block text-xs font-bold text-slate-700 mb-1">Ad Soyad</label>
              <input
                type="text"
                placeholder="Örn: Mustafa AKIN"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-semibold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">Unvan & Havuz</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newTitle}
                  onChange={(e) => handleTitleChangeNew(e.target.value as PersonTitle)}
                  className="w-full px-2 py-2.5 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-600"
                >
                  <option value="AABT">AABT</option>
                  <option value="ATT_4_MODUL">ATT (4 Modül)</option>
                  <option value="ATT">ATT</option>
                </select>
                <select
                  value={newPool}
                  onChange={(e) => setNewPool(e.target.value as PrimaryPool)}
                  className="w-full px-2 py-2.5 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-600"
                >
                  <option value="ES_YSP">E.S./YSP</option>
                  <option value="SRC">SRC</option>
                </select>
              </div>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Görev & FM
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleToggleNewES(!newCanES)}
                  className={`px-2 py-2 text-xs font-extrabold rounded-lg border transition-all cursor-pointer ${
                    !canTitleBeES(newTitle)
                      ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      : newCanES
                      ? 'bg-sky-600 text-white border-sky-700 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  E.S.
                </button>
                <button
                  type="button"
                  onClick={() => setNewCanYSP(!newCanYSP)}
                  className={`px-2 py-2 text-xs font-extrabold rounded-lg border transition-all cursor-pointer ${
                    newCanYSP
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  YSP
                </button>
                <button
                  type="button"
                  onClick={() => setNewCanSRC(!newCanSRC)}
                  className={`px-2 py-2 text-xs font-extrabold rounded-lg border transition-all cursor-pointer ${
                    newCanSRC
                      ? 'bg-orange-500 text-white border-orange-600 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  SRC
                </button>
                <button
                  type="button"
                  onClick={() => setNewWantsOT(!newWantsOT)}
                  className={`px-2 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                    newWantsOT
                      ? 'bg-indigo-600 text-white border-indigo-700'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  {newWantsOT ? 'FM +' : 'FM -'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Günaşırı Tercihi
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={handleToggleNewAvoidEveryOther}
                  className={`px-2 py-2 text-[10px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                    newAvoidEveryOther
                      ? 'bg-red-600 text-white border-red-700 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-red-50'
                  }`}
                  title="Kesin kısıt: Bu personel hiçbir koşulda günaşırı çalıştırılmaz"
                >
                  Günaşırı Yok
                </button>
                <button
                  type="button"
                  onClick={handleToggleNewMinimizeEveryOther}
                  className={`px-2 py-2 text-[10px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                    newMinimizeEveryOther
                      ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-amber-50'
                  }`}
                  title="Optimizasyon hedefi: Mümkün olduğunca az günaşırı verilir"
                >
                  Min. Günaşırı
                </button>
                <button
                  type="button"
                  onClick={handleToggleNewWantsEveryOther}
                  className={`px-2 py-2 text-[10px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                    newWantsEveryOther
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-emerald-50'
                  }`}
                  title="3 günaşırıyı sorun etmez: Liste döngüsü için günaşırı gerektiğinde öncelikle bu personel kullanılır"
                >
                  Günaşırı İstiyor
                </button>
              </div>
            </div>

            <div className="lg:col-span-1.5">
              <label className="block text-xs font-bold text-emerald-800 mb-1" title="Personel için hedef fazla mesai saati (Örn: 24, 32, 40)">
                Hedef FM (Saat)
              </label>
              <input
                type="number"
                min={0}
                max={240}
                step={4}
                placeholder="Örn: 32"
                value={newTargetOvertimeHours}
                onChange={(e) => setNewTargetOvertimeHours(e.target.value)}
                className="w-full px-2.5 py-2.5 text-xs font-mono tabular-nums font-bold bg-white border border-emerald-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="lg:col-span-1.5">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 rounded-xl shadow-md shadow-indigo-500/20 transition-all cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                Ekle
              </button>
            </div>
          </div>

          {/* Support preference & Max 8h Trim Count row in Add Person Form */}
          <div className="mt-3 pt-3 border-t border-violet-200/70 flex flex-wrap items-center gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-700">Çapraz Destek Tercihi:</span>
              {newPool === 'ES_YSP' ? (
                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !newWantsDriverSupport;
                    setNewWantsDriverSupport(nextVal);
                    if (nextVal) {
                      setNewCanSRC(true);
                    } else {
                      setNewSupportPriority(false);
                    }
                  }}
                  className={`px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer ${
                    newWantsDriverSupport
                      ? 'bg-orange-500 text-white border-orange-600 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-orange-50'
                  }`}
                >
                  {newWantsDriverSupport ? '✓ Sürücü Destek İstiyor' : 'Sürücü Destek İstiyor'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const nextVal = !newWantsHealthSupport;
                    setNewWantsHealthSupport(nextVal);
                    if (nextVal) {
                      setNewCanYSP(true);
                    } else {
                      setNewSupportPriority(false);
                    }
                  }}
                  className={`px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer ${
                    newWantsHealthSupport
                      ? 'bg-teal-600 text-white border-teal-700 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-teal-50'
                  }`}
                >
                  {newWantsHealthSupport ? '✓ Sağlıkçı Destek İstiyor' : 'Sağlıkçı Destek İstiyor'}
                </button>
              )}
              <button
                type="button"
                disabled={!(newPool === 'ES_YSP' ? newWantsDriverSupport : newWantsHealthSupport)}
                onClick={() => setNewSupportPriority(!newSupportPriority)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all ${
                  !(newPool === 'ES_YSP' ? newWantsDriverSupport : newWantsHealthSupport)
                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    : newSupportPriority
                    ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs cursor-pointer'
                    : 'bg-white text-slate-600 border-slate-300 cursor-pointer hover:bg-amber-50'
                }`}
                title="Destek isteyenler arasında öncelikli olarak destek nöbeti yazılacak kişileri işaretleyin"
              >
                <Award className="w-3.5 h-3.5" />
                Öncelikli Destek
              </button>
            </div>

            {!hideWorker8h16hColumn && (
              newPool === 'ES_YSP' ? (
                <div className="flex items-center gap-2 pl-2 border-l border-violet-200">
                  <label
                    className="font-bold text-cyan-900 whitespace-nowrap"
                    title="İşçi Sürücü açıkken sürücüleri 24 saate tamamlamak için bu sağlıkçıdan ayda maksimum kaç adet 8 saat kesilebileceği (Boş bırakılırsa diğer yazılmayanlarla eşit dağıtılır)"
                  >
                    Maks. 8s Kesinti (Adet):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    step={1}
                    placeholder="Eşit Dağıt"
                    value={newMax8HourTrimCount}
                    onChange={(e) => setNewMax8HourTrimCount(e.target.value)}
                    className="w-24 px-2 py-1.5 text-xs font-mono tabular-nums font-bold text-center bg-white border border-cyan-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 pl-2 border-l border-violet-200">
                  <span className="font-bold text-cyan-900 whitespace-nowrap">
                    Sürücü 16s Tercihi:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextVal = !newDriverMin16Hours;
                      setNewDriverMin16Hours(nextVal);
                      if (nextVal) {
                        setNewWantsOT(false);
                        setNewOTPriority(false);
                        setNewTargetOvertimeHours('');
                      }
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                      newDriverMin16Hours
                        ? 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white border-cyan-700 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-cyan-50'
                    }`}
                    title="Etkin olduğunda sürücüler arasında en az 16 saatlik nöbet bu sürücüye yazılır ve 16 saatlik nöbet eklenmemesi için fazla mesai yazılmaz"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    {newDriverMin16Hours ? '✓ Min 16 Saat (FM Yok)' : 'Min 16 Saat'}
                  </button>
                </div>
              )
            )}
          </div>
        </form>

        {/* Personnel Ordering Header & Quick Actions */}
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-lg bg-indigo-100 text-indigo-700 shrink-0">
              <ArrowUpDown className="w-4 h-4" />
            </span>
            <div>
              <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <span>Personel Sıralaması & Önceliği</span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">
                  {personnel.length} Kişi
                </span>
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                Personelleri <strong className="text-indigo-950">▲ Yukarı</strong> ve <strong className="text-indigo-950">▼ Aşağı</strong> oklarıyla veya sol tutamaçtan (<strong className="text-indigo-950">⋮⋮</strong>) sürükleyip bırakarak istediğiniz sıraya taşıyabilirsiniz.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-bold text-slate-500 mr-1">Hızlı Sırala:</span>
            <button
              type="button"
              onClick={handleSortByName}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              title="Personelleri isme göre alfabetik (A-Z) sırala"
            >
              A-Z İsim
            </button>
            <button
              type="button"
              onClick={handleSortByTitle}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              title="Önce AABT, sonra ATT unvanlı personelleri sırala"
            >
              Unvana Göre
            </button>
            <button
              type="button"
              onClick={handleSortByPool}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              title="Önce E.S./YSP havuzunu, sonra SRC havuzunu sırala"
            >
              Havuza Göre
            </button>
          </div>
        </div>

        {/* Personnel Table (Section 27 + Every-Other-Day Preference System) */}
        <div className="mt-3 overflow-x-auto border border-slate-200 rounded-xl shadow-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3.5 px-3 text-center bg-slate-950 w-28 whitespace-nowrap">
                  Sıra & Taşı
                </th>
                <th className="py-3.5 px-4">Ad Soyad</th>
                <th className="py-3.5 px-2.5">Unvan</th>
                <th className="py-3.5 px-2.5">Ana Havuz</th>
                <th className="py-3.5 px-2.5 text-center bg-sky-900/80">E.S.</th>
                <th className="py-3.5 px-2.5 text-center bg-emerald-900/80">YSP</th>
                <th className="py-3.5 px-2.5 text-center bg-orange-900/80">SRC</th>
                <th className="py-3.5 px-3 text-center bg-amber-950" title="Sürücü destek / Sağlıkçı destek isteği ve destek isteyenler arasında öncelikli destek seçimi">
                  Destek Tercihi & Önceliği
                </th>
                <th className="py-3.5 px-3 text-center bg-indigo-950">
                  Günaşırı Tercihi (Tek Seçim)
                </th>
                <th className="py-3.5 px-2.5 text-center bg-violet-950" title="Personel özel aylık hedef çalışma saati (Boş bırakılırsa istasyonun genel hedef saati uygulanır; örn. 88 yazabilirsiniz)">
                  Hedef Saat
                </th>
                <th className="py-3.5 px-2.5 text-center bg-emerald-950" title="Personel özel hedef fazla mesai saati (Örn: 16, 24, 32, 40). Girildiğinde yazdığınız değere en yakın fazla mesai verilir.">
                  Hedef FM (Saat)
                </th>
                {!hideWorker8h16hColumn && (
                  <th
                    className="py-3.5 px-2.5 text-center bg-cyan-950 whitespace-nowrap"
                    title="Sağlıkçılar için: Sürücüleri 24 saate tamamlamak için ayda maksimum kaç kez 8 saat kesileceği. Sürücüler için: Min 16 Saat butonu (etkinken sürücüler arasında en az 16 saat bu sürücüye yazılır ve fazla mesai eklenmez)."
                  >
                    Maks. 8s Kesinti / Sürücü Min 16s
                  </th>
                )}
                <th className="py-3.5 px-2.5 text-center">Fazla Mesai</th>
                <th className="py-3.5 px-2.5 text-center">Ekstra FM Önceliği</th>
                <th className="py-3.5 px-2.5 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {personnel.length === 0 ? (
                <tr>
                  <td colSpan={hideWorker8h16hColumn ? 14 : 15} className="py-8 text-center text-slate-500">
                    Henüz personel eklenmedi. Yukarıdaki formdan personel ekleyebilirsiniz.
                  </td>
                </tr>
              ) : (
                personnel.map((p, idx) => (
                  <tr
                    key={p.id}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={(e) => handleDrop(e, idx)}
                    className={`transition-all ${
                      dragOverIndex === idx && draggedIndex !== idx
                        ? 'bg-indigo-100/90 border-y-2 border-indigo-500'
                        : draggedIndex === idx
                        ? 'opacity-30 bg-slate-100'
                        : 'hover:bg-indigo-50/30'
                    }`}
                  >
                    {/* Sıra & Taşı Column */}
                    <td className="py-2.5 px-2.5 text-center bg-slate-50/80 border-r border-slate-200 select-none">
                      <div className="flex items-center justify-center gap-1.5">
                        {/* Drag Handle */}
                        <div
                          draggable
                          onDragStart={(e) => handleDragStart(e, idx)}
                          onDragEnd={handleDragEnd}
                          className="cursor-grab active:cursor-grabbing p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-200 transition-colors"
                          title="Sürükleyip bırakarak sırasını değiştirin"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        {/* Sıra No Badge */}
                        <span className="w-6 h-6 flex items-center justify-center text-xs font-black rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200/80 tabular-nums">
                          {idx + 1}
                        </span>

                        {/* Yukarı / Aşağı Butonları */}
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleMoveUp(idx)}
                            disabled={idx === 0}
                            className="p-1 rounded-md bg-white hover:bg-indigo-600 hover:text-white text-slate-700 disabled:opacity-20 disabled:hover:bg-white disabled:hover:text-slate-700 disabled:cursor-not-allowed border border-slate-300 shadow-2xs transition-all cursor-pointer"
                            title={
                              idx === 0
                                ? 'Zaten listenin en başında'
                                : `${p.name} adlı personeli 1 sıra YUKARI taşı (▲)`
                            }
                          >
                            <ChevronUp className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveDown(idx)}
                            disabled={idx === personnel.length - 1}
                            className="p-1 rounded-md bg-white hover:bg-indigo-600 hover:text-white text-slate-700 disabled:opacity-20 disabled:hover:bg-white disabled:hover:text-slate-700 disabled:cursor-not-allowed border border-slate-300 shadow-2xs transition-all cursor-pointer"
                            title={
                              idx === personnel.length - 1
                                ? 'Zaten listenin en sonunda'
                                : `${p.name} adlı personeli 1 sıra AŞAĞI taşı (▼)`
                            }
                          >
                            <ChevronDown className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => handleUpdateRow(p.id, { name: e.target.value })}
                        className="w-full min-w-[140px] px-2.5 py-1.5 text-sm font-bold text-slate-900 bg-transparent border border-transparent hover:border-slate-300 focus:border-indigo-600 focus:bg-white rounded-lg focus:outline-none"
                      />
                    </td>
                    <td className="py-2.5 px-2.5">
                      <select
                        value={p.title}
                        onChange={(e) =>
                          handleUpdateRow(p.id, { title: e.target.value as PersonTitle })
                        }
                        className={`px-2 py-1.5 text-xs font-extrabold rounded-lg border cursor-pointer ${
                          p.title === 'AABT'
                            ? 'bg-indigo-50 text-indigo-900 border-indigo-300'
                            : p.title === 'ATT_4_MODUL'
                            ? 'bg-violet-50 text-violet-900 border-violet-300'
                            : 'bg-teal-50 text-teal-900 border-teal-300'
                        }`}
                      >
                        <option value="AABT">AABT</option>
                        <option value="ATT_4_MODUL">ATT (4 Modül)</option>
                        <option value="ATT">ATT</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-2.5">
                      <select
                        value={p.primaryPool}
                        onChange={(e) =>
                          handleUpdateRow(p.id, {
                            primaryPool: e.target.value as PrimaryPool,
                          })
                        }
                        className={`px-2 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                          p.primaryPool === 'ES_YSP'
                            ? 'bg-sky-50 text-sky-900 border-sky-300'
                            : 'bg-orange-50 text-orange-900 border-orange-300'
                        }`}
                      >
                        <option value="ES_YSP">E.S./YSP Havuzu</option>
                        <option value="SRC">SRC Havuzu</option>
                      </select>
                    </td>
                    {/* E.S. Toggle Button */}
                    <td className="py-2.5 px-2.5 text-center bg-sky-50/30">
                      <button
                        type="button"
                        onClick={() => {
                          if (!canTitleBeES(p.title) && !p.canES) {
                            setAttWarning(
                              `KESİN KURAL ENGELİ: ${p.name} standart ATT unvanına sahip olduğu için E.S. (Ekip Sorumlusu) olamaz! 4 modül eğitimi aldıysa unvanını "ATT (4 Modül)" yapın.`
                            );
                            return;
                          }
                          handleUpdateRow(p.id, { canES: !p.canES });
                        }}
                        title={
                          !canTitleBeES(p.title)
                            ? 'Standart ATT personel E.S. olamaz (4 Modül eğitimli ATT için unvanı ATT (4 Modül) seçin)'
                            : 'E.S. Yetkisini Değiştir'
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-extrabold rounded-lg border transition-all ${
                          !canTitleBeES(p.title)
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                            : p.canES
                            ? 'bg-sky-600 text-white border-sky-700 shadow-xs cursor-pointer hover:bg-sky-500'
                            : 'bg-white text-slate-500 border-slate-300 cursor-pointer hover:bg-sky-50'
                        }`}
                      >
                        {p.canES ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        E.S.
                      </button>
                    </td>
                    {/* YSP Toggle Button */}
                    <td className="py-2.5 px-2.5 text-center bg-emerald-50/30">
                      <button
                        type="button"
                        onClick={() => handleUpdateRow(p.id, { canYSP: !p.canYSP })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-extrabold rounded-lg border transition-all cursor-pointer ${
                          p.canYSP
                            ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs hover:bg-emerald-500'
                            : 'bg-white text-slate-500 border-slate-300 hover:bg-emerald-50'
                        }`}
                      >
                        {p.canYSP ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        YSP
                      </button>
                    </td>
                    {/* SRC Toggle Button */}
                    <td className="py-2.5 px-2.5 text-center bg-orange-50/30">
                      <button
                        type="button"
                        onClick={() => handleUpdateRow(p.id, { canSRC: !p.canSRC })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-extrabold rounded-lg border transition-all cursor-pointer ${
                          p.canSRC
                            ? 'bg-orange-500 text-white border-orange-600 shadow-xs hover:bg-orange-400'
                            : 'bg-white text-slate-500 border-slate-300 hover:bg-orange-50'
                        }`}
                      >
                        {p.canSRC ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        SRC
                      </button>
                    </td>
                    {/* Cross-Pool Support Preference & Priority */}
                    <td className="py-2.5 px-2.5 text-center bg-amber-50/25">
                      {p.primaryPool === 'ES_YSP' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const nextVal = !p.wantsDriverSupport;
                              handleUpdateRow(p.id, {
                                wantsDriverSupport: nextVal,
                                ...(nextVal ? { canSRC: true } : { supportPriority: false }),
                              });
                            }}
                            title="Sürücü destek nöbeti almak istiyor (aktif edilince SRC yetkisi otomatik açılır)"
                            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                              p.wantsDriverSupport
                                ? 'bg-orange-600 text-white border-orange-700 shadow-xs hover:bg-orange-500'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-orange-50 hover:border-orange-300'
                            }`}
                          >
                            {p.wantsDriverSupport ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : null}
                            Sürücü Destek İstiyor
                          </button>
                          <button
                            type="button"
                            disabled={!p.wantsDriverSupport}
                            onClick={() =>
                              handleUpdateRow(p.id, { supportPriority: !p.supportPriority })
                            }
                            title="Sürücü destek isteyenler arasında önceliklidir (tamamını almaz; mümkünse diğer destek isteyenlerden 1 tık fazla destek alır)"
                            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all whitespace-nowrap ${
                              !p.wantsDriverSupport
                                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                : p.supportPriority
                                ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs cursor-pointer hover:bg-amber-400'
                                : 'bg-white text-slate-600 border-slate-300 cursor-pointer hover:bg-amber-50'
                            }`}
                          >
                            <Award className="w-3 h-3 shrink-0" />
                            Öncelikli
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const nextVal = !p.wantsHealthSupport;
                              handleUpdateRow(p.id, {
                                wantsHealthSupport: nextVal,
                                ...(nextVal ? { canYSP: true } : { supportPriority: false }),
                              });
                            }}
                            title="Sağlıkçı (E.S./YSP) destek nöbeti almak istiyor (aktif edilince YSP yetkisi otomatik açılır)"
                            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                              p.wantsHealthSupport
                                ? 'bg-teal-600 text-white border-teal-700 shadow-xs hover:bg-teal-500'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-teal-50 hover:border-teal-300'
                            }`}
                          >
                            {p.wantsHealthSupport ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : null}
                            Sağlıkçı Destek İstiyor
                          </button>
                          <button
                            type="button"
                            disabled={!p.wantsHealthSupport}
                            onClick={() =>
                              handleUpdateRow(p.id, { supportPriority: !p.supportPriority })
                            }
                            title="Sağlıkçı destek isteyenler arasında önceliklidir (tamamını almaz; mümkünse diğer destek isteyenlerden 1 tık fazla destek alır)"
                            className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all whitespace-nowrap ${
                              !p.wantsHealthSupport
                                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                : p.supportPriority
                                ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs cursor-pointer hover:bg-amber-400'
                                : 'bg-white text-slate-600 border-slate-300 cursor-pointer hover:bg-amber-50'
                            }`}
                          >
                            <Award className="w-3 h-3 shrink-0" />
                            Öncelikli
                          </button>
                        </div>
                      )}
                    </td>
                    {/* Mutually Exclusive Every-Other-Day Preference Buttons */}
                    <td className="py-2.5 px-3 text-center bg-indigo-50/25">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTogglePersonAvoidEveryOther(p)}
                          title="Kesin Kısıt: Aktif olduğunda personel hiçbir geçerli çizelgede günaşırı çalıştırılmaz"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                            p.avoidEveryOtherDay
                              ? 'bg-gradient-to-r from-red-600 to-orange-600 text-white border-red-700 shadow-sm'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-red-50 hover:border-red-300 hover:text-red-800'
                          }`}
                        >
                          <Ban className="w-3 h-3 shrink-0" />
                          Günaşırı Çalışmasın
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTogglePersonMinimizeEveryOther(p)}
                          title="Optimizasyon Hedefi: Günaşırı sayısı mümkün olduğunca azaltılır; ancak fazla mesaileri eşit dağıtmak için gerekiyorsa günaşırı yazılabilir"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                            p.minimizeEveryOtherDay
                              ? 'bg-gradient-to-r from-amber-400 to-sky-500 text-slate-950 border-amber-600 shadow-sm'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900'
                          }`}
                        >
                          <Minimize2 className="w-3 h-3 shrink-0" />
                          Minimum Günaşırı
                        </button>

                        <button
                          type="button"
                          onClick={() => handleTogglePersonWantsEveryOther(p)}
                          title="Günaşırı İstiyor (3 günaşırıyı sorun etmez): Listeyi kuralına göre döndürmek için günaşırı gerektiğinde öncelikle bu personel kullanılır"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                            p.wantsEveryOtherDay
                              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-700 shadow-sm'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-900'
                          }`}
                        >
                          <Check className="w-3 h-3 shrink-0" />
                          Günaşırı İstiyor
                        </button>
                      </div>
                    </td>
                    {/* Personel Özel Aylık Hedef Saat */}
                    <td className="py-2.5 px-2.5 text-center bg-violet-50/25">
                      <input
                        type="number"
                        min={0}
                        max={360}
                        step={4}
                        placeholder="Varsayılan"
                        value={p.targetHours ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const num = raw === '' ? null : Math.max(0, Math.min(360, Number(raw)));
                          handleUpdateRow(p.id, { targetHours: num });
                        }}
                        title="Özel aylık hedef çalışma saati (Örn: 88). Boş bırakılırsa genel aylık hedef saat uygulanır."
                        className="w-24 px-2 py-1.5 text-xs font-mono tabular-nums font-bold text-center text-violet-950 bg-white border border-violet-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600"
                      />
                    </td>
                    {/* Personel Özel Hedef Fazla Mesai Saati */}
                    <td className="py-2.5 px-2.5 text-center bg-emerald-50/30">
                      <div className="inline-flex items-center justify-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={240}
                          step={4}
                          placeholder="Otomatik"
                          value={p.targetOvertimeHours ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const num =
                              raw === '' ? null : Math.max(0, Math.min(240, Number(raw)));
                            handleUpdateRow(p.id, {
                              targetOvertimeHours: num,
                              ...(num !== null && num > 0 ? { wantsOvertime: true } : {}),
                            });
                          }}
                          title="Personel için hedef fazla mesai saati (Örn: 16, 24, 32, 40). Girildiğinde sistem bu değere en yakın fazla mesaiyi verir."
                          className={`w-24 px-2 py-1.5 text-xs font-mono tabular-nums font-bold text-center rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                            p.targetOvertimeHours != null
                              ? 'text-emerald-950 bg-emerald-50 border-2 border-emerald-500 shadow-2xs'
                              : 'text-slate-800 bg-white border border-emerald-300'
                          }`}
                        />
                        {p.targetOvertimeHours != null && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateRow(p.id, { targetOvertimeHours: null })
                            }
                            className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Hedef fazla mesaiyi temizle (Otomatik dengelemeye dön)"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    {/* Maksimum 8 Saat Kesinti Sayısı (Sürücüleri 24 Saate Tamamlama İçin) */}
                    {!hideWorker8h16hColumn && (
                      <td className="py-2.5 px-2.5 text-center bg-cyan-50/30">
                        {p.primaryPool === 'ES_YSP' ? (
                          <div className="inline-flex items-center justify-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={15}
                              step={1}
                              placeholder="Eşit Dağıt"
                              value={p.max8HourTrimCount ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const num =
                                  raw === ''
                                    ? null
                                    : Math.max(0, Math.min(15, Math.floor(Number(raw))));
                                handleUpdateRow(p.id, { max8HourTrimCount: num });
                              }}
                              title="Sürücüleri 24 saate tamamlamak için bu sağlıkçıdan ayda maksimum kaç adet 8 saat kesileceği (Örn: 0 = Hiç kesilmesin, 1 = En fazla 1 kez, 2 = En fazla 2 kez). Boş bırakılanlara eşit dağıtılır."
                              className={`w-24 px-2 py-1.5 text-xs font-mono tabular-nums font-bold text-center rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600 ${
                                p.max8HourTrimCount != null
                                  ? 'text-cyan-950 bg-cyan-50 border-2 border-cyan-500 shadow-2xs'
                                  : 'text-slate-800 bg-white border border-cyan-300'
                              }`}
                            />
                            {p.max8HourTrimCount != null && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateRow(p.id, { max8HourTrimCount: null })
                                }
                                className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors cursor-pointer"
                                title="Maksimum 8 saat kesinti sınırını temizle (Eşit dağılıma dön)"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const nextMin16 = !p.driverMin16Hours;
                              handleUpdateRow(p.id, {
                                driverMin16Hours: nextMin16,
                                ...(nextMin16
                                  ? {
                                      wantsOvertime: false,
                                      overtimePriority: false,
                                      targetOvertimeHours: null,
                                    }
                                  : {}),
                              });
                            }}
                            title="Etkin olduğunda sürücüler arasında en az 16 saatlik nöbet bu sürücüye yazılır ve 16 saatlik nöbet eklenmemesi için fazla mesai yazılmaz"
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                              p.driverMin16Hours
                                ? 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white border-cyan-700 shadow-sm'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-cyan-50 hover:border-cyan-300 hover:text-cyan-900'
                            }`}
                          >
                            <Minimize2 className="w-3 h-3 shrink-0" />
                            {p.driverMin16Hours ? 'Min 16 Saat (Aktif)' : 'Min 16 Saat'}
                          </button>
                        )}
                      </td>
                    )}
                    {/* Fazla Mesai Toggle */}
                    <td className="py-2.5 px-2.5 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateRow(p.id, { wantsOvertime: !p.wantsOvertime })
                        }
                        className={`px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer whitespace-nowrap ${
                          p.wantsOvertime
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-400 hover:bg-emerald-200'
                            : 'bg-rose-100 text-rose-900 border-rose-300 hover:bg-rose-200'
                        }`}
                      >
                        {p.wantsOvertime ? 'FM İstiyor' : 'FM İstemiyor'}
                      </button>
                    </td>
                    {/* Ekstra FM Önceliği Toggle */}
                    <td className="py-2.5 px-2.5 text-center">
                      <button
                        type="button"
                        disabled={!p.wantsOvertime}
                        onClick={() =>
                          handleUpdateRow(p.id, { overtimePriority: !p.overtimePriority })
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all ${
                          !p.wantsOvertime
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                            : p.overtimePriority
                            ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs cursor-pointer hover:bg-amber-400'
                            : 'bg-white text-slate-600 border-slate-300 cursor-pointer hover:bg-amber-50'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            p.overtimePriority ? 'fill-slate-950 text-slate-950' : 'text-slate-400'
                          }`}
                        />
                        {p.overtimePriority ? 'Öncelikli' : 'Standart'}
                      </button>
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeletePerson(p.id)}
                        className="p-2 text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                        title="Personeli Sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-950 flex flex-wrap items-center gap-x-5 gap-y-1 font-medium">
          {!hideWorker8h16hColumn && (
            <>
              <span>• <strong>Maks. 8s Kesinti (Sağlıkçı):</strong> İşçi Sürücü açıkken sürücüleri 24 saate tamamlamak için sağlıkçılardan yapılacak 8'er saatlik kesintilerde kişiye özel üst sınır belirler. <strong>Yazmadığınız personellere eşit dağıtılır</strong>, sayı yazdığınız personellere ise <strong>maksimum yazdığınız sayı kadar</strong> kesinti yapılır (Örn: 0 yazarsanız hiç 8 saat kesilmez).</span>
              <span>• <strong>Min 16 Saat (Sürücü):</strong> Sürücüler için etkinleştirildiğinde, sürücüler arasında <strong>en az 16 saatlik nöbet</strong> o sürücüye yazılır ve ekstra 16 saatlik nöbet eklenmemesi için <strong>fazla mesai yazılmaz</strong>.</span>
            </>
          )}
          <span>• <strong>Destek Tercihi & Önceliği:</strong> Destek nöbetleri öncelikle <strong>Destek İstiyor</strong> seçilenler arasında dengeli paylaştırılır; <strong>Öncelikli Destek</strong> seçilen kişiye tamamı verilmez, mümkünse diğer destek isteyenlerden <strong>1 tık fazla</strong> olması yeterlidir.</span>
          <span>• <strong>Hedef FM (Saat):</strong> Personel için hedef fazla mesai (örn: 16, 24, 32, 40) girdiğinizde, algoritma o personele yazdığınız değere en yakın fazla mesaiyi verir.</span>
          <span>• <strong>Günaşırı Çalışmasın:</strong> Kesin kısıttır; seçili personele hiçbir koşulda günaşırı nöbet yazılmaz.</span>
          <span>• <strong>Minimum Günaşırı:</strong> Optimizasyon hedefidir; günaşırı sayısı mümkün olduğunca en aza indirilir, ancak fazla mesaileri eşit dağıtmak için gerekiyorsa günaşırı yazılabilir.</span>
          <span>• <strong>Günaşırı İstiyor:</strong> 3 günaşırıyı sorun etmeyen personeller içindir; listeyi kuralına göre döndürmek için günaşırı gerektiğinde öncelikle bu personeller kullanılır.</span>
          <span>• <strong>Tek Seçim Kuralı:</strong> Aynı personelde yalnız bir günaşırı tercihi aktif olabilir; birine tıklandığında diğerleri otomatik kapanır.</span>
        </div>
      </section>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onPrevStep}
          className="px-5 py-3 text-sm font-bold text-slate-700 bg-white border-2 border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          ← 1. Adım: Dönem & Saat Seçimi
        </button>
        <button
          type="button"
          onClick={onNextStep}
          className="px-6 py-3 text-sm font-bold text-white bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 rounded-xl shadow-md shadow-orange-500/20 transition-all cursor-pointer whitespace-nowrap"
        >
          3. Adım: Sabit SRC & Önceki Ay Görevlerine Geç →
        </button>
      </div>
    </div>
  );
};
