interface Ais5gLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * AIS Corporate Identity Logo
 * Renders the official transparent AIS logo (public/assets/ais-logo.png)
 * for dark-blue surfaces.
 */
export function Ais5gLogo({ className = 'h-9' }: Ais5gLogoProps) {
  return (
    <div
      className={`inline-flex items-center select-none ${className}`}
      role="img"
      aria-label="AIS Logo"
    >
      <img
        src="/assets/ais-logo.png"
        alt="AIS"
        className="h-full w-auto object-contain shrink-0"
        draggable={false}
      />
    </div>
  );
}
