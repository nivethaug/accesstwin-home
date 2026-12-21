import { area, at, pieces, type Plan } from "./model";
function Furnish({ p }: { p: Plan }) {
  const x = p.walls[4].a[0],
    h = p.h,
    y = h - 2.6;
  return (
    <g stroke="#a3aebc" strokeWidth=".019" fill="#ffffff" pointerEvents="none">
      <rect
        x=".64"
        y=".62"
        width="2.96"
        height="2.42"
        rx=".09"
        fill="#e6ebf1"
        strokeDasharray=".045 .045"
      />
      <g transform="translate(.32 .52)">
        <rect width="1" height="2.7" rx=".14" />
        {[0.16, 0.95, 1.74].map((v) => (
          <rect key={v} x=".23" y={v} width=".72" height=".78" rx=".09" />
        ))}
        <rect x=".08" y=".14" width=".2" height="2.4" rx=".075" />
      </g>
      <rect
        x="1.74"
        y="1.24"
        width=".68"
        height="1.28"
        rx=".25"
        fill="#fffaf4"
      />
      <circle cx="2.1" cy="1.58" r=".15" fill="#c1dcca" />
      <rect x={x - 0.52} y=".68" width=".4" height="1.86" rx=".04" />
      <rect x={x - 0.42} y=".91" width=".08" height="1.4" fill="#667382" />
      {[x, ...(p.rooms.length > 5 ? [9] : [])].map((a) => (
        <g key={a} transform={"translate(" + (a + 0.98) + " .16)"}>
          <rect width="1.84" height="2.12" rx=".06" />
          <rect x=".1" y=".12" width=".76" height=".43" rx=".1" />
          <rect x=".98" y=".12" width=".76" height=".43" rx=".1" />
          <rect y=".65" width="1.84" height="1.47" rx=".05" fill="#e2e5f3" />
          <path d="M0 .87H1.84M0 1.86H1.84" />
          {[-0.64, 1.94].map((u) => (
            <g key={u}>
              <rect x={u} width=".54" height=".54" rx=".04" />
              <circle cx={u + 0.27} cy=".27" r=".14" />
            </g>
          ))}
        </g>
      ))}
      <g transform={"translate(.12 " + (h - 2.45) + ")"}>
        <path d="M0 0H.6V1.7H2.55V2.33H0Z" />
        <rect x=".09" y=".18" width=".42" height=".65" rx=".07" />
        <rect x=".84" y="1.78" width=".87" height=".48" rx=".03" />
        {[1, 1.55].map((a) =>
          [1.91, 2.13].map((b) => (
            <circle key={a + b} cx={a} cy={b} r=".085" />
          )),
        )}
      </g>
      <g transform={"translate(" + (x + 3.66) + " " + (y + 0.14) + ")"}>
        <rect x="-1.12" width="1.12" height="1.14" rx=".03" fill="#e3f3f4" />
        <path d="M-1.12 0L0 1.14M0 0L-1.12 1.14" />
        <circle cx="-.56" cy=".57" r=".065" />
        <rect x="-.68" y="1.68" width=".64" height=".44" rx=".22" />
        <rect x="-.17" y="1.6" width=".17" height=".6" rx=".03" />
      </g>
      {[
        [0.43, 0.36],
        [x - 0.5, 3.54],
        [x + 0.47, 0.5],
      ].map(([a, b]) => (
        <g
          key={a}
          transform={"translate(" + a + " " + b + ")"}
          stroke="#82a798"
          fill="#acd3b9"
        >
          <circle r=".18" />
          {[0, 60, 120, 180, 240, 300].map((r) => (
            <ellipse
              key={r}
              cy="-.13"
              ry=".16"
              rx=".072"
              transform={"rotate(" + r + ")"}
            />
          ))}
        </g>
      ))}
    </g>
  );
}
const shades = [
  "#f5f4ef",
  "#f2f2fa",
  "#f8f1e6",
  "#e8f5f7",
  "#f5f4ef",
  "#f2f2fa",
];
export function Drawing({
  p,
  image,
  selected,
  dim,
  choose,
  room,
}: {
  p: Plan;
  image?: string;
  selected: string;
  dim: boolean;
  choose: (id: string) => void;
  room: string;
}) {
  return (
    <>
      {image ? (
        <image href={image} width={p.w} height={p.h} opacity={0.68} />
      ) : (
        <>
          {p.rooms.map((r, i) => (
            <polygon
              key={r.id}
              points={r.polygon.join(" ")}
              fill={room === r.id ? "#d7e7ff" : shades[i]}
            />
          ))}
          <Furnish p={p} />
          {p.rooms.map((r, i) => {
            const [x, y] = r.polygon[0],
              [u, v] = r.polygon[2],
              b = (y + v) / 2 + (i === 0 ? 0.12 : i === 1 ? 0.91 : 0),
              a = (x + u) / 2 + (i === 0 ? 0.84 : i === 3 ? -0.35 : 0);
            return (
              <g
                key={r.id}
                textAnchor="middle"
                fill="#23354e"
                fontWeight="750"
                fontSize=".196"
              >
                <text x={a} y={b}>
                  {r.name}
                </text>
                <text
                  x={a}
                  y={b + 0.27}
                  fontSize=".157"
                  fill="#68788e"
                  fontWeight="550"
                >
                  {area(r.polygon).toFixed(1)} m²
                </text>
              </g>
            );
          })}
        </>
      )}
      {pieces(p).map(({ a, b }, i) => (
        <line
          key={i}
          x1={a[0]}
          x2={b[0]}
          y1={a[1]}
          y2={b[1]}
          stroke={image ? "#2261ae" : "#344155"}
          strokeWidth=".126"
          strokeLinecap="butt"
        />
      ))}
      {p.walls
        .flatMap((w) => [w.a, w.b])
        .map(([x, y], i) => (
          <rect
            key={i}
            x={x - 0.063}
            y={y - 0.063}
            width=".126"
            height=".126"
            fill={image ? "#2261ae" : "#344155"}
          />
        ))}
      {!image &&
        [
          [1.42, 0, 2.3, 0],
          [p.walls[4].a[0] + 1, 0, 1.8, 0],
          [0, 1.15, 1.45, 90],
          [p.w, 1.3, 1.3, 90],
          [0.7, p.h, 1.4, 0],
        ].map(([x, y, w, r], i) => (
          <g
            key={i}
            transform={"translate(" + x + " " + y + ") rotate(" + r + ")"}
          >
            <rect width={w} y="-.064" height=".128" fill="#d2e9fc" />
            <path
              d={"M0 0H" + w + "M" + w / 2 + " -.064v.128"}
              stroke="#6585a2"
              strokeWidth=".022"
            />
          </g>
        ))}
      {p.doors.map((d) => {
        const w = p.walls.find((w) => w.id === d.wall)!,
          a = at(w, d.start),
          t = d.width,
          angle =
            (Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180) / Math.PI;
        return (
          <g
            key={d.id}
            onClick={(e) => {
              e.stopPropagation();
              choose(d.id);
            }}
            style={{ cursor: "pointer" }}
            transform={
              "translate(" + a.join(" ") + ") rotate(" + angle + ") scale(1 -1)"
            }
            stroke={selected === d.id ? "#245bed" : "#728299"}
            strokeWidth=".028"
          >
            <path
              d={"M0 0H" + t + "A" + t + " " + t + " 0 0 1 0 " + t + "Z"}
              fill={selected === d.id ? "#c5dcff" : "#ffffff55"}
              strokeDasharray=".06 .04"
            />
            <path d={"M0 0V" + t} strokeWidth=".062" />
            <path
              d={"M0 0H" + t}
              stroke={selected === d.id ? "#245bed" : "transparent"}
              strokeWidth=".1"
            />
          </g>
        );
      })}
      {dim &&
        p.scale !== "unknown" &&
        [
          [0, 0, p.w, 0],
          [0, p.h, p.h, -90],
        ].map(([x, y, l, r]) => (
          <g
            key={r}
            transform={"translate(" + x + " " + y + ") rotate(" + r + ")"}
            stroke="#8796ac"
            strokeWidth=".014"
          >
            <path
              d={
                "M0 -.19V-.6M" +
                l +
                " -.19V-.6M0 -.43H" +
                l +
                "M-.07 -.36l.14 -.14M" +
                (l - 0.07) +
                " -.36l.14 -.14"
              }
            />
            <rect
              x={l / 2 - 0.45}
              y="-.59"
              width=".9"
              height=".32"
              fill="#f8fafc"
              stroke="none"
            />
            <text
              x={l / 2}
              y="-.37"
              textAnchor="middle"
              stroke="none"
              fill="#596c86"
              fontWeight="650"
              fontSize=".176"
            >
              {l.toFixed(2)} m
            </text>
          </g>
        ))}
    </>
  );
}
