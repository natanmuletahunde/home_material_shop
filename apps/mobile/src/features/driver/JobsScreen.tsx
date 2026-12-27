import type { DeliveryStatus, DeliveryView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, Text } from 'react-native';
import { useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Badge, type Tone } from '../../components/Info';
import { Card, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { NoticeRow } from '../messages/NoticeRow';
import { useDoneJobs, useJobs } from './api';
import { statusNow, useOutbox } from './outbox';

export const JOB_TONE: Record<DeliveryStatus, Tone> = {
  ASSIGNED: 'wait',
  LOADED: 'busy',
  ON_THE_WAY: 'busy',
  ARRIVED: 'busy',
  DELIVERED: 'good',
  FAILED: 'bad',
};

/** What the driver has to deliver, the next one first (D-01). */
export function JobsScreen() {
  const text = useText();
  const jobs = useJobs();
  const entries = useOutbox((state) => state.entries);
  useRefetchOnFocus(jobs.refetch);
  return (
    <Screen>
      <Title>{text('tabs.jobs')}</Title>
      <NoticeRow />
      <Outbox />
      <Loaded query={jobs}>
        {({ items, saved }) => {
          const open = items
            .filter((job) => !['DELIVERED', 'FAILED'].includes(statusNow(job, entries)))
            // What is already on the truck comes first.
            .sort(
              (a, b) =>
                Number(statusNow(a, entries) === 'ASSIGNED') - Number(statusNow(b, entries) === 'ASSIGNED') ||
                a.windowStart.localeCompare(b.windowStart),
            );
          return (
            <>
              {saved ? <Notice text={text('job.savedList')} /> : null}
              {open.length === 0 ? <Hint>{text('job.none')}</Hint> : null}
              {open.map((job) => (
                <JobCard key={job.id} job={job} status={statusNow(job, entries)} />
              ))}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

/** What was done without a connection, and what the server did not accept. */
function Outbox() {
  const text = useText();
  const { entries, flush, remove } = useOutbox();
  const waiting = entries.filter((entry) => !entry.problem);
  const refused = entries.filter((entry) => entry.problem);
  return (
    <>
      {waiting.length > 0 ? (
        <Card>
          <Text className="text-body text-ink">{text('job.waiting', { count: waiting.length })}</Text>
          <Button kind="plain" label={text('job.sendNow')} onPress={() => void flush()} />
        </Card>
      ) : null}
      {refused.map((entry) => (
        <Card key={entry.clientEventId}>
          <Notice text={text('job.refused', { reason: text(`error.${entry.problem ?? 'INTERNAL'}`) })} />
          <Button
            kind="plain"
            label={text('job.understood')}
            onPress={() => void remove(entry.clientEventId)}
          />
        </Card>
      ))}
    </>
  );
}

function JobCard({ job, status }: { job: DeliveryView; status: DeliveryStatus }) {
  const text = useText();
  const when = useWhen();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const place = [job.dropOff.landmark, job.dropOff.subCity ?? job.dropOff.city].join(', ');
  const state = text(`job.status.${status}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[job.orderNumber, state, place].join(', ')}
      onPress={() => navigation.navigate('Job', { deliveryId: job.id })}
      className="p-4 gap-2 rounded-card border border-stone-300 active:opacity-80"
    >
      <Badge tone={JOB_TONE[status]} text={state} />
      <Text className="text-body font-semibold text-ink">{place}</Text>
      <Hint>{when.window(job.windowStart, job.windowEnd)}</Hint>
      <Hint>{`${job.orderNumber} · ${job.vehiclePlate}`}</Hint>
    </Pressable>
  );
}

export function JobHistoryScreen() {
  const text = useText();
  const jobs = useDoneJobs();
  useRefetchOnFocus(jobs.refetch);
  return (
    <Screen>
      <Title>{text('tabs.history')}</Title>
      <Loaded query={jobs}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('job.noHistory')}</Hint>
          ) : (
            <>
              {list.map((job) => (
                <JobCard key={job.id} job={job} status={job.status} />
              ))}
              <MoreButton query={jobs} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}
