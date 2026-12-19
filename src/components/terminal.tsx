"use client";
import { useWorkspace } from "@/domain/store";
import { browserSupabase } from "@/lib/supabase/client";
import { ConnectWallet } from "./connect-wallet";
import { Cloud, LogOut } from "lucide-react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { ru } from "@/lib/locale";
import {
  Activity,
  ArrowDownUp,
  ClipboardList,
  ChartNoAxesCombined,
  Check,
  LayoutDashboard,
  Layers3,
  Network,
  MoreHorizontal,
  Settings,
  Wallet,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { OrdersPage, PositionsPage, WalletsPage } from "./management";
import { fastSpring } from "./motion-tokens";
import { ActivityPage, FundingPage, SettingsPage } from "./operations";
import { Overview } from "./overview";
import { AccountsPage } from "./accounts";
import { TradeWorkspace } from "./trade";
import { Button, IconButton, Modal } from "./ui";
import { CounterScope } from "./counter-text";
import { OrderQueueRunner } from "./order-queue";
const DevAnnotations = dynamic(() => import("./dev-annotations"), {
  ssr: false,
});
const nav = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "wallets", label: "Wallets", icon: Wallet },
  { id: "accounts", label: "Схема счетов", icon: Network },
  { id: "trade", label: "Trade", icon: ChartNoAxesCombined },
  { id: "orders", label: "Orders", icon: ClipboardList },
  { id: "positions", label: "Мои ставки", icon: Layers3 },
  { id: "funding", label: "Funding", icon: ArrowDownUp },
  { id: "activity", label: "Activity", icon: Activity },
];
export function Terminal() {
  const path = usePathname();
  const router = useRouter();
  const current = path === "/" ? "overview" : path.split("/")[1];
  const label = nav.find((item) => item.id === current)?.label ?? "Settings";
  const store = useWorkspace(
    useShallow((state) => ({
      ready: state.ready,
      error: state.error,
      toast: state.toast,
      compact: state.data.settings.compact,
      syncStatus: state.syncStatus,
      workspaceId: state.workspaceId,
      addWallet: state.addWallet,
      dismissError: state.dismissError,
      clearToast: state.clearToast,
    })),
  );
  const [more, setMore] = useState(false);
  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  useLayoutEffect(() => {
    if (!header.current) return;
    const measure = () =>
      setHeaderHeight(
        Math.ceil(header.current!.getBoundingClientRect().height),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header.current);
    return () => observer.disconnect();
  }, [current]);
  useEffect(() => {
    if (!store.workspaceId) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("@/domain/wallet-updates").then(({ startWalletUpdates }) => {
      if (!disposed) stop = startWalletUpdates(store.workspaceId);
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [store.workspaceId]);
  useEffect(() => {
    if (![...nav.map((n) => n.id), "settings"].includes(current)) return;
    if (!useWorkspace.getState().ready)
      void useWorkspace.getState().initialize();
  }, [current]);
  useEffect(() => {
    if (!store.workspaceId) return;
    const client = browserSupabase();
    const refresh = () => {
      void useWorkspace
        .getState()
        .refresh()
        .catch(() => {});
    };
    let checking = false;
    let version = "";
    const checkVersion = async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const response = await fetch("/api/workspace?version=1", {
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = await response.json();
        const next = `${data.revision}:${data.updated_at}`;
        if (next !== version) {
          version = next;
          refresh();
        }
      } catch {
        /* Realtime or the next foreground check will retry. */
      } finally {
        checking = false;
      }
    };
    let disposed = false;
    const channel = client.channel(`workspace:${store.workspaceId}`).on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "workspaces",
        filter: `id=eq.${store.workspaceId}`,
      },
      refresh,
    );
    void client.auth
      .getSession()
      .then(async ({ data }: { data: { session: Session | null } }) => {
        if (disposed || !data.session) return;
        // Cookies can be ready before Realtime has received the browser JWT.
        // An anonymous join cannot see the private workspace filter column.
        await client.realtime.setAuth(data.session.access_token);
        if (!disposed)
          channel.subscribe((status: string) => {
            if (status === "SUBSCRIBED") refresh();
          });
      })
      .catch(() => {});
    const interval = setInterval(checkVersion, 15000);
    const balances = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        useWorkspace.getState().syncStatus === "saved"
      )
        void useWorkspace
          .getState()
          .refreshBalances()
          .catch(() => {});
    }, 60000);
    const focus = () => {
      if (document.visibilityState === "visible") {
        refresh();
        if (useWorkspace.getState().syncStatus === "saved")
          void useWorkspace
            .getState()
            .refreshBalances()
            .catch(() => {});
      }
    };
    focus();
    document.addEventListener("visibilitychange", focus);
    const auth = client.auth.onAuthStateChange((event: AuthChangeEvent) => {
      if (event === "SIGNED_OUT") {
        useWorkspace.getState().resetSession();
        router.replace("/login");
      }
    });
    return () => {
      disposed = true;
      clearInterval(interval);
      clearInterval(balances);
      void client.removeChannel(channel);
      document.removeEventListener("visibilitychange", focus);
      auth.data.subscription.unsubscribe();
    };
  }, [store.workspaceId, router]);
  useEffect(() => {
    const flush = () => {
      void useWorkspace.getState().flush();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  useEffect(() => {
    if (!store.toast) return;
    const id = setTimeout(() => useWorkspace.getState().clearToast(), 5000);
    return () => clearTimeout(id);
  }, [store.toast]);
  useEffect(() => {
    document.title = `${ru(label)} — PolyDesk`;
  }, [label]);
  const reduced = useReducedMotion();
  if (![...nav.map((n) => n.id), "settings"].includes(current)) return null;
  return (
    <div
      className={`app-shell ${store.compact ? "density-compact" : ""}`}
      style={{ "--shell-height": `${headerHeight}px` } as React.CSSProperties}
    >
      {store.ready && <OrderQueueRunner workspaceId={store.workspaceId} />}
      <a className="skip-link" href="#main">
        {ru("Skip to content")}
      </a>
      <header className="topbar" ref={header}>
        <Link href="/" className="brand" aria-label={ru("PolyDesk overview")}>
          <svg
            className="brand-monogram"
            viewBox="0 0 36 36"
            aria-hidden="true"
          >
            <path d="M6 29V7h12a7 7 0 0 1 0 14H6" />
            <path d="M16 29V15h8a7 7 0 0 1 0 14h-8" />
          </svg>
          <span>{ru("PolyDesk")}</span>
        </Link>
        <div className="topbar-divider" />
        <nav className="desktop-nav" aria-label={ru("Main navigation")}>
          {nav.map((n) => (
            <Link
              href={n.id === "overview" ? "/" : `/${n.id}`}
              key={n.id}
              className={current === n.id ? "active" : ""}
              aria-current={current === n.id ? "page" : undefined}
            >
              <n.icon size={16} strokeWidth={1.75} aria-hidden="true" />
              {ru(n.label)}
              {current === n.id && (
                <motion.span
                  className="nav-pill"
                  layoutId="desktop-navigation"
                  transition={fastSpring}
                />
              )}
            </Link>
          ))}
        </nav>
        <div className="topbar-actions">
          <span
            className="cloud-status"
            data-state={store.syncStatus}
            title="Синхронизация Supabase"
          >
            <Cloud size={15} />
            <span>
              {store.syncStatus === "saving"
                ? "Сохраняем…"
                : store.syncStatus === "error"
                  ? "Не сохранено"
                  : store.syncStatus === "loading"
                    ? "Подключаем…"
                    : "Сохранено"}
            </span>
          </span>
          <IconButton
            label="Выйти из аккаунта"
            onClick={async () => {
              await browserSupabase().auth.signOut();
              useWorkspace.getState().resetSession();
              router.replace("/login");
            }}
          >
            <LogOut size={17} />
          </IconButton>
          <Link
            className={`icon-button settings-link ${current === "settings" ? "active" : ""}`}
            aria-label={ru("Settings")}
            href="/settings"
          >
            <Settings size={18} />
          </Link>
        </div>
      </header>
      <main id="main" className={`page-container page-${current}`}>
        <h1 className="sr-only">{ru(label)}</h1>
        {ru(
          store.error && (
            <div className="workspace-error" role="alert">
              {ru(store.error)}
              <Button onClick={() => void useWorkspace.getState().retrySave()}>
                {store.ready ? "Повторить сохранение" : "Повторить загрузку"}
              </Button>
              {store.ready && (
                <IconButton
                  label={ru("Dismiss workspace error")}
                  onClick={store.dismissError}
                >
                  <X size={16} />
                </IconButton>
              )}
            </div>
          ),
        )}
        {!store.ready ? (
          store.error ? (
            <div className="panel workspace-load-failure">
              <h2>Не удалось загрузить кабинет</h2>
              <p>
                Обновление данных прервалось. Повторите загрузку кнопкой выше.
              </p>
            </div>
          ) : (
            <div className="app-loading" role="status">
              <div />
              <div />
              <span>{ru("Loading your workspace…")}</span>
            </div>
          )
        ) : (
          <CounterScope key={current}>
            <div className="page-content">
              {current === "overview" ? (
                <Overview />
              ) : current === "trade" ? (
                <TradeWorkspace />
              ) : current === "wallets" ? (
                <WalletsPage onAdd={() => setAddWalletOpen(true)} />
              ) : current === "accounts" ? (
                <AccountsPage />
              ) : current === "orders" ? (
                <OrdersPage />
              ) : current === "positions" ? (
                <PositionsPage />
              ) : current === "funding" ? (
                <FundingPage />
              ) : current === "activity" ? (
                <ActivityPage />
              ) : (
                <SettingsPage />
              )}
            </div>
          </CounterScope>
        )}
      </main>
      <nav className="mobile-nav" aria-label={ru("Mobile navigation")}>
        {["overview", "trade", "wallets", "funding", "activity"].map((id) => {
          const n = nav.find((n) => n.id === id)!;
          return (
            <Link
              href={id === "overview" ? "/" : `/${id}`}
              key={id}
              className={current === id ? "active" : ""}
              aria-current={current === id ? "page" : undefined}
            >
              {current === id && (
                <motion.span
                  className="nav-lens"
                  layoutId="mobile-navigation"
                  transition={fastSpring}
                />
              )}
              <n.icon size={20} />
              <span>{ru(n.label)}</span>
            </Link>
          );
        })}
        <button
          onClick={() => setMore(true)}
          className={
            ["orders", "positions", "accounts", "settings"].includes(current)
              ? "active"
              : ""
          }
        >
          <MoreHorizontal size={20} />
          <span>{ru("More")}</span>
        </button>
      </nav>
      <Modal
        open={more}
        onClose={() => setMore(false)}
        title={ru("Personal workspace")}
        description={ru("Navigate and manage your local trading workspace.")}
      >
        <div className="more-navigation">
          {[...nav, { id: "settings", label: "Settings", icon: Settings }].map(
            (n) => (
              <Link
                key={n.id}
                href={n.id === "overview" ? "/" : `/${n.id}`}
                onClick={() => setMore(false)}
              >
                <n.icon size={18} />
                {ru(n.label)}
                {current === n.id && <Check size={16} />}
              </Link>
            ),
          )}
        </div>
      </Modal>
      <AnimatePresence initial={false}>
        {ru(
          store.toast && (
            <motion.div
              className="toast"
              role="status"
              initial={{ opacity: 0, y: reduced ? 0 : 8, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%" }}
              exit={{ opacity: 0, y: reduced ? 0 : 4, x: "-50%" }}
              transition={{ duration: 0.2 }}
            >
              <Check size={17} />
              <span>{ru(store.toast)}</span>
              <button
                aria-label={ru("Dismiss notification")}
                onClick={store.clearToast}
              >
                <X size={15} />
              </button>
            </motion.div>
          ),
        )}
      </AnimatePresence>
      <ConnectWallet
        open={addWalletOpen}
        onClose={() => setAddWalletOpen(false)}
      />
      <DevAnnotations />
    </div>
  );
}
