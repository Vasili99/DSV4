import { useState } from "react";

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const MONTH_NAMES: Record<string, string> = {
  "01": "янв",
  "02": "фев",
  "03": "мар",
  "04": "апр",
  "05": "май",
  "06": "июн",
  "07": "июл",
  "08": "авг",
  "09": "сен",
  "10": "окт",
  "11": "ноя",
  "12": "дек",
};

function getMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function loadMonthTokens(key: string): number {
  try {
    return JSON.parse(localStorage.getItem("dsv4_tokens_" + key) || "0");
  } catch {
    return 0;
  }
}

export function saveTokens(used: number) {
  const key = getMonthKey();
  const prev = loadMonthTokens(key);
  localStorage.setItem("dsv4_tokens_" + key, JSON.stringify(prev + used));
}

export function estimateUsage(inputText: string, outputText: string): number {
  return estimateTokens(inputText) + estimateTokens(outputText);
}

type MonthEntry = { key: string; label: string; used: number };

function getAllMonths(): MonthEntry[] {
  const currentKey = getMonthKey();
  const months: MonthEntry[] = [];
  const seen = new Set<string>();
  seen.add(currentKey);
  months.push({
    key: currentKey,
    label: monthLabel(currentKey),
    used: loadMonthTokens(currentKey),
  });
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith("dsv4_tokens_")) {
      const key = k.replace("dsv4_tokens_", "");
      if (/^\d{4}-\d{2}$/.test(key) && !seen.has(key)) {
        seen.add(key);
        months.push({
          key,
          label: monthLabel(key),
          used: loadMonthTokens(key),
        });
      }
    }
  }
  months.sort((a, b) => b.key.localeCompare(a.key));
  return months;
}

function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${MONTH_NAMES[m] || m} ${y}`;
}

const LIMIT = 1_000_000;

interface Props {
  compact?: boolean;
}

export default function TokenCounter({ compact: _compact }: Props) {
  const currentKey = getMonthKey();
  const [months] = useState<MonthEntry[]>(getAllMonths);
  const [selectedKey, setSelectedKey] = useState(currentKey);

  const selectedMonth = months.find((m) => m.key === selectedKey);
  const used = selectedMonth?.used ?? 0;
  const pct = Math.min((used / LIMIT) * 100, 100);

  const radius = 14;
  const stroke = 2.5;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (pct / 100) * circ;
  const hue = 120 - (pct / 100) * 120;
  const color = `hsl(${hue}, 70%, 50%)`;

  function formatNum(n: number): string {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + " млн";
    if (n >= 1000) return (n / 1000).toFixed(1) + " тыс.";
    return n.toString();
  }

  return (
    <div className="token-counter" title="Токены по месяцам">
      <svg width={32} height={32} viewBox="0 0 48 48">
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth={stroke}
        />
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 24 24)"
          style={{
            transition: "stroke-dashoffset 0.5s ease, stroke 0.5s ease",
          }}
        />
        <text
          x="24"
          y="24"
          textAnchor="middle"
          dominantBaseline="central"
          fill="currentColor"
          fontSize={10}
          fontWeight="700"
          style={{ fontFamily: "inherit" }}
        >
          {Math.round(pct)}%
        </text>
      </svg>
      <select
        className="token-select"
        value={selectedKey}
        onChange={(e) => setSelectedKey(e.target.value)}
      >
        {months.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label} — {formatNum(m.used)}
          </option>
        ))}
      </select>
    </div>
  );
}
