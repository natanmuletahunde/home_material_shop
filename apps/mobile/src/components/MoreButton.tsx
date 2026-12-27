import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { useText } from '../i18n';
import { Button } from './Button';

/** Loads the next part of a long list. */
export function MoreButton({ query }: { query: UseInfiniteQueryResult<unknown> }) {
  const text = useText();
  if (!query.hasNextPage) return null;
  return (
    <Button
      kind="plain"
      label={text('common.more')}
      busy={query.isFetchingNextPage}
      onPress={() => void query.fetchNextPage()}
    />
  );
}
