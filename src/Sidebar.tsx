import { useState, useRef, useEffect, useCallback } from "react";
import type { ChatSession } from "./App";

type Lang = "ru" | "en";

const S = {
  ru: {
    history: "История чатов",
    newChat: "Новый чат",
    search: "Поиск...",
    favorites: "Избранное",
    today: "Сегодня",
    yesterday: "Вчера",
    thisWeek: "На этой неделе",
    older: "Ранее",
    noChats: "Чатов пока нет",
    rename: "Переименовать",
    delete: "Удалить",
    favorite: "В избранное",
    unfavorite: "Убрать из избранного",
    confirmDelete: "Удалить чат?",
    cancel: "Отмена",
    toggleSidebar: "Скрыть панель",
    showSidebar: "Показать панель",
  },
  en: {
    history: "Chat History",
    newChat: "New Chat",
    search: "Search...",
    favorites: "Favorites",
    today: "Today",
    yesterday: "Yesterday",
    thisWeek: "This Week",
    older: "Older",
    noChats: "No chats yet",
    rename: "Rename",
    delete: "Delete",
    favorite: "Add to favorites",
    unfavorite: "Remove from favorites",
    confirmDelete: "Delete chat?",
    cancel: "Cancel",
    toggleSidebar: "Hide panel",
    showSidebar: "Show panel",
  },
};

interface Props {
  chats: ChatSession[];
  currentChatId: string | null;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  lang: Lang;
}

function formatDate(ts: number, lang: Lang): string {
  const d = new Date(ts);
  const now = new Date();
  const dayMs = 86400000;
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - dayMs;
  const startOfWeek = startOfToday - now.getDay() * dayMs;

  const time = d.toLocaleTimeString(lang === "ru" ? "ru-RU" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (ts >= startOfToday) return time;
  if (ts >= startOfYesterday)
    return `${lang === "ru" ? "Вчера" : "Yesterday"}, ${time}`;
  if (ts >= startOfWeek) {
    const days =
      lang === "ru"
        ? ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"]
        : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return `${days[d.getDay()]}, ${time}`;
  }
  const date = d.toLocaleDateString(lang === "ru" ? "ru-RU" : "en-US", {
    day: "numeric",
    month: "short",
  });
  return `${date}, ${time}`;
}

type GroupKey = "favorites" | "today" | "yesterday" | "thisWeek" | "older";

function groupChats(
  chats: ChatSession[],
  s: typeof S.ru,
): { key: GroupKey; label: string; items: ChatSession[] }[] {
  const dayMs = 86400000;
  const startOfToday = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    new Date().getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - dayMs;
  const startOfWeek = startOfToday - new Date().getDay() * dayMs;

  const favorites = chats.filter((c) => c.isFavorite);
  const nonFavorites = chats.filter((c) => !c.isFavorite);

  const groups: { key: GroupKey; label: string; items: ChatSession[] }[] = [];
  if (favorites.length > 0)
    groups.push({ key: "favorites", label: s.favorites, items: favorites });

  const today: ChatSession[] = [];
  const yesterday: ChatSession[] = [];
  const thisWeek: ChatSession[] = [];
  const older: ChatSession[] = [];

  nonFavorites.forEach((c) => {
    if (c.updatedAt >= startOfToday) today.push(c);
    else if (c.updatedAt >= startOfYesterday) yesterday.push(c);
    else if (c.updatedAt >= startOfWeek) thisWeek.push(c);
    else older.push(c);
  });

  if (today.length) groups.push({ key: "today", label: s.today, items: today });
  if (yesterday.length)
    groups.push({ key: "yesterday", label: s.yesterday, items: yesterday });
  if (thisWeek.length)
    groups.push({ key: "thisWeek", label: s.thisWeek, items: thisWeek });
  if (older.length) groups.push({ key: "older", label: s.older, items: older });

  return groups;
}

export default function Sidebar({
  chats,
  currentChatId,
  sidebarOpen,
  onToggleSidebar,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onToggleFavorite,
  lang,
}: Props) {
  const s = S[lang];
  const [search, setSearch] = useState("");
  const [contextMenu, setContextMenu] = useState<{
    chatId: string;
    x: number;
    y: number;
  } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  useEffect(() => {
    const handler = () => setContextMenu(null);
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  useEffect(() => {
    if (renaming && renameRef.current) {
      renameRef.current.focus();
      renameRef.current.select();
    }
  }, [renaming]);

  // Swipe gesture handlers
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const dx = e.changedTouches[0].clientX - touchStartX.current;
      const dy = e.changedTouches[0].clientY - touchStartY.current;
      // Swipe right (open) — from left edge
      if (
        dx > 60 &&
        Math.abs(dy) < Math.abs(dx) &&
        !sidebarOpen &&
        touchStartX.current < 40
      ) {
        onToggleSidebar();
      }
      // Swipe left (close) — on sidebar
      if (dx < -60 && Math.abs(dy) < Math.abs(dx) && sidebarOpen) {
        onToggleSidebar();
      }
    },
    [sidebarOpen, onToggleSidebar],
  );

  const filtered = search
    ? chats.filter((c) => c.title.toLowerCase().includes(search.toLowerCase()))
    : chats;

  const groups = groupChats(filtered, s);

  const handleContextMenu = (e: React.MouseEvent, chatId: string) => {
    e.preventDefault();
    setContextMenu({ chatId, x: e.clientX, y: e.clientY });
  };

  const startRename = (chatId: string, currentTitle: string) => {
    setRenaming(chatId);
    setRenameValue(currentTitle);
    setContextMenu(null);
  };

  const commitRename = (chatId: string) => {
    const trimmed = renameValue.trim();
    if (trimmed) onRenameChat(chatId, trimmed);
    setRenaming(null);
    setRenameValue("");
  };

  const confirmDelete = (chatId: string) => {
    setDeleting(chatId);
    setContextMenu(null);
  };

  const doDelete = (chatId: string) => {
    onDeleteChat(chatId);
    setDeleting(null);
  };

  return (
    <>
      {/* Backdrop */}
      {sidebarOpen && (
        <div className="sidebar-backdrop" onClick={onToggleSidebar} />
      )}

      {/* Sidebar */}
      <div
        ref={sidebarRef}
        className={
          "sidebar " + (sidebarOpen ? "sidebar-open" : "sidebar-closed")
        }
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="sidebar-header">
          <h2 className="sidebar-title">{s.history}</h2>
          <button
            className="sidebar-toggle"
            onClick={onToggleSidebar}
            title={s.toggleSidebar}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="sidebar-search">
          <svg
            className="search-icon"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            className="search-input"
            placeholder={s.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <button className="new-chat-btn" onClick={onNewChat}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          {s.newChat}
        </button>

        <div className="sidebar-chats">
          {groups.length === 0 && (
            <div className="sidebar-empty">{s.noChats}</div>
          )}
          {groups.map((group) => (
            <div key={group.key} className="chat-group">
              <div className="group-label">{group.label}</div>
              {group.items.map((chat) => (
                <div
                  key={chat.id}
                  className={
                    "chat-item" +
                    (chat.id === currentChatId ? " active" : "") +
                    (chat.isFavorite ? " favorite" : "")
                  }
                  onClick={() => onSelectChat(chat.id)}
                  onContextMenu={(e) => handleContextMenu(e, chat.id)}
                >
                  <div className="chat-item-main">
                    {renaming === chat.id ? (
                      <input
                        ref={renameRef}
                        className="rename-input"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => commitRename(chat.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename(chat.id);
                          if (e.key === "Escape") {
                            setRenaming(null);
                            setRenameValue("");
                          }
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <>
                        <span className="chat-title">
                          {chat.title ||
                            (lang === "ru" ? "Новый чат" : "New chat")}
                        </span>
                        <span className="chat-date">
                          {formatDate(chat.updatedAt, lang)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="chat-item-actions">
                    {chat.isFavorite && (
                      <span
                        className="star-icon filled"
                        title={lang === "ru" ? "Избранное" : "Favorite"}
                      >
                        ★
                      </span>
                    )}
                  </div>

                  {contextMenu?.chatId === chat.id && (
                    <div
                      className="context-menu"
                      style={{
                        top: contextMenu.y - 200,
                        left: contextMenu.x + 8,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className="context-item"
                        onClick={() => startRename(chat.id, chat.title)}
                      >
                        ✏️ {s.rename}
                      </button>
                      <button
                        className="context-item"
                        onClick={() => {
                          onToggleFavorite(chat.id);
                          setContextMenu(null);
                        }}
                      >
                        {chat.isFavorite ? "⭐" : "☆"}{" "}
                        {chat.isFavorite ? s.unfavorite : s.favorite}
                      </button>
                      <button
                        className="context-item danger"
                        onClick={() => confirmDelete(chat.id)}
                      >
                        🗑️ {s.delete}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        {deleting && (
          <div className="delete-overlay" onClick={() => setDeleting(null)}>
            <div className="delete-dialog" onClick={(e) => e.stopPropagation()}>
              <p>{s.confirmDelete}</p>
              <div className="delete-actions">
                <button
                  className="delete-cancel"
                  onClick={() => setDeleting(null)}
                >
                  {s.cancel}
                </button>
                <button
                  className="delete-confirm"
                  onClick={() => doDelete(deleting)}
                >
                  {s.delete}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
