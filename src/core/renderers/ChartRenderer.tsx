import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SubjectTheme, VisualMedia } from '../../../orchestrator/CONTRACTS.ts';

export type ChartVisualMedia = Extract<VisualMedia, { type: 'chart' }>;

export interface ChartRendererProps {
  media: ChartVisualMedia;
  subject: SubjectTheme;
  className?: string | undefined;
}

export function ChartRenderer({
  media,
  subject,
  className,
}: ChartRendererProps) {
  const chartMargin = { top: 12, right: 16, bottom: 24, left: 12 };
  const tickStyle = { fontSize: 11, fill: subject.textOnSurfaceHex };

  const xAxis = (
    <XAxis
      dataKey="x"
      tick={tickStyle}
      stroke={subject.borderHex}
      label={{
        value: media.xLabel,
        position: 'insideBottom',
        offset: -12,
        fill: subject.textOnSurfaceHex,
        fontSize: 12,
      }}
    />
  );

  const yAxis = (
    <YAxis
      width={52}
      tick={tickStyle}
      stroke={subject.borderHex}
      label={{
        value: media.yLabel,
        angle: -90,
        position: 'insideLeft',
        offset: 4,
        style: {
          textAnchor: 'middle',
          fill: subject.textOnSurfaceHex,
          fontSize: 12,
        },
      }}
    />
  );

  const grid = (
    <CartesianGrid strokeDasharray="3 3" stroke={subject.borderHex} />
  );

  const tooltip = (
    <Tooltip
      contentStyle={{
        backgroundColor: '#ffffff',
        borderColor: subject.borderHex,
        borderRadius: '0.75rem',
        color: subject.textOnSurfaceHex,
        fontSize: '0.75rem',
      }}
    />
  );

  const renderChart = () => {
    switch (media.chartKind) {
      case 'line':
        return (
          <LineChart data={media.data} margin={chartMargin}>
            {grid}
            {xAxis}
            {yAxis}
            {tooltip}
            <Line
              type="monotone"
              dataKey="y"
              name={media.seriesName}
              stroke={subject.primaryHex}
              strokeWidth={2.5}
              dot={{ fill: subject.primaryHex, r: 4 }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        );
      case 'bar':
        return (
          <BarChart data={media.data} margin={chartMargin}>
            {grid}
            {xAxis}
            {yAxis}
            {tooltip}
            <Bar
              dataKey="y"
              name={media.seriesName}
              fill={subject.primaryHex}
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        );
      case 'area':
        return (
          <AreaChart data={media.data} margin={chartMargin}>
            {grid}
            {xAxis}
            {yAxis}
            {tooltip}
            <Area
              type="monotone"
              dataKey="y"
              name={media.seriesName}
              stroke={subject.primaryHex}
              fill={subject.primaryHex}
              fillOpacity={0.2}
              strokeWidth={2.5}
            />
          </AreaChart>
        );
      default: {
        const _exhaustive: never = media.chartKind;
        return _exhaustive;
      }
    }
  };

  const figureClass = className ? `w-full ${className}` : 'w-full';

  return (
    <figure className={figureClass}>
      <div
        className="w-full rounded-xl border p-3"
        style={{
          backgroundColor: subject.surfaceHex,
          borderColor: subject.borderHex,
        }}
        role="img"
        aria-label={
          media.caption ?? `${media.seriesName}: ${media.yLabel} por ${media.xLabel}`
        }
      >
        <ResponsiveContainer width="100%" height={220}>
          {renderChart()}
        </ResponsiveContainer>
      </div>
      {media.caption ? (
        <figcaption
          className="mt-1.5 text-center text-xs opacity-80"
          style={{ color: subject.textOnSurfaceHex }}
        >
          {media.caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
