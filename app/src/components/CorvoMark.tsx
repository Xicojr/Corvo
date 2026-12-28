interface CorvoMarkProps {
  className?: string;
  /**
   * "header": Simplified sculpted copper perched raven (Concept 4) optimized for 20px-28px UI chrome.
   * "emblem": Full sentinel raven perched over double-ringed copper moon (Concept 1) for lock screen & hero surfaces.
   */
  variant?: "header" | "emblem";
}

export function CorvoMark({
  className = "h-5 w-5",
  variant = "header",
}: CorvoMarkProps) {
  if (variant === "emblem") {
    return (
      <svg
        viewBox="0 0 512 512"
        fill="none"
        aria-hidden="true"
        className={className}
      >
        <rect
          x="12"
          y="12"
          width="488"
          height="488"
          rx="108"
          fill="var(--t-cover)"
          stroke="var(--t-edge)"
          strokeWidth="12"
        />
        {/* Outer Ring + Full Moon */}
        <circle
          cx="256"
          cy="246"
          r="158"
          stroke="var(--t-brand)"
          strokeWidth="10"
        />
        <circle cx="256" cy="246" r="138" fill="var(--t-accent)" />

        {/* Horizontal Command Perch Rail */}
        <line
          x1="56"
          y1="386"
          x2="456"
          y2="386"
          stroke="var(--t-brand)"
          strokeWidth="11"
          strokeLinecap="round"
        />

        {/* Wedge Tail Extending Below Perch */}
        <path
          d="M 304 344 L 382 436 L 434 436 L 368 360 Z"
          fill="var(--t-cover)"
          stroke="var(--t-brand)"
          strokeWidth="8"
          strokeLinejoin="round"
        />
        <line
          x1="352"
          y1="370"
          x2="406"
          y2="432"
          stroke="var(--t-brand)"
          strokeWidth="5"
          strokeLinecap="round"
        />

        {/* Legs & Talons Gripping Perch */}
        <path
          d="M 248 326 L 216 383 M 203 390 C 210 381, 222 381, 229 390"
          stroke="var(--t-cover)"
          strokeWidth="11"
          strokeLinecap="round"
        />
        <path
          d="M 284 336 L 256 383 M 243 390 C 250 381, 262 381, 269 390"
          stroke="var(--t-cover)"
          strokeWidth="11"
          strokeLinecap="round"
        />

        {/* Sentinel Perched Raven Silhouette */}
        <path
          d="M 232 138 C 252 132, 272 135, 286 144 C 308 145, 328 151, 344 162 C 324 167, 304 169, 286 168 C 281 176, 280 184, 285 192 C 316 212, 352 250, 386 300 L 436 372 L 372 366 C 332 356, 284 344, 246 330 C 202 314, 178 274, 182 226 C 185 196, 198 174, 212 156 C 218 146, 224 140, 232 138 Z"
          fill="var(--t-cover)"
        />
        <path
          d="M 380 291 L 436 372 L 372 366 L 348 360"
          stroke="var(--t-brand)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Folded Wing Arc & Watchful Eye */}
        <path
          d="M 272 206 C 234 210, 224 252, 254 288 C 284 322, 346 346, 418 367"
          stroke="var(--t-accent)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M 250 264 C 276 294, 320 318, 376 340"
          stroke="var(--t-brand)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M 252 149 L 270 153 C 266 160, 255 160, 252 149 Z"
          fill="var(--t-accent)"
        />
      </svg>
    );
  }

  // Simplified Sculpted Copper Perched Raven (Concept 4) — maximum clarity at 20px-24px
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="16"
        y="16"
        width="480"
        height="480"
        rx="116"
        fill="var(--t-panel)"
        stroke="var(--t-edge)"
        strokeWidth="22"
      />

      {/* Wedge Tail Below Perch */}
      <path
        d="M 294 344 L 372 442 L 428 442 L 358 356 Z"
        fill="var(--t-brand)"
      />

      {/* Legs Gripping Command Perch */}
      <path
        d="M 234 326 L 200 388 M 276 336 L 246 388"
        stroke="var(--t-brand)"
        strokeWidth="20"
        strokeLinecap="round"
      />

      {/* Sculpted Copper Perched Raven Silhouette */}
      <path
        d="M 216 98 C 244 92, 270 96, 288 109 C 322 110, 354 120, 376 136 C 346 143, 318 145, 290 144 L 302 162 C 338 188, 374 232, 412 292 L 456 368 L 382 362 C 332 352, 278 340, 232 324 C 176 304, 148 258, 154 200 C 158 162, 176 134, 196 114 C 202 106, 209 100, 216 98 Z"
        fill="var(--t-accent)"
      />

      {/* Bold Cutouts for 20px Optical Separation: Folded Wing & Eye */}
      <path
        d="M 264 190 C 218 200, 208 248, 242 290 C 276 328, 344 350, 428 366"
        stroke="var(--t-panel)"
        strokeWidth="22"
        strokeLinecap="round"
      />
      <circle cx="254" cy="124" r="14" fill="var(--t-panel)" />

      {/* Floating Command Bar Perch */}
      <rect
        x="96"
        y="382"
        width="320"
        height="22"
        rx="11"
        fill="var(--t-brand)"
      />
    </svg>
  );
}
