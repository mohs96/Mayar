import React from 'react';
import { cn } from './Button';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, ...props }, ref) => {
    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label className="text-sm font-semibold text-slate-800">
            {label}
          </label>
        )}
        <input
          ref={ref}
          className={cn(
            "flex h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:border-primary-600 focus-visible:ring-2 focus-visible:ring-primary-600/20 disabled:cursor-not-allowed disabled:opacity-50 transition-colors duration-150",
            error && "border-danger-600 focus-visible:border-danger-600 focus-visible:ring-danger-600/20",
            className
          )}
          {...props}
        />
        {error && <span className="text-xs font-medium text-danger-700">{error}</span>}
      </div>
    );
  }
);
Input.displayName = 'Input';
