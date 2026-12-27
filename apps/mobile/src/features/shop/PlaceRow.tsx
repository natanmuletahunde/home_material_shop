import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { LinkRow } from '../../components/Layout';
import { readLocation } from '../../components/location';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePlace } from '../../stores/place';
import { useLoggedIn } from './api';

/** Where the goods should go. Without it, prices are shown without delivery. */
export function PlaceRow() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { place, choose } = usePlace();
  const loggedIn = useLoggedIn();
  const locate = useMutation({
    mutationFn: async () => choose({ label: text('place.here'), pin: await readLocation() }),
  });
  if (loggedIn) {
    return (
      <LinkRow
        title={place ? text('place.to', { place: place.label }) : text('place.choose')}
        detail={place ? undefined : text('place.why')}
        onPress={() => navigation.navigate('Addresses')}
      />
    );
  }
  return (
    <>
      <LinkRow
        title={place ? text('place.to', { place: place.label }) : text('place.choose')}
        detail={text('place.why')}
      />
      <Button
        kind="plain"
        label={text('branch.here')}
        onPress={() => locate.mutate()}
        busy={locate.isPending}
      />
      {locate.isError ? <Notice text={text('place.failed')} /> : null}
    </>
  );
}
