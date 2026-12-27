import { useState } from 'react';

const PATHS = {
  cart: 'M3 4h2l2.4 11h10L20 7H6.2M9 19.5h.01M16 19.5h.01',
  money: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 9v0M18 15v0',
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  download: 'M12 4v11m-4-4 4 4 4-4M5 20h14',
  shop: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5',
  person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={PATHS[name]} />
  </svg>
);

/** A round number above the highest bar that divides into four whole steps. */
export function axisTop(highest: number): number {
  for (let size = 1; ; size *= 10) {
    for (const step of [1, 2, 5]) if (step * size * 4 >= highest) return step * size * 4;
  }
}

/** The highest bar is coloured, the others stay grey, so the eye finds it at once. */
export function Bars({
  bars,
  label,
}: {
  bars: ReadonlyArray<{ name: string; value: number }>;
  label: string;
}) {
  const highest = Math.max(0, ...bars.map(({ value }) => value));
  const top = axisTop(highest);
  return (
    <figure aria-label={`${label}: ${bars.map(({ name, value }) => `${name} ${value}`).join(', ')}`}>
      <div className="grid grid-cols-[auto_1fr] grid-rows-[1fr_auto] gap-x-3 h-64 pt-6">
        <div aria-hidden className="flex flex-col justify-between text-sm text-stone-600 text-right -my-2.5">
          {[4, 3, 2, 1, 0].map((step) => (
            <span key={step}>{(top / 4) * step}</span>
          ))}
        </div>
        <div className="relative border-b border-stone-300">
          {[0, 1, 2, 3].map((line) => (
            <div
              key={line}
              className="absolute inset-x-0 border-t border-stone-100"
              style={{ top: `${line * 25}%` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end justify-around gap-3">
            {bars.map(({ name, value }) => (
              <div
                key={name}
                title={`${name}: ${value}`}
                className="group h-full grow max-w-20 flex flex-col justify-end text-center"
              >
                <span className="font-semibold">{value}</span>
                <div
                  className={`rounded-t bg-linear-to-b group-hover:opacity-80 ${value === highest ? 'from-brand to-emerald-200' : 'from-stone-400 to-stone-200'}`}
                  style={{ height: `${(value / top) * 100}%` }}
                />
              </div>
            ))}
          </div>
        </div>
        <span />
        <div aria-hidden className="flex justify-around gap-3 pt-2 text-sm">
          {bars.map(({ name }) => (
            <span key={name} title={name} className="grow basis-0 text-center truncate">
              {name}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

interface Part {
  name: string;
  value: number;
  color: string;
}
const LARGEST = 78;
/** Circles that touch each other. Their areas, not their widths, show the numbers. */
export function placeCircles(parts: readonly Part[]) {
  const sorted = parts.filter(({ value }) => value > 0).sort((a, b) => b.value - a.value);
  const highest = sorted[0]?.value ?? 1;
  const radius = (index: number) => LARGEST * Math.sqrt((sorted[index]?.value ?? 0) / highest);
  const [a, b, c] = [radius(0), radius(1), radius(2)];
  const angle = Math.PI * 0.62;
  const places = [{ x: 0, y: 0 }];
  places.push({ x: Math.cos(angle) * (a + b), y: Math.sin(angle) * (a + b) });
  // The third circle touches the first two: law of cosines.
  const cos = ((a + b) ** 2 + (a + c) ** 2 - (b + c) ** 2) / (2 * (a + b) * (a + c) || 1);
  const turn = angle - Math.acos(Math.min(1, Math.max(-1, cos)));
  places.push({ x: Math.cos(turn) * (a + c), y: Math.sin(turn) * (a + c) });
  return sorted.map((part, index) => ({ ...part, r: radius(index), ...(places[index] ?? { x: 0, y: 0 }) }));
}

export function Circles({ parts, total }: { parts: readonly Part[]; total: number }) {
  const [active, setActive] = useState<string | null>(null);
  const circles = placeCircles(parts);
  const left = Math.min(...circles.map(({ x, r }) => x - r)) - 4;
  const top = Math.min(...circles.map(({ y, r }) => y - r)) - 4;
  const right = Math.max(...circles.map(({ x, r }) => x + r)) + 4;
  const bottom = Math.max(...circles.map(({ y, r }) => y + r)) + 4;
  const faded = (name: string) => (active !== null && active !== name ? 0.35 : 1);
  return (
    <div className="grid gap-5 sm:grid-cols-[1fr_13rem] items-center">
      <svg
        role="img"
        aria-label={parts.map(({ name, value }) => `${name}: ${value}`).join(', ')}
        viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
        className="w-full h-64"
      >
        {circles.map(({ name, value, color, x, y, r }) => (
          <g
            key={name}
            opacity={faded(name)}
            onPointerEnter={() => setActive(name)}
            onPointerLeave={() => setActive(null)}
          >
            <title>{`${name}: ${value}`}</title>
            <circle cx={x} cy={y} r={r} fill={color} stroke="#fff" strokeWidth="2" />
            {r >= 14 ? (
              <text
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Math.min(26, r)}
                fontWeight="600"
                fill={name === 'Cancelled' ? '#1c1917' : '#fff'}
              >
                {value}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <ul className="grid gap-3">
        {parts.map(({ name, value, color }) => {
          const share = Math.round((value / total) * 100);
          return (
            <li
              key={name}
              onPointerEnter={() => setActive(name)}
              onPointerLeave={() => setActive(null)}
              className="rounded-lg border border-stone-200 p-3 grid gap-1"
              style={{ opacity: faded(name) }}
            >
              <span className="flex items-center gap-2 text-sm text-stone-600">
                <span aria-hidden className="size-3 rounded-full" style={{ background: color }} />
                {name}
              </span>
              <span className="font-semibold">
                {value} ({share}%)
              </span>
              <span aria-hidden className="h-1 rounded bg-stone-200">
                <span className="block h-1 rounded" style={{ width: `${share}%`, background: color }} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
