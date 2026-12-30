import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    root: 'grid max-w-96 min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 py-0.5 text-left',
    term: 'font-sans font-medium whitespace-nowrap opacity-55',
    description: 'min-w-0 font-mono break-all',
  },
})();

export interface TargetDetailsProps {
  items: { term: string; description?: string }[];
}

export function TargetDetails({ items }: TargetDetailsProps) {
  return (
    <dl className={styles.root()}>
      {items.map(
        ({ term, description }) =>
          description && (
            <div key={term} className="contents">
              <dt className={styles.term()}>{term}</dt>
              <dd className={styles.description()}>{description}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
