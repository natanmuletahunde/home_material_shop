import { type CalendarKind, formatDate, type Language, maskMobile } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { Button } from '../../components/Button';
import { Choice, LANGUAGE_OPTIONS } from '../../components/Choice';
import { LinkRow, RemoveButton } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePreferences } from '../../stores/preferences';
import { useSession } from '../../stores/session';
import { deleteAccount, logOut, logOutEverywhere, updateMe } from '../auth/api';
import { BusinessSummary } from '../supplier/BusinessSummary';
import { Invitations } from './Invitations';
import { ProfileLinks } from './ProfileLinks';

export function ProfileScreen() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { user, activeRole, setActiveRole } = useSession();
  const { language, calendar, update } = usePreferences();

  const change = useMutation({
    mutationFn: async (patch: { language?: Language; calendar?: CalendarKind }) => {
      await update(patch);
      if (user) await updateMe(patch);
    },
  });
  const leave = useMutation({ mutationFn: logOut });
  const leaveAll = useMutation({ mutationFn: logOutEverywhere });
  const erase = useMutation({ mutationFn: deleteAccount });
  const failure = change.error ?? leaveAll.error ?? erase.error;
  const ownsBusiness = user?.roles.some((grant) => grant.role === 'supplier_owner');

  return (
    <Screen>
      {user && activeRole === 'supplier_owner' ? <BusinessSummary /> : null}
      {user ? <Invitations /> : null}
      <Text accessibilityRole="header" className="text-title font-bold text-ink">
        {user ? user.name : text('tabs.profile')}
      </Text>
      <Text className="text-body text-stone-600">
        {user ? maskMobile(user.phone) : text('profile.guest')}
      </Text>
      {user ? null : <Button label={text('profile.login')} onPress={() => navigation.navigate('Phone')} />}
      {user && user.roles.length > 1 ? (
        <Choice
          label={text('profile.role')}
          value={activeRole}
          options={user.roles.map(({ role }) => ({ value: role, label: text(`role.${role}`) }))}
          onChange={(role) => void setActiveRole(role)}
        />
      ) : null}
      {user ? <ProfileLinks role={activeRole} /> : null}
      {user && !ownsBusiness ? (
        <LinkRow
          title={text('profile.sell')}
          detail={text('profile.sellAbout')}
          onPress={() => navigation.navigate('Business')}
        />
      ) : null}
      <Choice
        label={text('profile.language')}
        value={language}
        options={LANGUAGE_OPTIONS}
        onChange={(value) => change.mutate({ language: value })}
      />
      <Choice
        label={text('profile.calendar')}
        value={calendar}
        options={[
          { value: 'ETHIOPIAN', label: text('profile.ethiopian') },
          { value: 'GREGORIAN', label: text('profile.gregorian') },
        ]}
        onChange={(value) => change.mutate({ calendar: value })}
      />
      <Text className="text-body text-ink">
        {text('profile.today', { date: formatDate(new Date(), calendar, currentLanguage()) })}
      </Text>
      {failure ? <Notice text={errorText(failure, text)} /> : null}
      {user ? (
        <View className="gap-2">
          <Button
            kind="plain"
            label={text('profile.logout')}
            onPress={() => leave.mutate()}
            busy={leave.isPending}
          />
          <Button
            kind="plain"
            label={text('profile.logoutAll')}
            onPress={() => leaveAll.mutate()}
            busy={leaveAll.isPending}
          />
          <RemoveButton
            label="profile.delete"
            sure="profile.deleteSure"
            onPress={() => erase.mutate()}
            busy={erase.isPending}
          />
        </View>
      ) : null}
    </Screen>
  );
}
