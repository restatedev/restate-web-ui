import { TruncateMiddle } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';

const SHORT_KEY_LENGTH = 12;
const KEY_START = 4;
const KEY_END = 5;

const styles = tv({
  base: 'flex font-mono',
  variants: {
    isShort: {
      true: 'shrink-0',
      false: 'min-w-22 shrink-[9999]',
    },
  },
});

export function SidebarKey({ value }: { value: string }) {
  return (
    <span className={styles({ isShort: value.length <= SHORT_KEY_LENGTH })}>
      <TruncateMiddle text={value} start={KEY_START} end={KEY_END} />
    </span>
  );
}
