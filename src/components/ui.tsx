"use client";
import { SegmentedControl } from "./segmented-control";
import { WalletAvatar } from "./wallet-avatar";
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
  CircleCheck,
  CircleAlert,
  Clock3,
  LoaderCircle,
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
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { surfaceSpring } from "./motion-tokens";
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
  const trigger = useRef<HTMLButtonElement>(null);
  const tooltip = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      const box = tooltip.current?.getBoundingClientRect();
      if (!anchor || !box) return;
      const gutter = 12;
      const below = anchor.bottom + 8;
      const top =
        below + box.height <= window.innerHeight - gutter
          ? below
          : anchor.top - box.height - 8;
      const next = {
        top: Math.max(
          gutter,
          Math.min(window.innerHeight - box.height - gutter, top),
        ),
        left: Math.max(
          gutter,
          Math.min(window.innerWidth - box.width - gutter, anchor.left),
        ),
      };
      setPosition((old) =>
        old?.top === next.top && old.left === next.left ? old : next,
      );
    };
    place();
    const observer = new ResizeObserver(place);
    if (tooltip.current) observer.observe(tooltip.current);
    if (trigger.current) observer.observe(trigger.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      clearTimeout(leave.current);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (
        !root.current?.contains(event.target as Node) &&
        !tooltip.current?.contains(event.target as Node)
      )
        setOpen(false);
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
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !tooltip.current?.contains(event.relatedTarget)
        )
          setOpen(false);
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
        ref={trigger}
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onClick={(event) => {
          event.stopPropagation();
          setPosition(null);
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
            ref={tooltip}
            style={{ ...position, visibility: position ? "visible" : "hidden" }}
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
  return (
    <SegmentedControl
      label={ru(label)}
      value={value}
      onChange={onChange}
      options={values.map((v) => ({ value: v, label: ru(v) }))}
      className={`segmented ${small ? "small" : ""}`}
    />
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
  const tone = [
    "Filled",
    "Completed",
    "Enabled",
    "Open",
    "Demo",
    "Connected",
    "Подключён",
    "Подключен",
  ].includes(status)
    ? "positive"
    : ["Rejected", "Failed"].includes(status) ||
        /ошиб|отклон|error|fail/i.test(status)
      ? "negative"
      : [
            "Partial",
            "Pending",
            "Исполняется",
            "Triggered",
            "Данные задерживаются",
            "Обновляем данные",
          ].includes(status)
        ? "warning"
        : "neutral";
  const Icon =
    status === "Исполняется"
      ? LoaderCircle
      : tone === "positive"
        ? CircleCheck
        : tone === "negative"
          ? CircleAlert
          : tone === "warning"
            ? Clock3
            : CircleDot;
  return (
    <span data-status={status} className={`badge status-badge status-${tone}`}>
      <Icon size={13} aria-hidden="true" />
      {ru(status === "Partial" ? "Partially filled" : status)}
    </span>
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
export function WalletMark({
  name,
  color,
  identity,
}: {
  name: string;
  color: string;
  identity?: string;
}) {
  return (
    <span
      className="wallet-mark"
      aria-hidden="true"
      style={{ "--wallet-color": color } as React.CSSProperties}
    >
      <WalletAvatar identity={identity ?? color ?? name} />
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

type MetricVisual =
  | "wallets"
  | "capital"
  | "liquidity"
  | "positions"
  | "orders"
  | "complete"
  | "partial"
  | "fees"
  | "trend"
  | "markets"
  | "route";
function MetricDiagram({
  visual,
  tone,
}: {
  visual: MetricVisual;
  tone?: string;
}) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <svg
      className="metric-diagram"
      viewBox="0 0 140 80"
      aria-hidden="true"
      focusable="false"
      {...common}
    >
      {visual === "trend" ? (
        <>
          <path className="metric-gridline" d="M8 20H132M8 40H132M8 60H132" />
          <path
            d={
              tone === "negative"
                ? "M12 18H36L57 40H78L105 65H128M113 65H128V50"
                : tone === "positive"
                  ? "M12 65H36L57 44H78L105 18H128M113 18H128V33"
                  : "M12 42H128M116 30L128 42L116 54"
            }
          />
        </>
      ) : visual === "route" ? (
        <>
          <rect x="10" y="24" width="34" height="32" rx="7" />
          <path d="M44 40H94M83 29L94 40L83 51" />
          <rect x="96" y="24" width="34" height="32" rx="7" />
        </>
      ) : visual === "wallets" ? (
        <>
          <rect x="30" y="14" width="76" height="44" rx="8" />
          <rect x="18" y="26" width="76" height="44" rx="8" />
          <path d="M73 42H98V56H73Z" />
          <circle cx="82" cy="49" r="2" fill="currentColor" />
        </>
      ) : visual === "liquidity" ? (
        <>
          <path d="M16 24H124M16 40H102M16 56H80" />
          <circle cx="124" cy="24" r="5" />
          <circle cx="102" cy="40" r="5" />
          <circle cx="80" cy="56" r="5" />
        </>
      ) : visual === "capital" || visual === "fees" ? (
        <>
          <ellipse cx="55" cy="25" rx="31" ry="11" />
          <path d="M24 25V53C24 67 86 67 86 53V25M24 39C24 53 86 53 86 39" />
          <circle cx="106" cy="50" r="20" />
          <path d="M106 39V61M112 42H103C96 42 96 50 103 50H108C115 50 115 58 108 58H99" />
        </>
      ) : visual === "markets" || visual === "positions" ? (
        <>
          <rect x="14" y="18" width="31" height="46" rx="6" />
          <rect x="54" y="29" width="31" height="35" rx="6" />
          <rect x="94" y="12" width="31" height="52" rx="6" />
          <path d="M22 53H37M62 53H77M102 53H117" />
        </>
      ) : (
        <>
          <rect x="29" y="10" width="67" height="60" rx="7" />
          <path d="M42 26H80M42 38H70M42 50H64" />
          {visual === "complete" ? (
            <path d="M78 54L89 65L112 39" />
          ) : visual === "partial" ? (
            <>
              <circle cx="100" cy="54" r="17" />
              <path d="M100 37V54H117" />
            </>
          ) : (
            <>
              <path d="M87 55H120M109 44L120 55L109 66" />
            </>
          )}
        </>
      )}
    </svg>
  );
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
    visual?: MetricVisual;
  }[];
}) {
  return (
    <div className="summary-strip metric-grid">
      {items.map((item, index) => (
        <div
          className={`summary-card metric-card metric-palette-${index % 4}${item.tone ? ` metric-${item.tone}` : ""}`}
          key={item.label}
        >
          <div className="summary-card-heading">
            <span>{item.label}</span>
            {item.detail && (
              <InfoTip label={`О показателе «${item.label}»`}>
                {item.detail}
              </InfoTip>
            )}
          </div>
          <strong className="metric-value">
            <CounterText>{item.value}</CounterText>
          </strong>
          {item.visual && (
            <MetricDiagram visual={item.visual} tone={item.tone} />
          )}
        </div>
      ))}
    </div>
  );
}
