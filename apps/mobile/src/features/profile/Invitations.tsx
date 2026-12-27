import type { InvitationView } from '@hm/shared';
import { useMutation } from '@tanstack/react-query';
import { errorText } from '../../api/errors';
import { Button } from '../../components/Button';
import { Card, Heading } from '../../components/Layout';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import { answerInvitation, useInvitations } from '../supplier/api';

/** Nobody works for a supplier in the app without agreeing to it here. */
export function Invitations() {
  const invitations = useInvitations(true);
  return invitations.data?.map((invitation) => <Invitation key={invitation.id} invitation={invitation} />);
}

function Invitation({ invitation }: { invitation: InvitationView }) {
  const text = useText();
  const answer = useMutation({ mutationFn: (accept: boolean) => answerInvitation(invitation.id, accept) });
  const { supplierName: supplier, role } = invitation;
  return (
    <Card>
      <Heading>{text('invitation.title', { supplier, role: text(`role.${role}`) })}</Heading>
      <Button
        label={text('invitation.accept')}
        onPress={() => answer.mutate(true)}
        busy={answer.isPending && answer.variables}
        disabled={answer.isPending}
      />
      <Button
        kind="plain"
        label={text('invitation.decline')}
        onPress={() => answer.mutate(false)}
        disabled={answer.isPending}
      />
      {answer.error ? <Notice text={errorText(answer.error, text)} /> : null}
    </Card>
  );
}
