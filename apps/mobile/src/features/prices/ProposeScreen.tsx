import { localText } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FormProvider, useForm } from 'react-hook-form';
import { errorCode, errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChoice, FormProblems, FormText } from '../../components/Fields';
import { Hint, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { proposeProduct, useCategories } from './api';
import { proposeForm, proposeValues } from './forms';

export function ProposeScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Propose'>) {
  const text = useText();
  const categories = useCategories();
  const form = useForm({ resolver: zodResolver(proposeForm), defaultValues: proposeValues });
  const send = useChange(proposeProduct, navigation.goBack);
  const submit = form.handleSubmit((input) => send.mutate(input));
  const known = errorCode(send.error) === 'ALREADY_EXISTS';

  return (
    <FormProvider {...form}>
      <Screen
        hasHeader
        action={
          <>
            <FormProblems />
            {send.error ? (
              <Notice text={known ? text('propose.exists') : errorText(send.error, text)} />
            ) : null}
            <Button label={text('propose.send')} onPress={() => void submit()} busy={send.isPending} />
          </>
        }
      >
        <Title>{text('catalogue.propose')}</Title>
        <Hint>{text('propose.about')}</Hint>
        <FormText name="name.en" label="propose.nameEn" hint="propose.nameHint" maxLength={300} />
        <FormText name="name.am" label="propose.nameAm" maxLength={300} />
        <FormText name="brand" label="propose.brand" optional maxLength={80} />
        <FormText
          name="searchWords"
          label="propose.words"
          hint="propose.wordsHint"
          optional
          maxLength={500}
        />
        <Loaded query={categories}>
          {(data) => (
            <FormChoice
              name="categoryId"
              label="propose.category"
              options={data.map(({ id, category }) => ({
                value: id,
                label: localText(category.name, currentLanguage()),
              }))}
            />
          )}
        </Loaded>
      </Screen>
    </FormProvider>
  );
}
