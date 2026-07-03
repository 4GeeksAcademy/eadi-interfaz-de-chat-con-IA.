import { NextResponse } from "next/server";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type GroqUsage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

type GroqApiResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  usage?: GroqUsage;
  model?: string;
  error?: {
    message?: string;
  };
};

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

async function parseJsonResponse<T>(response: Response): Promise<T | null> {
  const raw = await response.text();

  if (!raw.trim()) {
    return null;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.GROQ_API_KEY;
    const model = process.env.GROQ_MODEL ?? "llama-3.1-8b-instant";

    if (!apiKey) {
      return NextResponse.json(
        { error: "Falta configurar GROQ_API_KEY en variables de entorno." },
        { status: 500 }
      );
    }

    const body = (await request.json()) as { messages?: ChatMessage[] };
    const messages = body.messages ?? [];

    const isValidMessageArray =
      Array.isArray(messages) &&
      messages.length > 0 &&
      messages.every(
        (message) =>
          (message.role === "user" || message.role === "assistant") &&
          typeof message.content === "string" &&
          message.content.trim().length > 0
      );

    if (!isValidMessageArray) {
      return NextResponse.json(
        { error: "El historial de mensajes es invalido." },
        { status: 400 }
      );
    }

    const groqResponse = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7
      })
    });

    const data = await parseJsonResponse<GroqApiResponse>(groqResponse);

    if (!groqResponse.ok) {
      return NextResponse.json(
        {
          error:
            data?.error?.message ??
            `Groq respondio con HTTP ${groqResponse.status}.`
        },
        { status: groqResponse.status }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Groq devolvio una respuesta vacia o invalida." },
        { status: 502 }
      );
    }

    const assistantMessage = data.choices?.[0]?.message?.content?.trim();

    if (!assistantMessage) {
      return NextResponse.json(
        { error: "No se recibio texto en la respuesta de la IA." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      message: assistantMessage,
      usage: data.usage ?? {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0
      },
      model: data.model ?? model
    });
  } catch {
    return NextResponse.json(
      { error: "Error interno al procesar la solicitud." },
      { status: 500 }
    );
  }
}
