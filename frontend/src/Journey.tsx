import { useEffect, useState } from "react";
export function Count({ value }: { value: string | number }) {
  const [t, set] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      set(1);
      return;
    }
    const start = performance.now();
    let id = 0;
    function frame(now: number) {
      const n = Math.min(1, Math.max(0, (now - start) / 850));
      set(1 - (1 - n) ** 4);
      if (n < 1) id = requestAnimationFrame(frame);
    }
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return String(value).replace(/^[\d.]+/, (x) =>
    (Number(x) * t).toFixed(x.includes(".") ? 1 : 0),
  );
}

export function Journey() {
  return (
    <svg viewBox="0 0 720 210" className="journey" aria-hidden>
      <defs>
        <linearGradient id="morning" x2="0" y2="1">
          <stop stopColor="#97e3db" />
          <stop offset=".8" stopColor="#fff6cc" />
        </linearGradient>
        <linearGradient id="paint" x2="0" y2="1">
          <stop stopColor="#ffda54" />
          <stop offset=".85" stopColor="#ffaf12" />
        </linearGradient>
        <g id="tree">
          <path stroke="#155a46" strokeWidth="4" d="M0 0V-38" />
          <path
            fill="currentColor"
            d="M-23-8L-12-29H-18L-8-49H-14L0-82L14-49H8L18-29H12L23-8Z"
          />
        </g>
      </defs>
      <rect width="720" height="210" fill="url(#morning)" />
      <circle cx="470" cy="68" r="59" fill="#fff5bc" />
      <circle cx="470" cy="68" r="75" fill="#fff8c5" opacity=".3" />
      <path
        className="cloud"
        fill="white"
        opacity=".85"
        d="M161 52q3-14 19-14a19 19 0 0 1 37-1q20-4 25 15ZM492 44q4-11 18-10a16 16 0 0 1 31-1q18-1 22 11Z"
      />
      <path
        stroke="#256451"
        fill="none"
        strokeWidth="2.6"
        d="M321 48q7-3 13 5q3-9 13-10m9-16q6-1 9 5q3-7 10-7"
      />
      <path
        fill="#92cbb2"
        d="M0 145Q154 85 246 108T472 92Q628 5 720 65V210H0"
      />
      <path
        fill="#4eaf8c"
        d="M0 154Q109 120 263 94T511 126Q594 85 720 64V210H0"
      />
      <path fill="#abda74" d="M0 185Q270 130 511 105T720 124V210H0" />
      <g transform="translate(568 51)">
        <rect y="26" width="104" height="52" fill="#fff5d7" />
        <rect y="23" width="104" height="8" fill="#25705c" />
        {[6, 22, 73, 89].map((x) => (
          <path
            key={x}
            fill="#589c99"
            d={"M" + x + " 37h10v12h-10zm0 18h10v12h-10Z"}
          />
        ))}
        <path d="M37 77V22L52 8L68 22V77" fill="#ffcd67" />
        <path
          d="M30 25L52 5L74 25"
          fill="none"
          stroke="#1a5f52"
          strokeWidth="5"
        />
        <circle cx="52" cy="31" r="7" fill="white" />
        <path d="M52 26v6h4" stroke="#12443b" fill="none" />
        <rect x="45" y="54" width="14" height="23" fill="#125046" />
      </g>
      {[155, 195, 220, 275, 524, 550, 677, 705].map((x, i) => (
        <use
          key={x}
          href="#tree"
          color={i % 2 ? "#227960" : "#0e604b"}
          transform={
            "translate(" +
            x +
            " " +
            (143 - i * 2) +
            ") scale(" +
            ((i % 3) * 0.29 + 0.55) +
            ")"
          }
        />
      ))}
      <path fill="#177e58" d="M0 190Q280 74 515 143L720 110V210H0" />
      <path
        d="M0 220Q203 144 420 164T740 141"
        stroke="#fff4cd"
        strokeWidth="42"
        fill="none"
      />
      <path
        d="M0 220Q203 144 420 164T740 141"
        stroke="#33565a"
        strokeWidth="35"
        fill="none"
      />
      <path
        className="lane"
        d="M0 224Q203 148 420 168T740 145"
        stroke="#fff"
        strokeWidth="3"
        strokeDasharray="22 18"
        fill="none"
      />
      <g transform="translate(316 85) rotate(4)">
        <g className="coach">
          <ellipse
            cx="107"
            cy="76"
            rx="113"
            ry="7"
            fill="#152d32"
            opacity=".55"
          />
          <path
            d="M0 66V12Q0 0 14 0H165Q178 0 182 10L193 39L209 42Q215 43 215 51V68H0Z"
            fill="url(#paint)"
            stroke="#a66608"
            strokeWidth="2"
          />
          <path
            d="M7 8H174"
            stroke="#fff59a"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {[8, 34, 60, 86, 112].map((x) => (
            <g key={x}>
              <rect x={x} y="15" width="22" height="24" rx="4" fill="#163e49" />
              <path fill="#609299" d={"M" + (x + 3) + " 17h14l-14 17Z"} />
            </g>
          ))}
          <path d="M165 15H178L187 39H165ZM140 15H160V64H140Z" fill="#143a43" />
          <path d="M150 15V64" stroke="#f6b12e" strokeWidth="2" />
          <path
            stroke="#263d3d"
            strokeWidth="4"
            d="M0 46H136M0 59H136M166 46H201M-4 67H220"
          />
          <rect x="205" y="50" width="11" height="8" rx="2" fill="#fff" />
          <rect x="-1" y="49" width="6" height="10" fill="#ea5831" />
          {[36, 181].map((x) => (
            <g key={x} transform={"translate(" + x + " 66)"}>
              <circle r="16" fill="#142d36" />
              <circle r="9" fill="#aec4bf" />
              <path
                className="hub"
                stroke="#435865"
                strokeWidth="4"
                d="M-7 0H7M0-7V7"
              />
            </g>
          ))}
        </g>
      </g>
      <path fill="#0b5e44" d="M0 210Q155 148 334 196T720 155V210Z" />
      <use
        href="#tree"
        transform="translate(680 190) scale(1.65)"
        color="#073f34"
      />
    </svg>
  );
}
