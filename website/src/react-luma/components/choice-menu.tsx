import React, {useEffect, useRef, useState} from 'react';
import './choice-menu.css';

type ChoiceMenuOption<Value extends string> = {
  value: Value;
  label: string;
  compactLabel?: readonly string[];
  badge?: string;
  disabled?: boolean;
  disabledLabel?: string;
};

/** A single-choice menu with an optional stacked label at narrow widths. */
export function ChoiceMenu<Value extends string>({label, options, value, onChange}: {
  label: string;
  options: readonly ChoiceMenuOption<Value>[];
  value?: Value;
  onChange: (value: Value) => void;
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedOption = options.find(option => option.value === value) ?? options[0];

  useEffect(() => {
    if (!isMenuOpen) return;
    const selectedOption = menuRef.current?.querySelector<HTMLButtonElement>(
      '[data-luma-backend-option][aria-checked="true"]:not(:disabled)'
    );
    (selectedOption || menuRef.current?.querySelector<HTMLButtonElement>('[data-luma-backend-option]:not(:disabled)'))?.focus();
    const handleOutsideInteraction = (event: Event) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideInteraction);
    // Focus destinations remain reliable when Safari blur has no relatedTarget.
    document.addEventListener('focusin', handleOutsideInteraction);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteraction);
      document.removeEventListener('focusin', handleOutsideInteraction);
    };
  }, [isMenuOpen]);

  return (
    <div
        ref={menuRef}
        data-luma-backend-dropdown=""
        onKeyDown={event => {
          if (!isMenuOpen || event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setIsMenuOpen(false);
          menuRef.current?.querySelector<HTMLButtonElement>('[data-luma-backend-trigger]')?.focus();
        }}
      >
        <button
          type="button"
          data-luma-backend-trigger=""
          aria-label={selectedOption ? label + ': ' + selectedOption.label : label}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen(open => !open)}
        >
          <span data-luma-backend-label="">{selectedOption?.label}</span>
          <span data-luma-backend-compact-label="" aria-hidden="true">
            {selectedOption?.compactLabel?.map((line, index) => <span key={index}>{line}</span>) ?? selectedOption?.label}
          </span>
          {selectedOption?.badge ? (
            <span data-luma-backend-badge="">{selectedOption.badge}</span>
          ) : null}
          <span data-luma-backend-caret="" aria-hidden="true" />
        </button>
        {isMenuOpen ? (
          <div
            data-luma-backend-options=""
            role="menu"
            aria-label={label + " options"}
            onKeyDown={event => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
              event.preventDefault();
              const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
              if (!options.length) return;
              const current = options.findIndex(option => option === document.activeElement);
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
                (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
              options[next]?.focus();
            }}
          >
            {options.map(option => (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={option.value === value}
                data-luma-backend-option={option.value}
                disabled={option.disabled}
                onClick={() => {
                  setIsMenuOpen(false);
                  menuRef.current?.querySelector<HTMLButtonElement>('[data-luma-backend-trigger]')?.focus();
                  onChange(option.value);
                }}
              >
                <span data-luma-backend-indicator="" aria-hidden="true" />
                <span>{option.label}</span>
                {option.badge ? <span data-luma-backend-badge="">{option.badge}</span> : null}
                {option.disabledLabel ? <span data-luma-backend-unavailable="">{option.disabledLabel}</span> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
  );
}
