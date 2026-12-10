import { useNavigate } from 'react-router';
import { ClearFiltersButton as ClearButton } from '@restate/ui-filter-builder';
import { hasAnyFilter, withoutFiltersHref } from './model';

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
  return (
    <ClearButton
      onClear={() =>
        navigate(withoutFiltersHref(baseUrl, searchParams), {
          preventScrollReset: true,
        })
      }
    />
  );
}
