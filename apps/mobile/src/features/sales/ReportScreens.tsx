import { formatMoney, formatQty, type ReportView, type Unit } from '@hm/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { useGet } from '../../api/queries';
import { Line } from '../../components/Info';
import { Hint, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { useWhen } from '../../components/when';
import { currentLanguage, type Text, useText } from '../../i18n';
import { ListTabs } from '../orders/OrdersScreen';
import { ReviewList } from '../orders/ReviewList';
import { useSupplier } from '../supplier/api';

const GROUPS = ['DAY', 'PRODUCT', 'LOCATION'] as const;
type Row = ReportView['rows'][number];

/** Sold and delivered goods of the last 30 days (S-13). */
export function SalesReportScreen() {
  const text = useText();
  const when = useWhen();
  const [groupBy, setGroupBy] = useState<(typeof GROUPS)[number]>('DAY');
  const report = useGet<ReportView>('/supplier/reports/sales', { groupBy });
  const money = (row: Row) => Number(row.salesSantim ?? 0);
  return (
    <Screen hasHeader>
      <Title>{text('report.title')}</Title>
      <Hint>{text('report.about')}</Hint>
      <ListTabs
        value={groupBy}
        options={GROUPS.map((value) => ({ value, label: text(`report.${value}`) }))}
        onChange={setGroupBy}
      />
      <Loaded query={report}>
        {({ rows }) => {
          if (rows.length === 0) return <Hint>{text('report.none')}</Hint>;
          const most = Math.max(...rows.map(money));
          return (
            <>
              <Line
                strong
                label={text('order.total')}
                value={formatMoney(
                  rows.reduce((sum, row) => sum + money(row), 0),
                  currentLanguage(),
                )}
              />
              {rows.map((row) => (
                <View key={JSON.stringify(row)} className="gap-1">
                  <Line
                    label={rowName(row, text, when.date)}
                    value={formatMoney(money(row), currentLanguage())}
                  />
                  <View className="h-2 rounded-full bg-panel">
                    <View
                      className="h-2 rounded-full bg-brand"
                      style={{ width: `${Math.max(2, (money(row) / most) * 100)}%` }}
                    />
                  </View>
                </View>
              ))}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function rowName(row: Row, text: Text, date: (at: string) => string): string {
  if (row.day) return date(`${row.day}T12:00:00Z`);
  if (row.location) return String(row.location);
  const name = String((currentLanguage() === 'am' ? row.productAm : row.product) ?? '');
  return `${name}: ${formatQty(Number(row.qty ?? 0))} ${text(`unit.${row.unit as Unit}`)}`;
}

/** What customers wrote about this shop, with the possibility to answer (S-14). */
export function ShopReviewsScreen() {
  const text = useText();
  const supplier = useSupplier();
  return (
    <Screen hasHeader>
      <Title>{text('review.title')}</Title>
      <Loaded query={supplier}>{({ id }) => <ReviewList supplierId={id} canReply />}</Loaded>
    </Screen>
  );
}
