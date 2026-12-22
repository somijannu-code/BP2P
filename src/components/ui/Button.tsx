import React from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost' | 'brand' | 'gradient';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const baseStyles =
      'inline-flex items-center justify-center font-semibold transition-all rounded-xl cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#08111b] disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none active:scale-[0.985]';

    const variants = {
      primary:
        'bg-[var(--bkc-navy)] text-white hover:opacity-92 shadow-[var(--bkc-shadow-sm)]',
      brand:
        'bkc-btn-gradient text-white',
      gradient:
        'bkc-btn-gradient text-white',
      secondary:
        'bg-[var(--bkc-surface-alt)] text-[var(--bkc-ink)] hover:bg-[var(--bkc-rule)]/70',
      outline:
        'border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)] shadow-[0_1px_2px_rgba(10,34,57,0.03)]',
      destructive:
        'bg-[#b42318] text-white hover:bg-[#912018] shadow-[var(--bkc-shadow-sm)]',
      ghost:
        'bg-transparent text-[var(--bkc-muted)] hover:text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]',
    };

    const sizes = {
      sm: 'text-xs px-3 py-1.5 gap-1.5 min-h-[34px]',
      md: 'text-xs sm:text-sm px-4 py-2 gap-2 min-h-[40px]',
      lg: 'text-sm sm:text-base px-5 py-2.5 gap-2.5 min-h-[46px]',
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && <span className="shrink-0">{leftIcon}</span>
        )}
        <span>{children}</span>
        {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';
