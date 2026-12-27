import { localText, PRODUCT_SORTS } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Checkbox } from '../../components/Checkbox';
import { Choice } from '../../components/Choice';
import { Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePlace } from '../../stores/place';
import { useMarketCategories, useProducts } from './api';
import { ProductCards } from './ProductCards';

/** Waits until the person stops typing, so that not every letter is sent. */
export function useSettled<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Search in all goods (C-06). */
export function SearchScreen() {
  const text = useText();
  const place = usePlace((state) => state.place);
  const [typed, setTyped] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState<(typeof PRODUCT_SORTS)[number]>('RELEVANCE');
  const q = useSettled(typed.trim());
  const products = useProducts({
    sort,
    ...(q ? { q } : {}),
    ...(availableOnly ? { availableOnly: 'true' } : {}),
  });
  const sorts = PRODUCT_SORTS.filter((value) => value !== 'DISTANCE' || place);
  return (
    <Screen>
      <Title>{text('tabs.search')}</Title>
      <TextField
        label={text('catalogue.search')}
        hint={text('catalogue.searchHint')}
        value={typed}
        onChangeText={setTyped}
        maxLength={100}
        autoCorrect={false}
        returnKeyType="search"
      />
      <Checkbox label={text('search.available')} checked={availableOnly} onChange={setAvailableOnly} />
      <ProductCards query={products} />
      <Choice
        label={text('search.sort')}
        value={sort}
        options={sorts.map((value) => ({ value, label: text(`search.${value}`) }))}
        onChange={setSort}
      />
    </Screen>
  );
}

/** Goods of one category (C-07). */
export function CategoryScreen({ route }: NativeStackScreenProps<RootStackParams, 'Category'>) {
  const { categoryId } = route.params;
  const categories = useMarketCategories();
  const products = useProducts({ categoryId, sort: 'RELEVANCE' });
  const category = categories.data?.find((view) => view.id === categoryId)?.category;
  return (
    <Screen hasHeader>
      <Title>{category ? localText(category.name, currentLanguage()) : ' '}</Title>
      <ProductCards query={products} />
    </Screen>
  );
}
