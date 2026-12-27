import { StationWorkspaceData } from '../types/models';

export const DEFAULT_WORKSPACE_DATA: StationWorkspaceData = {
  settings: {
    year: 2026,
    month: 10, // Ekim 2026
    requiredHours: 176,
  },
  personnel: [
    // E.S. / YSP Havuzu (Sağlık Personeli)
    {
      id: 'p-1',
      name: 'Mustafa AKIN',
      title: 'AABT',
      primaryPool: 'ES_YSP',
      canES: true,
      canYSP: true,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: true,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-2',
      name: 'Muhammed KAYA',
      title: 'AABT',
      primaryPool: 'ES_YSP',
      canES: true,
      canYSP: true,
      canSRC: false,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-3',
      name: 'Ayşen TUNA',
      title: 'ATT',
      primaryPool: 'ES_YSP',
      canES: false,
      canYSP: true,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-4',
      name: 'Zeynep DEMİR',
      title: 'AABT',
      primaryPool: 'ES_YSP',
      canES: true,
      canYSP: true,
      canSRC: false,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-5',
      name: 'Burak YILMAZ',
      title: 'AABT',
      primaryPool: 'ES_YSP',
      canES: true,
      canYSP: true,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-6',
      name: 'Elif ÇELİK',
      title: 'AABT',
      primaryPool: 'ES_YSP',
      canES: true,
      canYSP: true,
      canSRC: false,
      wantsOvertime: false,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-7',
      name: 'Emre ŞAHİN',
      title: 'ATT',
      primaryPool: 'ES_YSP',
      canES: false,
      canYSP: true,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-8',
      name: 'Selin ARSLAN',
      title: 'ATT',
      primaryPool: 'ES_YSP',
      canES: false,
      canYSP: true,
      canSRC: false,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    // SRC Havuzu (Sürücü Havuzu)
    {
      id: 'p-9',
      name: 'Abdullah İŞCEN',
      title: 'ATT',
      primaryPool: 'SRC',
      canES: false,
      canYSP: false,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: true,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-10',
      name: 'Hasan ÖZTÜRK',
      title: 'ATT',
      primaryPool: 'SRC',
      canES: false,
      canYSP: true,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-11',
      name: 'Kadir KORKMAZ',
      title: 'ATT',
      primaryPool: 'SRC',
      canES: false,
      canYSP: false,
      canSRC: true,
      wantsOvertime: true,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
    {
      id: 'p-12',
      name: 'Serkan POLAT',
      title: 'AABT',
      primaryPool: 'SRC',
      canES: false,
      canYSP: true,
      canSRC: true,
      wantsOvertime: false,
      overtimePriority: false,
      avoidEveryOtherDay: false,
      minimizeEveryOtherDay: false,
    },
  ],
  previousDuties: [
    {
      id: 'prev-1',
      personId: 'p-2', // Muhammed KAYA
      date: '2026-09-30',
      hours: 24,
      startTime: '09:00',
    },
    {
      id: 'prev-2',
      personId: 'p-6', // Elif ÇELİK
      date: '2026-09-30',
      hours: 24,
      startTime: '09:00',
    },
    {
      id: 'prev-3',
      personId: 'p-10', // Hasan ÖZTÜRK
      date: '2026-09-30',
      hours: 24,
      startTime: '09:00',
    },
  ],
  fixedSRC: [
    {
      id: 'fsrc-1',
      personId: 'p-9', // Abdullah İŞCEN
      date: '2026-10-01',
      hours: 24,
      startTime: '09:00',
      endTime: '09:00',
    },
    {
      id: 'fsrc-2',
      personId: 'p-9', // Abdullah İŞCEN
      date: '2026-10-04',
      hours: 24,
      startTime: '09:00',
      endTime: '09:00',
    },
    {
      id: 'fsrc-3',
      personId: 'p-9', // Abdullah İŞCEN
      date: '2026-10-07',
      hours: 24,
      startTime: '09:00',
      endTime: '09:00',
    },
    {
      id: 'fsrc-4',
      personId: 'p-9', // Abdullah İŞCEN
      date: '2026-10-09',
      hours: 24,
      startTime: '09:00',
      endTime: '09:00',
    },
  ],
  leaves: [
    {
      id: 'lv-1',
      personId: 'p-3', // Ayşen TUNA: 10 Ekim - 15 Ekim (15 Ekim işe dönüş)
      startDate: '2026-10-10',
      returnDate: '2026-10-15',
    },
  ],
  trainings: [
    {
      id: 'tr-1',
      personId: 'p-4', // Zeynep DEMİR: 15-18 Ekim eğitim (14 Ekim 24 saat nöbet yasak)
      startDate: '2026-10-15',
      endDate: '2026-10-18',
      description: 'İleri Yaşam Desteği (İYD) Eğitimi',
    },
  ],
  preferences: [
    {
      id: 'pref-1',
      personId: 'p-1', // Mustafa AKIN: 3 Ekim nöbet istiyor
      date: '2026-10-03',
      type: 'WANT',
    },
    {
      id: 'pref-2',
      personId: 'p-1', // Mustafa AKIN: 5 Ekim nöbet istiyor
      date: '2026-10-05',
      type: 'WANT',
    },
    {
      id: 'pref-3',
      personId: 'p-2', // Muhammed KAYA: 5 Ekim nöbet istemiyor
      date: '2026-10-05',
      type: 'DONT_WANT',
    },
    {
      id: 'pref-4',
      personId: 'p-2', // Muhammed KAYA: 6 Ekim nöbet istemiyor
      date: '2026-10-06',
      type: 'DONT_WANT',
    },
    {
      id: 'pref-5',
      personId: 'p-2', // Muhammed KAYA: 18 Ekim nöbet istemiyor
      date: '2026-10-18',
      type: 'DONT_WANT',
    },
    {
      id: 'pref-6',
      personId: 'p-2', // Muhammed KAYA: 19 Ekim nöbet istemiyor
      date: '2026-10-19',
      type: 'DONT_WANT',
    },
  ],
  workModels: [],
  conflictPairs: [
    {
      id: 'cp-1',
      person1: 'p-1', // Mustafa AKIN
      person2: 'p-2', // Muhammed KAYA
    },
  ],
};
