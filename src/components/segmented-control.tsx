"use client";
import type { ReactNode } from "react";
/** The same geometry, focus and arrow-key behavior for page switches and form choices. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
  radio = false,
  disabled = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  className?: string;
  radio?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={`segmented-control ${className}`}
      role={radio ? "radiogroup" : "group"}
      aria-label={label}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          role={radio ? "radio" : undefined}
          aria-checked={radio ? option.value === value : undefined}
          aria-pressed={radio ? undefined : option.value === value}
          tabIndex={option.value === value ? 0 : -1}
          className={option.value === value ? "active selected" : ""}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            if (
              ![
                "ArrowLeft",
                "ArrowRight",
                "ArrowUp",
                "ArrowDown",
                "Home",
                "End",
              ].includes(event.key)
            )
              return;
            event.preventDefault();
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? options.length - 1
                  : (index +
                      (["ArrowRight", "ArrowDown"].includes(event.key)
                        ? 1
                        : -1) +
                      options.length) %
                    options.length;
            onChange(options[next].value);
            (
              event.currentTarget.parentElement?.children[
                next
              ] as HTMLButtonElement
            )?.focus();
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
