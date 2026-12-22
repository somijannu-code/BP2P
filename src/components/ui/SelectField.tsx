'use client';

// =============================================================================
// Bankscart shared accessible custom dropdown (<SelectField>).
// Replaces OS-native <select> popups across Borrower, Lender, Admin and shared UI
// with a crisp Open Ledger portal listbox supporting keyboard navigation,
// type-ahead, dark mode, auto flip/clamp positioning, and <option> children.
// =============================================================================

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

export interface SelectFieldProps {
  id?: string;
  name?: string;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: SelectChangeEvent) => void;
  onValueChange?: (value: string) => void;
  options?: SelectOption[];
  children?: React.ReactNode;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  menuClassName?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  title?: string;
}

function nodeToText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return nodeToText(node.props.children);
  }
  return '';
}

function extractOptions(children: React.ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  const visit = (nodes: React.ReactNode) => {
    React.Children.forEach(nodes, (child) => {
      if (!React.isValidElement(child)) return;
      if (child.type === React.Fragment) {
        visit((child.props as { children?: React.ReactNode }).children);
        return;
      }
      if (child.type === 'option') {
        const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
        const label = nodeToText(props.children).trim();
        const value = props.value !== undefined ? String(props.value) : label;
        out.push({ value, label: label || value, disabled: Boolean(props.disabled) });
      } else if (child.type === 'optgroup') {
        visit((child.props as { children?: React.ReactNode }).children);
      }
    });
  };
  visit(children);
  return out;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function SelectField({
  id,
  name,
  value,
  defaultValue,
  onChange,
  onValueChange,
  options,
  children,
  placeholder = 'Select…',
  disabled = false,
  required = false,
  size = 'md',
  className,
  menuClassName,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: SelectFieldProps) {
  const autoId = useId();
  const controlId = id || autoId;
  const listboxId = `${controlId}-listbox`;

  const items = useMemo(
    () => (options && options.length > 0 ? options : extractOptions(children)),
    [options, children]
  );

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(
    defaultValue !== undefined ? String(defaultValue) : ''
  );
  const currentValue = isControlled ? String(value) : internalValue;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const typeAheadRef = useRef<{ text: string; timer: number | null }>({ text: '', timer: null });

  const selectedIndex = useMemo(
    () => items.findIndex((o) => o.value === currentValue),
    [items, currentValue]
  );
  const selectedOption = selectedIndex >= 0 ? items[selectedIndex] : undefined;

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 180), vw - pad * 2);
    const spaceBelow = vh - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const estimatedHeight = Math.min(items.length * 42 + 16, 288);
    const openUp = spaceBelow < Math.min(estimatedHeight, 180) && spaceAbove > spaceBelow;
    const left = Math.min(Math.max(rect.left, pad), vw - width - pad);

    if (openUp) {
      setCoords({
        bottom: vh - rect.top + gap,
        left,
        width,
        maxHeight: Math.max(120, Math.min(288, spaceAbove)),
      });
    } else {
      setCoords({
        top: rect.bottom + gap,
        left,
        width,
        maxHeight: Math.max(120, Math.min(288, spaceBelow)),
      });
    }
  }, [items.length]);

  const commitValue = useCallback(
    (nextVal: string) => {
      if (!isControlled) setInternalValue(nextVal);
      onValueChange?.(nextVal);
      if (onChange) {
        const target = { value: nextVal, name };
        onChange({ target, currentTarget: target });
      }
    },
    [isControlled, name, onChange, onValueChange]
  );

  const openMenu = useCallback(() => {
    if (disabled || items.length === 0) return;
    computePosition();
    setOpen(true);
    const startIdx =
      selectedIndex >= 0 && !items[selectedIndex]?.disabled
        ? selectedIndex
        : items.findIndex((o) => !o.disabled);
    setActiveIndex(startIdx);
  }, [computePosition, disabled, items, selectedIndex]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    computePosition();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      computePosition();
    };
    const onResize = () => computePosition();
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [computePosition, open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const optionEl = document.getElementById(`${listboxId}-opt-${activeIndex}`);
    optionEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, listboxId, open]);

  const moveActive = (delta: 1 | -1) => {
    if (items.length === 0) return;
    let idx = activeIndex;
    for (let step = 0; step < items.length; step++) {
      idx = (idx + delta + items.length) % items.length;
      if (!items[idx]?.disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openMenu();
      else moveActive(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else moveActive(-1);
      return;
    }
    if (e.key === 'Home' && open) {
      e.preventDefault();
      const first = items.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
      return;
    }
    if (e.key === 'End' && open) {
      e.preventDefault();
      for (let i = items.length - 1; i >= 0; i--) {
        if (!items[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && !items[activeIndex]?.disabled) {
        commitValue(items[activeIndex].value);
        closeMenu(true);
      }
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab' && open) {
      setOpen(false);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const store = typeAheadRef.current;
      store.text = (store.text + e.key).toLowerCase();
      if (store.timer) window.clearTimeout(store.timer);
      store.timer = window.setTimeout(() => {
        store.text = '';
      }, 550);
      const matchIdx = items.findIndex(
        (o) => !o.disabled && o.label.toLowerCase().startsWith(store.text)
      );
      if (matchIdx >= 0) {
        if (!open) commitValue(items[matchIdx].value);
        else setActiveIndex(matchIdx);
      }
    }
  };

  const isEmptySelection =
    !selectedOption || (selectedOption.value === '' && /^[-—\s]*(not given|choose|select)/i.test(selectedOption.label));

  const sizeClass = size === 'sm' ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[42px] px-3.5 py-2 text-sm';

  return (
    <>
      {name && <input type="hidden" name={name} value={currentValue} required={required} />}
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={required || undefined}
        disabled={disabled}
        title={title}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          'bkc-select-trigger group inline-flex w-full items-center justify-between gap-2.5 rounded-xl border text-left font-medium transition-all',
          'bg-[var(--bkc-surface,#ffffff)] border-[var(--bkc-rule,#d8e0ea)] text-[var(--bkc-ink,#0e2a47)]',
          'shadow-[0_1px_2px_rgba(11,31,58,0.04)]',
          'hover:border-[var(--bkc-rule-strong,#b9c6d6)]',
          'focus-visible:outline-none focus-visible:border-[var(--bkc-primary,#0b57d0)] focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary,#0b57d0)]/20',
          open && 'border-[var(--bkc-primary,#0b57d0)] ring-2 ring-[var(--bkc-primary,#0b57d0)]/20',
          'disabled:cursor-not-allowed disabled:bg-[var(--bkc-surface-alt,#f1f5f9)] disabled:opacity-65',
          sizeClass,
          className
        )}
      >
        <span
          className={cn(
            'truncate',
            isEmptySelection && 'font-normal text-[var(--bkc-muted,#52637a)]'
          )}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-4 w-4 shrink-0 text-[var(--bkc-muted,#52637a)] transition-transform duration-150 group-hover:text-[var(--bkc-ink,#0e2a47)]',
            open && 'rotate-180 text-[var(--bkc-primary,#0b57d0)]'
          )}
        />
      </button>

      {open &&
        coords && (
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 120,
            }}
            className={cn(
              'bkc-select-menu overflow-y-auto rounded-xl border border-[var(--bkc-rule,#d8e0ea)] bg-[var(--bkc-surface,#ffffff)] p-1.5',
              'shadow-[0_12px_32px_rgba(11,31,58,0.16),0_2px_8px_rgba(11,31,58,0.06)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.55)]',
              menuClassName
            )}
          >
            {items.map((opt, idx) => {
              const isSelected = opt.value === currentValue;
              const isActive = idx === activeIndex;
              return (
                <div
                  key={`${opt.value}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  onMouseEnter={() => {
                    if (!opt.disabled) setActiveIndex(idx);
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => {
                    if (opt.disabled) return;
                    commitValue(opt.value);
                    closeMenu(true);
                  }}
                  className={cn(
                    'flex cursor-pointer select-none items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
                    opt.disabled && 'cursor-not-allowed opacity-45',
                    isSelected
                      ? 'bg-[var(--bkc-primary-soft,#e8f0fe)] font-semibold text-[var(--bkc-primary-hover,#0842a0)] dark:text-[#93c5fd]'
                      : isActive
                      ? 'bg-[var(--bkc-surface-alt,#f1f5f9)] text-[var(--bkc-ink,#0e2a47)]'
                      : 'text-[var(--bkc-body,#334155)] hover:bg-[var(--bkc-surface-alt,#f1f5f9)]'
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-[var(--bkc-primary,#0b57d0)]"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
    </>
  );
}
