interface BarChartItem {
  label: string;
  value: number;
  color: string;
  formattedValue?: string;
}

interface SimpleBarChartProps {
  title: string;
  subtitle?: string;
  items: BarChartItem[];
  emptyText?: string;
}

export function SimpleBarChart({
  title,
  subtitle,
  items,
  emptyText = "Brak danych do wykresu.",
}: SimpleBarChartProps) {
  const maxVal = Math.max(...items.map((i) => i.value), 1);
  const hasData = items.some((i) => i.value > 0);
  const chartW = 520;
  const chartH = 200;
  const padTop = 26;
  const padBottom = 38;
  const padX = 24;
  const plotH = chartH - padTop - padBottom;
  const plotW = chartW - padX * 2;
  const barSlot = items.length > 0 ? plotW / items.length : plotW;
  const barW = Math.min(54, Math.max(20, barSlot * 0.52));

  return (
    <div className="chart-card">
      <div className="chart-card-head">
        <h4>{title}</h4>
        {subtitle && <span className="sub-text">{subtitle}</span>}
      </div>
      {!hasData ? (
        <p className="panel-muted" style={{ margin: "18px 0" }}>
          {emptyText}
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="report-svg-chart"
          role="img"
          aria-label={title}
        >
          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padX}
                x2={chartW - padX}
                y1={y}
                y2={y}
                stroke="#e2ecf2"
                strokeDasharray={ratio === 0 ? undefined : "4 4"}
              />
            );
          })}
          {items.map((item, idx) => {
            const cx = padX + barSlot * idx + barSlot / 2;
            const h = Math.max(2, (item.value / maxVal) * plotH);
            const y = padTop + plotH - h;
            return (
              <g key={item.label}>
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={h}
                  rx={6}
                  fill={item.color}
                />
                <text
                  x={cx}
                  y={y - 7}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={700}
                  fill="#10334c"
                >
                  {item.formattedValue ?? item.value}
                </text>
                <text
                  x={cx}
                  y={chartH - 14}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={600}
                  fill="#527085"
                >
                  {item.label.length > 14
                    ? `${item.label.slice(0, 13)}…`
                    : item.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

interface HorizontalBarItem {
  label: string;
  value: number;
  maxValue?: number;
  color: string;
  valueLabel: string;
  subLabel?: string;
}

interface HorizontalBarChartProps {
  title: string;
  subtitle?: string;
  items: HorizontalBarItem[];
  emptyText?: string;
}

export function HorizontalBarChart({
  title,
  subtitle,
  items,
  emptyText = "Brak danych do wyświetlenia.",
}: HorizontalBarChartProps) {
  const maxVal = Math.max(...items.map((i) => i.maxValue ?? i.value), 1);

  return (
    <div className="chart-card">
      <div className="chart-card-head">
        <h4>{title}</h4>
        {subtitle && <span className="sub-text">{subtitle}</span>}
      </div>
      {items.length === 0 ? (
        <p className="panel-muted" style={{ margin: "18px 0" }}>
          {emptyText}
        </p>
      ) : (
        <div className="hbar-list">
          {items.map((item) => {
            const denom = item.maxValue ?? maxVal;
            const pct =
              denom > 0 ? Math.min(100, Math.round((item.value / denom) * 100)) : 0;
            return (
              <div key={item.label} className="hbar-row">
                <div className="hbar-row-top">
                  <span className="hbar-label">
                    <strong>{item.label}</strong>
                    {item.subLabel && (
                      <span className="sub-text"> • {item.subLabel}</span>
                    )}
                  </span>
                  <strong className="hbar-val">{item.valueLabel}</strong>
                </div>
                <div className="hbar-track">
                  <div
                    className="hbar-fill"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface StackedDayItem {
  date: string;
  attended: number;
  no_show: number;
  booked: number;
}

interface StackedDailyChartProps {
  title: string;
  items: StackedDayItem[];
}

export function StackedDailyChart({ title, items }: StackedDailyChartProps) {
  const visible = items.slice(-14);
  const maxTotal = Math.max(
    ...visible.map((d) => d.attended + d.no_show + d.booked),
    1
  );
  const chartW = 520;
  const chartH = 200;
  const padTop = 20;
  const padBottom = 36;
  const padX = 20;
  const plotH = chartH - padTop - padBottom;
  const plotW = chartW - padX * 2;
  const slot = visible.length > 0 ? plotW / visible.length : plotW;
  const barW = Math.min(34, Math.max(10, slot * 0.58));

  return (
    <div className="chart-card">
      <div className="chart-card-head">
        <h4>{title}</h4>
        <div className="chart-legend">
          <span className="legend-dot" style={{ background: "#0f7a49" }} />
          <span>Obecni</span>
          <span className="legend-dot" style={{ background: "#d97706" }} />
          <span>Nieobecni</span>
          <span className="legend-dot" style={{ background: "#087da5" }} />
          <span>Zaplanowane</span>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="panel-muted" style={{ margin: "18px 0" }}>
          Brak zajęć w wybranym okresie.
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="report-svg-chart"
          role="img"
          aria-label={title}
        >
          <line
            x1={padX}
            x2={chartW - padX}
            y1={padTop + plotH}
            y2={padTop + plotH}
            stroke="#d4e4ee"
          />
          {visible.map((d, idx) => {
            const cx = padX + slot * idx + slot / 2;
            const total = d.attended + d.no_show + d.booked;
            const hAtt = (d.attended / maxTotal) * plotH;
            const hNo = (d.no_show / maxTotal) * plotH;
            const hBk = (d.booked / maxTotal) * plotH;

            const yAtt = padTop + plotH - hAtt;
            const yNo = yAtt - hNo;
            const yBk = yNo - hBk;
            const shortDate = d.date.slice(5);

            return (
              <g key={d.date}>
                {hAtt > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yAtt}
                    width={barW}
                    height={hAtt}
                    fill="#0f7a49"
                  />
                )}
                {hNo > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yNo}
                    width={barW}
                    height={hNo}
                    fill="#d97706"
                  />
                )}
                {hBk > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yBk}
                    width={barW}
                    height={hBk}
                    fill="#087da5"
                  />
                )}
                {total > 0 && (
                  <text
                    x={cx}
                    y={yBk - 5}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fill="#10334c"
                  >
                    {total}
                  </text>
                )}
                <text
                  x={cx}
                  y={chartH - 12}
                  textAnchor="middle"
                  fontSize={10}
                  fill="#527085"
                >
                  {shortDate}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
