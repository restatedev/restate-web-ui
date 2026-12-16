import { tv } from '@restate/util-styles';
import { DEFAULT_STYLE, STATUS_STYLE } from './constants';

const styles = tv({
  base: 'h-3 w-3 shrink-0 rounded-full border-[1.5px] shadow-[inset_0_1px_0_0_--theme(--box-shadow-color-highlight/35%)] swatch',
  variants: {
    isEmpty: { true: 'opacity-60' },
    dashed: { true: 'border-dashed' },
  },
});

export function StatusBullet({
  name,
  isEmpty,
}: {
  name: string;
  isEmpty?: boolean;
}) {
  const style = STATUS_STYLE[name] ?? DEFAULT_STYLE;
  return (
    <span
      aria-hidden
      className={styles({ dashed: Boolean(style.borderType), isEmpty })}
      style={{ backgroundColor: style.fillLight, borderColor: style.stroke }}
    />
  );
}
