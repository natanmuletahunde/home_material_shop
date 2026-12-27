import { type ProductCard as Card, formatMoney, localText } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Image, Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Info';
import { Hint, Loaded } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';

function ProductCard({ card }: { card: Card }) {
  const text = useText();
  const language = currentLanguage();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const name = localText(card.name, language);
  const price =
    card.fromPrice === undefined
      ? text('product.nobody')
      : text('product.from', {
          price: formatMoney(card.fromPrice, language),
          unit: text(`unit.${card.unit}`),
        });
  const sellers = card.offerCount > 0 ? text('product.sellers', { count: card.offerCount }) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, price, sellers].filter(Boolean).join(', ')}
      onPress={() => navigation.navigate('Product', { productId: card.id })}
      className="p-3 flex-row items-center gap-3 rounded-card border border-stone-300 active:opacity-80"
    >
      <View className="w-16 h-16 rounded-card bg-panel items-center justify-center overflow-hidden">
        {card.imageUrl ? (
          <Image source={{ uri: card.imageUrl }} style={{ width: 64, height: 64 }} />
        ) : (
          <Icon name="package-variant-closed" size={32} />
        )}
      </View>
      <View className="flex-1">
        <Text className="text-body font-semibold text-ink">{name}</Text>
        <Text className={`text-body ${card.offerCount > 0 ? 'text-brand font-semibold' : 'text-stone-600'}`}>
          {price}
        </Text>
        {sellers ? <Hint>{sellers}</Hint> : null}
      </View>
    </Pressable>
  );
}

export function ProductCards({ query }: { query: UseInfiniteQueryResult<Card[]> }) {
  const text = useText();
  return (
    <Loaded query={query}>
      {(cards) =>
        cards.length === 0 ? (
          <Hint>{text('catalogue.nothing')}</Hint>
        ) : (
          <View className="gap-2">
            {cards.map((card) => (
              <ProductCard key={card.id} card={card} />
            ))}
            <MoreButton query={query} />
          </View>
        )
      }
    </Loaded>
  );
}
