type OllamaMessage = {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
};

type OllamaChatOptions = {
  model: string;
  messages: OllamaMessage[];
  format?: "json";
};

export async function callOllamaChat({ model, messages, format }: OllamaChatOptions) {
  const baseUrl = process.env.OLLAMA_API_BASE_URL;
  const apiKey = process.env.OLLAMA_API_KEY;

  if (!baseUrl || !apiKey) {
    return {
      model,
      skipped: true,
      reason: "OLLAMA_API_BASE_URL or OLLAMA_API_KEY is not configured",
      messages
    };
  }

  const response = await fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      format
    })
  });

  if (!response.ok) {
    throw new Error(`Ollama request failed: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  return sanitizeOllamaResponse(data);
}

function sanitizeOllamaResponse(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;

  const clone = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  delete clone.thinking;

  if (clone.message && typeof clone.message === "object") {
    delete (clone.message as Record<string, unknown>).thinking;
  }

  return clone;
}
