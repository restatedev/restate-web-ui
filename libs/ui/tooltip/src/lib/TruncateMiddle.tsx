import { tv } from '@restate/util-styles';

const styles = tv({
  slots: {
    base: 'inline-flex h-lh max-w-full flex-wrap overflow-hidden whitespace-nowrap',
    head: 'max-w-max grow basis-0 truncate',
    headText: 'whitespace-pre',
    tail: 'shrink-0 whitespace-pre',
  },
  variants: {
    monospace: { true: { base: 'max-w-[calc(round(down,100%,1ch)_+_0.5px)]' } },
  },
});

let segmenter: Intl.Segmenter | undefined;
function splitTail(text: string, end: number) {
  if (!/[^\x20-\x7e]/.test(text)) return text.length - end;
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const segments = segmenter.segment(text);
  let index = text.length;
  for (let i = 0; i < end && index > 0; i++) {
    index = segments.containing(index - 1)?.index ?? 0;
  }
  return index;
}

export interface TruncateMiddleProps {
  text: string;
  start?: number;
  end?: number;
  className?: string;
  monospace?: boolean;
}

export function TruncateMiddle({
  text,
  start = 8,
  end = 5,
  className,
  monospace = true,
}: TruncateMiddleProps) {
  const { base, head, headText, tail } = styles();

  const tailIndex = splitTail(text, end);
  if (tailIndex <= start) {
    return <span className={className}>{text}</span>;
  }

  const headMinChars = Math.max(1, Math.min(start + 1, tailIndex - end));
  return (
    <span className={base({ className, monospace })}>
      <span
        className={head()}
        style={{ minWidth: `min(${headMinChars}ch, 100%)` }}
      >
        <span data-truncate-tooltip="true" className={headText()}>
          {text.slice(0, tailIndex)}
        </span>
      </span>
      <span className={tail()}>{text.slice(tailIndex)}</span>
    </span>
  );
}
