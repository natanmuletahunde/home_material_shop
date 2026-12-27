import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { type Photo, pickPhoto } from '../api/uploads';
import { useText } from '../i18n';
import { Button } from './Button';
import { Notice } from './TextField';

interface PhotoFieldProps {
  photos: readonly Photo[];
  onChange(photos: Photo[]): void;
  max: number;
}

/** Photos of goods or receipts. A tap on a photo removes it. */
export function PhotoField({ photos, onChange, max }: PhotoFieldProps) {
  const text = useText();
  const [refused, setRefused] = useState(false);
  const add = useMutation({
    mutationFn: async (source: 'camera' | 'library') => {
      const photo = await pickPhoto(source);
      setRefused(photo === 'refused');
      if (photo && photo !== 'refused') onChange([...photos, photo]);
    },
  });
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {photos.map((photo, index) => (
          <Pressable
            key={photo.uri}
            accessibilityRole="button"
            accessibilityLabel={text('photo.remove', { number: index + 1 })}
            onPress={() => onChange(photos.filter((item) => item !== photo))}
          >
            <Image source={{ uri: photo.uri }} style={{ width: 88, height: 88, borderRadius: 12 }} />
          </Pressable>
        ))}
      </View>
      {photos.length < max ? (
        <>
          <Button kind="plain" label={text('document.camera')} onPress={() => add.mutate('camera')} />
          <Button kind="plain" label={text('document.library')} onPress={() => add.mutate('library')} />
        </>
      ) : null}
      {refused ? <Notice text={text('document.permission')} /> : null}
      {add.error ? <Notice text={text('error.INTERNAL')} /> : null}
    </View>
  );
}
