export interface AppUpdateItem {
  /** Unique ID — change/prepend a new item with a new ID to re-open the updates modal for users */
  id: string;
  /** Short, easy-to-read title */
  title: string;
  /** Brief plain-language explanation */
  description: string;
  /** ISO-8601 timestamp (used to show the "YENİ" badge for 2 days) */
  publishedAt: string;
  /** Formatted Turkish date & time shown beside the update */
  displayDateTime: string;
}

export const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
export const UPDATES_SEEN_STORAGE_KEY = 'bursa_112_seen_update_id';

/**
 * Her yeni özellik eklendiğinde en üste yeni bir madde (benzersiz `id`, tarih ve saat ile) eklenir.
 * Yeni güncelleme 2 gün (48 saat) boyunca otomatik olarak "YENİ" etiketi gösterir.
 */
export const APP_UPDATES: AppUpdateItem[] = [
  {
    id: '2026-12-31-weekend-undo-updates',
    title: 'Haftasonunu Eşit Dağıt, Geri/İleri Al ve Güncellemeler',
    description:
      'Nöbet listesine kural ihlali olmadan Cumartesi ve Pazar nöbetlerini eşitleyen "Haftasonunu Eşit Dağıt" butonu, tüm değişiklikler için sıralı Geri Al / İleri Al butonları ve bu Güncellemeler penceresi eklendi.',
    publishedAt: '2026-12-31T14:06:00+03:00',
    displayDateTime: '31.12.2026 14:06',
  },
  {
    id: '2026-12-31-dual-worker-swap',
    title: 'İşçi Sürücü Gündüz⇄Gece Değiştirme',
    description:
      'İkili 12 saatlik sistemde liste oluştuktan sonra kesintisiz 24 saat oluşturmadığı sürece işçi sürücüleri tek tıkla kendi aralarında değiştirebilirsiniz.',
    publishedAt: '2026-12-31T11:44:00+03:00',
    displayDateTime: '31.12.2026 11:44',
  },
  {
    id: '2026-12-30-worker-holiday-option',
    title: 'Resmi Tatilde İşçi Sürücü İzni',
    description:
      'İşçi sürücüler resmi tatil ve bayramlarda varsayılan olarak çalışmaz. Seçilen ayda tatil varsa her gün için ayrı ayrı çalışıp çalışmayacağını seçebilirsiniz.',
    publishedAt: '2026-12-30T17:40:00+03:00',
    displayDateTime: '30.12.2026 17:40',
  },
  {
    id: '2026-12-29-feedback-form',
    title: 'Geliştirme ve Geri Bildirim Formu',
    description:
      'Öneri ve hata bildirimlerinizi Ad Soyad alanıyla birlikte doğrudan uygulama içinden iletebilirsiniz.',
    publishedAt: '2026-12-29T19:14:00+03:00',
    displayDateTime: '29.12.2026 19:14',
  },
  {
    id: '2026-12-29-overtime-equalize',
    title: '12+12 Eşit Dağıt İyileştirmesi',
    description:
      '12+12 bölme butonları fazla mesaisi en yüksek olan personelden kesip en düşük olana aktaracak şekilde güncellendi.',
    publishedAt: '2026-12-29T16:30:00+03:00',
    displayDateTime: '29.12.2026 16:30',
  },
  {
    id: '2026-12-29-pdf-calendar',
    title: 'A4 Yatay Takvim PDF Çıktısı',
    description:
      'PDF çıktıları ay ismiyle, siyah-beyaz A4 yatay takvim düzeninde ve yalnızca personellerin ilk isimleriyle oluşturuluyor.',
    publishedAt: '2026-12-29T15:10:00+03:00',
    displayDateTime: '29.12.2026 15:10',
  },
  {
    id: '2026-12-29-dual-worker-days',
    title: '12 Saat İşçi Sürücü Günleri',
    description:
      'İkili 12 saatlik işçi sürücü çalışma günleri Salı, Çarşamba, Cuma ve Cumartesi olarak güncellendi.',
    publishedAt: '2026-12-29T13:20:00+03:00',
    displayDateTime: '29.12.2026 13:20',
  },
];

export const LATEST_UPDATE_ID = APP_UPDATES[0]?.id || '';

export function isUpdateNew(publishedAt: string, nowMs: number = Date.now()): boolean {
  const publishedMs = Date.parse(publishedAt);
  if (!Number.isFinite(publishedMs)) return false;
  return nowMs - publishedMs <= TWO_DAYS_MS;
}

export function getNewUpdatesCount(nowMs: number = Date.now()): number {
  return APP_UPDATES.filter((item) => isUpdateNew(item.publishedAt, nowMs)).length;
}

export function hasUnreadUpdates(): boolean {
  if (!LATEST_UPDATE_ID) return false;
  try {
    return localStorage.getItem(UPDATES_SEEN_STORAGE_KEY) !== LATEST_UPDATE_ID;
  } catch {
    return true;
  }
}

export function markLatestUpdateAsRead(): void {
  if (!LATEST_UPDATE_ID) return;
  try {
    localStorage.setItem(UPDATES_SEEN_STORAGE_KEY, LATEST_UPDATE_ID);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
