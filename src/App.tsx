import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

const SUPABASE_FN =
  "https://ouhjeqgveakbtslhsfnd.supabase.co/functions/v1/deepseek-proxy";

type Theme = "dark" | "light";
type Lang = "ru" | "en";

const T: Record<Lang, Record<string, string>> = {
  ru: {
    title: "DS.V4",
    newChat: "+ Новый",
    placeholder: "Напишите сообщение...",
    hint: "DS.V4 • Ctrl+V вставить скриншот",
    settings: "Настройки",
    theme: "Тема",
    themeDark: "🌙 Тёмная",
    themeLight: "☀️ Светлая",
    fontSize: "Размер шрифта",
    language: "Язык",
    close: "Закрыть",
    stop: "Стоп",
  },
  en: {
    title: "DS.V4",
    newChat: "+ New",
    placeholder: "Message DS.V4...",
    hint: "DS.V4 • Ctrl+V to paste screenshot",
    settings: "Settings",
    theme: "Theme",
    themeDark: "🌙 Dark",
    themeLight: "☀️ Light",
    fontSize: "Font size",
    language: "Language",
    close: "Close",
    stop: "Stop",
  },
};

interface Message {
  role: "user" | "assistant";
  content: string;
  images?: string[];
}

function loadSetting<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem("dsv4_" + key);
    return v !== null ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function saveSetting(key: string, value: unknown) {
  localStorage.setItem("dsv4_" + key, JSON.stringify(value));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((r) => {
    const fr = new FileReader();
    fr.onloadend = () => r(fr.result as string);
    fr.readAsDataURL(blob);
  });
}

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [useDirectFetch, setUseDirectFetch] = useState(false);
  const [model, setModel] = useState<"deepseek-v4-pro" | "deepseek-v4-flash">(
    "deepseek-v4-pro",
  );
  const [theme, setTheme] = useState<Theme>(() => loadSetting("theme", "dark"));
  const [lang, setLang] = useState<Lang>(() => loadSetting("lang", "ru"));
  const [fontSize, setFontSize] = useState<number>(() =>
    loadSetting("fontSize", 15),
  );
  const [showSettings, setShowSettings] = useState(false);
  const [pastedImages, setPastedImages] = useState<string[]>([]);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const unlistenRef = useRef<(() => void) | null>(null);
  const streamContentRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);
  const t = T[lang];

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.setProperty("--font-size", fontSize + "px");
    saveSetting("theme", theme);
    saveSetting("fontSize", fontSize);
    saveSetting("lang", lang);
  }, [theme, fontSize, lang]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
    el.style.height = Math.min(el.scrollHeight, lh * 4) + "px";
  }, [input]);

  useEffect(
    () => () => {
      if (unlistenRef.current) unlistenRef.current();
      if (abortRef.current) abortRef.current.abort();
    },
    [],
  );

  const handlePaste = useCallback(async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        e.preventDefault();
        const blob = items[i].getAsFile();
        if (blob) {
          const b64 = await blobToBase64(blob);
          setPastedImages((p) => [...p, b64]);
        }
        return;
      }
    }
  }, []);

  const handleFilePick = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files) return;
      for (let i = 0; i < files.length; i++) {
        const b64 = await blobToBase64(files[i]);
        setPastedImages((p) => [...p, b64]);
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
    },
    [],
  );

  const removeImage = (idx: number) =>
    setPastedImages((p) => p.filter((_, i) => i !== idx));

  const handleStop = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    if (unlistenRef.current) {
      unlistenRef.current();
      unlistenRef.current = null;
    }
    setLoading(false);
    setStreaming("");
  }, []);



  const callSupabase = useCallback(
    async (
      msgs: { role: string; content: string }[],
      stream: boolean,
      mdl: string,
    ) => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await fetch(SUPABASE_FN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: mdl, messages: msgs, stream }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const t = await res.text();
          throw new Error(t);
        }
        const d = await res.json();
        setMessages((p) => [
          ...p,
          {
            role: "assistant",
            content: d.choices?.[0]?.message?.content || "",
          },
        ]);
      } catch (e: any) {
        if (e.name !== "AbortError") setError(e.message || String(e));
      }
      setLoading(false);
    },
    [],
  );

  const handleSend = useCallback(async () => {
    const hasText = input.trim().length > 0,
      hasImgs = pastedImages.length > 0;
    if ((!hasText && !hasImgs) || loading) return;

    let txt = input.trim();
    if (hasImgs) {
      const imgs = pastedImages.map((img) => "[image:" + img + "]").join("");
      txt = txt ? txt + " " + imgs : imgs;
    }
    const um: Message = {
      role: "user",
      content: txt,
      images: hasImgs ? [...pastedImages] : undefined,
    };
    const nm = [...messages, um];
    setMessages(nm);
    setInput("");
    setLoading(true);
    setStreaming("");
    setError(null);
    setPastedImages([]);
    streamContentRef.current = "";

    const apiMsgs = nm.map((m) => ({ role: m.role, content: m.content }));

    if (!useDirectFetch) {
      const p = { request: { messages: apiMsgs, model } };
      try {
        const r = await invoke<string>("chat_completion", p);
        setMessages((p) => [...p, { role: "assistant", content: r }]);
        setLoading(false);
        return;
      } catch (e) {
        console.error("Tauri failed:", e);
        setUseDirectFetch(true);
      }
    }
    await callSupabase(apiMsgs, false, model);
  }, [
    input,
    loading,
    messages,
    pastedImages,
    useDirectFetch,
    model,
    callSupabase,
  ]);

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
    if (abortRef.current) abortRef.current.abort();
    setMessages([]);
    setStreaming("");
    setError(null);
    setLoading(false);
    setPastedImages([]);
    streamContentRef.current = "";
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
          <button
            className="header-btn"
            onClick={() => setShowSettings(true)}
            title={t.settings}
          >
            ⚙️
          </button>
          {useDirectFetch && <span className="api-badge">☁️ Supabase</span>}
        </div>
      </header>

      <div className="chat-messages">
        {error && (
          <div className="message-row assistant">
            <div className="message-avatar">⚠️</div>
            <div className="message-bubble error-bubble">
              <div className="message-content">{error}</div>
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={"message-row " + m.role}>
            <div className="message-avatar">
              {m.role === "user" ? "👤" : "🤖"}
            </div>
            <div className="message-bubble">
              {m.images && m.images.length > 0 && (
                <div className="msg-images">
                  {m.images.map((img, j) => (
                    <img key={j} src={img} alt="" className="msg-img" />
                  ))}
                </div>
              )}
              {m.content && <div className="message-content">{m.content}</div>}
            </div>
          </div>
        ))}
        {loading && streaming && (
          <div className="message-row assistant">
            <div className="message-avatar">🤖</div>
            <div className="message-bubble">
              <div className="message-content">{streaming}</div>
              <span className="cursor-blink">▌</span>
            </div>
          </div>
        )}
        {loading && !streaming && (
          <div className="message-row assistant">
            <div className="brain-loading">
              <canvas
                id="brainCanvas"
                style={{
                  width: 200,
                  height: 150,
                  display: "block",
                  margin: "0 auto",
                }}
              />
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      <div className="chat-input-area">
        {pastedImages.length > 0 && (
          <div className="img-previews">
            {pastedImages.map((img, i) => (
              <div key={i} className="img-preview-wrap">
                <img src={img} alt="" className="img-preview" />
                <button className="img-remove" onClick={() => removeImage(i)}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="input-wrapper" onPaste={handlePaste}>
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
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFilePick}
            accept="image/*"
            multiple
            style={{ display: "none" }}
          />
          <button
            className="header-btn attach-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Прикрепить"
          >
            📎
          </button>
          {loading ? (
            <button onClick={handleStop} className="stop-btn" title={t.stop}>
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
              disabled={!input.trim() && pastedImages.length === 0}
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
