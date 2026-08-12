import { GoogleGenerativeAI } from "@google/generative-ai";
import { findSimilarQuestions } from "@/lib/embeddings";
import { supabase } from "@/lib/supabase";

const geminiApiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const geminiModelCandidates = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  "gemini-1.5-flash",
  "gemini-pro",
];

let genAI: GoogleGenerativeAI | null = null;

function getGenAI() {
  if (!geminiApiKey) {
    throw new Error(
      "Missing Gemini API key. Add GEMINI_API_KEY or GOOGLE_API_KEY to .env.local."
    );
  }

  if (!genAI) {
    genAI = new GoogleGenerativeAI(geminiApiKey);
  }

  return genAI;
}

async function generateGeminiAnswer(question: string) {
  const ai = getGenAI();
  let lastError: unknown = null;

  for (const modelName of geminiModelCandidates) {
    try {
      const model = ai.getGenerativeModel({ model: modelName });
      const chat = model.startChat({
        generationConfig: {
          temperature: 0.7,
          topK: 1,
          topP: 1,
          maxOutputTokens: 2048,
        },
      });

      const result = await chat.sendMessage(question);
      const response = await result.response;
      const answer = response.text();

      if (!answer) {
        throw new Error("Empty response from Gemini");
      }

      return answer;
    } catch (error) {
      lastError = error;
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const isModelIssue = /404|Not Found|not found|unsupported|is not supported/i.test(
        errorMessage
      );

      console.warn(
        `Gemini model "${modelName}" failed: ${errorMessage}`
      );

      if (!isModelIssue) {
        throw error;
      }
    }
  }

  throw lastError ?? new Error("No compatible Gemini model available.");
}

async function checkForAnswer(question: string) {
  const { data: conversations, error } = await supabase
    .from("conversations")
    .select("answer")
    .eq("question", question)
    .limit(1)
    .single();

  if (error || !conversations) {
    return null;
  }

  return conversations.answer;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const question = body?.message;

    if (!question || typeof question !== "string" || !question.trim()) {
      return new Response(
        JSON.stringify({ error: "Message is required" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    console.log("Received question:", question);

    const similarQuestion = await findSimilarQuestions(question);
    if (similarQuestion) {
      return new Response(
        JSON.stringify({
          response: similarQuestion.answer,
          source: "database",
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    const staffAnswer = await checkForAnswer(question);
    if (staffAnswer) {
      return new Response(
        JSON.stringify({
          response: staffAnswer,
          source: "staff",
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    const answer = await generateGeminiAnswer(question);

    return new Response(
      JSON.stringify({
        response: answer,
        source: "gemini",
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in chat route:", error);
    return new Response(
      JSON.stringify({
        error: "Failed to process request",
        details: error instanceof Error ? error.message : String(error),
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
}
