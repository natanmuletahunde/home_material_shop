import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useRefetchOnFocus } from '../../api/queries';
import { LinkRow } from '../../components/Layout';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useSession } from '../../stores/session';
import { useNotices } from './api';

/** Points to messages that were not read yet. Nothing is shown when there are none. */
export function NoticeRow() {
  const loggedIn = useSession((state) => state.user !== null);
  return loggedIn ? <Unread /> : null;
}

function Unread() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const notices = useNotices();
  useRefetchOnFocus(notices.refetch);
  const unread = notices.data?.filter((notice) => !notice.read) ?? [];
  const [newest] = unread;
  if (!newest) return null;
  return (
    <LinkRow
      title={text('notices.new', { count: unread.length })}
      detail={newest.text}
      onPress={() => navigation.navigate('Notices')}
    />
  );
}
