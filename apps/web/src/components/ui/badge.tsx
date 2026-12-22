import React from 'react';
import { cn } from '@/lib/api';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'success' | 'warning' | 'destructive' | 'outline';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const variants = {
    default: 'bg-[#AF6EFF]/15 text-[#6D28D9] dark:text-[#D8B4FE] border-[#AF6EFF]/25',
    success: 'bg-[#A1E688]/35 text-[#181A1A] dark:bg-[#A1E688]/20 dark:text-[#A1E688] border-[#A1E688]/50',
    warning: 'bg-[#FFC46D]/40 text-[#181A1A] dark:bg-[#FFC46D]/20 dark:text-[#FFC46D] border-[#FFC46D]/50',
    destructive: 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/25',
    outline: 'bg-transparent text-muted-foreground border-border',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap',
        variants[variant],
        className
      )}
      {...props}
    />
  );
}
