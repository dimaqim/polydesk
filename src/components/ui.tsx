"use client";
import { ru } from "@/lib/locale";
import * as Dialog from "@radix-ui/react-dialog";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import * as SelectPrimitive from "@radix-ui/react-select";
import {
  ArrowUpRight,
  Bitcoin,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CloudSnow,
  Gamepad2,
  Info,
  Landmark,
  MoreHorizontal,
  Rocket,
  Search,
  Trophy,
  X,
} from "lucide-react";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import Image from "next/image";
import { createPortal } from "react-dom";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import {
  Children,
  cloneElement,
  type ReactElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { fastSpring, surfaceSpring } from "./motion-tokens";
import { useMobile } from "./use-mobile";
import { CounterText } from "./counter-text";
const currencyFormats = new Map<number, Intl.NumberFormat>();
const decimalFormats = new Map<number, Intl.NumberFormat>();
export const money = (n: number, decimals = 2) => {
  let formatter = currencyFormats.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    currencyFormats.set(decimals, formatter);
  }
  return formatter.format(n);
};
export const number = (n: number, d = 2) => {
  let formatter = decimalFormats.get(d);
  if (!formatter) {
    formatter = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: d });
    decimalFormats.set(d, formatter);
  }
  return formatter.format(n);
};
export const cents = (n: number) => `${number(n * 100, 1)}¢`;
export const signed = (n: number) =>
  `${n >= 0 ? "+" : "−"}${money(Math.abs(n))}`;
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const dateTime = (s: string | number) =>
  new Intl.DateTimeFormat("ru-RU", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(new Date(s));
export const accessDeadline = (seconds: number) =>
  new Intl.DateTimeFormat("ru-RU", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Kyiv",
  }).format(new Date(seconds * 1000));
export function Button({
  children,
  className = "",
  variant = "secondary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "buy";
}) {
  return (
    <button
      className={`button ${variant} ${className}`}
      type="button"
      {...props}
    >
      {ru(children)}
    </button>
  );
}
export function IconButton({
  children,
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <Button
      variant="ghost"
      className="icon-button"
      aria-label={ru(label)}
      title={ru(label)}
      {...props}
    >
      {ru(children)}
    </Button>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  if (hint)
    return (
      <div className="field">
        <div className="field-label">
          <label htmlFor={id}>{ru(label)}</label>
          <InfoTip label={`О поле «${ru(label)}»`}>{ru(hint)}</InfoTip>
        </div>
        {Children.map(children, (child) =>
          isValidElement(child)
            ? cloneElement(child as ReactElement<{ id?: string }>, { id })
            : child,
        )}
      </div>
    );
  return (
    <label className="field">
      <span>{ru(label)}</span>
      {ru(children)}
    </label>
  );
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`input ${props.className ?? ""}`} />;
}
export function InfoTip({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = root.current?.getBoundingClientRect();
      if (rect)
        setPosition({
          top: Math.min(window.innerHeight - 180, rect.bottom + 8),
          left: Math.max(
            12,
            Math.min(window.innerWidth - 332, rect.right - 320),
          ),
        });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      clearTimeout(leave.current);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  return (
    <span
      className="info-tip"
      ref={root}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") {
          clearTimeout(leave.current);
          setOpen(true);
        }
      }}
      onPointerLeave={() => {
        leave.current = setTimeout(() => setOpen(false), 140);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          event.stopPropagation();
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <span
            className="info-tip-content info-tip-floating"
            id={id}
            role="tooltip"
            style={position}
            onPointerEnter={() => clearTimeout(leave.current)}
            onPointerLeave={() => setOpen(false)}
          >
            {children}
          </span>,
          document.body,
        )}
    </span>
  );
}
export function Select({
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  required,
  name,
  id,
  className,
  "aria-label": label,
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  onChange?: (event: { target: { value: string } }) => void;
}) {
  const background = useRef(new Map<HTMLElement, boolean>());
  const restoreBackground = useCallback(() => {
    for (const [element, wasInert] of background.current)
      element.inert = wasInert;
    background.current.clear();
  }, []);
  useEffect(() => restoreBackground, [restoreBackground]);
  const options = Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        value?: string;
        children?: ReactNode;
        disabled?: boolean;
      }>(child)
    )
      return [];
    const text = Children.toArray(child.props.children).join("");
    const optionValue = String(child.props.value ?? text);
    return [
      {
        value: optionValue,
        label: optionValue === "Market" ? "Рыночная" : ru(text),
        disabled: child.props.disabled,
      },
    ];
  });
  // Radix reserves the empty value for a placeholder. Group pickers use it intentionally.
  const empty = "__polydesk_empty__";
  const encode = (v: unknown) => String(v ?? "") || empty;
  return (
    <div className="select-wrap">
      <SelectPrimitive.Root
        onOpenChange={(open) => {
          if (!open) {
            restoreBackground();
            return;
          }
          // Radix traps focus and hides background from AT; native inert also
          // removes background controls from the browser's keyboard sequence.
          for (const element of Array.from(document.body.children)) {
            if (
              element instanceof HTMLElement &&
              !element.querySelector(".styled-select-content")
            ) {
              background.current.set(element, element.inert);
              element.inert = true;
            }
          }
        }}
        value={value === undefined ? undefined : encode(value)}
        defaultValue={
          defaultValue === undefined ? undefined : encode(defaultValue)
        }
        onValueChange={(next) =>
          onChange?.({ target: { value: next === empty ? "" : next } })
        }
        disabled={disabled}
        required={required}
        name={name}
      >
        <SelectPrimitive.Trigger
          id={id}
          aria-label={ru(label)}
          className={`input styled-select-trigger ${className ?? ""}`}
        >
          <SelectPrimitive.Value />
          <SelectPrimitive.Icon asChild>
            <ChevronDown size={14} aria-hidden="true" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            className="styled-select-content"
            aria-label={ru(label)}
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            align="start"
          >
            <SelectPrimitive.ScrollUpButton className="styled-select-scroll">
              <ChevronUp size={15} />
            </SelectPrimitive.ScrollUpButton>
            <SelectPrimitive.Viewport className="styled-select-viewport">
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={encode(option.value)}
                  value={encode(option.value)}
                  disabled={option.disabled}
                  textValue={option.label}
                  data-value={option.value}
                  className="styled-select-option"
                >
                  <SelectPrimitive.ItemText>
                    {option.label}
                  </SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="styled-select-check">
                    <Check size={15} />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
            <SelectPrimitive.ScrollDownButton className="styled-select-scroll">
              <ChevronDown size={15} />
            </SelectPrimitive.ScrollDownButton>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}
export function Tabs<T extends string>({
  values,
  value,
  onChange,
  label,
  small = false,
}: {
  values: T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
}) {
  const id = useId();
  return (
    <LayoutGroup id={id}>
      <div
        role="group"
        aria-label={ru(label)}
        className={`segmented ${small ? "small" : ""}`}
      >
        {values.map((v) => (
          <button
            type="button"
            key={v}
            aria-pressed={v === value}
            className={v === value ? "active" : ""}
            onClick={() => onChange(v)}
          >
            {v === value && (
              <motion.span
                className="tab-lens"
                layoutId="active-tab"
                transition={fastSpring}
              />
            )}
            {ru(v)}
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}
export function CheckBox({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        aria-label={ru(label)}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
      />
      <span aria-hidden="true">{checked && <Check size={12} />}</span>
    </label>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  if (children === "" || children === null || children === undefined)
    return null;
  return <span className={`badge ${tone}`}>{ru(children)}</span>;
}
export function Status({ status }: { status: string }) {
  const tone = ["Filled", "Completed", "Enabled", "Open", "Demo"].includes(
    status,
  )
    ? "positive"
    : ["Rejected", "Failed"].includes(status)
      ? "negative"
      : ["Partial", "Pending", "Triggered"].includes(status)
        ? "warning"
        : "neutral";
  return (
    <Badge tone={tone}>
      <span className="status-dot" />
      {ru(status === "Partial" ? "Partially filled" : status)}
    </Badge>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-mark">
        <Search size={24} />
      </div>
      <h3>
        {ru(title)}{" "}
        <InfoTip label={`Подробнее: ${ru(title)}`}>{ru(description)}</InfoTip>
      </h3>
      {ru(action)}
    </div>
  );
}
export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`panel ${className}`}>{ru(children)}</section>;
}
export function PanelHead({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel-head">
      <div>
        <h2>
          {ru(title)}{" "}
          {subtitle && (
            <InfoTip label={`О разделе «${ru(title)}»`}>{ru(subtitle)}</InfoTip>
          )}
        </h2>
      </div>
      {ru(action)}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = "Search…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search-box">
      <Search size={16} />
      <input
        aria-label={ru(placeholder)}
        placeholder={ru(placeholder)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {ru(
        value && (
          <button aria-label={ru("Clear search")} onClick={() => onChange("")}>
            <X size={14} />
          </button>
        ),
      )}
    </div>
  );
}
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  drawer = false,
  wide = false,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  drawer?: boolean;
  wide?: boolean;
  className?: string;
}) {
  const mobile = useMobile(),
    reduced = useReducedMotion(),
    descriptionId = useId();
  const instant = className.includes("command-dialog");
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <AnimatePresence initial={false}>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay forceMount asChild>
              <motion.div
                className="dialog-overlay"
                data-motion
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: instant ? 0 : 0.18 }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              forceMount
              asChild
              onOpenAutoFocus={() => {
                returnFocus.current =
                  document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                const target = returnFocus.current;
                const openDialogs = Array.from(
                  document.querySelectorAll(
                    '[role="dialog"][data-state="open"]',
                  ),
                );
                const top = openDialogs.at(-1);
                if (
                  target?.isConnected &&
                  !target.closest('[role="dialog"][data-state="closed"]') &&
                  (!top || top.contains(target))
                )
                  target.focus();
              }}
              aria-describedby={description ? descriptionId : undefined}
            >
              <motion.section
                data-motion
                className={`dialog ${drawer ? "dialog-details" : ""} ${wide ? "wide" : ""} ${className}`}
                initial={
                  instant
                    ? false
                    : {
                        opacity: 0,
                        y: reduced ? 0 : mobile ? 12 : 8,
                        scale: reduced ? 1 : 0.97,
                      }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: reduced ? 0 : 4,
                  scale: reduced ? 1 : 0.99,
                  transition: {
                    duration: instant ? 0 : 0.18,
                    ease: [0.22, 1, 0.36, 1],
                  },
                }}
                transition={instant ? { duration: 0 } : surfaceSpring}
              >
                <header className="dialog-head">
                  <div>
                    <Dialog.Title>{ru(title)}</Dialog.Title>
                    {ru(
                      description && (
                        <Dialog.Description id={descriptionId}>
                          {ru(description)}
                        </Dialog.Description>
                      ),
                    )}
                  </div>
                  <Dialog.Close asChild>
                    <IconButton label={ru("Close dialog")}>
                      <X size={18} />
                    </IconButton>
                  </Dialog.Close>
                </header>
                <div className="dialog-body">{ru(children)}</div>
              </motion.section>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

export function Menu({
  items,
}: {
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <IconButton label={ru("More actions")}>
          <MoreHorizontal size={18} />
        </IconButton>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" align="end" sideOffset={6}>
          {items.map((x, i) => (
            <Dropdown.Item
              className={x.danger ? "negative" : ""}
              key={i}
              onSelect={x.onClick}
            >
              {ru(x.label)}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
export function ErrorMessage({ children }: { children: ReactNode }) {
  return children ? (
    <div className="error-message" role="alert">
      {ru(children)}
    </div>
  ) : null;
}
export function DetailRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="detail-row">
      <span>{ru(label)}</span>
      <strong>{ru(children)}</strong>
    </div>
  );
}
export function WalletMark({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="wallet-mark"
      style={{ "--wallet-color": color } as React.CSSProperties}
    >
      {ru(name.replace("PM-", "").slice(0, 2))}
    </span>
  );
}
export function MarketMark({
  symbol,
  color,
  image,
}: {
  symbol: string;
  color: string;
  image?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const Icon =
    (
      {
        "₿": Bitcoin,
        G: Gamepad2,
        F: Landmark,
        A: Trophy,
        L: CircleDot,
        N: CloudSnow,
        S: Rocket,
      } as Record<string, typeof Bitcoin>
    )[symbol] ?? ChartNoAxesCombined;
  return (
    <span
      className="market-mark"
      aria-hidden="true"
      style={{ "--market-color": color } as React.CSSProperties}
    >
      {image && failed !== image ? (
        <Image
          src={image}
          alt=""
          width={40}
          height={40}
          unoptimized
          onError={() => setFailed(image)}
        />
      ) : (
        <Icon size={21} strokeWidth={1.8} />
      )}
    </span>
  );
}
export function TextLink({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="text-link" onClick={onClick}>
      {ru(children)}
      <ArrowUpRight size={14} />
    </button>
  );
}
export function download(
  name: string,
  content: string,
  type = "application/json",
) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function csv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    const str = String(v ?? "");
    const safe = /^[=+@\-\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    keys.map(escape).join(","),
    ...rows.map((r) => keys.map((k) => escape(r[k])).join(",")),
  ].join("\r\n");
}

export function SummaryCards({
  items,
}: {
  items: {
    label: string;
    value: ReactNode;
    detail?: string;
    tone?: string;
    badge?: string;
  }[];
}) {
  return (
    <div className="summary-strip metric-grid">
      {items.map((item, index) => (
        <div
          className={`summary-card${index === 0 ? " summary-card-featured" : ""}`}
          key={item.label}
        >
          <div className="summary-card-heading">
            <span>{item.label}</span>
            {item.detail && !/\d/.test(item.detail) && (
              <InfoTip label={`О показателе «${item.label}»`}>
                {item.detail}
              </InfoTip>
            )}
            {item.badge && (
              <span className="summary-card-badge">
                <CounterText>{item.badge}</CounterText>
              </span>
            )}
          </div>
          <strong className={item.tone}>
            <CounterText>{item.value}</CounterText>
          </strong>
          {item.detail && /\d/.test(item.detail) && (
            <small>
              <CounterText>{item.detail}</CounterText>
            </small>
          )}
        </div>
      ))}
    </div>
  );
}
