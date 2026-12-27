import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Text } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChecks, FormChoice, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import { inviteMember, removeMember, useBranches, useMembers } from './api';
import { inviteForm, inviteValues } from './forms';

export function TeamScreen() {
  const text = useText();
  const members = useMembers();
  const branches = useBranches();
  const form = useForm({ resolver: zodResolver(inviteForm), defaultValues: inviteValues });
  const role = useWatch({ control: form.control, name: 'role' });
  const invite = useChange(inviteMember, () => form.reset());
  const remove = useChange(removeMember);
  const submit = form.handleSubmit((input) => invite.mutate(input));
  const failure = invite.error ?? remove.error;
  const branchName = (id: string) => branches.data?.find((branch) => branch.id === id)?.location.name;

  return (
    <Screen hasHeader>
      <Title>{text('team.title')}</Title>
      <Loaded query={members}>
        {(data) =>
          data.length === 0 ? (
            <Hint>{text('team.none')}</Hint>
          ) : (
            data.map((member) => (
              <Card key={member.id}>
                <Heading>{member.name ?? member.phone}</Heading>
                <Text className="text-body text-ink">
                  {[
                    ...member.roles.map((held) => text(`role.${held}`)),
                    ...member.locationIds.map(branchName).filter(Boolean),
                  ].join(', ')}
                </Text>
                <Hint>{text(`team.${member.status}`)}</Hint>
                <RemoveButton
                  onPress={() => remove.mutate(member.id)}
                  busy={remove.isPending && remove.variables === member.id}
                />
              </Card>
            ))
          )
        }
      </Loaded>
      <FormProvider {...form}>
        <Heading>{text('team.invite')}</Heading>
        <Hint>{text('team.inviteAbout')}</Hint>
        <FormText
          name="phone"
          label="login.phone"
          hint="login.phoneHint"
          keyboardType="phone-pad"
          maxLength={20}
        />
        <FormChoice
          name="role"
          label="team.role"
          options={[
            { value: 'driver', label: text('role.driver') },
            { value: 'supplier_staff', label: text('role.supplier_staff') },
          ]}
        />
        {role === 'supplier_staff' ? (
          <FormChecks
            name="locationIds"
            label="team.branches"
            options={(branches.data ?? []).map(({ id, location }) => ({ value: id, label: location.name }))}
          />
        ) : null}
        {failure ? <Notice text={errorText(failure, text)} /> : null}
        <Button label={text('team.send')} onPress={() => void submit()} busy={invite.isPending} />
      </FormProvider>
    </Screen>
  );
}
