import { useState, type ReactNode } from 'react';

interface SmartImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackIcon?: ReactNode;
  fallbackTitle?: string;
}

export function SmartImage({
  src,
  alt,
  className = '',
  fallbackIcon,
  fallbackTitle,
}: SmartImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#0D132B] via-[#171A3B] to-[#0A1024] text-slate-300 p-6 ${className}`}
      >
        {fallbackIcon}
        {fallbackTitle && (
          <span className="text-sm font-medium text-slate-400 text-center">
            {fallbackTitle}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
