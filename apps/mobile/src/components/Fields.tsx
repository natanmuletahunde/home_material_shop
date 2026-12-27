import { type CalendarKind, dayFromParts, formatDay, partsFromDay, type TranslationKey } from '@hm/shared';
import { useState } from 'react';
import { useController, useFormState } from 'react-hook-form';
import { Text, type TextInputProps, View } from 'react-native';
import { currentLanguage, useText } from '../i18n';
import { usePreferences } from '../stores/preferences';
import { Checkbox } from './Checkbox';
import { Choice } from './Choice';
import { Hint } from './Layout';
import { Notice, TextField } from './TextField';

/** Fields of the form around them (FormProvider). `name` is the path of the value, such as "licence.number". */
interface FieldProps {
  name: string;
  label: TranslationKey;
  /** Fills in placeholders of the label, such as the unit. */
  values?: Record<string, string | number>;
}

interface TextFieldProps extends FieldProps, Omit<TextInputProps, 'value' | 'onChangeText' | 'onBlur'> {
  hint?: TranslationKey;
  optional?: boolean;
}

export function FormText({ name, label, values, hint, optional, ...input }: TextFieldProps) {
  const text = useText();
  const { field, fieldState } = useController<Record<string, string>>({ name });
  return (
    <TextField
      label={optional ? `${text(label, values)} (${text('common.optional')})` : text(label, values)}
      hint={hint && text(hint)}
      error={fieldState.error ? text('form.check') : undefined}
      value={field.value ?? ''}
      onChangeText={field.onChange}
      onBlur={field.onBlur}
      {...input}
    />
  );
}

export function FormCheckbox({ name, label }: FieldProps) {
  const text = useText();
  const { field } = useController<Record<string, boolean>>({ name });
  return <Checkbox label={text(label)} checked={field.value ?? false} onChange={field.onChange} />;
}

export function FormChoice<T extends string>({
  name,
  label,
  options,
}: FieldProps & { options: ReadonlyArray<{ value: T; label: string }> }) {
  const text = useText();
  const { field, fieldState } = useController<Record<string, string>>({ name });
  return (
    <View className="gap-1">
      <Choice
        label={text(label)}
        value={(field.value as T | undefined) ?? null}
        options={options}
        onChange={field.onChange}
      />
      {fieldState.error ? <Notice text={text('form.check')} /> : null}
    </View>
  );
}

/** Several choices from a list, stored as an array. */
export function FormChecks<T extends string | number>({
  name,
  label,
  options,
}: FieldProps & { options: ReadonlyArray<{ value: T; label: string }> }) {
  const text = useText();
  const { field, fieldState } = useController<Record<string, T[]>>({ name });
  const chosen = field.value ?? [];
  return (
    <View accessibilityLabel={text(label)}>
      <Text className="text-small font-semibold text-ink">{text(label)}</Text>
      {options.map((option) => (
        <Checkbox
          key={option.value}
          label={option.label}
          checked={chosen.includes(option.value)}
          onChange={(on) =>
            field.onChange(on ? [...chosen, option.value] : chosen.filter((value) => value !== option.value))
          }
        />
      ))}
      {fieldState.error ? <Notice text={text('form.check')} /> : null}
    </View>
  );
}

const OTHER: Record<CalendarKind, CalendarKind> = { ETHIOPIAN: 'GREGORIAN', GREGORIAN: 'ETHIOPIAN' };

/** A day typed in the calendar the person uses, and shown in both so that a mix-up is noticed. */
export function FormDate({ name, label }: FieldProps) {
  const text = useText();
  const calendar = usePreferences((state) => state.calendar);
  const { field, fieldState } = useController<Record<string, string>>({ name });
  const [typed, setTyped] = useState(() => {
    const parts = field.value ? partsFromDay(field.value, calendar) : null;
    return {
      day: String(parts?.day ?? ''),
      month: String(parts?.month ?? ''),
      year: String(parts?.year ?? ''),
    };
  });
  function change(part: keyof typeof typed, value: string) {
    const next = { ...typed, [part]: value.replace(/\D/g, '') };
    setTyped(next);
    const parts = { day: Number(next.day), month: Number(next.month), year: Number(next.year) };
    field.onChange(dayFromParts(parts, calendar) ?? '');
  }
  const written = (kind: CalendarKind) => formatDay(field.value ?? '', kind, currentLanguage());
  const both = field.value ? `${written(calendar)} = ${written(OTHER[calendar])}` : null;
  return (
    <View className="gap-1">
      <Text className="text-small font-semibold text-ink">
        {`${text(label)} (${text(`date.${calendar}`)})`}
      </Text>
      <View className="flex-row gap-2">
        {(['day', 'month', 'year'] as const).map((part) => (
          <View key={part} className="flex-1">
            <TextField
              label={text(`date.${part}`)}
              value={typed[part]}
              onChangeText={(value) => change(part, value)}
              keyboardType="number-pad"
              maxLength={part === 'year' ? 4 : 2}
            />
          </View>
        ))}
      </View>
      {both ? <Hint>{both}</Hint> : fieldState.error ? <Notice text={text('date.invalid')} /> : null}
    </View>
  );
}

/** Shown next to the save button, because the marked field may be further up the page. */
export function FormProblems() {
  const text = useText();
  const { errors } = useFormState();
  return Object.keys(errors).length > 0 ? <Notice text={text('form.checkAll')} /> : null;
}
