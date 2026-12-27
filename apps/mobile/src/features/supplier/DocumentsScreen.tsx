import {
  DOCUMENT_TYPES,
  type DocumentType,
  type DocumentView,
  formatDate,
  REQUIRED_DOCUMENTS,
  type SupplierView,
} from '@hm/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { pickPhoto } from '../../api/uploads';
import { Button } from '../../components/Button';
import { Card, Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import { usePreferences } from '../../stores/preferences';
import { canEdit, documentLink, sendDocument, useSupplier } from './api';

export function DocumentsScreen() {
  const text = useText();
  const supplier = useSupplier();
  return (
    <Screen hasHeader>
      <Title>{text('document.title')}</Title>
      <Hint>{text('document.about')}</Hint>
      <Loaded query={supplier}>
        {(data) => DOCUMENT_TYPES.map((type) => <DocumentCard key={type} type={type} supplier={data} />)}
      </Loaded>
    </Screen>
  );
}

function DocumentCard({ type, supplier }: { type: DocumentType; supplier: SupplierView }) {
  const text = useText();
  const calendar = usePreferences((state) => state.calendar);
  const [refused, setRefused] = useState(false);
  const send = useChange(async (source: 'camera' | 'library') => {
    const file = await pickPhoto(source);
    setRefused(file === 'refused');
    if (file && file !== 'refused') await sendDocument(type, file);
  });
  const open = useMutation({
    mutationFn: async (document: DocumentView) => Linking.openURL(await documentLink(document.id)),
  });
  const sent = supplier.documents.filter((document) => document.type === type);
  const needed = (REQUIRED_DOCUMENTS as readonly string[]).includes(type) && sent.length === 0;
  const failure = send.error ?? open.error;

  return (
    <Card>
      <Heading>{text(`document.${type}`)}</Heading>
      {needed ? <Notice text={text('document.needed')} /> : null}
      {sent.map((document) => (
        <LinkRow
          key={document.id}
          title={text('document.open')}
          detail={text('document.sentOn', {
            date: formatDate(new Date(document.uploadedAt), calendar, currentLanguage()),
          })}
          onPress={() => open.mutate(document)}
        />
      ))}
      {canEdit(supplier.status) ? (
        <View className="gap-2">
          <Button
            kind={needed ? 'main' : 'plain'}
            label={text('document.camera')}
            onPress={() => send.mutate('camera')}
            busy={send.isPending && send.variables === 'camera'}
            disabled={send.isPending}
          />
          <Button
            kind="plain"
            label={text('document.library')}
            onPress={() => send.mutate('library')}
            busy={send.isPending && send.variables === 'library'}
            disabled={send.isPending}
          />
        </View>
      ) : null}
      {refused ? <Notice text={text('document.permission')} /> : null}
      {failure ? <Notice text={errorText(failure, text)} /> : null}
    </Card>
  );
}
