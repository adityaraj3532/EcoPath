export function Scene() {
  return (
    <svg
      className="absolute inset-0 size-full"
      viewBox="0 0 660 800"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#8edcd0" />
          <stop offset=".56" stopColor="#fff3c1" />
        </linearGradient>
        <g id="pine">
          <path stroke="#123f37" strokeWidth="5" d="M0 0V-40" />
          <path
            fill="currentColor"
            d="M-23 -14L-10 -42H-18L0 -90L18 -42H10L23 -14Z"
          />
        </g>
      </defs>
      <rect width="660" height="800" fill="url(#sky)" />
      <circle cx="440" cy="290" r="102" fill="#fff6bc" />
      <g className="cloud" fill="#fffef0">
        <path d="M70 229q0-26 37-26a39 39 0 0 1 76-8q38-3 43 34Z" />
        <path d="M440 154q7-20 32-17a26 26 0 0 1 50 1q24-1 29 16Z" />
      </g>
      <path
        fill="none"
        stroke="#22574b"
        strokeWidth="3"
        d="M290 240q10-4 17 7q5-12 18-12m12-20q9-2 13 5q5-9 13-9"
      />
      <path fill="#80bd92" d="M0 422Q214 230 380 366Q560 255 660 308V800H0" />
      <path fill="#429e78" d="M0 320Q140 314 330 449Q500 350 660 343V800H0" />
      <path fill="#9dd571" d="M0 470Q375 335 660 445V800H0" />
      {Array.from({ length: 18 }, (_, i) => (
        <use
          key={i}
          href="#pine"
          color={i % 2 ? "#166654" : "#248969"}
          transform={
            "translate(" +
            i * 40 +
            " " +
            (449 + 35 * Math.cos(i / 3)) +
            ") scale(" +
            (0.5 + (i % 4) * 0.13) +
            ")"
          }
        />
      ))}
      <path fill="#50ad68" d="M0 428Q300 418 660 580V800H0" />
      <path fill="#167961" d="M0 612Q380 438 660 463V800H0" />
      <path
        id="road"
        d="M368 405C154 453 630 421 522 506S34 532 -40 714"
        stroke="#ffedbe"
        fill="none"
        strokeWidth="60"
      />
      <path
        d="M368 405C154 453 630 421 522 506S34 532 -40 714"
        stroke="#36545a"
        fill="none"
        strokeWidth="49"
      />
      <path
        d="M368 405C154 453 630 421 522 506S34 532 -40 714"
        stroke="white"
        fill="none"
        strokeWidth="3"
        strokeDasharray="17 15"
      />
      <g transform="translate(230 505) rotate(-10 100 55)">
        <ellipse cx="98" cy="76" rx="105" ry="10" opacity=".22" />
        <g className="bus">
          <rect width="196" height="76" rx="12" fill="#ffb21c" />
          <path fill="#ffe071" d="M0 11Q0 0 13 0H183Q196 0 196 11Z" />
          {[9, 41, 73, 105, 137, 169].map((x) => (
            <rect
              key={x}
              x={x}
              y="16"
              width={x === 169 ? 20 : 27}
              height="29"
              rx="4"
              fill="#173f46"
            />
          ))}
          <path stroke="#243e39" strokeWidth="5" d="M0 54H196" />
          <rect x="-7" y="49" width="11" height="21" rx="4" fill="#fff5cf" />
          {[36, 158].map((x) => (
            <g key={x}>
              <circle cx={x} cy="74" r="19" fill="#122f34" />
              <circle cx={x} cy="74" r="9" fill="#d4dcd3" />
            </g>
          ))}
        </g>
      </g>
      <path fill="#06483e" d="M0 745Q318 623 660 580V800H0" />
      <use
        href="#pine"
        transform="translate(580 615) scale(1.8)"
        color="#06483e"
      />
      <use
        href="#pine"
        transform="translate(70 557) scale(1.5)"
        color="#095544"
      />
    </svg>
  );
}
