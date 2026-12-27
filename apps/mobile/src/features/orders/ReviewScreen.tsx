import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Hint, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { sendReview } from './api';

/** Stars and a few words about a finished order (C-19). */
export function ReviewScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Review'>) {
  const text = useText();
  const { partId, supplierName } = route.params;
  const [rating, setRating] = useState(0);
  const [words, setWords] = useState('');
  const send = useChange(sendReview, navigation.goBack);
  const input = { partId, rating, ...(words.trim() ? { text: words.trim() } : {}) };
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('review.send')}
            disabled={rating === 0}
            busy={send.isPending}
            onPress={() => send.mutate(input)}
          />
        </>
      }
    >
      <Title>{supplierName}</Title>
      <Hint>{text('review.about')}</Hint>
      <View className="flex-row gap-2 justify-center">
        {[1, 2, 3, 4, 5].map((star) => (
          <Pressable
            key={star}
            accessibilityRole="button"
            accessibilityLabel={text('review.stars', { count: star })}
            accessibilityState={{ selected: star === rating }}
            onPress={() => setRating(star)}
            className="w-14 h-14 items-center justify-center"
          >
            <Text className="text-[40px] leading-[48px] text-warn">{star <= rating ? '★' : '☆'}</Text>
          </Pressable>
        ))}
      </View>
      <TextField
        label={`${text('review.words')} (${text('common.optional')})`}
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={1000}
      />
    </Screen>
  );
}
