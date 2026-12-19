import express, { type Express } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listPersonas, loadPersonaById, type Persona } from "./persona.js";
import {
  openConversation,
  runReviewLoop,
  runFollowUpTurn,
  closeConversation,
  DEFAULT_PROVIDER,
  PROVIDER_ENV_VARS,
  defaultModelForProvider,
  type PersonaConversation,
} from "./agent.js";
import { availableModelsFor } from "./cost.js";
import type { Provider } from "./llm/types.js";
import { lookupApiKey, USER_KEYS_PATH } from "./keys.js";
import { loadSubmitData } from "./submit-data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, "..", "public");

export interface ChatMessage {
  role: "user" | "persona";
  text: string;
  screenshot?: string;
  costUsd?: number;
}

export interface WebSession {
  id: string;
  status: "idle" | "running" | "completed" | "failed";
  statusMessage: string;
  screenshot: string | null;
  error?: string;
  feedback?: any;
  conv?: PersonaConversation;
  logs: string[];
  messages: ChatMessage[];
  persona: Persona;
  url: string;
}

export interface ServerDependencies {
  listPersonas?: typeof listPersonas;
  loadPersonaById?: typeof loadPersonaById;
  openConversation?: typeof openConversation;
  runReviewLoop?: typeof runReviewLoop;
  runFollowUpTurn?: typeof runFollowUpTurn;
  closeConversation?: typeof closeConversation;
  lookupApiKey?: typeof lookupApiKey;
  loadSubmitData?: typeof loadSubmitData;
  sessions?: Map<string, WebSession>;
  publicDir?: string;
  userKeysPath?: string;
  generateSessionId?: () => string;
  onError?: (context: string, err: unknown) => void;
}

// Helper to get the latest screenshot from the conversation messages
function getLatestScreenshot(conv: PersonaConversation): string | null {
  for (let i = conv.messages.length - 1; i >= 0; i--) {
    const msg = conv.messages[i];
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type === "image" && block.data) {
          return `data:${block.mediaType};base64,${block.data}`;
        }
      }
    }
  }
  if (conv.initialObservation && conv.initialObservation.screenshotBase64) {
    return `data:${conv.initialObservation.screenshotMediaType};base64,${conv.initialObservation.screenshotBase64}`;
  }
  return null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createApp(deps: ServerDependencies = {}): Express {
  const listPersonasFn = deps.listPersonas ?? listPersonas;
  const loadPersonaByIdFn = deps.loadPersonaById ?? loadPersonaById;
  const openConversationFn = deps.openConversation ?? openConversation;
  const runReviewLoopFn = deps.runReviewLoop ?? runReviewLoop;
  const runFollowUpTurnFn = deps.runFollowUpTurn ?? runFollowUpTurn;
  const closeConversationFn = deps.closeConversation ?? closeConversation;
  const lookupApiKeyFn = deps.lookupApiKey ?? lookupApiKey;
  const loadSubmitDataFn = deps.loadSubmitData ?? loadSubmitData;
  const sessions = deps.sessions ?? new Map<string, WebSession>();
  const publicDir = deps.publicDir ?? DEFAULT_PUBLIC_DIR;
  const userKeysPath = deps.userKeysPath ?? USER_KEYS_PATH;
  const generateSessionId =
    deps.generateSessionId ?? (() => Math.random().toString(36).substring(2, 15));
  const onError =
    deps.onError ??
    ((context: string, err: unknown) => {
      console.error(context, err);
    });

  const app = express();
  app.use(express.json());
  app.use(express.static(publicDir));

  // Config/Status Endpoint
  app.get("/api/config", (req, res) => {
    const providers = ["anthropic", "openai", "google"] as const;
    const status: Record<
      string,
      { ready: boolean; envVar: string; defaultModel: string; models: string[] }
    > = {};

    for (const p of providers) {
      const envVar = PROVIDER_ENV_VARS[p];
      const keyLookup = lookupApiKeyFn(envVar);
      status[p] = {
        ready: keyLookup.value !== undefined,
        envVar,
        defaultModel: defaultModelForProvider(p),
        models: availableModelsFor(p),
      };
    }

    res.json({
      providers: status,
      defaultProvider: DEFAULT_PROVIDER,
    });
  });

  // Personas Endpoint
  app.get("/api/personas", async (req, res) => {
    try {
      const personas = await listPersonasFn();
      res.json(personas);
    } catch (err) {
      res.status(500).json({ error: errorMessage(err) });
    }
  });

  // Start Review Endpoint
  app.post("/api/review/start", async (req, res) => {
    const {
      personaId,
      url,
      provider,
      model,
      allowSubmit = false,
      allowCrossPageNavigation = false,
    } = req.body ?? {};

    if (!url) {
      return res.status(400).json({ error: "URL is required" });
    }

    const selectedProvider = (provider || DEFAULT_PROVIDER) as Provider;
    if (!PROVIDER_ENV_VARS[selectedProvider]) {
      return res.status(400).json({
        error: `Unknown provider "${String(provider)}". Use 'anthropic', 'openai', or 'google'.`,
      });
    }
    const reqKey = PROVIDER_ENV_VARS[selectedProvider];
    const keyLookup = lookupApiKeyFn(reqKey);
    if (!keyLookup.value) {
      return res.status(400).json({
        error: `API key ${reqKey} is required for provider ${selectedProvider}. Please set it as an environment variable or add it to ${userKeysPath}.`,
      });
    }

    try {
      const persona = await loadPersonaByIdFn(personaId);
      const sessionId = generateSessionId();

      const session: WebSession = {
        id: sessionId,
        status: "running",
        statusMessage: "Initializing browser session...",
        screenshot: null,
        logs: ["Initializing browser session..."],
        messages: [],
        persona,
        url,
      };

      sessions.set(sessionId, session);

      // Run the review loop in the background
      (async () => {
        let conv: PersonaConversation | undefined;
        try {
          // Load default submit-data if allowSubmit is true
          let submitData;
          if (allowSubmit) {
            submitData = loadSubmitDataFn(undefined); // loads default submit-data.yaml
          }

          conv = await openConversationFn(persona, url, {
            provider: selectedProvider,
            model,
            allowSubmit,
            allowCrossPageNavigation,
            submitData,
            onStatus: (msg) => {
              session.statusMessage = msg;
              session.logs.push(msg);
              if (conv) {
                session.screenshot = getLatestScreenshot(conv);
              }
            },
          });

          session.conv = conv;
          session.screenshot = getLatestScreenshot(conv);

          const review = await runReviewLoopFn(conv);
          session.status = "completed";
          session.statusMessage = "Review completed successfully.";
          session.feedback = review.feedback;
          session.logs.push("Review completed successfully.");
        } catch (err) {
          const message = errorMessage(err);
          onError("Review failed:", err);
          session.status = "failed";
          session.statusMessage = `Failed: ${message}`;
          session.error = message;
          session.logs.push(`Error: ${message}`);
          if (conv) {
            await closeConversationFn(conv).catch(() => {});
          }
        }
      })();

      res.json({ sessionId });
    } catch (err) {
      res.status(500).json({ error: errorMessage(err) });
    }
  });

  // Status Endpoint
  app.get("/api/review/status/:id", (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    res.json({
      id: session.id,
      status: session.status,
      statusMessage: session.statusMessage,
      screenshot: session.screenshot,
      error: session.error,
      feedback: session.feedback,
      logs: session.logs,
      messages: session.messages,
      persona: session.persona,
      url: session.url,
      costTracker: session.conv
        ? {
            total: session.conv.costTracker.total(),
            remaining: session.conv.costTracker.remaining(),
            limit: session.conv.costCapUsd,
          }
        : null,
    });
  });

  // Follow-up Chat Endpoint
  app.post("/api/review/chat/:id", async (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    if (!session.conv) {
      return res.status(400).json({ error: "Session browser is not open" });
    }

    const { message } = req.body ?? {};
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    session.status = "running";
    session.error = undefined;
    session.statusMessage = `Thinking about follow-up: "${message}"...`;
    session.logs.push(`User asked: "${message}"`);
    session.messages.push({
      role: "user",
      text: message,
    });

    // Run in background
    (async () => {
      try {
        const result = await runFollowUpTurnFn(session.conv!, message);
        session.status = "completed";
        session.error = undefined;
        session.statusMessage = "Answer received.";
        session.screenshot = getLatestScreenshot(session.conv!);
        session.messages.push({
          role: "persona",
          text: result.answer,
          screenshot: session.screenshot || undefined,
          costUsd: result.costUsd,
        });
        session.logs.push(
          `Answer received: "${result.answer.substring(0, 60)}..."`
        );
      } catch (err) {
        const text = errorMessage(err);
        onError("Chat turn failed:", err);
        session.status = "failed";
        session.error = text;
        session.statusMessage = `Failed to get response: ${text}`;
        session.logs.push(`Chat error: ${text}`);
      }
    })();

    res.json({ ok: true });
  });

  // Close Session Endpoint (Cleanup)
  app.post("/api/review/close/:id", async (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    if (session.conv) {
      await closeConversationFn(session.conv).catch(() => {});
    }
    sessions.delete(req.params.id);
    res.json({ ok: true });
  });

  return app;
}

function isRunAsEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isRunAsEntrypoint()) {
  const PORT = process.env.PORT || 3000;
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`==================================================`);
    console.log(`  Persona Review Web UI running at:`);
    console.log(`  http://localhost:${PORT}`);
    console.log(`==================================================`);
  });
}
