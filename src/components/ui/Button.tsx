import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, children, ...props }, ref) => {
    
    const baseStyles = "inline-flex items-center justify-center rounded-xl font-semibold transition-all duration-150 ease-out active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/80 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100 cursor-pointer";
    
    const variants = {
      primary: "bg-primary-600 text-white hover:bg-primary-700 active:bg-primary-800 shadow-[0_1px_2px_rgba(15,23,42,0.08),0_4px_12px_-4px_rgba(15,23,42,0.22)] hover:shadow-[0_2px_4px_rgba(15,23,42,0.1),0_6px_16px_-4px_rgba(15,23,42,0.28)]",
      secondary: "bg-secondary-500 text-white hover:bg-sky-700 active:bg-sky-800 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_4px_10px_-4px_rgba(2,132,199,0.28)]",
      danger: "bg-danger-600 text-white hover:bg-danger-700 active:bg-danger-800 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_4px_10px_-4px_rgba(220,38,38,0.25)]",
      outline: "border border-border-hairline bg-surface-card hover:bg-surface-subtle hover:border-slate-300 dark:hover:border-slate-500 text-slate-800 dark:text-slate-100 shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
      ghost: "bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200"
    };

    const sizes = {
      sm: "h-9 px-3.5 text-sm",
      md: "h-11 px-5 text-sm sm:text-base",
      lg: "h-12 px-7 text-base"
    };

    return (
      <button
        ref={ref}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        disabled={isLoading || props.disabled}
        {...props}
      >
        {isLoading ? (
          <span className="ml-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : null}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
