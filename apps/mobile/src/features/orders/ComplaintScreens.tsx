import { COMPLAINT_TYPES, type ComplaintStatus, type ComplaintType, type ComplaintView } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import type { Photo } from '../../api/uploads';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { Badge, type Tone } from '../../components/Info';
import { Card, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { PhotoField } from '../../components/PhotoField';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { sendComplaint, sendMessage, useComplaint, useComplaints, useIsShop } from './api';

const TONE: Record<ComplaintStatus, Tone> = {
  OPEN: 'wait',
  AWAITING_SUPPLIER: 'wait',
  UNDER_REVIEW: 'busy',
  RESOLVED: 'good',
};

export function ComplaintsScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Complaints'>) {
  const text = useText();
  const complaints = useComplaints();
  useRefetchOnFocus(complaints.refetch);
  return (
    <Screen hasHeader>
      <Title>{text('complaint.list')}</Title>
      <Loaded query={complaints}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('complaint.none')}</Hint>
          ) : (
            <>
              {list.map((view) => (
                <LinkRow
                  key={view.id}
                  title={`${text(`complaint.${view.complaint.type}`)} · ${view.orderNumber}`}
                  detail={text(`complaint.status.${view.status}`)}
                  onPress={() => navigation.navigate('Complaint', { complaintId: view.id })}
                />
              ))}
              <MoreButton query={complaints} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

/** What is wrong, in words and photos (C-20). */
export function NewComplaintScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParams, 'NewComplaint'>) {
  const text = useText();
  const [type, setType] = useState<ComplaintType | null>(null);
  const [words, setWords] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const send = useChange(
    (kind: ComplaintType) =>
      sendComplaint({ supplierOrderId: route.params.partId, type: kind, text: words.trim() }, photos),
    ({ id }) => navigation.replace('Complaint', { complaintId: id }),
  );
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('complaint.send')}
            disabled={type === null || words.trim().length < 5}
            busy={send.isPending}
            onPress={() => type && send.mutate(type)}
          />
        </>
      }
    >
      <Title>{text('complaint.new')}</Title>
      <Hint>{text('complaint.about')}</Hint>
      <Choice
        label={text('complaint.what')}
        value={type}
        options={COMPLAINT_TYPES.map((value) => ({ value, label: text(`complaint.${value}`) }))}
        onChange={setType}
      />
      <TextField
        label={text('complaint.words')}
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={2000}
      />
      <PhotoField photos={photos} onChange={setPhotos} max={8} />
    </Screen>
  );
}

export function ComplaintScreen({ route }: NativeStackScreenProps<RootStackParams, 'Complaint'>) {
  const text = useText();
  const complaint = useComplaint(route.params.complaintId);
  return (
    <Screen hasHeader>
      <Loaded query={complaint}>{(view) => <Conversation key={view.messages.length} view={view} />}</Loaded>
      <Hint>{text('complaint.about')}</Hint>
    </Screen>
  );
}

function Conversation({ view }: { view: ComplaintView }) {
  const text = useText();
  const when = useWhen();
  const asShop = useIsShop();
  const [words, setWords] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const send = useChange(sendMessage);
  return (
    <>
      <Title>{text(`complaint.${view.complaint.type}`)}</Title>
      <Hint>{`${view.orderNumber} · ${view.supplierName}`}</Hint>
      <Badge tone={TONE[view.status]} text={text(`complaint.status.${view.status}`)} />
      {view.answerBy && asShop ? (
        <Notice text={text('order.answerBy', { when: when.full(view.answerBy) })} />
      ) : null}
      {view.decision ? (
        <Card>
          <Text className="text-body font-semibold text-ink">{text(`complaint.end.${view.decision}`)}</Text>
          <Text className="text-body text-ink">{view.outcome ?? ''}</Text>
        </Card>
      ) : null}
      {view.messages.map((message) => (
        <Card key={message.at}>
          <Hint>{`${text(whoWrote(message.role))} · ${when.full(message.at)}`}</Hint>
          <Text className="text-body text-ink">{message.text}</Text>
          <View className="flex-row flex-wrap gap-2">
            {message.photoUrls?.map((uri) => (
              <Image key={uri} source={{ uri }} style={{ width: 120, height: 120, borderRadius: 12 }} />
            ))}
          </View>
        </Card>
      ))}
      {view.status === 'RESOLVED' ? null : (
        <>
          <TextField
            label={text('complaint.answer')}
            value={words}
            onChangeText={setWords}
            multiline
            maxLength={2000}
          />
          <PhotoField photos={photos} onChange={setPhotos} max={8} />
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('complaint.sendAnswer')}
            disabled={words.trim().length === 0}
            busy={send.isPending}
            onPress={() => send.mutate({ id: view.id, text: words.trim(), photos })}
          />
        </>
      )}
    </>
  );
}

const whoWrote = (role: string) => {
  if (role === 'customer') return 'role.customer' as const;
  return role.startsWith('supplier_') ? ('role.supplier_owner' as const) : ('role.support' as const);
};
