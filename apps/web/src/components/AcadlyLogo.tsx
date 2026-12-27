import React from 'react';
import { cn } from '@/lib/api';

interface AcadlyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  subtitle?: string;
  className?: string;
}

const iconSizes = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-11 w-11',
};

const textSizes = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-xl',
};

/**
 * Central reusable ACADLY brand mark & wordmark.
 * Renders the transparent HD PNG mark directly without any bounding box.
 */
export function AcadlyLogo({
  size = 'md',
  showText = true,
  subtitle,
  className,
}: AcadlyLogoProps) {
  return (
    <div className={cn('flex items-center gap-3 min-w-0', className)}>
      <img
        src="/acadly-mark.png"
        alt="ACADLY"
        className={cn(
          'shrink-0 object-contain dark:drop-shadow-[0_0_6px_rgba(255,255,255,0.28)]',
          iconSizes[size]
        )}
      />
      {showText && (
        <div className="min-w-0">
          <div className={cn('font-bold tracking-tight leading-none truncate', textSizes[size])}>
            ACADLY
          </div>
          {subtitle && (
            <div className="text-[11px] text-muted-foreground truncate mt-0.5">{subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
}
