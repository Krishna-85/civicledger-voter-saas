"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../../messages/en.json";
import hiMessages from "../../../messages/hi.json";
import type { LocaleCode } from "@/domain/types";
import { PwaRegistrar } from "@/components/providers/PwaRegistrar";

interface LocaleContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  setLocale: () => undefined,
});

export function useAppLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: "default" | "success" | "error";
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => undefined,
});

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

class ClientErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Unexpected UI error" };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="m-6 card-surface p-7 border-red-200 bg-red-50/40">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Widget Error Boundary
          </h2>
          <p className="mt-1 text-sm text-slate-600">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="mt-4 control-radius bg-[#5865F2] px-4 py-2 text-sm font-medium text-white transition-premium active:scale-95"
          >
            Reset View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      })
  );

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const locale = useSyncExternalStore<LocaleCode>(
    (onStoreChange) => {
      window.addEventListener("storage", onStoreChange);
      window.addEventListener("cl-locale-change", onStoreChange);
      return () => {
        window.removeEventListener("storage", onStoreChange);
        window.removeEventListener("cl-locale-change", onStoreChange);
      };
    },
    () => {
      try {
        const saved = window.localStorage.getItem("cl_locale");
        return saved === "hi" ? "hi" : "en";
      } catch {
        return "en";
      }
    },
    () => "en"
  );

  const setLocale = useCallback((next: LocaleCode) => {
    try {
      window.localStorage.setItem("cl_locale", next);
      window.dispatchEvent(new Event("cl-locale-change"));
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4000);
  }, []);

  const messages = useMemo(
    () => (locale === "hi" ? hiMessages : enMessages),
    [locale]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <LocaleContext.Provider value={{ locale, setLocale }}>
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="Asia/Kolkata"
        >
          <ToastContext.Provider value={{ pushToast }}>
            <PwaRegistrar />
            <ClientErrorBoundary>
              {children}
              {toasts.length > 0 && (
                <div
                  aria-live="polite"
                  className="fixed bottom-24 right-6 z-50 flex flex-col gap-2 max-w-sm"
                >
                  {toasts.map((t) => (
                    <div
                      key={t.id}
                      className="glass-tooltip shadow-lg px-4 py-3 text-sm"
                    >
                      <p className="font-semibold text-slate-900">{t.title}</p>
                      {t.description && (
                        <p className="text-xs text-slate-600 mt-0.5">
                          {t.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </ClientErrorBoundary>
          </ToastContext.Provider>
        </NextIntlClientProvider>
      </LocaleContext.Provider>
    </QueryClientProvider>
  );
}
