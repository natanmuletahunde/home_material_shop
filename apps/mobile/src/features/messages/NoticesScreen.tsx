import type { NotificationView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, Text } from 'react-native';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { useWhen } from '../../components/when';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { markAllRead, markRead, useNotices } from './api';
import { openLink } from './links';

/** All messages, also those whose SMS or push message was missed (C-21). */
export function NoticesScreen() {
  const text = useText();
  const notices = useNotices();
  useRefetchOnFocus(notices.refetch);
  const readAll = useChange(markAllRead);
  return (
    <Screen hasHeader>
      <Title>{text('notices.title')}</Title>
      <Loaded query={notices}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('notices.none')}</Hint>
          ) : (
            <>
              {list.some((notice) => !notice.read) ? (
                <Button
                  kind="plain"
                  label={text('notices.readAll')}
                  busy={readAll.isPending}
                  onPress={() => readAll.mutate()}
                />
              ) : null}
              {list.map((notice) => (
                <NoticeLine key={notice.id} notice={notice} />
              ))}
              <MoreButton query={notices} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

function NoticeLine({ notice }: { notice: NotificationView }) {
  const text = useText();
  const when = useWhen();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const read = useChange(markRead);
  function open() {
    if (!notice.read) read.mutate(notice.id);
    if (notice.link) void openLink(notice.link, navigation);
  }
  const state = notice.read ? '' : `${text('notices.unread')}, `;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${state}${notice.title}, ${notice.text}`}
      onPress={open}
      className={`p-4 gap-1 rounded-card border active:opacity-80 ${notice.read ? 'border-stone-300' : 'border-brand bg-panel'}`}
    >
      <Text className={`text-body text-ink ${notice.read ? '' : 'font-bold'}`}>{notice.title}</Text>
      <Text className="text-body text-ink">{notice.text}</Text>
      <Hint>{when.full(notice.at)}</Hint>
    </Pressable>
  );
}
