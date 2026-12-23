interface PitwallMarkProps {
  className?: string;
  size?: number;
}

/**
 * FrankPitwall original 3-Sector Timing Stack emblem (Option B).
 * Built on a 32x32 optical grid: stepped pitwall timing intervals with
 * Ferrari crimson lead bar and live sector apex indicator.
 */
export function PitwallMark({ className = '', size = 24 }: PitwallMarkProps) {
  return (
    <span className={`pitwall-mark ${className}`.trim()} aria-hidden="true">
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        fill="none"
        focusable="false"
      >
        <rect x="3" y="5" width="26" height="5.4" rx="1.8" fill="#E10600" />
        <rect x="3" y="13.3" width="18" height="5.4" rx="1.8" fill="currentColor" />
        <rect x="23.4" y="13.3" width="5.6" height="5.4" rx="1.8" fill="#E10600" />
        <rect x="3" y="21.6" width="12.2" height="5.4" rx="1.8" fill="currentColor" fillOpacity="0.72" />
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
