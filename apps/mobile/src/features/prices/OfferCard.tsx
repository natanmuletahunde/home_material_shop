import {
  formatDate,
  formatMoney,
  formatQty,
  formatTime,
  isLowStock,
  localText,
  type OfferView,
  offerState,
} from '@hm/shared';

import { Pressable, Text } from 'react-native';

import { Hint } from '../../components/Layout';
import { currentLanguage, type Text as TextFunction, useText } from '../../i18n';
import { usePreferences } from '../../stores/preferences';

/** Colour repeats what the words say, for people who only glance at the list. */
const TONE = {
  VALID: 'text-stone-600',
  EXPIRING: 'text-warn',
  EXPIRED: 'text-danger',
  INACTIVE: 'text-stone-600',
} as const;

function stockText({ offer, stock }: OfferView, text: TextFunction): string {
  if (!stock) return text('offer.notCounted');
  const values = { qty: formatQty(stock.available), unit: text(`unit.${offer.unit}`) };
  return text(isLowStock(stock) ? 'offer.low' : 'offer.free', values);
}

export function useOfferTexts(view: OfferView) {
  const text = useText();
  const calendar = usePreferences((state) => state.calendar);
  const language = currentLanguage();
  const until = new Date(view.validUntil);
  const state = offerState(view, new Date());
  const { price, unit, vatRateBp } = view.offer;
  return {
    state,
    name: localText(view.productName, language),
    price: text('offer.per', { price: formatMoney(price, language), unit: text(`unit.${unit}`) }),
    vat: text(vatRateBp > 0 ? 'offer.withVat' : 'offer.withoutVat'),
    status: text(`offer.state.${state}`, {
      until: `${formatDate(until, calendar, language)}, ${formatTime(until, language)}`,
    }),
    stock: stockText(view, text),
    hidden: view.hidden ? text('offer.hidden', { reason: view.hiddenReason ?? '-' }) : null,
  };
}

/** One line of the price list: what it costs, whether it can be ordered, and what is left. */
export function OfferCard({ view, onPress }: { view: OfferView; onPress(): void }) {
  const shown = useOfferTexts(view);
  const low = view.stock && isLowStock(view.stock);
  const spoken = [shown.name, shown.price, shown.status, shown.stock, shown.hidden].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken.join(', ')}
      onPress={onPress}
      className="px-4 py-3 gap-1 rounded-card border border-stone-300 active:opacity-80"
    >
      <Text className="text-body font-semibold text-ink">{shown.name}</Text>
      <Text className="text-body text-ink">{shown.price}</Text>
      <Hint>{shown.vat}</Hint>
      <Text className={`text-small ${TONE[shown.state]}`}>{shown.status}</Text>
      <Text className={`text-small ${low ? 'text-warn' : 'text-stone-600'}`}>{shown.stock}</Text>
      {shown.hidden ? <Text className="text-small text-danger">{shown.hidden}</Text> : null}
    </Pressable>
  );
}
