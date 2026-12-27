import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from '../../components/Button';
import { Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { canEdit, useBranches, useSupplier } from './api';

export function BranchesScreen() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const branches = useBranches();
  const status = useSupplier().data?.status;
  return (
    <Screen
      hasHeader
      action={
        status && canEdit(status) ? (
          <Button label={text('branch.new')} onPress={() => navigation.navigate('Branch', {})} />
        ) : null
      }
    >
      <Title>{text('branch.title')}</Title>
      <Loaded query={branches}>
        {(data) =>
          data.length === 0 ? (
            <Hint>{text('branch.none')}</Hint>
          ) : (
            data.map(({ id, location, pinVerified }) => (
              <LinkRow
                key={id}
                title={location.name}
                detail={text(pinVerified ? 'branch.pinVerified' : 'branch.pinWaiting')}
                onPress={() => navigation.navigate('Branch', { locationId: id })}
              />
            ))
          )
        }
      </Loaded>
    </Screen>
  );
}
