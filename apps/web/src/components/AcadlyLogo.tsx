import React from 'react';
import { cn } from '@/lib/api';

interface AcadlyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-9 w-9 rounded-xl',
  lg: 'h-10 w-10 rounded-xl',
};

/**
 * Central reusable ACADLY brand mark & wordmark.
 * Uses the transparent HD PNG mark with clean contrast in both Light and Dark Mode.
 */
export function AcadlyLogo({
  size = 'md',
  showText = true,
  subtitle,
  className,
}: AcadlyLogoProps) {
  return (
    <div className={cn('flex items-center gap-2.5 min-w-0', className)}>
      <div
        className={cn(
          'aspect-square shrink-0 overflow-hidden flex items-center justify-center p-1 bg-white/95 border border-black/10 dark:border-white/15 shadow-sm',
          sizeClasses[size]
        )}
      >
        <img
          src="/acadly-mark.png"
          alt="ACADLY"
          className="h-full w-full object-contain"
        />
      </div>
      {showText && (
        <div className="min-w-0">
          <div className="text-[15px] font-bold tracking-tight truncate">ACADLY</div>
          {subtitle && (
            <div className="text-[11px] text-muted-foreground truncate">{subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
}
