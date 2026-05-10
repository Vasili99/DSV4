import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import "./App.css";
import BrainAnimation from "./BrainAnimation";
import Sidebar from "./Sidebar";
import MessageContent from "./MessageContent";
import TokenCounter, { saveTokens, estimateUsage } from "./TokenCounter";

const SUPABASE_FN =
  "https://ouhjeqgveakbtslhsfnd.supabase.co/functions/v1/deepseek-proxy";

type Theme = "dark" | "light";
type Lang = "ru" | "en";
type FontFam = "system" | "georgia" | "courier" | "comic";

export interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
  isFavorite: boolean;
}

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

function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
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

function loadChats(): ChatSession[] {
  try {
    const raw = localStorage.getItem("dsv4_chats");
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}
function saveChats(chats: ChatSession[]) {
  localStorage.setItem("dsv4_chats", JSON.stringify(chats));
}

function App() {
  const [chats, setChats] = useState<ChatSession[]>(() => loadChats());
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => {
    const id = loadSetting("currentChatId", "");
    return id || null;
  });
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
  const [sidebarOpen, setSidebarOpen] = useState(
    () => loadSetting("sidebarOpen", "true") === "true",
  );
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const activeMsgIdxRef = useRef(-1);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const t = T[lang];

  const currentChat = chats.find((c) => c.id === currentChatId) || null;
  const messages = useMemo(
    () => currentChat?.messages || [],
    [currentChat?.messages],
  );

  // scroll tracking
  const handleScroll = useCallback(() => {
    const el = chatMessagesRef.current;
    if (!el) return;
    setIsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = chatMessagesRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
    }
  }, []);

  const scrollToMessage = useCallback((index: number) => {
    const container = chatMessagesRef.current;
    if (!container) return;
    const rows = container.querySelectorAll('.message-row');
    const target = rows[index] as HTMLElement | undefined;
    if (!target) return;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const top = container.scrollTop + targetRect.top - containerRect.top - containerRect.height / 2 + targetRect.height / 2;
    container.scrollTo({ top, behavior: 'smooth' });
    activeMsgIdxRef.current = index;
  }, []);

  const navPrevMessage = useCallback(() => {
    const cur = activeMsgIdxRef.current;
    const newIdx = cur <= 0 ? messages.length - 1 : cur - 1;
    scrollToMessage(newIdx);
  }, [messages.length, scrollToMessage]);

  const navNextMessage = useCallback(() => {
    const cur = activeMsgIdxRef.current;
    const newIdx = cur >= messages.length - 1 ? 0 : cur + 1;
    scrollToMessage(newIdx);
  }, [messages.length, scrollToMessage]);

  useEffect(() => {
    saveChats(chats);
  }, [chats]);

  useEffect(() => {
    saveSetting("currentChatId", currentChatId || "");
    saveSetting("sidebarOpen", sidebarOpen);
  }, [currentChatId, sidebarOpen]);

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
    if (isAtBottom) {
      scrollToBottom(false);
    }
  }, [messages]);

  // Prevent browser from scrolling header away when keyboard opens
  useEffect(() => {
    const onFocus = () => {
      // Keep scroll at 0 so header stays visible
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    const el = inputRef.current;
    el?.addEventListener('focus', onFocus);
    return () => el?.removeEventListener('focus', onFocus);
  }, []);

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

  // create a new chat
  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    const now = Date.now();
    const newChat: ChatSession = {
      id: genId(),
      title: "",
      messages: [],
      createdAt: now,
      updatedAt: now,
      isFavorite: false,
    };
    setChats((prev) => [newChat, ...prev]);
    setCurrentChatId(newChat.id);
    setError(null);
    setLoading(false);
  }, []);

  // select chat
  const handleSelectChat = useCallback((id: string) => {
    setCurrentChatId(id);
    setError(null);
  }, []);

  // rename chat
  const handleRenameChat = useCallback((id: string, title: string) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, title, updatedAt: Date.now() } : c,
      ),
    );
  }, []);

  // delete chat
  const handleDeleteChat = useCallback(
    (id: string) => {
      setChats((prev) => prev.filter((c) => c.id !== id));
      if (currentChatId === id) {
        const remaining = chats.filter((c) => c.id !== id);
        setCurrentChatId(remaining.length > 0 ? remaining[0].id : null);
      }
    },
    [chats, currentChatId],
  );

  // toggle favorite
  const handleToggleFavorite = useCallback((id: string) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, isFavorite: !c.isFavorite, updatedAt: Date.now() }
          : c,
      ),
    );
  }, []);

  // send message
  const handleSend = useCallback(async () => {
    if (!input.trim() || loading) return;

    // ensure a chat exists
    let chatId = currentChatId;
    if (!chatId) {
      const now = Date.now();
      const newChat: ChatSession = {
        id: genId(),
        title: "",
        messages: [],
        createdAt: now,
        updatedAt: now,
        isFavorite: false,
      };
      chatId = newChat.id;
      setChats((prev) => [newChat, ...prev]);
      setCurrentChatId(chatId);
    }

    const um: Message = { role: "user", content: input.trim() };

    // get the latest chat messages
    setChats((prev) => {
      const idx = prev.findIndex((c) => c.id === chatId);
      if (idx === -1) return prev;
      const updated = [...prev];
      const chat = { ...updated[idx] };
      chat.messages = [...chat.messages, um];
      // auto-title from first user message
      if (!chat.title) {
        chat.title = um.content.slice(0, 80);
      }
      chat.updatedAt = Date.now();
      updated[idx] = chat;
      return updated;
    });

    setInput("");
    setLoading(true);
    setError(null);

    try {
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      // build full message list for API
      let msgsForApi: Message[];
      setChats((prev) => {
        const idx = prev.findIndex((c) => c.id === chatId);
        msgsForApi = idx >= 0 ? [...prev[idx].messages] : [um];
        return prev;
      });

      // wait for state
      await new Promise((r) => setTimeout(r, 0));

      const res = await fetch(SUPABASE_FN, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages: msgsForApi!,
          stream: false,
          search: searchEnabled,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(await res.text());
      const d = await res.json();
      const am: Message = {
        role: "assistant",
        content: d.choices?.[0]?.message?.content || "",
      };

      // estimate and save tokens
      const inputText = msgsForApi!.map(m => m.content).join(' ');
      saveTokens(estimateUsage(inputText, am.content));

      setChats((prev) => {
        const idx = prev.findIndex((c) => c.id === chatId);
        if (idx === -1) return prev;
        const updated = [...prev];
        const chat = { ...updated[idx] };
        chat.messages = [...chat.messages, am];
        chat.updatedAt = Date.now();
        updated[idx] = chat;
        return updated;
      });
    } catch (e: unknown) {
      const err = e as Error;
      if (err.name !== "AbortError") setError(err.message || String(err));
    }
    setLoading(false);
  }, [input, loading, model, currentChatId]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    setLoading(false);
  }, []);

  return (
    <div className="app-container">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />
      )}
      <Sidebar
        chats={chats}
        currentChatId={currentChatId}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((p) => !p)}
        onNewChat={handleNewChat}
        onSelectChat={(id) => { handleSelectChat(id); if (window.innerWidth <= 768) setSidebarOpen(false); }}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onToggleFavorite={handleToggleFavorite}
        lang={lang}
      />

      <div className="main-area">
        <header className="chat-header">
          <div className="header-left">
            <button className="hamburger-btn" onClick={() => setSidebarOpen((p) => !p)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <h1 className="header-title">{t.title}</h1>
          </div>
          <div className="header-right">
            <TokenCounter compact />
            <button
              className={
                "model-toggle " +
                (model === "deepseek-v4-pro" ? "pro" : "flash")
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
            >
              ⚙️
            </button>
          </div>
        </header>

        <div className="chat-messages-wrapper">
          <div className="chat-messages" ref={chatMessagesRef} onScroll={handleScroll}>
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
                  <MessageContent text={m.content} />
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
          {!isAtBottom && (
            <button className="scroll-bottom-btn" onClick={() => scrollToBottom()}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          )}
          {messages.length > 1 && (
            <div className="msg-nav">
              <button className="msg-nav-btn" onClick={navPrevMessage} title="Previous message">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="18 15 12 9 6 15" />
                </svg>
              </button>
              <button className="msg-nav-btn" onClick={navNextMessage} title="Next message">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            </div>
          )}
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
            <div
              className="settings-panel"
              onClick={(e) => e.stopPropagation()}
            >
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
    </div>
  );
}

export default App;
