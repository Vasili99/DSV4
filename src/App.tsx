import { useState, useRef, useEffect, useCallback } from "react";
import "./App.css";
import BrainAnimation from "./BrainAnimation";

const SUPABASE_FN =
  "https://ouhjeqgveakbtslhsfnd.supabase.co/functions/v1/deepseek-proxy";

type Theme = "dark" | "light";
type Lang = "ru" | "en";
type FontFam = "system" | "georgia" | "courier" | "comic";

const FONTS: Record<FontFam, string> = {
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
  courier: "'Courier New', 'Fira Code', monospace",
  comic: "'Comic Sans MS', 'Segoe Print', cursive",
};

const T: Record<Lang, Record<string, string>> = {
  ru: {
    title: "DS.V4",
    newChat: "+ Новый",
    placeholder: "Напишите сообщение...",
    hint: "DS.V4 • DeepSeek API",
    settings: "Настройки",
    theme: "Тема",
    themeDark: "🌙 Тёмная",
    themeLight: "☀️ Светлая",
    fontSize: "Размер шрифта",
    font: "Шрифт",
    language: "Язык",
    close: "Закрыть",
    stop: "Стоп",
  },
  en: {
    title: "DS.V4",
    newChat: "+ New",
    placeholder: "Message DS.V4...",
    hint: "DS.V4 • DeepSeek API",
    settings: "Settings",
    theme: "Theme",
    themeDark: "🌙 Dark",
    themeLight: "☀️ Light",
    fontSize: "Font size",
    font: "Font",
    language: "Language",
    close: "Close",
    stop: "Stop",
  },
};

interface Message {
  role: "user" | "assistant";
  content: string;
}

function loadSetting<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem("dsv4_" + key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function saveSetting(key: string, value: unknown) {
  localStorage.setItem("dsv4_" + key, JSON.stringify(value));
}

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<"deepseek-v4-pro" | "deepseek-v4-flash">(
    "deepseek-v4-pro",
  );
  const [theme, setTheme] = useState<Theme>(() => loadSetting("theme", "dark"));
  const [lang, setLang] = useState<Lang>(() => loadSetting("lang", "ru"));
  const [fontSize, setFontSize] = useState(() => loadSetting("fontSize", 15));
  const [fontFam, setFontFam] = useState<FontFam>(() =>
    loadSetting("fontFam", "system"),
  );
  const [showSettings, setShowSettings] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const t = T[lang];

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.setProperty("--font-size", fontSize + "px");
    document.documentElement.style.setProperty("--font-fam", FONTS[fontFam]);
    saveSetting("theme", theme);
    saveSetting("fontSize", fontSize);
    saveSetting("lang", lang);
    saveSetting("fontFam", fontFam);
  }, [theme, fontSize, lang, fontFam]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height =
      Math.min(
        el.scrollHeight,
        (parseFloat(getComputedStyle(el).lineHeight) || 24) * 13,
      ) + "px";
  }, [input]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const handleSend = useCallback(async () => {
    if (!input.trim() || loading) return;
    const um: Message = { role: "user", content: input.trim() };
    const nm = [...messages, um];
    setMessages(nm);
    setInput("");
    setLoading(true);
    setError(null);
    try {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const res = await fetch(SUPABASE_FN, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: nm.map((m) => ({ role: m.role, content: m.content })),
          stream: false,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(await res.text());
      const d = await res.json();
      setMessages((p) => [
        ...p,
        { role: "assistant", content: d.choices?.[0]?.message?.content || "" },
      ]);
    } catch (e: any) {
      if (e.name !== "AbortError") setError(e.message || String(e));
    }
    setLoading(false);
  }, [input, loading, messages, model]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
    setLoading(false);
  }, []);
  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    setLoading(false);
  }, []);

  return (
    <div className="app-container">
      <header className="chat-header">
        <div className="header-left">
          <h1 className="header-title">{t.title}</h1>
        </div>
        <div className="header-right">
          <button className="header-btn" onClick={handleNewChat}>
            {t.newChat}
          </button>
          <button
            className={
              "model-toggle " + (model === "deepseek-v4-pro" ? "pro" : "flash")
            }
            onClick={() =>
              setModel((p) =>
                p === "deepseek-v4-pro"
                  ? "deepseek-v4-flash"
                  : "deepseek-v4-pro",
              )
            }
          >
            {model === "deepseek-v4-pro" ? "🧠 Pro" : "⚡ Flash"}
          </button>
          <button className="header-btn" onClick={() => setShowSettings(true)}>
            ⚙️
          </button>
        </div>
      </header>

      <div className="chat-messages">
        {error && (
          <div className="message-row assistant">
            <div className="message-avatar">⚠️</div>
            <div className="message-bubble error-bubble">{error}</div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={"message-row " + m.role}>
            <div className="message-avatar">
              {m.role === "user" ? "👤" : "🤖"}
            </div>
            <div className="message-bubble">
              <div className="message-content">{m.content}</div>
            </div>
          </div>
        ))}
        {loading && (
          <div className="message-row assistant">
            <div className="brain-loading">
              <BrainAnimation theme={theme} />
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      <div className="chat-input-area">
        <div className="input-wrapper">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t.placeholder}
            rows={1}
            className="chat-input"
            disabled={loading}
            autoFocus
          />
          {loading ? (
            <button onClick={handleStop} className="stop-btn">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <rect x="4" y="4" width="16" height="16" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!input.trim()}
              className="send-btn"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          )}
        </div>
        <p className="input-hint">{t.hint}</p>
      </div>

      {showSettings && (
        <div
          className="settings-overlay"
          onClick={() => setShowSettings(false)}
        >
          <div className="settings-panel" onClick={(e) => e.stopPropagation()}>
            <h2>{t.settings}</h2>
            <div className="setting-row">
              <div>
                <div className="setting-label">{t.theme}</div>
                <div className="setting-desc">
                  {theme === "dark" ? t.themeDark : t.themeLight}
                </div>
              </div>
              <button
                className="theme-toggle-btn"
                onClick={() =>
                  setTheme((x) => (x === "dark" ? "light" : "dark"))
                }
              >
                {theme === "dark" ? t.themeLight : t.themeDark}
              </button>
            </div>
            <div className="setting-row">
              <div>
                <div className="setting-label">{t.fontSize}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center" }}>
                <input
                  type="range"
                  className="font-slider"
                  min="12"
                  max="20"
                  step="1"
                  value={fontSize}
                  onChange={(e) => setFontSize(+e.target.value)}
                />
                <span className="font-value">{fontSize}px</span>
              </div>
            </div>
            <div className="setting-row">
              <div>
                <div className="setting-label">{t.font}</div>
              </div>
              <select
                className="lang-select"
                value={fontFam}
                onChange={(e) => setFontFam(e.target.value as FontFam)}
              >
                <option value="system">System</option>
                <option value="georgia">Georgia</option>
                <option value="courier">Courier</option>
                <option value="comic">Comic Sans</option>
              </select>
            </div>
            <div className="setting-row">
              <div>
                <div className="setting-label">{t.language}</div>
              </div>
              <select
                className="lang-select"
                value={lang}
                onChange={(e) => setLang(e.target.value as Lang)}
              >
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </div>
            <button
              className="settings-close"
              onClick={() => setShowSettings(false)}
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
