import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import { Button } from '../../components/Button';
import { Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';

/** Guests can look at everything, but need an account for their own things. */
export function LoginFirst({ title }: { title: string }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  return (
    <Screen>
      <Title>{title}</Title>
      <Text className="text-body text-stone-600">{text('login.first')}</Text>
      <Button label={text('profile.login')} onPress={() => navigation.navigate('Phone')} />
    </Screen>
  );
}
