import { localText, type ProductView } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { currentLanguage, type Text, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useCatalogue, useCategories, useProposals } from './api';

/** Waits until the person stops typing, so that not every letter is sent. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

const itemName = ({ product }: ProductView) => {
  const name = localText(product.name, currentLanguage());
  return product.brand ? `${name} (${product.brand})` : name;
};

/** First step of selling something: the standard item, so that customers can compare (S-07). */
export function CatalogueScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Catalogue'>) {
  const text = useText();
  const { locationId } = route.params;
  const [typed, setTyped] = useState('');
  const items = useCatalogue(useSettled(typed.trim()));
  const categories = useCategories();
  const categoryName = (id: string) => {
    const found = categories.data?.find((category) => category.id === id);
    return found && localText(found.category.name, currentLanguage());
  };
  const sell = (productId: string) => navigation.navigate('NewOffer', { locationId, productId });

  return (
    <Screen hasHeader>
      <Title>{text('catalogue.title')}</Title>
      <TextField
        label={text('catalogue.search')}
        hint={text('catalogue.searchHint')}
        value={typed}
        onChangeText={setTyped}
        maxLength={100}
        autoCorrect={false}
      />
      <Loaded query={items}>
        {(data) =>
          data.length === 0 ? (
            <Hint>{text('catalogue.nothing')}</Hint>
          ) : (
            data.map((item) => (
              <LinkRow
                key={item.id}
                title={itemName(item)}
                detail={categoryName(item.product.categoryId)}
                onPress={() => sell(item.id)}
              />
            ))
          )
        }
      </Loaded>
      <MoreButton query={items} />
      <Heading>{text('catalogue.missing')}</Heading>
      <Button kind="plain" label={text('catalogue.propose')} onPress={() => navigation.navigate('Propose')} />
      <Proposals onSell={sell} />
    </Screen>
  );
}

const answer = ({ status, reason, mergedIntoId }: ProductView, text: Text): string => {
  if (mergedIntoId) return text('catalogue.merged');
  return [text(`catalogue.${status}`), reason].filter(Boolean).join(' – ');
};

function Proposals({ onSell }: { onSell(productId: string): void }) {
  const text = useText();
  const proposals = useProposals();
  if (!proposals.data?.length) return null;
  return (
    <>
      <Heading>{text('catalogue.mine')}</Heading>
      {proposals.data.map((item) => {
        const sellable = item.mergedIntoId ?? (item.status === 'ACTIVE' ? item.id : undefined);
        return (
          <LinkRow
            key={item.id}
            title={itemName(item)}
            detail={answer(item, text)}
            {...(sellable ? { onPress: () => onSell(sellable) } : {})}
          />
        );
      })}
      <MoreButton query={proposals} />
    </>
  );
}
