import { useRef, useEffect, useState, type ReactNode } from 'react';
import {
  StatusArcEcharts,
  type ArcSegment,
} from '@restate/features-status-chart';
import { Skeleton } from '@restate/ui-loading';
import { Link } from '@restate/ui-link';
import { tv } from '@restate/util-styles';
import { formatNumber } from '@restate/util-intl';

export function useFlowConnectors(
  containerRef: React.RefObject<HTMLDivElement | null>,
  gaugeRef: React.RefObject<HTMLDivElement | null>,
  serverRef: React.RefObject<HTMLDivElement | null>,
  logsRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const [data, setData] = useState<{
    segments: { x: number; y: number; dx: number }[];
    viewBox: string;
  }>({ segments: [], viewBox: '0 0 1 1' });

  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    const server = serverRef.current;
    if (!container || !server) return;

    const update = () => {
      const cRect = container.getBoundingClientRect();
      const w = cRect.width;
      const h = cRect.height;
      if (w === 0 || h === 0) return;

      const sRect = server.getBoundingClientRect();
      const serverLeft = sRect.left - cRect.left;
      const serverRight = sRect.right - cRect.left;
      const serverY = sRect.top - cRect.top + sRect.height / 2;

      const segments: { x: number; y: number; dx: number }[] = [];

      const gauge = gaugeRef.current;
      if (gauge) {
        const gRect = gauge.getBoundingClientRect();
        const x = gRect.right - cRect.left - 12;
        segments.push({ x: serverLeft, y: serverY, dx: x - serverLeft });
      }

      const logs = logsRef.current;
      if (logs) {
        const lRect = logs.getBoundingClientRect();
        const x = lRect.left - cRect.left + 6;
        segments.push({ x: serverRight, y: serverY, dx: x - serverRight });
      }

      setData({ segments, viewBox: `0 0 ${w} ${h}` });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, gaugeRef, serverRef, logsRef, enabled]);

  return data;
}

const FLOW_PARTICLES = 5;
const FLOW_DURATION = 3600;

export function FlowConnectors({
  segments,
  viewBox,
}: {
  segments: { x: number; y: number; dx: number }[];
  viewBox: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const particles = svg.querySelectorAll<SVGCircleElement>('[data-particle]');
    const animations = Array.from(particles).map((circle) => {
      const dx = Number(circle.dataset.dx);
      const index = Number(circle.dataset.index);
      return circle.animate(
        [
          { transform: 'translateX(0px)', opacity: 0 },
          { opacity: 0.32, offset: 0.2 },
          { opacity: 0.32, offset: 0.7 },
          { transform: `translateX(${dx}px)`, opacity: 0 },
        ],
        {
          duration: FLOW_DURATION,
          delay: (index * FLOW_DURATION) / FLOW_PARTICLES,
          iterations: Infinity,
          easing: 'linear',
        },
      );
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, [segments]);

  if (segments.length === 0) return null;

  return (
    <svg
      ref={svgRef}
      className="pointer-events-none absolute inset-x-0 top-0 z-[24] hidden h-full w-full @min-[64rem]/hero:block"
      viewBox={viewBox}
      fill="none"
    >
      {segments.map((segment, segmentIndex) =>
        Array.from({ length: FLOW_PARTICLES }).map((_, i) => (
          <circle
            key={`${segmentIndex}-${i}`}
            data-particle=""
            data-dx={segment.dx}
            data-index={i}
            cx={segment.x}
            cy={segment.y}
            opacity="0"
            r={i % 2 === 0 ? 1.8 : 1.2}
            className="fill-accent-vivid/85"
          />
        )),
      )}
    </svg>
  );
}

const gaugeStyles = tv({
  base: 'relative aspect-square shrink-0 overflow-visible',
  variants: {
    compact: {
      true: '-mb-6 w-32 @min-[26rem]/hero:w-40 @min-[45rem]/hero:w-44 @min-[64rem]/hero:-mb-8 @min-[64rem]/hero:w-48',
      false:
        '-mb-7 w-36 @min-[22rem]/hero:w-44 @min-[40rem]/hero:w-[11.25rem] @min-[64rem]/hero:-mb-9 @min-[64rem]/hero:w-[13.2rem]',
    },
  },
  defaultVariants: { compact: false },
});

const gaugeLabelStyles = tv({
  base: 'text-xs text-muted',
  variants: {
    textOnly: {
      true: 'text-sm font-medium text-subtle',
      false: 'mt-1',
    },
  },
});

export function HeroGauge({
  segments,
  count,
  valueLabel,
  label,
  sublabel,
  href,
  isLoading,
  isError,
  compact,
  textOnly,
  valueFormat,
  eyebrow,
  className,
  ref,
}: {
  segments: ArcSegment[];
  count: number;
  valueLabel?: string;
  label: ReactNode;
  sublabel?: string;
  href: string;
  isLoading?: boolean;
  isError?: boolean;
  compact?: boolean;
  textOnly?: boolean;
  valueFormat?: 'count' | 'approximate-percentage';
  eyebrow?: ReactNode;
  className?: string;
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div ref={ref} className={gaugeStyles({ compact, class: className })}>
      <StatusArcEcharts
        segments={segments}
        isLoading={isLoading}
        valueFormat={valueFormat}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-4">
        {eyebrow && (
          <div className="pointer-events-auto -mb-0.5 flex min-h-4 items-center justify-center">
            {eyebrow}
          </div>
        )}
        {isLoading ? (
          <Skeleton shape="block" className="block h-7 w-14 sm:h-8" />
        ) : isError ? (
          <span className="text-xl font-semibold text-faint">–</span>
        ) : (
          <Link
            href={href}
            variant="icon"
            preserveQueryParams={false}
            className="pointer-events-auto relative flex flex-col items-center gap-0 rounded-xl px-2 py-1 leading-none hover:bg-tint-subtle"
          >
            {!textOnly && (
              <span className="text-2xl font-semibold text-primary tabular-nums">
                {valueLabel ?? formatNumber(count, true)}
              </span>
            )}
            <span className={gaugeLabelStyles({ textOnly })}>{label}</span>
            {sublabel && (
              <span className="absolute top-full left-1/2 mt-0 hidden -translate-x-1/2 text-2xs whitespace-nowrap text-subtle tabular-nums @min-[40rem]/hero:block">
                {sublabel}
              </span>
            )}
          </Link>
        )}
      </div>
    </div>
  );
}
