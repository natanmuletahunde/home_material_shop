import type { ReviewView } from '@hm/shared';
import { call, useAction, useList } from '../api';
import { time } from '../format';
import { AskReason, Badge, List, Page, Problem } from '../ui';

export function ReviewsPage() {
  const reviews = useList<ReviewView>('/admin/reviews');
  const change = useAction(({ id, ...body }: { id: string; hidden: boolean; reason: string }) =>
    call('POST', `/admin/reviews/${id}/visibility`, body),
  );
  return (
    <Page title="Reviews" about="Hide only what is insulting, private or false. Bad reviews stay.">
      <Problem error={change.error} />
      <List
        query={reviews}
        columns={[
          { title: 'Shop', cell: ({ supplierName }) => supplierName },
          { title: 'Stars', cell: ({ review }) => `${review.rating} of 5` },
          {
            title: 'Text',
            cell: ({ review, reply }) => `${review.text ?? ''}${reply ? ` (Answer: ${reply})` : ''}`,
          },
          { title: 'By', cell: ({ authorName, at }) => `${authorName}, ${time(at)}` },
          {
            title: 'Visible',
            cell: ({ id, hidden }) => (
              <div className="grid gap-2 justify-items-start">
                <Badge code={hidden ? 'BLOCKED' : 'ACTIVE'} text={hidden ? 'Hidden' : 'Visible'} />
                <AskReason
                  key={String(hidden)}
                  label={hidden ? 'Show' : 'Hide'}
                  busy={change.isPending}
                  onSend={(reason) => change.mutate({ id, hidden: !hidden, reason })}
                />
              </div>
            ),
          },
        ]}
      />
    </Page>
  );
}
