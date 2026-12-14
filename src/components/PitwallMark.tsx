interface PitwallMarkProps {
  className?: string;
}

/**
 * FrankPitwall slanted dual-rail motorsport emblem (Formula 1 / Porsche Design inspired).
 */
export function PitwallMark({ className = '' }: PitwallMarkProps) {
  return (
    <span className={`pitwall-mark ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 36 22" width="30" height="18" fill="none" focusable="false">
        <path
          d="M2.5 18.5 10.2 6.2C11.7 3.8 14.1 2.5 17.2 2.5H32.5L30 6.3H17.6C16 6.3 14.8 7 14 8.3L7.7 18.5H2.5Z"
          fill="#E10600"
        />
        <path
          d="M10.9 18.5 15.5 11.1C16.2 9.9 17.4 9.2 19 9.2H27.4L25.2 12.6H19.4L15.7 18.5H10.9Z"
          fill="#E10600"
        />
        <path
          d="M23.6 18.5 29.4 9.2H33.5L27.7 18.5H23.6Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

interface PitwallWordmarkProps {
  compact?: boolean;
}

export function PitwallWordmark({ compact = false }: PitwallWordmarkProps) {
  if (compact) return null;
  return (
    <span className="pitwall-wordmark">
      <span>Frank</span><strong>Pitwall</strong>
    </span>
  );
}
