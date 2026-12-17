// Drawn under the page, in the paper's own rule colour: the constant-product family
// x · y = k in two corners, hung off the rules there like a plate in a manual.

/** One curve of the family, in plate units with the asymptotes on the axes. */
function hyperbola(k: number, w: number, h: number): string {
  const x0 = k / h;
  const steps = 48;
  const points: string[] = [];
  // Log spacing keeps the steep end as smooth as the flat one.
  for (let i = 0; i <= steps; i++) {
    const x = x0 * (w / x0) ** (i / steps);
    points.push(`${x.toFixed(1)} ${(k / x).toFixed(1)}`);
  }
  return `M ${points.join(" L ")}`;
}

function ticks(length: number, along: "x" | "y"): string {
  let d = "";
  for (let at = 12; at <= length; at += 12) {
    const size = at % 60 === 0 ? 7 : 3;
    d += along === "x" ? `M ${at} 0 V ${size} ` : `M 0 ${at} H ${size} `;
  }
  return d;
}

const TOP = { w: 620, h: 520, knees: [70, 120, 180, 250, 330], marked: 2 };
const BOTTOM = { w: 520, h: 420, knees: [90, 150, 220] };

export function TopPlate() {
  const { w, h, knees, marked } = TOP;
  const knee = knees[marked];
  return (
    <div className="plate-anchor" aria-hidden="true">
      <svg className="plate plate-top" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <defs>
          <radialGradient id="plate-top-fade" cx={w} cy={0} r={w * 0.92} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.6" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="plate-top-mask">
            <rect width={w} height={h} fill="url(#plate-top-fade)" />
          </mask>
        </defs>
        <g mask="url(#plate-top-mask)">
          {/* Origin in the top-right corner: the wire's rule and the window's edge are the asymptotes. */}
          <g transform={`translate(${w} 0) scale(-1 1)`}>
            <path className="plate-ticks" d={ticks(420, "x") + ticks(380, "y")} />
            {knees.map((n, i) => (
              <path
                key={n}
                className={i === marked ? "plate-curve marked" : "plate-curve"}
                d={hyperbola(n * n, w, h)}
                pathLength={1}
                style={{ animationDelay: `${0.25 + i * 0.12}s` }}
              />
            ))}
            <circle className="plate-dot" cx={knee} cy={knee} r={2.5} />
            <path className="plate-leader" d={`M ${knee + 4} ${knee + 4} L ${knee + 22} ${knee + 22} H ${knee + 30}`} />
          </g>
          {/* k is the one number the label keeps to itself. */}
          <text className="plate-label" x={w - knee - 51} y={knee + 22} textAnchor="end" dominantBaseline="middle">
            x · y =
          </text>
          <path
            className="plate-bar"
            transform={`translate(${w - knee - 47} ${knee + 17})`}
            d="M0 1 L4 0 L9 .6 L13 0 L12.6 5 L13 10 L8 9.4 L3 10 L0 9.2 L.4 5 Z"
          />
        </g>
      </svg>
    </div>
  );
}

export function BottomPlate() {
  const { w, h, knees } = BOTTOM;
  return (
    <div className="plate-anchor bottom" aria-hidden="true">
      <svg className="plate plate-bottom" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <defs>
          <radialGradient id="plate-bottom-fade" cx={0} cy={h} r={w * 0.85} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.55" stopColor="#fff" stopOpacity="0.7" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="plate-bottom-mask">
            <rect width={w} height={h} fill="url(#plate-bottom-fade)" />
          </mask>
        </defs>
        {/* Origin in the bottom-left corner of the page. */}
        <g mask="url(#plate-bottom-mask)" transform={`translate(0 ${h}) scale(1 -1)`}>
          <path className="plate-ticks" d={ticks(360, "x") + ticks(300, "y")} />
          {knees.map((n, i) => (
            <path
              key={n}
              className="plate-curve"
              d={hyperbola(n * n, w, h)}
              pathLength={1}
              style={{ animationDelay: `${0.25 + i * 0.12}s` }}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
