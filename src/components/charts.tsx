"use client";
import { useState } from "react";
export function bytes(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + " MB";
  return (n / 1024 ** 3).toFixed(2) + " GB";
}
export function Bars({
  data,
  format = String,
}: {
  data: { label: string; value: number }[];
  format?: (value: number) => string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="bars" role="img" aria-label="Table size comparison">
      {data.map((d, i) => (
        <div className="bar-row" key={d.label}>
          <span>{d.label}</span>
          <div className="bar-track">
            <i
              style={{
                width: `${Math.max(d.value ? 2 : 0, (100 * d.value) / max)}%`,
                background: i === 0 ? "var(--green)" : "var(--mint)",
              }}
            />
          </div>
          <strong>{format(d.value)}</strong>
        </div>
      ))}
      {!data.length && <p className="muted">No observations available.</p>}
    </div>
  );
}
export function Trend({
  points,
  unit = "transactions",
}: {
  points: { label: string; value: number }[];
  unit?: string;
}) {
  const [hover, setHover] = useState<number | null>(null),
    max = Math.max(1, ...points.map((p) => p.value)),
    min = Math.min(0, ...points.map((p) => p.value));
  const coords = points.map((p, i) => ({
    x: 34 + (points.length <= 1 ? 0 : (i / (points.length - 1)) * 660),
    y: 155 - ((p.value - min) / (max - min)) * 125,
  }));
  const line = coords
      .map((p, i) => (i ? "L" : "M") + p.x + "," + p.y)
      .join(" "),
    active = hover === null ? points.at(-1) : points[hover];
  return (
    <div className="trend">
      <div className="trend-value">
        <strong>{active?.value.toLocaleString() ?? "—"}</strong>
        <span>
          {unit}
          {active ? ` · ${active.label}` : ""}
        </span>
      </div>
      {points.length < 2 ? (
        <div className="chart-empty">
          <span className="chart-empty-dot" />
          <p>Collecting a history</p>
          <small>
            Refresh after a minute to add an observation. No historical data is
            invented.
          </small>
        </div>
      ) : (
        <svg
          viewBox="0 0 730 190"
          role="img"
          aria-label={`${unit} across observed timestamps`}
          onMouseLeave={() => setHover(null)}
        >
          {[30, 72, 114, 155].map((y) => (
            <line
              key={y}
              x1="34"
              x2="694"
              y1={y}
              y2={y}
              stroke="var(--border)"
              strokeDasharray="4 5"
            />
          ))}
          <path d={`${line} L694,155 L34,155 Z`} fill="var(--success-soft)" />
          <path d={line} fill="none" stroke="var(--green)" strokeWidth="3" />
          {coords.map((p, i) => (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <circle
                cx={p.x}
                cy={p.y}
                r={hover === i ? 5 : 3}
                fill="var(--green)"
              />
              <rect
                x={p.x - 12}
                y="20"
                width="24"
                height="145"
                fill="transparent"
              >
                <title>
                  {points[i].label}: {points[i].value}
                </title>
              </rect>
            </g>
          ))}
          <text x="34" y="182" fill="var(--muted)" fontSize="10">
            {points[0]?.label}
          </text>
          <text
            x="694"
            y="182"
            textAnchor="end"
            fill="var(--muted)"
            fontSize="10"
          >
            {points.at(-1)?.label}
          </text>
        </svg>
      )}
    </div>
  );
}
