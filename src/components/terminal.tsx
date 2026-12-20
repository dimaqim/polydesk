"use client";
import { startExecutionHistory } from "./use-venue-executions";
import { useWorkspace } from "@/domain/store";
import { ru } from "@/lib/locale";
import { browserSupabase } from "@/lib/supabase/client";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import {
  ArrowDownUp,
  ChartNoAxesCombined,
  Check,
  CircleAlert,
  Cloud,
  Layers3,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Network,
  Wallet,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { AccountsPage } from "./accounts";
import { FundingPage } from "./bridge-funding";
import { BetsPage } from "./bets";
import { ConnectWallet } from "./connect-wallet";
import { CounterScope } from "./counter-text";
import { fastSpring } from "./motion-tokens";
import { OrderQueueRunner } from "./order-queue";
import { PhoneWalletDialog } from "./phone-wallet-dialog";
import { TradeWorkspace } from "./trade";
import { Button, IconButton, Modal } from "./ui";
import { WalletsPage } from "./wallets";
const Overview = dynamic(() =>
  import("./overview").then((module) => module.Overview),
);
const LiquidMetalBackground = dynamic(
  () => import("./liquid-metal-background"),
  { ssr: false },
);
const DevAnnotations = dynamic(() => import("./dev-annotations"), {
  ssr: false,
});
const nav = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "wallets", label: "Wallets", icon: Wallet },
  { id: "accounts", label: "Схема счетов", icon: Network },
  { id: "trade", label: "Trade", icon: ChartNoAxesCombined },
  { id: "positions", label: "Мои ставки", icon: Layers3 },
  { id: "funding", label: "Funding", icon: ArrowDownUp },
];
export function Terminal() {
  const path = usePathname();
  const router = useRouter();
  const current =
    path === "/"
      ? "overview"
      : path.split("/")[1] === "orders"
        ? "positions"
        : path.split("/")[1];
  const label = nav.find((item) => item.id === current)?.label ?? "PolyDesk";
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
  const toastIsError =
    !!store.toast &&
    /не удалось|ошиб|не обновл|недоступ|отклон|недостаточ|не исполн/i.test(
      store.toast,
    );
  const [more, setMore] = useState(false);
  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const [headerHeight, setHeaderHeight] = useState(72);
  useLayoutEffect(() => {
    if (!header.current) return;
    const measure = () =>
      setHeaderHeight(
        getComputedStyle(header.current!).position === "fixed"
          ? 0
          : Math.ceil(header.current!.getBoundingClientRect().height),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header.current);
    return () => observer.disconnect();
  }, [current]);
  useEffect(() => {
    if (!store.workspaceId) return;
    let disposed = false;
    const stopHistory = startExecutionHistory(store.workspaceId);
    let stop: (() => void) | undefined;
    void import("@/domain/wallet-updates").then(({ startWalletUpdates }) => {
      if (!disposed) stop = startWalletUpdates(store.workspaceId);
    });
    return () => {
      disposed = true;
      stopHistory();
      stop?.();
    };
  }, [store.workspaceId]);
  useEffect(() => {
    if (!nav.map((n) => n.id).includes(current)) return;
    if (!useWorkspace.getState().ready)
      void useWorkspace.getState().initialize();
  }, [current]);
  useEffect(() => {
    if (!store.workspaceId) return;
    const client = browserSupabase();
    let disposed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (disposed || refreshTimer || document.visibilityState !== "visible")
        return;
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        if (!disposed)
          void useWorkspace
            .getState()
            .refresh()
            .catch(() => {});
      }, 350);
    };
    let checking = false;
    let version = "";
    const checkVersion = async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const response = await fetch("/api/workspace?version=1", {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return;
        const data = await response.json();
        const next = `${data.revision}:${data.updated_at}`;
        if (version && next !== version) refresh();
        version = next;
      } catch {
        /* Realtime or the next foreground check will retry. */
      } finally {
        checking = false;
      }
    };
    let subscribed = false;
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
            if (status === "SUBSCRIBED") {
              if (subscribed) refresh();
              subscribed = true;
            }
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
    document.addEventListener("visibilitychange", focus);
    const auth = client.auth.onAuthStateChange((event: AuthChangeEvent) => {
      if (event === "SIGNED_OUT") {
        useWorkspace.getState().resetSession();
        router.replace("/login");
      }
    });
    return () => {
      disposed = true;
      clearTimeout(refreshTimer);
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
    const online = () => {
      void useWorkspace.getState().retrySave();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", online);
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
  if (!nav.map((n) => n.id).includes(current)) return null;
  return (
    <div
      className={`app-shell ${store.compact ? "density-compact" : ""}`}
      style={{ "--shell-height": `${headerHeight}px` } as React.CSSProperties}
    >
      <LiquidMetalBackground />
      {store.ready && <OrderQueueRunner workspaceId={store.workspaceId} />}
      <a className="skip-link" href="#main">
        {ru("Skip to content")}
      </a>
      <header className="topbar" ref={header}>
        <nav className="desktop-nav" aria-label={ru("Main navigation")}>
          {nav.map((n) => (
            <Link
              href={n.id === "overview" ? "/" : `/${n.id}`}
              key={n.id}
              className={current === n.id ? "active" : ""}
              aria-label={ru(n.label)}
              aria-current={current === n.id ? "page" : undefined}
            >
              <n.icon size={16} strokeWidth={1.75} aria-hidden="true" />
              <span className="nav-label">{ru(n.label)}</span>
            </Link>
          ))}
        </nav>
        <div className="topbar-actions">
          <span
            className="cloud-status"
            data-state={store.syncStatus}
            title={
              store.syncStatus === "error"
                ? "Не сохранено — проверьте подключение"
                : store.syncStatus === "saving"
                  ? "Сохраняем изменения"
                  : "Изменения сохранены"
            }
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
        </div>
      </header>
      <main id="main" className={`page-container page-${current}`}>
        <PhoneWalletDialog />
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
                <BetsPage />
              ) : current === "positions" ? (
                <BetsPage />
              ) : current === "funding" ? (
                <FundingPage />
              ) : null}
            </div>
          </CounterScope>
        )}
      </main>
      <nav className="mobile-nav" aria-label={ru("Mobile navigation")}>
        {["overview", "trade", "wallets", "funding"].map((id) => {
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
            ["positions", "accounts"].includes(current) ? "active" : ""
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
          {nav.map((n) => (
            <Link
              key={n.id}
              href={n.id === "overview" ? "/" : `/${n.id}`}
              onClick={() => setMore(false)}
            >
              <n.icon size={18} />
              {ru(n.label)}
              {current === n.id && <Check size={16} />}
            </Link>
          ))}
        </div>
      </Modal>
      <AnimatePresence initial={false}>
        {ru(
          store.toast && (
            <motion.div
              className={`toast ${toastIsError ? "toast-error" : ""}`}
              role={toastIsError ? "alert" : "status"}
              initial={{ opacity: 0, y: reduced ? 0 : -4, x: 0 }}
              animate={{ opacity: 1, y: 0, x: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -4, x: 0 }}
              transition={{ duration: 0.2 }}
            >
              {toastIsError ? <CircleAlert size={17} /> : <Check size={17} />}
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
