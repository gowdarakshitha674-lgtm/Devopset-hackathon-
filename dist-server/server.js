// server.ts
import fs2 from "node:fs";
import path2 from "node:path";
import dotenv from "dotenv";
import express from "express";

// backend/config/firebaseAdmin.ts
import fs from "node:fs";
import path from "node:path";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
var cachedConfig = null;
function getFirebaseAppletConfig() {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed.projectId && parsed.projectId !== "remixed-project-id") {
      cachedConfig = {
        projectId: parsed.projectId,
        appId: parsed.appId,
        apiKey: parsed.apiKey,
        authDomain: parsed.authDomain,
        firestoreDatabaseId: parsed.firestoreDatabaseId || "(default)"
      };
      return cachedConfig;
    }
  }
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    cachedConfig = {
      projectId: envProjectId,
      firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID?.trim() || "(default)"
    };
    return cachedConfig;
  }
  throw new Error("Firebase project configuration is missing or not provisioned.");
}
function getOrInitAdminApp() {
  const { projectId } = getFirebaseAppletConfig();
  const existingDefault = getApps().find((app) => app.name === "[DEFAULT]");
  return existingDefault ?? initializeApp({ projectId });
}
function getAdminAuth() {
  const app = getOrInitAdminApp();
  return getAuth(app);
}
async function verifyFirebaseIdToken(idToken) {
  const auth = getAdminAuth();
  return auth.verifyIdToken(idToken);
}

// backend/middleware/auth.ts
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token || token.length < 20 || token.length > 8192) {
    res.status(401).json({ error: "Invalid authentication token." });
    return;
  }
  try {
    const decoded = await verifyFirebaseIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: typeof decoded.email === "string" ? decoded.email : void 0,
      name: typeof decoded.name === "string" ? decoded.name : void 0
    };
    req.idToken = token;
    next();
  } catch (err) {
    const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "auth/invalid-token";
    console.warn(`Token verification rejected (${code})`);
    res.status(401).json({ error: "Your session has expired or is invalid. Please sign in again." });
  }
}

// backend/middleware/rateLimit.ts
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
var apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  limit: 180,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment and try again." }
});
var aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  limit: 45,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req;
    if (authReq.user?.uid) {
      return `uid:${authReq.user.uid}`;
    }
    return `ip:${ipKeyGenerator(req.ip || "127.0.0.1")}`;
  },
  message: { error: "AI request rate limit reached. Please wait a few minutes before trying again." }
});

// backend/routes/aiRoutes.ts
import { Router } from "express";

// backend/config/gemini.ts
import { GoogleGenAI } from "@google/genai";
var cachedKey = "";
var cachedClient = null;
var GEMINI_MODEL = "gemini-4-hydrogen";
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY_MISSING");
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }
  return cachedClient;
}

// backend/services/geminiService.ts
var CHAT_SYSTEM_INSTRUCTION = `You are NOVEXA, an intelligent problem-solving and decision-support AI assistant.
Your mission is to help users understand complex challenges, clarify ambiguity, and arrive at clear, practical solutions.

Guidelines for every response:
1. Understand the user's core problem and context first. Ask concise clarifying questions when key constraints are missing.
2. Explain complicated concepts in clear, accessible language without unnecessary jargon.
3. Provide structured, step-by-step solutions using clean Markdown headings (## or ###), bullet points, and numbered steps.
4. Offer practical real-world examples and alternative approaches when tradeoffs exist.
5. End multi-step responses with a brief "Key Takeaways" summary.
6. Never fabricate citations, metrics, or external facts. Be candid about assumptions.`;
function isAbortError(err) {
  return err instanceof Error && err.name === "AbortError";
}
function createAbortError() {
  const err = new Error("Request cancelled.");
  err.name = "AbortError";
  return err;
}
function sleepWithSignal(ms, signal) {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(createAbortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
async function withRetry(fn, options = {}) {
  const maxAttempts = options.maxAttempts ?? 3;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (isAbortError(err) || options.signal?.aborted) {
        throw createAbortError();
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes("503") || msg.includes("500") || msg.includes("429") || msg.includes("UNAVAILABLE") || msg.includes("ECONNRESET") || msg.includes("ETIMEDOUT");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await sleepWithSignal(350 * 2 ** (attempt - 1) + jitter, options.signal);
    }
  }
  throw lastError;
}
function stripJsonCodeFence(raw) {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}
function parseJsonObject(raw) {
  const cleaned = stripJsonCodeFence(raw);
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("AI_INVALID_JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI_INVALID_JSON");
  }
  return parsed;
}
function asNonEmptyString(val, maxLen) {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}
function asStringArray(val, maxItems, maxItemLen = 600) {
  if (!Array.isArray(val)) return [];
  return val.filter((item) => typeof item === "string" && item.trim().length > 0).slice(0, maxItems).map((item) => item.trim().slice(0, maxItemLen));
}
function normalizeDifficulty(val) {
  if (val === "Low" || val === "Medium" || val === "High") return val;
  if (typeof val === "string") {
    const lower = val.toLowerCase();
    if (lower.includes("low") || lower.includes("easy")) return "Low";
    if (lower.includes("high") || lower.includes("hard")) return "High";
  }
  return "Medium";
}
function validateAnalysisResult(raw) {
  const summary = asNonEmptyString(raw.summary, 4e3);
  const rootCause = asNonEmptyString(raw.rootCause, 4e3);
  const recommendedSolution = asNonEmptyString(raw.recommendedSolution, 4e3);
  const expectedOutcome = asNonEmptyString(raw.expectedOutcome, 4e3);
  const challenges = asStringArray(raw.challenges, 20, 600);
  const actionPlan = asStringArray(raw.actionPlan, 25, 600);
  const rawSolutions = Array.isArray(raw.solutions) ? raw.solutions : [];
  const solutions = rawSolutions.filter((s) => Boolean(s) && typeof s === "object" && !Array.isArray(s)).slice(0, 15).map((s) => ({
    title: asNonEmptyString(s.title, 200) ?? "Candidate Solution",
    approach: asNonEmptyString(s.approach, 1500) ?? "Structured incremental implementation.",
    pros: asStringArray(s.pros, 6, 300),
    cons: asStringArray(s.cons, 6, 300),
    effort: asNonEmptyString(s.effort, 100) ?? "Varies by scope",
    difficulty: normalizeDifficulty(s.difficulty)
  })).filter((s) => s.pros.length > 0 || s.cons.length > 0 || s.approach.length > 0);
  if (!summary || !rootCause || !recommendedSolution || !expectedOutcome || challenges.length === 0 || solutions.length === 0 || actionPlan.length === 0) {
    throw new Error("AI_INCOMPLETE_RESPONSE");
  }
  return {
    summary,
    rootCause,
    challenges,
    solutions,
    recommendedSolution,
    actionPlan,
    expectedOutcome
  };
}
function validateRecommendationResult(raw) {
  const rawActions = Array.isArray(raw.recommendedActions) ? raw.recommendedActions : [];
  const recommendedActions = rawActions.filter((a) => Boolean(a) && typeof a === "object" && !Array.isArray(a)).slice(0, 10).map((a) => ({
    action: asNonEmptyString(a.action, 300) ?? "",
    rationale: asNonEmptyString(a.rationale, 1200) ?? "",
    impact: asNonEmptyString(a.impact, 200) ?? "Medium"
  })).filter((a) => a.action.length > 0 && a.rationale.length > 0);
  const rawAlts = Array.isArray(raw.alternativeSolutions) ? raw.alternativeSolutions : [];
  const alternativeSolutions = rawAlts.filter((a) => Boolean(a) && typeof a === "object" && !Array.isArray(a)).slice(0, 8).map((a) => ({
    title: asNonEmptyString(a.title, 200) ?? "",
    description: asNonEmptyString(a.description, 1500) ?? "",
    pros: asStringArray(a.pros, 6, 300),
    cons: asStringArray(a.cons, 6, 300),
    requiredResources: asStringArray(a.requiredResources, 8, 300),
    difficultyLevel: normalizeDifficulty(a.difficultyLevel),
    estimatedEffort: asNonEmptyString(a.estimatedEffort, 120) ?? "Flexible"
  })).filter((a) => a.title.length > 0 && a.description.length > 0);
  const disclaimer = asNonEmptyString(raw.disclaimer, 600) ?? "AI-generated suggestions: please review all actions and tradeoffs against your own constraints before implementation.";
  if (recommendedActions.length === 0 || alternativeSolutions.length === 0) {
    throw new Error("AI_INCOMPLETE_RESPONSE");
  }
  return {
    recommendedActions,
    alternativeSolutions,
    disclaimer
  };
}
function buildConversationInput(history, message) {
  const trimmedHistory = history.slice(-16);
  if (trimmedHistory.length === 0) {
    return message;
  }
  return [
    ...trimmedHistory.map(
      (turn) => turn.role === "user" ? { type: "user_input", content: [{ type: "text", text: turn.content }] } : { type: "model_output", content: [{ type: "text", text: turn.content }] }
    ),
    { type: "user_input", content: [{ type: "text", text: message }] }
  ];
}
async function generateChatResponse(history, message, signal) {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);
  const interaction = await withRetry(
    () => ai.interactions.create({
      model: GEMINI_MODEL,
      input,
      system_instruction: CHAT_SYSTEM_INSTRUCTION,
      store: false
    }),
    { signal }
  );
  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error("AI_EMPTY_RESPONSE");
  }
  return text;
}
async function streamChatResponse(history, message, onDelta, signal) {
  const ai = getGeminiClient();
  const input = buildConversationInput(history, message);
  const stream = await withRetry(
    () => ai.interactions.create({
      model: GEMINI_MODEL,
      input,
      system_instruction: CHAT_SYSTEM_INSTRUCTION,
      stream: true,
      store: false
    }),
    { signal }
  );
  let fullText = "";
  for await (const event of stream) {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
      fullText += event.delta.text;
      onDelta(event.delta.text);
    }
  }
  if (!fullText.trim()) {
    throw new Error("AI_EMPTY_RESPONSE");
  }
  return fullText;
}
async function analyzeProblemWithAI(payload, signal) {
  const ai = getGeminiClient();
  const prompt = `Analyze the following problem and return a rigorous, practical, structured solution breakdown.

Problem Title: ${payload.title}
Category: ${payload.category}
Priority Level: ${payload.priority}
Detailed Description:
${payload.description}`;
  const interaction = await withRetry(
    () => ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: "You are a senior analytical strategist at NOVEXA. Break down user problems into clear root causes, actionable solutions with realistic tradeoffs, and a concrete step-by-step execution plan. Always return valid JSON matching the requested schema.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            summary: {
              type: "string",
              description: "Concise 2-4 sentence executive summary of the problem."
            },
            rootCause: {
              type: "string",
              description: "Underlying root cause analysis explaining why the issue occurs."
            },
            challenges: {
              type: "array",
              items: { type: "string" },
              description: "3 to 6 key challenges or constraints to address."
            },
            solutions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  approach: { type: "string" },
                  pros: { type: "array", items: { type: "string" } },
                  cons: { type: "array", items: { type: "string" } },
                  effort: { type: "string", description: "e.g. 2-4 hours, 1-2 weeks" },
                  difficulty: { type: "string", enum: ["Low", "Medium", "High"] }
                },
                required: ["title", "approach", "pros", "cons", "effort", "difficulty"]
              },
              description: "2 to 4 viable candidate solutions with tradeoffs."
            },
            recommendedSolution: {
              type: "string",
              description: "Clear recommendation explaining which solution to pick and why."
            },
            actionPlan: {
              type: "array",
              items: { type: "string" },
              description: "4 to 8 concrete, ordered steps to execute the recommended solution."
            },
            expectedOutcome: {
              type: "string",
              description: "Realistic outcome and measurable signals of success after implementation."
            }
          },
          required: [
            "summary",
            "rootCause",
            "challenges",
            "solutions",
            "recommendedSolution",
            "actionPlan",
            "expectedOutcome"
          ]
        }
      }
    }),
    { signal }
  );
  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error("AI_EMPTY_RESPONSE");
  }
  return validateAnalysisResult(parseJsonObject(rawJson));
}
async function generateSmartRecommendations(payload, signal) {
  const ai = getGeminiClient();
  const prompt = `Generate smart, decision-ready recommendations for this challenge:

Title: ${payload.title}
Category: ${payload.category}
Priority: ${payload.priority}
Context / Description:
${payload.description}
${payload.constraints ? `Additional Constraints / Goals:
${payload.constraints}` : ""}`;
  const interaction = await withRetry(
    () => ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: "You are NOVEXA Decision Advisor. Provide high-leverage recommended actions and distinct alternative approaches with balanced pros, cons, required resources, difficulty level, and estimated effort.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            recommendedActions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  action: { type: "string" },
                  rationale: { type: "string" },
                  impact: { type: "string" }
                },
                required: ["action", "rationale", "impact"]
              },
              description: "3 to 5 immediate recommended actions."
            },
            alternativeSolutions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  description: { type: "string" },
                  pros: { type: "array", items: { type: "string" } },
                  cons: { type: "array", items: { type: "string" } },
                  requiredResources: { type: "array", items: { type: "string" } },
                  difficultyLevel: { type: "string", enum: ["Low", "Medium", "High"] },
                  estimatedEffort: { type: "string" }
                },
                required: [
                  "title",
                  "description",
                  "pros",
                  "cons",
                  "requiredResources",
                  "difficultyLevel",
                  "estimatedEffort"
                ]
              },
              description: "3 alternative solution paths comparing resources, pros/cons, and effort."
            },
            disclaimer: {
              type: "string",
              description: "Short advisory note reminding the user that these are AI-generated suggestions to review against their specific context."
            }
          },
          required: ["recommendedActions", "alternativeSolutions", "disclaimer"]
        }
      }
    }),
    { signal }
  );
  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error("AI_EMPTY_RESPONSE");
  }
  return validateRecommendationResult(parseJsonObject(rawJson));
}

// backend/routes/aiRoutes.ts
var VALID_CATEGORIES = /* @__PURE__ */ new Set([
  "Education",
  "Technology",
  "Programming",
  "Productivity",
  "Business",
  "Personal Development",
  "General Problems"
]);
var VALID_PRIORITIES = /* @__PURE__ */ new Set(["Low", "Medium", "High", "Critical"]);
function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}
function mapGeminiError(err) {
  const msg = err instanceof Error ? err.message : "";
  console.error("Gemini API route error:", msg || "Unknown error");
  if (msg === "GEMINI_API_KEY_MISSING") {
    return {
      status: 503,
      message: "AI service is not configured yet. Please set GEMINI_API_KEY in server secrets."
    };
  }
  if (msg === "AI_INVALID_JSON" || msg === "AI_INCOMPLETE_RESPONSE" || msg === "AI_EMPTY_RESPONSE") {
    return {
      status: 502,
      message: "The AI returned an incomplete response. Please try again or add more detail."
    };
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message: "AI rate limit reached. Please wait a moment and try again."
    };
  }
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
    return {
      status: 502,
      message: "AI service authorization failed. Please verify the configured Gemini API key."
    };
  }
  return {
    status: 500,
    message: "Unable to complete the AI request right now. Please try again shortly."
  };
}
var aiRoutes = Router();
aiRoutes.use(aiLimiter);
aiRoutes.post("/chat", async (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  const { message, history, stream } = req.body;
  if (typeof message !== "string" || message.trim().length === 0 || message.length > 6e3) {
    res.status(400).json({ error: "Message must be a non-empty string up to 6,000 characters." });
    return;
  }
  const sanitizedHistory = Array.isArray(history) ? history.filter(
    (item) => Boolean(item) && typeof item === "object" && (item.role === "user" || item.role === "assistant") && typeof item.content === "string" && item.content.trim().length > 0 && item.content.length <= 15e3
  ).slice(-16) : [];
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  if (stream === true) {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    try {
      const fullReply = await streamChatResponse(
        sanitizedHistory,
        message.trim(),
        (chunk) => {
          if (!res.writableEnded && !controller.signal.aborted) {
            res.write(`data: ${JSON.stringify({ type: "delta", text: chunk })}

`);
          }
        },
        controller.signal
      );
      if (!res.writableEnded && !controller.signal.aborted) {
        res.write(`data: ${JSON.stringify({ type: "done", reply: fullReply })}

`);
        res.end();
      }
    } catch (err) {
      if (controller.signal.aborted || err instanceof Error && err.name === "AbortError") {
        if (!res.writableEnded) res.end();
        return;
      }
      const mapped = mapGeminiError(err);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: "error", error: mapped.message })}

`);
        res.end();
      }
    }
    return;
  }
  try {
    const reply = await generateChatResponse(sanitizedHistory, message.trim(), controller.signal);
    if (!controller.signal.aborted) {
      res.status(200).json({ reply });
    }
  } catch (err) {
    if (controller.signal.aborted || err instanceof Error && err.name === "AbortError") {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
aiRoutes.post("/analyze", async (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  const { title, description, category, priority } = req.body;
  if (typeof title !== "string" || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: "Problem title must be between 3 and 200 characters." });
    return;
  }
  if (typeof description !== "string" || description.trim().length < 10 || description.trim().length > 8e3) {
    res.status(400).json({ error: "Problem description must be between 10 and 8,000 characters." });
    return;
  }
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: "Invalid problem category selected." });
    return;
  }
  if (typeof priority !== "string" || !VALID_PRIORITIES.has(priority)) {
    res.status(400).json({ error: "Invalid priority level selected." });
    return;
  }
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  try {
    const analysis = await analyzeProblemWithAI(
      {
        title: title.trim(),
        description: description.trim(),
        category,
        priority
      },
      controller.signal
    );
    if (!controller.signal.aborted) {
      res.status(200).json({ analysis });
    }
  } catch (err) {
    if (controller.signal.aborted || err instanceof Error && err.name === "AbortError") {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});
aiRoutes.post("/recommend", async (req, res) => {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  const { title, description, category, priority, constraints } = req.body;
  if (typeof title !== "string" || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: "Problem title must be between 3 and 200 characters." });
    return;
  }
  if (typeof description !== "string" || description.trim().length < 10 || description.trim().length > 8e3) {
    res.status(400).json({ error: "Problem description must be between 10 and 8,000 characters." });
    return;
  }
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: "Invalid problem category selected." });
    return;
  }
  if (typeof priority !== "string" || !VALID_PRIORITIES.has(priority)) {
    res.status(400).json({ error: "Invalid priority level selected." });
    return;
  }
  if (constraints !== void 0 && typeof constraints !== "string") {
    res.status(400).json({ error: "Constraints must be text." });
    return;
  }
  const safeConstraints = typeof constraints === "string" && constraints.trim().length > 0 ? constraints.trim().slice(0, 1500) : void 0;
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  try {
    const recommendations = await generateSmartRecommendations(
      {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        constraints: safeConstraints
      },
      controller.signal
    );
    if (!controller.signal.aborted) {
      res.status(200).json({ recommendations });
    }
  } catch (err) {
    if (controller.signal.aborted || err instanceof Error && err.name === "AbortError") {
      return;
    }
    const mapped = mapGeminiError(err);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// backend/routes/dataRoutes.ts
import crypto from "node:crypto";
import { Router as Router2 } from "express";

// backend/services/firestoreRestService.ts
function getFirestoreBaseUrl() {
  const { projectId, firestoreDatabaseId } = getFirebaseAppletConfig();
  const dbId = firestoreDatabaseId || "(default)";
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}
function fromFirestoreValue(val) {
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return val.doubleValue;
  if ("booleanValue" in val) return val.booleanValue;
  if ("timestampValue" in val) return val.timestampValue;
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) return (val.arrayValue.values ?? []).map(fromFirestoreValue);
  if ("mapValue" in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}
function toFirestoreValue(val) {
  if (val === null || val === void 0) return { nullValue: null };
  if (typeof val === "string") return { stringValue: val };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}
function decodeDoc(doc) {
  const out = {};
  if (doc.name) {
    out.id = doc.name.split("/").pop();
  }
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}
var FirestoreRestError = class extends Error {
  constructor(status, message) {
    super(message);
    this.name = "FirestoreRestError";
    this.status = status;
  }
};
function clampLimit(limitCount) {
  if (!Number.isFinite(limitCount)) return 25;
  return Math.min(Math.max(1, Math.floor(limitCount)), 100);
}
async function runUserQuery(idToken, collectionId, uid, limitCount = 50, orderByField = "createdAt") {
  const baseUrl = getFirestoreBaseUrl();
  const safeLimit = clampLimit(limitCount);
  const executeQuery = async (withOrder) => {
    const structuredQuery = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: "userId" },
          op: "EQUAL",
          value: { stringValue: uid }
        }
      },
      limit: safeLimit
    };
    if (withOrder) {
      structuredQuery.orderBy = [
        { field: { fieldPath: orderByField }, direction: "DESCENDING" },
        { field: { fieldPath: "__name__" }, direction: "DESCENDING" }
      ];
    }
    return fetch(`${baseUrl}:runQuery`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ structuredQuery })
    });
  };
  let response = await executeQuery(true);
  if (response.status === 400) {
    response = await executeQuery(false);
  }
  if (!response.ok) {
    console.error(`Firestore REST query error (${response.status}) on ${collectionId}`);
    if (response.status === 403 || response.status === 401) {
      throw new FirestoreRestError(403, "You are not authorized to read these records.");
    }
    throw new FirestoreRestError(502, "Unable to load records from the database.");
  }
  const rows = await response.json();
  return rows.filter((row) => Boolean(row.document)).map((row) => decodeDoc(row.document));
}
async function createDocWithServerTimestamp(idToken, collectionId, docId, fields, timestampFields = ["createdAt"]) {
  const { projectId, firestoreDatabaseId } = getFirebaseAppletConfig();
  const dbId = firestoreDatabaseId || "(default)";
  const docName = `projects/${projectId}/databases/${dbId}/documents/${collectionId}/${docId}`;
  const encodedFields = {};
  for (const [k, v] of Object.entries(fields)) {
    encodedFields[k] = toFirestoreValue(v);
  }
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`;
  const response = await fetch(commitUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: encodedFields
          },
          currentDocument: { exists: false },
          updateTransforms: timestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME"
          }))
        }
      ]
    })
  });
  if (!response.ok) {
    console.error(`Firestore REST write error (${response.status}) on ${collectionId}`);
    if (response.status === 403 || response.status === 401) {
      throw new FirestoreRestError(403, "You are not authorized to save this record.");
    }
    if (response.status === 409) {
      throw new FirestoreRestError(409, "A record with this identifier already exists.");
    }
    throw new FirestoreRestError(502, "Unable to save record to the database.");
  }
  const result = await response.json().catch(() => ({}));
  const serverTime = result.writeResults?.[0]?.updateTime ?? null;
  const out = { id: docId, ...fields };
  if (serverTime) {
    for (const field of timestampFields) {
      out[field] = serverTime;
    }
  }
  return out;
}
async function deleteUserDoc(idToken, collectionId, docId) {
  const baseUrl = getFirestoreBaseUrl();
  const docUrl = `${baseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`;
  const checkResponse = await fetch(docUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (checkResponse.status === 404) {
    throw new FirestoreRestError(404, "Record not found.");
  }
  if (checkResponse.status === 403 || checkResponse.status === 401) {
    throw new FirestoreRestError(403, "You are not authorized to delete this record.");
  }
  if (!checkResponse.ok) {
    throw new FirestoreRestError(502, "Unable to verify record ownership before deletion.");
  }
  const deleteResponse = await fetch(docUrl, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`
    }
  });
  if (!deleteResponse.ok) {
    console.error(`Firestore REST delete error (${deleteResponse.status}) on ${collectionId}`);
    if (deleteResponse.status === 403 || deleteResponse.status === 401) {
      throw new FirestoreRestError(403, "You are not authorized to delete this record.");
    }
    throw new FirestoreRestError(502, "Unable to delete record from the database.");
  }
}

// backend/routes/dataRoutes.ts
var VALID_CATEGORIES2 = /* @__PURE__ */ new Set([
  "Education",
  "Technology",
  "Programming",
  "Productivity",
  "Business",
  "Personal Development",
  "General Problems"
]);
var VALID_PRIORITIES2 = /* @__PURE__ */ new Set(["Low", "Medium", "High", "Critical"]);
var VALID_SOURCE_TYPES = /* @__PURE__ */ new Set(["chat", "analysis", "recommendation"]);
var SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
function isPlainObject2(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}
function parseQueryLimit(raw, defaultLimit = 50) {
  const num = typeof raw === "string" ? Number.parseInt(raw, 10) : defaultLimit;
  if (!Number.isFinite(num) || num < 1) return defaultLimit;
  return Math.min(num, 100);
}
function handleDataError(res, err, fallback) {
  if (err instanceof FirestoreRestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error("Data route error:", err instanceof Error ? err.message : "Unknown error");
  res.status(500).json({ error: fallback });
}
var dataRoutes = Router2();
dataRoutes.get("/problems", async (req, res) => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const problems = await runUserQuery(req.idToken, "problems", req.user.uid, limitCount, "createdAt");
    res.status(200).json({ problems });
  } catch (err) {
    handleDataError(res, err, "Failed to load problems.");
  }
});
dataRoutes.post("/problems", async (req, res) => {
  if (!isPlainObject2(req.body)) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  const { title, description, category, priority } = req.body;
  if (typeof title !== "string" || title.trim().length < 3 || title.trim().length > 200) {
    res.status(400).json({ error: "Title must be between 3 and 200 characters." });
    return;
  }
  if (typeof description !== "string" || description.trim().length < 10 || description.trim().length > 8e3) {
    res.status(400).json({ error: "Description must be between 10 and 8,000 characters." });
    return;
  }
  if (typeof category !== "string" || !VALID_CATEGORIES2.has(category)) {
    res.status(400).json({ error: "Invalid category." });
    return;
  }
  if (typeof priority !== "string" || !VALID_PRIORITIES2.has(priority)) {
    res.status(400).json({ error: "Invalid priority." });
    return;
  }
  const problemId = `prob_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    const problem = await createDocWithServerTimestamp(
      req.idToken,
      "problems",
      problemId,
      {
        problemId,
        userId: req.user.uid,
        title: title.trim(),
        description: description.trim(),
        category,
        priority
      },
      ["createdAt"]
    );
    res.status(201).json({ problem });
  } catch (err) {
    handleDataError(res, err, "Failed to create problem.");
  }
});
dataRoutes.get("/history", async (req, res) => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const [analyses, conversations] = await Promise.all([
      runUserQuery(req.idToken, "analyses", req.user.uid, limitCount, "createdAt"),
      runUserQuery(req.idToken, "conversations", req.user.uid, limitCount, "updatedAt")
    ]);
    res.status(200).json({ analyses, conversations });
  } catch (err) {
    handleDataError(res, err, "Failed to load history.");
  }
});
dataRoutes.get("/solutions", async (req, res) => {
  try {
    const limitCount = parseQueryLimit(req.query.limit, 50);
    const solutions = await runUserQuery(
      req.idToken,
      "savedSolutions",
      req.user.uid,
      limitCount,
      "createdAt"
    );
    res.status(200).json({ solutions });
  } catch (err) {
    handleDataError(res, err, "Failed to load saved solutions.");
  }
});
dataRoutes.post("/solutions/save", async (req, res) => {
  if (!isPlainObject2(req.body)) {
    res.status(400).json({ error: "Invalid request payload." });
    return;
  }
  const { title, content, category, sourceType } = req.body;
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 200) {
    res.status(400).json({ error: "Title must be between 1 and 200 characters." });
    return;
  }
  if (typeof content !== "string" || content.trim().length < 1 || content.trim().length > 2e4) {
    res.status(400).json({ error: "Content must be between 1 and 20,000 characters." });
    return;
  }
  if (category !== void 0 && (typeof category !== "string" || !VALID_CATEGORIES2.has(category))) {
    res.status(400).json({ error: "Invalid category." });
    return;
  }
  if (sourceType !== void 0 && (typeof sourceType !== "string" || !VALID_SOURCE_TYPES.has(sourceType))) {
    res.status(400).json({ error: "Invalid source type." });
    return;
  }
  const safeCategory = typeof category === "string" ? category : "General Problems";
  const safeSource = typeof sourceType === "string" ? sourceType : "chat";
  const solutionId = `sol_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    const solution = await createDocWithServerTimestamp(
      req.idToken,
      "savedSolutions",
      solutionId,
      {
        solutionId,
        userId: req.user.uid,
        title: title.trim(),
        content: content.trim(),
        category: safeCategory,
        sourceType: safeSource
      },
      ["createdAt"]
    );
    res.status(201).json({ solution });
  } catch (err) {
    handleDataError(res, err, "Failed to save solution.");
  }
});
dataRoutes.delete("/solutions/:id", async (req, res) => {
  const rawId = req.params.id;
  const solutionId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!solutionId || !SAFE_ID_REGEX.test(solutionId)) {
    res.status(400).json({ error: "Invalid solution identifier." });
    return;
  }
  try {
    await deleteUserDoc(req.idToken, "savedSolutions", solutionId);
    res.status(200).json({ deleted: true, solutionId });
  } catch (err) {
    handleDataError(res, err, "Failed to delete solution.");
  }
});

// server.ts
dotenv.config();
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason instanceof Error ? reason.message : "Unknown error");
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err.message);
  process.exit(1);
});
function getAllowedOrigins() {
  const origins = /* @__PURE__ */ new Set();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== "MY_APP_URL") {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
    }
  }
  const extraOrigins = process.env.ALLOWED_ORIGINS?.split(",") ?? [];
  for (const candidate of extraOrigins) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
    }
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
  }
  return origins;
}
async function startServer() {
  const app = express();
  const parsedPort = Number.parseInt(process.env.PORT || "3000", 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3e3;
  const isProd = process.env.NODE_ENV === "production";
  const allowedOrigins = getAllowedOrigins();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "novexa-api" });
  });
  app.use("/api", apiLimiter);
  app.use("/api/ai", requireAuth, aiRoutes);
  app.use("/api", requireAuth, dataRoutes);
  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    if (!fs2.existsSync(distDir)) {
      console.warn("Warning: dist directory not found. Run npm run build before starting production server.");
    }
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path2.join(distDir, "index.html");
      if (fs2.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send("Application build assets are unavailable.");
      }
    });
  }
  app.use((err, _req, res, _next) => {
    if (err instanceof SyntaxError && "status" in err && err.status === 400) {
      res.status(400).json({ error: "Invalid JSON request body." });
      return;
    }
    console.error(
      "Unhandled Express route error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    if (!res.headersSent) {
      res.status(500).json({ error: "An unexpected server error occurred. Please try again." });
    }
  });
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`NOVEXA server listening on http://0.0.0.0:${port}`);
  });
  server.on("error", (err) => {
    console.error(`Server failed to listen on port ${port}: ${err.code ?? err.message}`);
    process.exit(1);
  });
  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down NOVEXA server...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5e3).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
startServer().catch((err) => {
  console.error("Failed to start NOVEXA server:", err instanceof Error ? err.message : "Startup error");
  process.exit(1);
});
