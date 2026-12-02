import { useNavigate } from 'react-router';
import { Button } from '@restate/ui-button';
import { Icon, IconName } from '@restate/ui-icons';
import { tv } from '@restate/util-styles';
import { hasAnyFilter, withoutFiltersHref } from './model';

const styles = tv({
  slots: {
    button:
      'flex shrink-0 items-center gap-1.5 self-end rounded-lg p-0.5 px-2 text-0.5xs max-sm:py-1.25',
    icon: 'aspect-square opacity-70',
  },
});

export function ClearFiltersButton({
  baseUrl,
  searchParams,
}: {
  baseUrl: string;
  searchParams: URLSearchParams;
}) {
  const navigate = useNavigate();
  if (!hasAnyFilter(searchParams)) {
    return null;
  }
  const s = styles();
  return (
    <Button
      variant="secondary"
      className={s.button()}
      onClick={() =>
        navigate(withoutFiltersHref(baseUrl, searchParams), {
          preventScrollReset: true,
        })
      }
    >
      <Icon name={IconName.X} size="sm" className={s.icon()} />
      Clear filters
    </Button>
  );
}
