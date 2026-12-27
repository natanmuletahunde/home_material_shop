import {
  formatDate,
  formatMoney,
  formatQty,
  formatSpan,
  type OrderItemView,
  type TranslationKey,
  translate,
} from '@hm/shared';

export const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('en', key, params);
export const money = (santim: number) => formatMoney(santim, 'en');
/** Both calendars, because papers of a business carry one or the other. */
export const day = (at: string) =>
  `${formatDate(new Date(at), 'GREGORIAN', 'en')} (${formatDate(new Date(at), 'ETHIOPIAN', 'en')})`;
export const time = (at: string) =>
  new Date(at).toLocaleString('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
export const span = (from: string, to: string) =>
  `${formatDate(new Date(from), 'GREGORIAN', 'en')}, ${formatSpan(new Date(from), new Date(to), 'en')}`;
/** Codes such as UNDER_REVIEW as words. */
export const words = (code: string) => {
  const text = code.replaceAll('_', ' ').replaceAll('-', ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
export const itemText = (item: OrderItemView) =>
  `${formatQty(item.qty)} ${t(`unit.${item.unit}`)} ${item.name.en}`;
export const mapLink = ({ lat, lng }: { lat: number; lng: number }) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** "5 min ago". Older than a week: the date. */
export function ago(at: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(at).getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days <= 7) return days === 1 ? 'Yesterday' : `${days} days ago`;
  return formatDate(new Date(at), 'GREGORIAN', 'en');
}
