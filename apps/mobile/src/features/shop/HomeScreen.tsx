import { type CategoryView, localText } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, Text, View } from 'react-native';
import { useRefetchOnFocus } from '../../api/queries';
import { Icon, type IconName } from '../../components/Info';
import { Heading, Hint, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { NoticeRow } from '../messages/NoticeRow';
import { useMarketCategories, useShops } from './api';
import { PlaceRow } from './PlaceRow';
import { ShopRows } from './ShopsScreen';

const ICONS: ReadonlyArray<[RegExp, IconName]> = [
  [/cement/i, 'sack'],
  [/sand|gravel|aggregate|stone/i, 'grain'],
  [/block|brick/i, 'wall'],
  [/bar|steel|metal|iron/i, 'grid'],
  [/roof|sheet/i, 'home-roof'],
  [/wood|timber|door/i, 'door'],
  [/paint/i, 'format-paint'],
  [/pipe|plumb|water/i, 'pipe'],
  [/electr|cable/i, 'lightning-bolt'],
  [/tile|ceramic|floor/i, 'view-grid-outline'],
  [/nail|tool|hardware/i, 'hammer'],
];
const iconOf = ({ category }: CategoryView): IconName =>
  ICONS.find(([words]) => words.test(category.name.en))?.[1] ?? 'package-variant-closed';

/** Start of the shop (C-04). */
export function HomeScreen() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const shops = useShops();
  useRefetchOnFocus(shops.refetch);
  return (
    <Screen>
      <View className="p-4 gap-3 rounded-card bg-brand">
        <Text accessibilityRole="header" className="text-title font-bold text-white">
          {text('app.name')}
        </Text>
        <Text className="text-body text-white">{text('home.promise')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text('home.search')}
          onPress={() => navigation.navigate('Tabs', { screen: 'tabs.search' })}
          className="min-h-12 px-4 flex-row items-center gap-2 rounded-card bg-white active:opacity-80"
        >
          <Icon name="magnify" color="#57534E" />
          <Text className="text-body text-stone-600">{text('home.search')}</Text>
        </Pressable>
      </View>
      <NoticeRow />
      <PlaceRow />
      <Categories />
      <Heading>{text('home.shops')}</Heading>
      <ShopRows query={shops} />
    </Screen>
  );
}

function Categories() {
  const text = useText();
  const categories = useMarketCategories();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  return (
    <>
      <Title>{text('home.categories')}</Title>
      <Loaded query={categories}>
        {(list) => {
          const main = list.filter(({ category }) => !category.parentId);
          if (main.length === 0) return <Hint>{text('catalogue.nothing')}</Hint>;
          return (
            <View className="flex-row flex-wrap -m-1">
              {main.map((view) => {
                const name = localText(view.category.name, currentLanguage());
                return (
                  <View key={view.id} className="w-1/3 p-1">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={name}
                      onPress={() => navigation.navigate('Category', { categoryId: view.id })}
                      className="min-h-24 p-2 gap-1 items-center justify-center rounded-card bg-panel active:opacity-80"
                    >
                      <Icon name={iconOf(view)} size={32} />
                      <Text className="text-small text-center font-semibold text-ink">{name}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          );
        }}
      </Loaded>
    </>
  );
}
