import {
  fixedFactor,
  fixedVolumeLitres,
  fixedWeightGrams,
  localText,
  type OfferPatch,
  type OfferView,
  type Unit,
} from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ReactNode } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { errorCode, errorText, refusedFields } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChoice, FormProblems, FormText } from '../../components/Fields';
import { Card, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, type Text, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useSession } from '../../stores/session';
import { useSupplier } from '../supplier/api';
import { createOffer, updateOffer, useCategories, useOffer, useProduct } from './api';
import {
  newOfferValues,
  type OfferCategory,
  type OfferTerms,
  type OfferValues,
  offerForm,
  offerValues,
} from './forms';
import { useOfferTexts } from './OfferCard';

/** Only the owner may see the business record, which says whether VAT may be charged. */
function useVatRegistration() {
  const owner = useSession((state) => state.activeRole === 'supplier_owner');
  const supplier = useSupplier(owner);
  return { ready: !owner || supplier.data !== undefined, registered: supplier.data?.profile.vatRegistered };
}

export function NewOfferScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'NewOffer'>) {
  const { locationId, productId } = route.params;
  const product = useProduct(productId);
  const categories = useCategories();
  const vat = useVatRegistration();
  const save = useChange(
    (terms: OfferTerms) => createOffer({ ...terms, productId, locationId }),
    () => navigation.popTo('Tabs', { screen: 'tabs.prices' }),
  );
  const found = categories.data?.find(({ id }) => id === product.data?.product.categoryId);
  const firstUnit = found?.category.sellingUnits[0];
  if (!product.data || !found || !firstUnit || !vat.ready) {
    return (
      <Screen hasHeader>
        <Loaded query={product}>{() => <Loaded query={categories}>{() => null}</Loaded>}</Loaded>
      </Screen>
    );
  }
  return (
    <OfferForm
      title={localText(product.data.product.name, currentLanguage())}
      category={found.category}
      values={newOfferValues(firstUnit, vat.registered)}
      isNew
      vatRegistered={vat.registered}
      onSave={save.mutate}
      busy={save.isPending}
      error={save.error}
    />
  );
}

export function OfferScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Offer'>) {
  const offer = useOffer(route.params.offerId);
  const vat = useVatRegistration();
  if (!offer.data || !vat.ready) {
    return (
      <Screen hasHeader>
        <Loaded query={offer}>{() => null}</Loaded>
      </Screen>
    );
  }
  return <EditOffer view={offer.data} vatRegistered={vat.registered} navigation={navigation} />;
}

const PACK = ['comparisonFactor', 'weightGramsPerUnit', 'volumeLitresPerUnit', 'minQty', 'stepQty'] as const;

/** The price is always sent, because whoever saves has just seen it. The rest only when it changed. */
function changes({ offer, stock }: OfferView, terms: OfferTerms): OfferPatch {
  const patch: OfferPatch = { price: terms.price, vatRateBp: terms.vatRateBp };
  for (const field of PACK) if (terms[field] !== offer[field]) patch[field] = terms[field];
  if (terms.stockMode !== offer.stockMode) patch.stockMode = terms.stockMode;
  if (terms.lowStock !== undefined && terms.lowStock !== (stock?.lowStock ?? 0)) {
    patch.lowStock = terms.lowStock;
  }
  return patch;
}

function EditOffer({
  view,
  vatRegistered,
  navigation,
}: Pick<NativeStackScreenProps<RootStackParams, 'Offer'>, 'navigation'> & {
  view: OfferView;
  vatRegistered: boolean | undefined;
}) {
  const text = useText();
  const shown = useOfferTexts(view);
  const save = useChange(updateOffer, navigation.goBack);
  const change = useChange(updateOffer);
  const { unit } = view.offer;
  return (
    <OfferForm
      title={shown.name}
      category={{ comparisonUnit: view.comparisonUnit, sellingUnits: [unit] }}
      values={offerValues(view)}
      vatRegistered={vatRegistered}
      onSave={(terms) => save.mutate({ id: view.id, patch: changes(view, terms) })}
      busy={save.isPending}
      error={save.error ?? change.error}
      footer={
        <Button
          kind="plain"
          label={text(view.active ? 'offer.stop' : 'offer.start')}
          onPress={() => change.mutate({ id: view.id, patch: { active: !view.active } })}
          busy={change.isPending}
        />
      }
    >
      <Card>
        <Hint>{shown.status}</Hint>
        {shown.hidden ? <Notice text={shown.hidden} /> : null}
      </Card>
      {view.stock ? (
        <LinkRow
          title={text('stock.title')}
          detail={shown.stock}
          onPress={() => navigation.navigate('Stock', { offerId: view.id })}
        />
      ) : null}
    </OfferForm>
  );
}

function failureText(error: unknown, text: Text): string {
  if (errorCode(error) === 'ALREADY_EXISTS') return text('offer.exists');
  if (refusedFields(error).includes('vatRateBp')) return text('offer.vatRefused');
  return errorText(error, text);
}

interface OfferFormProps {
  title: string;
  category: OfferCategory;
  values: OfferValues;
  isNew?: boolean;
  vatRegistered: boolean | undefined;
  onSave(terms: OfferTerms): void;
  busy: boolean;
  error: unknown;
  children?: ReactNode;
  footer?: ReactNode;
}

function OfferForm({
  title,
  category,
  values,
  isNew = false,
  vatRegistered,
  onSave,
  busy,
  error,
  children,
  footer,
}: OfferFormProps) {
  const text = useText();
  const form = useForm({ resolver: zodResolver(offerForm(category)), defaultValues: values });
  const [unit, stockMode] = useWatch({ control: form.control, name: ['unit', 'stockMode'] });
  const submit = form.handleSubmit((terms) => onSave(terms));
  const unitName = text(`unit.${unit}`);
  return (
    <FormProvider {...form}>
      <Screen
        hasHeader
        action={
          <>
            <FormProblems />
            {error ? <Notice text={failureText(error, text)} /> : null}
            <Button label={text('offer.save')} onPress={() => void submit()} busy={busy} />
          </>
        }
      >
        <Title>{title}</Title>
        {children}
        {isNew && category.sellingUnits.length > 1 ? (
          <FormChoice
            name="unit"
            label="offer.unit"
            options={category.sellingUnits.map((value) => ({ value, label: text(`unit.${value}`) }))}
          />
        ) : null}
        <FormText
          name="price"
          label="offer.price"
          values={{ unit: unitName }}
          hint="offer.priceHint"
          keyboardType="decimal-pad"
          maxLength={14}
        />
        {vatRegistered === false ? null : (
          <FormChoice
            name="vatRateBp"
            label="offer.vat"
            options={(['1500', '0'] as const).map((value) => ({ value, label: text(`offer.vat.${value}`) }))}
          />
        )}
        <PackFields unit={unit} comparisonUnit={category.comparisonUnit} />
        <FormChoice
          name="stockMode"
          label="offer.stockMode"
          options={(['COUNTED', 'CONFIRM_ON_ORDER'] as const).map((value) => ({
            value,
            label: text(`offer.${value}`),
          }))}
        />
        {stockMode === 'COUNTED' ? (
          <>
            {isNew ? <QtyField name="openingStock" label="offer.openingStock" unit={unitName} /> : null}
            <QtyField name="lowStock" label="offer.lowStock" unit={unitName} optional />
          </>
        ) : null}
        {footer}
      </Screen>
    </FormProvider>
  );
}

function QtyField({
  unit,
  ...field
}: {
  name: string;
  label: 'offer.openingStock' | 'offer.lowStock' | 'offer.minQty' | 'offer.stepQty';
  unit: string;
  optional?: boolean;
}) {
  return <FormText {...field} values={{ unit }} keyboardType="decimal-pad" maxLength={11} />;
}

/** Asks only for what does not already follow from the unit. */
function PackFields({ unit, comparisonUnit }: { unit: Unit; comparisonUnit: Unit }) {
  const text = useText();
  const unitName = text(`unit.${unit}`);
  const values = { unit: unitName, comparison: text(`unit.${comparisonUnit}`) };
  const needsVolume = unit === 'TRUCKLOAD' || comparisonUnit === 'M3';
  const calculated =
    fixedFactor({ unit, weightGramsPerUnit: 1, volumeLitresPerUnit: 1 }, comparisonUnit) !== undefined;
  return (
    <>
      <QtyField name="minQty" label="offer.minQty" unit={unitName} />
      <QtyField name="stepQty" label="offer.stepQty" unit={unitName} />
      {fixedWeightGrams(unit) === undefined ? (
        <FormText
          name="weightGramsPerUnit"
          label="offer.weight"
          values={values}
          hint="offer.weightHint"
          keyboardType="decimal-pad"
          maxLength={10}
        />
      ) : null}
      {fixedVolumeLitres(unit) === undefined ? (
        <FormText
          name="volumeLitresPerUnit"
          label="offer.volume"
          values={values}
          hint="vehicle.litresHint"
          optional={!needsVolume}
          keyboardType="number-pad"
          maxLength={5}
        />
      ) : null}
      {calculated ? null : (
        <FormText
          name="comparisonFactor"
          label="offer.factor"
          values={values}
          hint="offer.factorHint"
          keyboardType="decimal-pad"
          maxLength={10}
        />
      )}
    </>
  );
}
