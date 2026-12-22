import React from 'react';
import { cn } from '@/lib/utils';
import { SelectField } from './SelectField';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftAddon?: React.ReactNode;
  rightAddon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, helperText, error, leftAddon, rightAddon, id, disabled, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;
    const helperId = helperText ? `${inputId}-help` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full space-y-1">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftAddon && (
            <div className="absolute left-3 flex items-center pointer-events-none text-slate-400">
              {leftAddon}
            </div>
          )}
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            className={cn(
              'w-full min-h-[42px] rounded-xl text-sm bg-[var(--bkc-surface,#ffffff)] border transition-all shadow-[0_1px_2px_rgba(11,31,58,0.04)]',
              'px-3.5 py-2 text-[var(--bkc-ink,#0e2a47)] placeholder:text-[var(--bkc-muted,#52637a)]/75',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary,#0b57d0)]/20 focus-visible:border-[var(--bkc-primary,#0b57d0)]',
              'disabled:bg-[var(--bkc-surface-alt,#f1f5f9)] disabled:opacity-65 disabled:cursor-not-allowed',
              leftAddon ? 'pl-9' : '',
              rightAddon ? 'pr-9' : '',
              error
                ? 'border-rose-500 focus-visible:ring-rose-500/20 focus-visible:border-rose-500'
                : 'border-[var(--bkc-rule,#d8e0ea)] hover:border-[var(--bkc-rule-strong,#b9c6d6)]',
              className
            )}
            {...props}
          />
          {rightAddon && (
            <div className="absolute right-3 flex items-center pointer-events-none text-slate-400">
              {rightAddon}
            </div>
          )}
        </div>
        {error ? (
          <p id={errorId} role="alert" className="text-xs font-semibold text-rose-500">
            {error}
          </p>
        ) : helperText ? (
          <p id={helperId} className="text-xs text-slate-500 dark:text-slate-400">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  ({ className, label, helperText, error, id, children, disabled, value, defaultValue, onChange, name, required, title, ...props }, _ref) => {
    const generatedId = React.useId();
    const selectId = id || generatedId;
    const helperId = helperText ? `${selectId}-help` : undefined;
    const errorId = error ? `${selectId}-error` : undefined;
    const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-semibold text-[var(--bkc-ink,#0e2a47)]">
            {label}
          </label>
        )}
        <SelectField
          id={selectId}
          name={name}
          value={value !== undefined ? (Array.isArray(value) ? value[0] : value) : undefined}
          defaultValue={defaultValue !== undefined ? (Array.isArray(defaultValue) ? defaultValue[0] : defaultValue) : undefined}
          onChange={onChange as any}
          disabled={disabled}
          required={required}
          title={title}
          aria-label={props['aria-label']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={describedBy}
          aria-invalid={Boolean(error)}
          className={cn(
            error && 'border-rose-500 focus-visible:border-rose-500 focus-visible:ring-rose-500/20',
            className
          )}
        >
          {children}
        </SelectField>
        {error ? (
          <p id={errorId} role="alert" className="text-xs font-semibold text-rose-500">
            {error}
          </p>
        ) : helperText ? (
          <p id={helperId} className="text-xs text-[var(--bkc-muted,#52637a)]">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

Select.displayName = 'Select';
