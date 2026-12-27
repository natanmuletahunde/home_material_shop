import { formatDate, formatSpan, formatTime } from '@hm/shared';
import { currentLanguage } from '../i18n';
import { usePreferences } from '../stores/preferences';

/** Dates in the calendar of the person, and times on both clocks. */
export function useWhen() {
  const calendar = usePreferences((state) => state.calendar);
  const language = currentLanguage();
  const date = (at: string) => formatDate(new Date(at), calendar, language);
  const time = (at: string) => formatTime(new Date(at), language);
  return {
    date,
    time,
    full: (at: string) => `${date(at)}, ${time(at)}`,
    window: (start: string, end: string) =>
      `${date(start)}, ${formatSpan(new Date(start), new Date(end), language)}`,
  };
}
