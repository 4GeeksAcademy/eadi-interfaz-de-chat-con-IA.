"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type Role = "user" | "assistant";

type Message = {
  id: string;
  role: Role;
  content: string;
  time: string;
};

type Usage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

type Totals = {
  prompt: number;
  completion: number;
  total: number;
};

type PersistedState = {
  messages: Message[];
  latestUsage: Usage;
  totals: Totals;
  modelUsed: string;
  responseMs: number;
  tokensPerSecond: number;
};

type ChatApiResponse = {
  message?: string;
  error?: string;
  model?: string;
  usage?: Partial<Usage>;
};

const STORAGE_KEY = "chat-groq-state-v1";
const THEME_KEY = "chat-ui-theme-v1";

const EMPTY_USAGE: Usage = {
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0
};

const EMPTY_TOTALS: Totals = {
  prompt: 0,
  completion: 0,
  total: 0
};

function toTimeLabel() {
  return new Date().toLocaleTimeString("es-ES", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function safeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("es-ES").format(value);
}

async function parseJsonResponse<T>(response: Response): Promise<{ data: T | null; raw: string }> {
  const raw = await response.text();

  if (!raw.trim()) {
    return { data: null, raw };
  }

  try {
    return { data: JSON.parse(raw) as T, raw };
  } catch {
    return { data: null, raw };
  }
}

function mapRequestError(error: unknown) {
  const message = error instanceof Error ? error.message : "Error inesperado en la solicitud.";

  if (
    message.includes("Failed to execute 'json' on 'Response'") ||
    message.includes("Unexpected end of JSON input")
  ) {
    return "El servidor devolvio una respuesta invalida o vacia.";
  }

  if (message.includes("HTTP") || message.includes("status") || message.includes("fetch")) {
    return "No fue posible completar la solicitud en este momento. Intenta nuevamente.";
  }

  return message;
}

export default function HomePage() {
  const [inputValue, setInputValue] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestUsage, setLatestUsage] = useState<Usage>(EMPTY_USAGE);
  const [totals, setTotals] = useState<Totals>(EMPTY_TOTALS);
  const [modelUsed, setModelUsed] = useState("llama-3.1-8b-instant");
  const [responseMs, setResponseMs] = useState(0);
  const [tokensPerSecond, setTokensPerSecond] = useState(0);
  const [isMetricsOpen, setIsMetricsOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [themeMode, setThemeMode] = useState<"light" | "dark">("light");
  const [isThemeReady, setIsThemeReady] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);

      if (savedTheme === "light" || savedTheme === "dark") {
        setThemeMode(savedTheme);
      } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setThemeMode("dark");
      }
    } catch {
      setThemeMode("light");
    } finally {
      setIsThemeReady(true);
    }
  }, []);

  useEffect(() => {
    if (!isThemeReady) {
      return;
    }

    document.documentElement.dataset.theme = themeMode;
    localStorage.setItem(THEME_KEY, themeMode);
  }, [isThemeReady, themeMode]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setIsHydrated(true);
        return;
      }

      const parsed = JSON.parse(raw) as Partial<PersistedState>;

      if (Array.isArray(parsed.messages)) {
        const valid = parsed.messages.filter(
          (message) =>
            message &&
            typeof message.id === "string" &&
            typeof message.content === "string" &&
            typeof message.time === "string" &&
            (message.role === "user" || message.role === "assistant")
        );
        setMessages(valid);
      }

      if (parsed.latestUsage) {
        setLatestUsage({
          prompt_tokens: safeNumber(parsed.latestUsage.prompt_tokens),
          completion_tokens: safeNumber(parsed.latestUsage.completion_tokens),
          total_tokens: safeNumber(parsed.latestUsage.total_tokens)
        });
      }

      if (parsed.totals) {
        setTotals({
          prompt: safeNumber(parsed.totals.prompt),
          completion: safeNumber(parsed.totals.completion),
          total: safeNumber(parsed.totals.total)
        });
      }

      if (typeof parsed.modelUsed === "string" && parsed.modelUsed.trim()) {
        setModelUsed(parsed.modelUsed);
      }

      setResponseMs(safeNumber(parsed.responseMs));
      setTokensPerSecond(safeNumber(parsed.tokensPerSecond));
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    } finally {
      setIsHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    const payload: PersistedState = {
      messages,
      latestUsage,
      totals,
      modelUsed,
      responseMs,
      tokensPerSecond
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [isHydrated, messages, latestUsage, totals, modelUsed, responseMs, tokensPerSecond]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const conversationForApi = useMemo(
    () => messages.map((message) => ({ role: message.role, content: message.content })),
    [messages]
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const prompt = inputValue.trim();
    if (!prompt || isLoading) {
      return;
    }

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: prompt,
      time: toTimeLabel()
    };

    setMessages((current) => [...current, userMessage]);
    setInputValue("");
    setError(null);
    setIsLoading(true);

    const start = performance.now();

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: [...conversationForApi, { role: "user", content: prompt }]
        })
      });

      const { data, raw } = await parseJsonResponse<ChatApiResponse>(response);

      if (!response.ok) {
        const hasFriendlyError =
          typeof data?.error === "string" &&
          !data.error.includes("HTTP") &&
          !data.error.toLowerCase().includes("stack") &&
          !data.error.toLowerCase().includes("trace");

        if (hasFriendlyError) {
          throw new Error(data.error);
        }

        const fallbackHasContent = raw.replace(/\s+/g, " ").trim().length > 0;
        throw new Error(
          fallbackHasContent
            ? "No fue posible procesar la respuesta del servidor. Intenta nuevamente."
            : "No fue posible obtener respuesta de la IA. Intenta nuevamente."
        );
      }

      if (!data) {
        throw new Error("La ruta de chat devolvio una respuesta vacia.");
      }

      const assistantContent = data.message?.trim();
      if (!assistantContent) {
        throw new Error("La IA no devolvio contenido utilizable.");
      }

      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: assistantContent,
        time: toTimeLabel()
      };

      setMessages((current) => [...current, assistantMessage]);

      const usage: Usage = {
        prompt_tokens: safeNumber(data.usage?.prompt_tokens),
        completion_tokens: safeNumber(data.usage?.completion_tokens),
        total_tokens:
          safeNumber(data.usage?.total_tokens) ||
          safeNumber(data.usage?.prompt_tokens) + safeNumber(data.usage?.completion_tokens)
      };

      const elapsedMs = Math.max(1, Math.round(performance.now() - start));
      const tps = usage.completion_tokens > 0 ? usage.completion_tokens / (elapsedMs / 1000) : 0;

      setLatestUsage(usage);
      setTotals((current) => ({
        prompt: current.prompt + usage.prompt_tokens,
        completion: current.completion + usage.completion_tokens,
        total: current.total + usage.total_tokens
      }));
      setModelUsed(data.model || modelUsed);
      setResponseMs(elapsedMs);
      setTokensPerSecond(Number(tps.toFixed(2)));
    } catch (requestError) {
      setError(mapRequestError(requestError));
    } finally {
      setIsLoading(false);
    }
  }

  function clearHistory() {
    setMessages([]);
    setInputValue("");
    setError(null);
    setLatestUsage(EMPTY_USAGE);
    setTotals(EMPTY_TOTALS);
    setResponseMs(0);
    setTokensPerSecond(0);
    localStorage.removeItem(STORAGE_KEY);
  }

  const isDark = themeMode === "dark";

  function toggleTheme() {
    setThemeMode((current) => (current === "light" ? "dark" : "light"));
  }

  const metricsContent = (
    <div
      className={`metrics-root flex h-full flex-col rounded-3xl border p-3 shadow-[0_14px_34px_-24px_rgba(20,39,84,0.45)] md:p-4 ${
        isDark
          ? "metrics-root--dark border-[#2f395a] bg-gradient-to-b from-[#17213a] to-[#11182c]"
          : "border-[#d9def0] bg-gradient-to-b from-[#f6f8ff] to-[#eef2ff]"
      }`}
    >
      <h2 className={`text-sm font-semibold tracking-wide ${isDark ? "text-[#dbe4ff]" : "text-[#2a3d67]"}`}>Metricas</h2>
      <p className={`text-xs ${isDark ? "text-[#8f9bc0]" : "text-[#6f7da4]"}`}>Live stats</p>

      <div className="mt-3 flex flex-1 flex-col justify-between py-3 pr-1 md:hidden">
        <MetricItem label="Prompt ultima respuesta" value={formatNumber(latestUsage.prompt_tokens)} />
        <MetricItem label="Completion ultima respuesta" value={formatNumber(latestUsage.completion_tokens)} />
        <MetricItem label="Total ultima respuesta" value={formatNumber(latestUsage.total_tokens)} />
        <MetricItem label="Tokens totales sesion" value={formatNumber(totals.total)} />
        <MetricItem label="Acumulado prompt" value={formatNumber(totals.prompt)} />
        <MetricItem label="Acumulado completion" value={formatNumber(totals.completion)} />
        <MetricItem label="Modelo" value={modelUsed} />
        <MetricItem label="Tiempo respuesta" value={`${responseMs} ms`} />
        <MetricItem label="Tokens por segundo" value={formatNumber(tokensPerSecond)} />
      </div>

      <div className="mt-2 hidden flex-1 flex-col px-1 py-2 md:flex">
        <MetricItem label="Modelo" value={modelUsed} className="md:h-[52px] md:py-1.5" />

        <div className="mt-2 grid h-full flex-1 grid-cols-2 grid-rows-4 gap-3">
          <MetricItem
            label="Prompt ultima respuesta"
            value={formatNumber(latestUsage.prompt_tokens)}
            className="h-full"
          />
          <MetricItem
            label="Completion ultima respuesta"
            value={formatNumber(latestUsage.completion_tokens)}
            className="h-full"
          />
          <MetricItem label="Total ultima respuesta" value={formatNumber(latestUsage.total_tokens)} className="h-full" />
          <MetricItem label="Tokens totales sesion" value={formatNumber(totals.total)} className="h-full" />
          <MetricItem label="Acumulado prompt" value={formatNumber(totals.prompt)} className="h-full" />
          <MetricItem label="Acumulado completion" value={formatNumber(totals.completion)} className="h-full" />
          <MetricItem label="Tiempo respuesta" value={`${responseMs} ms`} className="h-full" />
          <MetricItem label="Tokens por segundo" value={formatNumber(tokensPerSecond)} className="h-full" />
        </div>
      </div>

      <button
        type="button"
        onClick={clearHistory}
        className={`mt-3 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
          isDark
            ? "border-[#3f4a72] bg-[#1c2744] text-[#d5e1ff] hover:border-[#57a890] hover:text-[#57d7b0]"
            : "border-[#c4ccea] bg-white text-[#2f426f] hover:border-[#0b7f61] hover:text-[#0b7f61]"
        }`}
      >
        Eliminar historial
      </button>
    </div>
  );

  const desktopHighlights = (
    <div className="mb-5 hidden grid-cols-2 gap-3 md:grid">
      <article className="rounded-2xl border border-[#d5ddf5] bg-white/80 p-4 shadow-[0_10px_28px_-24px_rgba(20,39,84,0.5)] backdrop-blur">
        <p className="text-sm font-semibold text-[#2a3d67]">Capabilities</p>
        <ul className="mt-2 space-y-1 text-xs text-[#63729b]">
          <li>- Advanced logical reasoning</li>
          <li>- Professional coding assistance</li>
          <li>- Creative writing and editing</li>
        </ul>
      </article>
      <article className="rounded-2xl border border-[#d5ddf5] bg-white/80 p-4 shadow-[0_10px_28px_-24px_rgba(20,39,84,0.5)] backdrop-blur">
        <p className="text-sm font-semibold text-[#2a3d67]">Privacy</p>
        <p className="mt-2 text-xs leading-5 text-[#63729b]">
          Tus chats se manejan de forma segura y los datos de uso se muestran solo para analisis local.
        </p>
      </article>
    </div>
  );

  return (
    <main
      className={`h-dvh w-full p-0 md:p-5 ${
        isDark
          ? "bg-[radial-gradient(circle_at_8%_4%,#1e2b4a_0%,#10172a_46%,#0c1222_100%)]"
          : "bg-[#f1f2f7] md:bg-[radial-gradient(circle_at_8%_4%,#f7faff_0%,#edf2ff_44%,#e8efff_100%)]"
      }`}
    >
      <div
        className={`mx-auto flex h-full w-full max-w-[1450px] flex-col overflow-hidden md:rounded-[28px] md:border md:shadow-[0_18px_48px_-30px_rgba(20,39,84,0.6)] ${
          isDark ? "bg-[#11192d]/95 md:border-[#2a3559]" : "bg-[#f7f9ff]/90 md:border-[#d8def1]"
        }`}
      >
        <header
          className={`flex h-[74px] shrink-0 items-center justify-between border-b px-4 md:h-[78px] md:px-7 ${
            isDark ? "border-[#2c3a62] bg-[#131e36] md:bg-transparent" : "border-[#dbe2fc] bg-[#f6f7fc] md:bg-transparent"
          }`}
        >
          <div className="flex items-center gap-2 md:block">
            <span className="inline-flex h-8 w-8 items-center justify-center text-[#0b8b69] md:hidden" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="8" />
                <circle cx="19" cy="5" r="2.5" />
              </svg>
            </span>
            <div>
              <h1 className={`text-3xl font-bold md:hidden ${isDark ? "text-[#e4ebff]" : "text-[#243962]"}`}>AI Chat</h1>
              <h1 className={`hidden text-xl font-bold md:block md:text-[31px] ${isDark ? "text-[#e4ebff]" : "text-[#23355f]"}`}>
                AI Chat Assistant
              </h1>
              <p className={`hidden text-xs md:block ${isDark ? "text-[#8f9bc0]" : "text-[#60709b]"}`}>Conectado</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition ${
                isDark
                  ? "border-[#3a476f] bg-[#1a2642] text-[#ffd77a] hover:border-[#4d5e93]"
                  : "border-[#c4cff1] bg-white text-[#2d3e69] hover:border-[#8fa0d8]"
              }`}
              aria-label={isDark ? "Activar modo claro" : "Activar modo oscuro"}
              title={isDark ? "Modo claro" : "Modo oscuro"}
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8">
                  <path d="M12 3v2.5M12 18.5V21M5.64 5.64l1.77 1.77M16.59 16.59l1.77 1.77M3 12h2.5M18.5 12H21M5.64 18.36l1.77-1.77M16.59 7.41l1.77-1.77" />
                  <circle cx="12" cy="12" r="4.2" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
                  <path d="M21 14.2A8.6 8.6 0 1 1 9.8 3a7.3 7.3 0 1 0 11.2 11.2Z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full md:hidden ${
                isDark ? "text-[#dbe4ff]" : "text-[#2d3e69]"
              }`}
              aria-label="Abrir metricas"
              onClick={() => setIsMetricsOpen(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 6h18M3 12h18M3 18h18" />
              </svg>
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 md:gap-4 md:px-4 md:py-4">
          <section
            className={`relative flex min-h-0 w-full flex-col md:w-[72%] md:rounded-[24px] md:border ${
              isDark ? "md:border-[#2c3a62] md:bg-[#11192e]/35" : "md:border-[#dbe2fc] md:bg-white/45"
            }`}
          >
            <div
              className={`min-h-0 flex-1 overflow-y-auto px-4 pb-28 pt-3 md:bg-transparent md:px-6 md:pt-6 ${
                isDark ? "bg-[#111725]" : "bg-[#f0f1f7]"
              }`}
            >
              {desktopHighlights}

              {error ? (
                <div className="mb-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              ) : null}

              {messages.length === 0 ? (
                <div
                  className={`flex h-full min-h-[220px] items-center justify-center rounded-2xl border text-sm md:rounded-3xl ${
                    isDark ? "border-[#344266] bg-[#18223b] text-[#94a2c8]" : "border-[#d9e0f7] bg-white/90 text-[#60709b]"
                  }`}
                >
                  Haz tu primera pregunta y comienza la conversacion.
                </div>
              ) : (
                <div className="space-y-4 pb-3 md:space-y-5">
                  {messages.map((message) => {
                    const isUser = message.role === "user";

                    return (
                      <article key={message.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[93%] md:max-w-[78%] ${isUser ? "text-right" : "text-left"}`}
                        >
                          <p
                            className={`mb-1.5 px-1 text-[11px] font-semibold ${
                              isUser ? "text-[#7a84a9]" : "text-[#7c8cb2]"
                            } md:hidden`}
                          >
                            {isUser ? "You" : "AI Assistant"} - {message.time}
                          </p>
                          <div
                            className={`rounded-3xl px-4 py-3 text-[15px] leading-6 shadow-sm md:rounded-2xl md:px-5 md:py-3.5 md:text-[14px] ${
                              isUser
                                ? "rounded-tr-lg bg-gradient-to-r from-[#0a7f62] to-[#076c53] text-white md:rounded-tr-md md:from-[#0b8f6e] md:to-[#08785c] md:shadow-[0_16px_30px_-24px_rgba(6,114,87,0.8)]"
                                : "rounded-tl-lg border border-[#d4ddf8] bg-[#eaedf8] text-[#4e628f] md:rounded-tl-md md:border-[#dce4fb] md:bg-[#f6f8ff] md:text-[#23355f] md:shadow-[0_15px_25px_-26px_rgba(32,56,110,0.7)]"
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{message.content}</p>
                            <p
                              className={`mt-1 hidden text-[11px] ${
                                isUser ? "text-white/75" : "text-[#7c8cb2] md:text-[#6a789f]"
                              } md:block`}
                            >
                              {isUser ? "Usuario" : "IA"} - {message.time}
                            </p>
                          </div>
                        </div>
                      </article>
                    );
                  })}

                  {isLoading ? (
                    <article className="flex justify-start">
                      <div
                        className={`rounded-full border px-4 py-2 text-sm ${
                          isDark ? "border-[#3b4c75] bg-[#1a2744] text-[#9fb0da]" : "border-[#d3dcfa] bg-[#f1f4ff] text-[#4a5d8d]"
                        }`}
                      >
                        La IA esta respondiendo...
                      </div>
                    </article>
                  ) : null}

                  <div ref={endRef} />
                </div>
              )}
            </div>

            <form
              onSubmit={handleSubmit}
              className={`absolute inset-x-0 bottom-0 border-t px-3 py-4 backdrop-blur md:rounded-b-[24px] md:px-6 md:py-3 ${
                isDark ? "border-[#2c3a62] bg-[#111a2d]/92 md:bg-[#111a2d]/92" : "border-[#dbe2fc] bg-[#f3f4fa]/96 md:bg-[#f8f9ff]/95"
              }`}
            >
              <div
                className={`flex items-center gap-2 rounded-[18px] border px-3 py-2 shadow-[0_12px_24px_-24px_rgba(30,56,110,0.9)] md:rounded-[18px] md:px-4 md:py-2.5 ${
                  isDark
                    ? "border-[#3a4a74] bg-[#1a2642]"
                    : "border-[#9eafe5] bg-[#f7f8ff] md:border-[#c8d2f4] md:bg-white"
                }`}
              >
                <button
                  type="button"
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    isDark ? "text-[#9badd6]" : "text-[#556b9d]"
                  }`}
                  aria-label="Adjuntar"
                >
                  <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.9">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>
                <input
                  type="text"
                  value={inputValue}
                  onChange={(event) => setInputValue(event.target.value)}
                  placeholder="Escribe tu pregunta..."
                  className={`h-10 min-w-0 flex-1 border-none bg-transparent px-1 text-[15px] outline-none md:px-2 md:text-[15px] ${
                    isDark ? "text-[#dce6ff] placeholder:text-[#7c8db8]" : "text-[#31466f] placeholder:text-[#7b86ac]"
                  }`}
                />
                  <button
                  type="submit"
                  disabled={isLoading || inputValue.trim().length === 0}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#0b8e6d] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60 md:h-10 md:w-auto md:bg-gradient-to-r md:from-[#0b8e6d] md:to-[#08795d] md:px-4 md:text-sm md:font-semibold md:text-white"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6 md:hidden">
                    <path d="M3 20.4 22 12 3 3.6v6.6L16.2 12 3 13.8v6.6Z" />
                  </svg>
                  <span className="hidden md:inline">Enviar</span>
                </button>
              </div>
            </form>
          </section>

          <aside className="hidden w-[28%] min-w-[295px] md:block">{metricsContent}</aside>
        </div>
      </div>

      {isMetricsOpen ? (
        <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={() => setIsMetricsOpen(false)}>
          <div
            className={`absolute right-0 top-0 h-full w-[85%] max-w-[340px] p-3 ${isDark ? "bg-[#101a2e]" : "bg-[#f8f9ff]"}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className={`text-sm font-semibold ${isDark ? "text-[#dce6ff]" : "text-[#23355f]"}`}>Metricas</h3>
              <button
                type="button"
                onClick={() => setIsMetricsOpen(false)}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border ${
                  isDark ? "border-[#3a4a74] text-[#dce6ff]" : "border-[#c4cff1] text-[#2d3e69]"
                }`}
                aria-label="Cerrar metricas"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className="h-[calc(100%-36px)]">{metricsContent}</div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

type MetricItemProps = {
  label: string;
  value: string;
  className?: string;
};

function MetricItem({ label, value, className }: MetricItemProps) {
  return (
    <article
      className={`flex flex-col justify-center rounded-xl border border-[#d2daf3] bg-white px-2.5 py-1 shadow-[0_12px_24px_-26px_rgba(25,45,95,0.85)] ${className ?? ""}`}
    >
      <p className="text-[10px] leading-tight tracking-wide text-[#60709b]">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold leading-tight text-[#22345e]">{value}</p>
    </article>
  );
}
