import type { TranslationKey } from '@hm/shared';
import { Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { Choice, LANGUAGE_OPTIONS } from '../../components/Choice';
import { Screen } from '../../components/Screen';
import { useText } from '../../i18n';
import { usePreferences } from '../../stores/preferences';

const PROMISES: readonly TranslationKey[] = ['onboarding.compare', 'onboarding.verified', 'onboarding.pay'];

export function WelcomeScreen() {
  const text = useText();
  const { language, update } = usePreferences();
  return (
    <Screen
      action={
        <Button
          label={text('onboarding.start')}
          disabled={!language}
          onPress={() => void update({ onboarded: true })}
        />
      }
    >
      <Text accessibilityRole="header" className="text-title font-bold text-brand">
        {text('onboarding.title')}
      </Text>
      <View className="p-4 gap-3 rounded-card bg-panel">
        {PROMISES.map((key) => (
          <Text key={key} className="text-body text-ink">
            ✓ {text(key)}
          </Text>
        ))}
      </View>
      <Choice
        label={text('language.title')}
        value={language}
        options={LANGUAGE_OPTIONS}
        onChange={(chosen) => void update({ language: chosen })}
      />
    </Screen>
  );
}
