import "@supabase/functions-js/edge-runtime.d.ts";

const DEEPSEEK_API_KEY = Deno.env.get("DEEPSEEK_API_KEY")!;
const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";
const TAVILY_API_KEY = Deno.env.get("TAVILY_API_KEY")!;
const TAVILY_API_URL = "https://api.tavily.com/search";

interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

async function searchWeb(query: string): Promise<string> {
  if (!TAVILY_API_KEY) return "";

  try {
    const resp = await fetch(TAVILY_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TAVILY_API_KEY}`,
      },
      body: JSON.stringify({
        query,
        search_depth: "basic",
        max_results: 5,
        include_answer: true,
      }),
    });

    if (!resp.ok) {
      console.error("Tavily error:", await resp.text());
      return "";
    }

    const data = await resp.json();
    const answer = data.answer ? `Summary: ${data.answer}\n\n` : "";
    const results = ((data.results as TavilyResult[]) || [])
      .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.content}`)
      .join("\n\n");

    return answer + results;
  } catch (e) {
    console.error("Search error:", e);
    return "";
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const body = await req.json();
    const { model, messages, stream, search } = body;

    let finalMessages = messages;

    if (search && messages.length > 0) {
      const lastMsg = messages[messages.length - 1];
      const query = lastMsg.content;
      const searchResults = await searchWeb(query);

      if (searchResults) {
        const sysMsg = {
          role: "system",
          content:
            `You have access to real-time web search results. Use them to provide accurate, up-to-date information.\n\n` +
            `Search results for: "${query}"\n\n${searchResults}\n\n` +
            `Please answer the user's question based on these search results. Cite sources using [1], [2] etc.`,
        };
        finalMessages = [sysMsg, ...messages];
      }
    }

    const response = await fetch(DEEPSEEK_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: finalMessages,
        stream: stream ?? false,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return new Response(errText, {
        status: response.status,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Content-Type": "application/json",
        },
      });
    }

    const data = await response.json();

    return new Response(JSON.stringify(data), {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
    });
  }
});
