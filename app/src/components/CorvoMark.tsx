interface CorvoMarkProps {
  className?: string;
}

export function CorvoMark({ className = "h-5 w-5" }: CorvoMarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="1.5"
        y="1.5"
        width="21"
        height="21"
        rx="6"
        fill="#111A16"
        stroke="#263830"
        strokeWidth="1.25"
      />
      <path
        d="M6.2 16.2L10.3 7.6H17.6L14.2 11.5H18.4L10.8 17.6L12.1 13.2H6.2Z"
        fill="#245E4A"
      />
      <path
        d="M10.3 7.6H17.6L14.2 11.5H8.5L10.3 7.6Z"
        fill="#8ABFA8"
      />
      <circle cx="15.1" cy="9.2" r="0.85" fill="#0A100E" />
    </svg>
  );
}
