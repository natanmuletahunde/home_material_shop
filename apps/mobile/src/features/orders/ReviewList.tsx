import type { ReviewView } from '@hm/shared';
import { Text } from 'react-native';
import { http } from '../../api/client';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Card, Hint, Loaded } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { ReasonButton } from '../../components/ReasonButton';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { useText } from '../../i18n';
import { useReviews } from '../shop/api';

const sendReply = ({ id, reply }: { id: string; reply: string }) =>
  http.put(`/supplier/reviews/${id}/reply`, { text: reply });

/** What customers wrote. The shop can answer each review once and change its answer. */
export function ReviewList({ supplierId, canReply = false }: { supplierId: string; canReply?: boolean }) {
  const text = useText();
  const reviews = useReviews(supplierId);
  return (
    <Loaded query={reviews}>
      {(list) =>
        list.length === 0 ? (
          <Hint>{text('review.noneYet')}</Hint>
        ) : (
          <>
            {list.map((view) => (
              <ReviewCard key={view.id} view={view} canReply={canReply} />
            ))}
            <MoreButton query={reviews} />
          </>
        )
      }
    </Loaded>
  );
}

function ReviewCard({ view, canReply }: { view: ReviewView; canReply: boolean }) {
  const text = useText();
  const when = useWhen();
  const reply = useChange(sendReply);
  const stars = '★'.repeat(view.review.rating) + '☆'.repeat(5 - view.review.rating);
  return (
    <Card>
      <Text
        accessibilityLabel={text('review.stars', { count: view.review.rating })}
        className="text-heading text-warn"
      >
        {stars}
      </Text>
      {view.review.text ? <Text className="text-body text-ink">{view.review.text}</Text> : null}
      <Hint>{`${view.authorName} · ${when.date(view.at)}`}</Hint>
      {view.reply ? <Hint>{text('review.reply', { reply: view.reply })}</Hint> : null}
      {canReply ? (
        <ReasonButton
          key={view.reply}
          label={text('review.answer')}
          question={text('review.yourAnswer')}
          busy={reply.isPending}
          onSend={(words) => reply.mutate({ id: view.id, reply: words })}
        />
      ) : null}
      {reply.error ? <Notice text={errorText(reply.error, text)} /> : null}
    </Card>
  );
}
