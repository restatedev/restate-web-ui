import { tv } from '@restate/util-styles';
import { Icon, IconName } from '@restate/ui-icons';

const styles = tv({
  slots: {
    base: 'flex items-center gap-0.5 pointer-coarse:hidden',
    key: 'flex h-4.5 min-w-4.5 items-center justify-center rounded-sm bg-shade/20 px-1 font-sans text-2xs leading-none font-medium text-inverse-secondary',
  },
});

function isMac() {
  return (
    typeof navigator !== 'undefined' &&
    /Mac|iPod|iPhone|iPad/.test(navigator.platform)
  );
}

export function SubmitShortcutKey({ className }: { className?: string }) {
  const { base, key } = styles();
  return (
    <kbd className={base({ className })}>
      <kbd className={key()}>
        {isMac() ? (
          <>
            <Icon name={IconName.Command} size="xs" />
            <span className="sr-only">Cmd</span>
          </>
        ) : (
          'Ctrl'
        )}
      </kbd>
      <kbd className={key()}>
        <Icon name={IconName.Return} size="xs" />
        <span className="sr-only">Enter</span>
      </kbd>
    </kbd>
  );
}
