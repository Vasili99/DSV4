import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";

const SUPABASE_FN =
  "https://ouhjeqgveakbtslhsfnd.supabase.co/functions/v1/deepseek-proxy";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface StreamChunk {
  content: string;
  done: boolean;
}

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [useStreaming, setUseStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useDirectFetch, setUseDirectFetch] = useState(false);
  const [model, setModel] = useState<"deepseek-v4-pro" | "deepseek-v4-flash">(
    "deepseek-v4-pro",
  );
  const chatEndRef = useRef<HTMLDivElement>(null);
  const unlistenRef = useRef<(() => void) | null>(null);
  const streamContentRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    return () => {
      if (unlistenRef.current) unlistenRef.current();
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const handleStreamChunk = useCallback((event: { payload: StreamChunk }) => {
    const { content, done } = event.payload;
    if (done) {
      const finalContent = streamContentRef.current;
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: finalContent },
      ]);
      setStreaming("");
      streamContentRef.current = "";
      setLoading(false);
      if (unlistenRef.current) {
        unlistenRef.current();
        unlistenRef.current = null;
      }
    } else {
      streamContentRef.current += content;
      setStreaming(streamContentRef.current);
    }
  }, []);

  const handleStreamError = useCallback((event: { payload: string }) => {
    setError(event.payload);
    setStreaming("");
    streamContentRef.current = "";
    setLoading(false);
    if (unlistenRef.current) {
      unlistenRef.current();
      unlistenRef.current = null;
    }
  }, []);

  const callSupabase = useCallback(
    async (msgs: Message[], stream: boolean, mdl: string) => {
      const controller = new AbortController();
      abortRef.current = controller;

      const body = JSON.stringify({
        model: mdl,
        messages: msgs.map((m) => ({ role: m.role, content: m.content })),
        stream,
      });

      try {
        const res = await fetch(SUPABASE_FN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Error ${res.status}: ${errText}`);
        }

        if (!stream) {
          const data = await res.json();
          const content = data.choices?.[0]?.message?.content || "No response";
          setMessages((prev) => [...prev, { role: "assistant", content }]);
          setLoading(false);
        } else {
          const reader = res.body?.getReader();
          if (!reader) throw new Error("No response body");

          const decoder = new TextDecoder();
          let buffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            while (true) {
              const nl = buffer.indexOf("\n");
              if (nl === -1) break;
              const line = buffer.slice(0, nl).trim();
              buffer = buffer.slice(nl + 1);

              if (!line || line.startsWith(":")) continue;
              if (line === "data: [DONE]") {
                const fc = streamContentRef.current;
                setMessages((prev) => [
                  ...prev,
                  { role: "assistant", content: fc },
                ]);
                setStreaming("");
                streamContentRef.current = "";
                setLoading(false);
                abortRef.current = null;
                return;
              }
              if (line.startsWith("data: ")) {
                try {
                  const json = JSON.parse(line.slice(6));
                  const delta = json.choices?.[0]?.delta?.content;
                  if (delta) {
                    streamContentRef.current += delta;
                    setStreaming(streamContentRef.current);
                  }
                } catch {
                  /* skip */
                }
              }
            }
          }
          const fc = streamContentRef.current;
          setMessages((prev) => [...prev, { role: "assistant", content: fc }]);
          setStreaming("");
          streamContentRef.current = "";
          setLoading(false);
          abortRef.current = null;
        }
      } catch (err: any) {
        if (err.name === "AbortError") return;
        setError(err.message || String(err));
        setLoading(false);
      }
    },
    [],
  );

  const handleSend = useCallback(async () => {
    if (!input.trim() || loading) return;

    const userMessage: Message = { role: "user", content: input.trim() };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setInput("");
    setLoading(true);
    setStreaming("");
    setError(null);
    streamContentRef.current = "";

    // Try Tauri IPC first, fall back to Supabase
    if (!useDirectFetch) {
      const payload = {
        request: {
          messages: newMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          model: model,
        },
      };

      if (useStreaming) {
        try {
          const unlistenChunk = await listen<StreamChunk>(
            "stream-chunk",
            handleStreamChunk,
          );
          const unlistenError = await listen<string>(
            "stream-error",
            handleStreamError,
          );
          unlistenRef.current = () => {
            unlistenChunk();
            unlistenError();
          };

          invoke("chat_completion_stream", payload).catch((err) => {
            console.error("Tauri failed, using Supabase:", err);
            if (unlistenRef.current) {
              unlistenRef.current();
              unlistenRef.current = null;
            }
            setUseDirectFetch(true);
            callSupabase(newMessages, true, model);
          });
          return;
        } catch (err) {
          console.error("Tauri listen failed, using Supabase:", err);
        }
      } else {
        try {
          const response = await invoke<string>("chat_completion", payload);
          setMessages((prev) => [
            ...prev,
            { role: "assistant", content: response },
          ]);
          setLoading(false);
          return;
        } catch (err) {
          console.error("Tauri invoke failed, using Supabase:", err);
        }
      }
      setUseDirectFetch(true);
    }

    await callSupabase(newMessages, useStreaming, model);
  }, [
    input,
    loading,
    messages,
    useStreaming,
    useDirectFetch,
    model,
    handleStreamChunk,
    handleStreamError,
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
    streamContentRef.current = "";
  }, []);

  const toggleModel = () => {
    setModel((prev) =>
      prev === "deepseek-v4-pro" ? "deepseek-v4-flash" : "deepseek-v4-pro",
    );
  };

  return (
    <div className="app-container">
      <header className="chat-header">
        <div className="header-left">
          <h1 className="header-title">DeepSeek V4 Pro</h1>
        </div>
        <div className="header-right">
          <button className="header-btn" onClick={handleNewChat}>
            + New
          </button>
          <button
            className={`model-toggle ${model === "deepseek-v4-pro" ? "pro" : "flash"}`}
            onClick={toggleModel}
          >
            {model === "deepseek-v4-pro" ? "🧠 Pro" : "⚡ Flash"}
          </button>
          <button
            className={`stream-toggle ${useStreaming ? "active" : ""}`}
            onClick={() => setUseStreaming(!useStreaming)}
          >
            {useStreaming ? "⚡ Stream" : "📦 Batch"}
          </button>
          {useDirectFetch && <span className="api-badge">☁️ Supabase</span>}
        </div>
      </header>

      <div className="chat-messages">
        {messages.length === 0 && !loading && !error && (
          <div className="empty-chat">
            <div className="empty-icon">🤖</div>
            <h2>DeepSeek V4 Pro</h2>
            <p>Ready. Type a message to start.</p>
          </div>
        )}

        {error && (
          <div className="message-row assistant">
            <div className="message-avatar">⚠️</div>
            <div className="message-bubble error-bubble">
              <div className="message-content">{error}</div>
            </div>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div key={idx} className={`message-row ${msg.role}`}>
            <div className="message-avatar">
              {msg.role === "user" ? "👤" : "🤖"}
            </div>
            <div className="message-bubble">
              <div className="message-content">{msg.content}</div>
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
            <div className="message-avatar">🤖</div>
            <div className="message-bubble thinking">
              <span className="dot-pulse" />
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      <div className="chat-input-area">
        <div className="input-wrapper">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message DeepSeek..."
            rows={1}
            className="chat-input"
            disabled={loading}
            autoFocus
          />
          <button
            onClick={handleSend}
            disabled={loading || !input.trim()}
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
        </div>
        <p className="input-hint">DeepSeek V4 Pro • Powered by Supabase</p>
      </div>
    </div>
  );
}

export default App;
