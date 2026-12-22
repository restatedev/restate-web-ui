import { hoverColor } from './hoverColor';
import type {
  ECOption,
  AnySeriesCfg,
  BarSeriesCfg,
  BarTimeSeriesCfg,
} from './types';
import type { BarSeriesOption } from 'echarts/charts';

const glassHighlight = (percent: number) =>
  `color-mix(in oklab, var(--box-shadow-color-highlight) ${percent}%, transparent)`;

const GLASS_RIM = {
  type: 'linear',
  x: 0,
  y: 0,
  x2: 0,
  y2: 1,
  colorStops: [
    { offset: 0, color: glassHighlight(55) },
    { offset: 0.4, color: glassHighlight(15) },
    { offset: 1, color: glassHighlight(0) },
  ],
} as unknown as string;

export function getSeriesId({
  id,
  name,
  dataKey,
}: Pick<BarSeriesCfg, 'id' | 'name' | 'dataKey'>) {
  return id || name || dataKey;
}

export type SeriesBuildCtx = { resolvedXKey: string };
export type SeriesBuilder = (
  cfg: AnySeriesCfg,
  ctx: SeriesBuildCtx,
) => Exclude<ECOption['series'], undefined | any[]>;

export const seriesBuilders: Record<'bar' | 'bar-time', SeriesBuilder> = {
  bar: (cfg: AnySeriesCfg, { resolvedXKey }) => {
    const series = cfg as BarSeriesCfg;
    const id = getSeriesId(series);
    const xKey = series.xKey || resolvedXKey;
    const bar: BarSeriesOption = {
      id,
      name: series.name || series.dataKey || id,
      type: 'bar',
      encode: { x: xKey, y: series.dataKey },
      yAxisIndex: series.yAxisIndex,
      barWidth: series.barWidth,
      barCategoryGap: '0%',
    };
    if (series.color) {
      bar.itemStyle = { color: series.color };
      bar.emphasis = { itemStyle: { color: hoverColor(series.color) } };
    }
    if (series.stack) {
      bar.stack = series.stack;
    }
    return bar;
  },
  'bar-time': (cfg: AnySeriesCfg, { resolvedXKey }) => {
    const series = cfg as BarTimeSeriesCfg;
    const id = getSeriesId(series);

    return {
      id,
      name: series.name || series.dataKey || id,
      type: 'custom',
      ...(series.color ? { itemStyle: { color: series.color } } : {}),
      encode: {
        x: [series.startRangeKey, series.endRangeKey],
        y: series.dataKey,
      },
      selectedMode: 'single',
      ...(series.variant === 'glass' && { animation: false }),
      clip: series.clip ?? true,
      cursor: series.cursor ?? (series.onSelect ? 'pointer' : undefined),

      renderItem(params, api) {
        const start = api.value(series.startRangeKey);
        const end = api.value(series.endRangeKey);
        const val = api.value(series.dataKey);
        const stackStart = series.stackStartKey
          ? api.value(series.stackStartKey)
          : 0;
        const minH = series.minBarHeight ?? 4;

        const x0 = Number(api.coord([start, 0])[0]);
        const x1 = Number(api.coord([end, 0])[0]);
        const hasValue = typeof val === 'number' && !isNaN(val);
        const numericStackStart =
          typeof stackStart === 'number' && !isNaN(stackStart) ? stackStart : 0;
        const stackEnd = numericStackStart + (hasValue ? Number(val) : 0);
        const down = hasValue && (Number(val) < 0 || Object.is(val, -0));
        const y0 = Number(api.coord([start, numericStackStart])[1]);
        const yv = Number(api.coord([start, stackEnd])[1]);
        const coordY = 'y' in params.coordSys ? Number(params.coordSys.y) : 0;
        const coordHeight =
          'height' in params.coordSys ? Number(params.coordSys.height) : 0;
        const coordBottom = coordY + coordHeight;

        const width = x1 - x0;
        const gap = series.gap ?? (width > 20 ? 1 : 0.25);
        const baselineGap =
          numericStackStart === 0 ? (series.baselineGap ?? 0) : 0;
        const barWidth =
          typeof series.barWidth === 'number'
            ? Math.min(width, series.barWidth)
            : width - 2 * gap;

        if (series.variant === 'glass') {
          const glassGap = series.gap ?? Math.max(1, width * 0.16);
          const glassWidth =
            typeof series.barWidth === 'number'
              ? Math.min(width, series.barWidth)
              : width - 2 * glassGap;
          if (!hasValue || Number(val) === 0 || glassWidth <= 0) return;
          const total = series.stackTotalKey
            ? Number(api.value(series.stackTotalKey))
            : stackEnd;
          const isOuter = !(Math.abs(stackEnd) < Math.abs(total));
          const segmentGap = numericStackStart === 0 ? 0 : 1.5;
          const segmentHeight = Math.max(1, Math.abs(yv - y0) - segmentGap);
          const segmentTop = down
            ? y0 + segmentGap
            : y0 - segmentGap - segmentHeight;
          const segmentX = x0 + (width - glassWidth) / 2;
          const corner = isOuter
            ? Math.min(4, glassWidth / 2, segmentHeight / 2)
            : 0;
          const isLiveSegment =
            series.liveIndex != null && params.dataIndex === series.liveIndex;
          const color = String(
            series.fillColor ?? series.color ?? api.visual('color'),
          );
          const tint = (percent: number) =>
            `color-mix(in oklab, ${color} ${percent}%, transparent)`;
          const isOutlined = segmentHeight >= 3 && glassWidth >= 4;
          const rimInset = 1.25;
          const rimCorner = Math.max(0, corner - rimInset);
          return {
            type: 'group',
            children: [
              {
                type: 'rect',
                name: 'hit-area',
                shape: {
                  x: x0,
                  y: down ? y0 : coordY,
                  width,
                  height: down
                    ? Math.max(0, coordBottom - y0)
                    : Math.max(0, y0 - coordY),
                },
                style: { fill: 'transparent' },
              },
              {
                type: 'rect',
                name: 'segment',
                shape: {
                  x: segmentX,
                  y: segmentTop,
                  width: glassWidth,
                  height: segmentHeight,
                  r: down ? [0, 0, corner, corner] : [corner, corner, 0, 0],
                },
                style: isOutlined
                  ? {
                      fill: tint(isLiveSegment ? 12 : 28),
                      stroke: color,
                      lineWidth: 1.25,
                      ...(isLiveSegment && { lineDash: [3, 2] }),
                    }
                  : { fill: color, opacity: isLiveSegment ? 0.6 : 1 },
                emphasis: {
                  style: {
                    fill: isOutlined ? tint(isLiveSegment ? 30 : 50) : color,
                  },
                },
              },
              ...(isOutlined && !isLiveSegment && segmentHeight > 8
                ? [
                    {
                      type: 'rect' as const,
                      name: 'rim',
                      silent: true,
                      shape: {
                        x: segmentX + rimInset,
                        y: segmentTop + rimInset,
                        width: glassWidth - 2 * rimInset,
                        height: segmentHeight - 2 * rimInset,
                        r: down
                          ? [0, 0, rimCorner, rimCorner]
                          : [rimCorner, rimCorner, 0, 0],
                      },
                      style: {
                        fill: 'transparent',
                        stroke: GLASS_RIM,
                        lineWidth: 1,
                      },
                    },
                  ]
                : []),
            ],
          };
        }
        const baseline = down ? y0 + baselineGap : y0 - baselineGap;
        const directionDistance = down ? yv - baseline : baseline - yv;
        const height =
          val === 0 ? 0 : Math.max(minH, Math.max(0, directionDistance));
        const top = down ? baseline : baseline - height;

        if (barWidth <= 0 || height <= 0) return;

        const fill = hasValue
          ? String(series.fillColor ?? series.color ?? api.visual('color'))
          : 'var(--background-color-tint-strong)';
        const stroke = hasValue
          ? String(series.color ?? api.visual('color'))
          : 'var(--background-color-tint-strong)';
        const x = x0 + (width - barWidth) / 2;
        const outerRadius = Math.min(5, barWidth / 2, height / 2);
        const baselineRadius = Math.min(1, barWidth / 2, height / 2);
        const radius = down
          ? [baselineRadius, baselineRadius, outerRadius, outerRadius]
          : [outerRadius, outerRadius, baselineRadius, baselineRadius];
        const cx = x + barWidth / 2;
        const isLive =
          series.liveIndex != null && params.dataIndex === series.liveIndex;
        const opacity = isLive ? 1 : 0.92;
        const liveFillOpacity = 0.62;
        const shadowColor = down
          ? 'color-mix(in oklab, var(--background-color-danger) 18%, transparent)'
          : 'color-mix(in oklab, var(--background-color-success) 16%, transparent)';
        const segmentShape = {
          x,
          y: top,
          width: barWidth,
          height,
          r: radius,
        };
        const highlightY = down ? top + height - 1.25 : top + 1.25;
        const highlightShape = {
          x1: x + outerRadius,
          x2: x + barWidth - outerRadius,
          y1: highlightY,
          y2: highlightY,
        };
        const liveFillStartShape = {
          x,
          y: down ? top : top + height,
          width: barWidth,
          height: 0,
          r: radius,
        };
        const liveFillEndShape = {
          x,
          y: top,
          width: barWidth,
          height,
          r: radius,
        };
        const hitAreaShape = {
          x,
          y: down ? y0 : coordY,
          width: barWidth,
          height: down
            ? Math.max(0, coordBottom - y0, baseline + height - y0)
            : Math.max(0, y0 - coordY),
          r: 0,
        };

        return {
          type: 'group',
          $mergeChildren: 'byName',

          children: [
            {
              type: 'rect',
              name: 'hit-area',
              shape: hitAreaShape,
              style: { fill: 'transparent' },
            },
            {
              type: 'line',
              name: 'hover-line',
              transition: ['shape'],
              shape: {
                x1: cx,
                x2: cx,
                y1: coordY,
                y2: coordBottom,
              },
              style: {
                stroke: 'var(--background-color-shade)',
                lineWidth: 1,
                lineDash: [4, 2],
                opacity: 0,
              },
              emphasis: { style: { opacity: 0.15 } },
            },
            {
              type: 'rect',
              name: 'segment',
              enterFrom: {
                shape: { x, y: baseline, height: 0 },
                style: { opacity: 0 },
              },
              leaveTo: {
                shape: { x, y: baseline, height: 0 },
                style: { opacity: 0 },
              },
              shape: { ...segmentShape, transition: ['y', 'height'] },
              style: {
                fill,
                stroke,
                lineWidth: 1.25,
                opacity,
                shadowBlur: 2,
                shadowColor,
                shadowOffsetY: 1,
              },
              emphasis: {
                style: { fill: stroke, opacity: 1, shadowBlur: 4 },
              },
            },
            ...(isLive
              ? [
                  {
                    type: 'rect' as const,
                    name: 'live-fill',
                    shape: liveFillStartShape,
                    style: {
                      fill: stroke,
                      opacity: liveFillOpacity,
                      lineWidth: 0,
                    },
                    emphasis: { style: { opacity: 0 } },
                    keyframeAnimation: {
                      duration: 1800,
                      loop: true,
                      keyframes: [
                        {
                          percent: 0,
                          shape: liveFillStartShape,
                          style: { opacity: liveFillOpacity },
                        },
                        {
                          percent: 0.72,
                          shape: liveFillEndShape,
                          style: { opacity: liveFillOpacity },
                        },
                        {
                          percent: 1,
                          shape: liveFillEndShape,
                          style: { opacity: 0 },
                        },
                      ],
                    },
                  },
                ]
              : []),
            {
              type: 'line',
              name: 'highlight',
              shape: { ...highlightShape, transition: ['y1', 'y2'] },
              style: {
                stroke:
                  'color-mix(in oklab, var(--background-color-highlight) 55%, transparent)',
                lineCap: 'round',
                lineWidth: 1,
                opacity: 1,
              },
            },
          ],
        };
      },
    };
  },
};
