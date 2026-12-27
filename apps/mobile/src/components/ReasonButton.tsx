import { useState } from 'react';
import { View } from 'react-native';
import { useText } from '../i18n';
import { Button } from './Button';
import { TextField } from './TextField';

interface ReasonButtonProps {
  label: string;
  /** What the person should write. */
  question: string;
  onSend(reason: string): void;
  busy: boolean;
}

/** Opens a field for the reason first, so nothing serious happens with one tap. */
export function ReasonButton({ label, question, onSend, busy }: ReasonButtonProps) {
  const text = useText();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  if (!open) return <Button kind="plain" label={label} onPress={() => setOpen(true)} busy={busy} />;
  function send() {
    if (reason.trim().length < 2) setMissing(true);
    else onSend(reason.trim());
  }
  return (
    <View className="gap-2 p-4 rounded-card border border-stone-300">
      <TextField
        label={question}
        value={reason}
        onChangeText={setReason}
        maxLength={500}
        multiline
        error={missing && reason.trim().length < 2 ? text('form.check') : undefined}
      />
      <Button label={label} onPress={send} busy={busy} />
      <Button kind="plain" label={text('common.back')} onPress={() => setOpen(false)} />
    </View>
  );
}
