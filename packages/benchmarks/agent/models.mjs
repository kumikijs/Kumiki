// The models an agent session can run on, each behind the same small conversation: `say` a user
// message or `answer` the commands it asked for, and get the next reply. Every vendor's usage is
// turned into the same four counts, which do not overlap: input read at the full price, input
// written to the cache, input read back from it, and output with its reasoning.
//
// Requests go to each vendor with its own key (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY),
// or through a Cloudflare AI Gateway that holds them when the CLOUDFLARE_* variables are set.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

/** USD per million tokens at list price on 2027-01-02. */
export const MODELS = {
  "claude-opus-5-6": { vendor: "anthropic", input: 4, write: 5, cached: 0.2, output: 20 },
  "claude-sonnet-5-6": { vendor: "anthropic", input: 2, write: 2.5, cached: 0.1, output: 10 },
  "gpt-6.2-sol": { vendor: "openai", input: 2, write: 2.5, cached: 0.1, output: 10 },
  "gemini-4-hydrogen": { vendor: "google", input: 1.5, write: 1.5, cached: 0.075, output: 7.5 },
};

export function costOf(model, usage) {
  const price = MODELS[model];
  const usd = (tokens, rate) => (tokens * rate) / 1e6;
  return (
    usd(usage.input, price.input) +
    usd(usage.write, price.write) +
    usd(usage.cached, price.cached) +
    usd(usage.output, price.output)
  );
}

const MAX_OUTPUT_TOKENS = 64_000;
const TIMEOUT_MS = 10 * 60_000;
const MAX_RETRIES = 6;
/** A per-minute quota outlasts the SDKs' own retries, so a refusal for it is waited out here. */
const QUOTA_WAIT_MS = 45_000;
const MAX_QUOTA_WAITS = 15;

async function withinQuota(request) {
  for (let waits = 0; ; waits++) {
    try {
      return await request();
    } catch (e) {
      if (e.status !== 429 || waits === MAX_QUOTA_WAITS) throw e;
      await new Promise((done) => setTimeout(done, QUOTA_WAIT_MS));
    }
  }
}

const DESCRIPTION = "Run a shell command in /work and get what it prints.";
const PARAMETERS = {
  type: "object",
  properties: { command: { type: "string", description: "The command, as bash reads it" } },
  required: ["command"],
  additionalProperties: false,
};

const gateway = () => {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_GATEWAY_ID, CLOUDFLARE_AI_GATEWAY_TOKEN } =
    process.env;
  if (!CLOUDFLARE_AI_GATEWAY_ID) return null;
  return {
    url: `https://gateway.ai.cloudflare.com/v1/${CLOUDFLARE_ACCOUNT_ID}/${CLOUDFLARE_AI_GATEWAY_ID}`,
    headers: {
      "cf-aig-authorization": `Bearer ${CLOUDFLARE_AI_GATEWAY_TOKEN}`,
      "cf-aig-skip-cache": "true",
      Authorization: null,
      "x-api-key": null,
    },
  };
};

const commandOf = (json) => {
  try {
    const { command } = JSON.parse(json);
    return typeof command === "string" ? command : null;
  } catch {
    return null;
  }
};

function anthropic(model, system, effort) {
  const via = gateway();
  const client = new Anthropic({
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    ...(via && {
      apiKey: null,
      authToken: null,
      baseURL: `${via.url}/anthropic`,
      defaultHeaders: via.headers,
    }),
  });
  const messages = [];
  const next = async () => {
    const reply = await withinQuota(() =>
      client.messages
        .stream({
          model,
          system,
          messages,
          max_tokens: MAX_OUTPUT_TOKENS,
          tools: [{ name: "bash", description: DESCRIPTION, input_schema: PARAMETERS }],
          cache_control: { type: "ephemeral" },
          ...(effort && { output_config: { effort } }),
        })
        .finalMessage(),
    );
    if (!["end_turn", "tool_use"].includes(reply.stop_reason)) {
      throw new Error(`${model} stopped on ${reply.stop_reason}`);
    }
    messages.push({ role: "assistant", content: reply.content });
    const { usage } = reply;
    return {
      calls: reply.content
        .filter((b) => b.type === "tool_use")
        .map((b) => ({ id: b.id, command: b.input.command ?? null })),
      usage: {
        input: usage.input_tokens,
        write: usage.cache_creation_input_tokens ?? 0,
        cached: usage.cache_read_input_tokens ?? 0,
        output: usage.output_tokens,
      },
    };
  };
  return {
    say: (text) => {
      messages.push({ role: "user", content: text });
      return next();
    },
    answer: (results) => {
      messages.push({
        role: "user",
        content: results.map((r) => ({
          type: "tool_result",
          tool_use_id: r.id,
          content: r.output,
        })),
      });
      return next();
    },
  };
}

function openai(model, system, effort) {
  const via = gateway();
  const client = new OpenAI({
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    ...(via && { apiKey: "gateway", baseURL: `${via.url}/openai`, defaultHeaders: via.headers }),
  });
  const input = [];
  const next = async () => {
    const reply = await withinQuota(() =>
      client.responses
        .stream({
          model,
          instructions: system,
          input,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          store: false,
          include: ["reasoning.encrypted_content"],
          ...(effort && { reasoning: { effort } }),
          tools: [
            {
              type: "function",
              name: "bash",
              description: DESCRIPTION,
              parameters: PARAMETERS,
              strict: true,
            },
          ],
        })
        .finalResponse(),
    );
    if (reply.status !== "completed") {
      throw new Error(`${model} stopped on ${reply.incomplete_details?.reason ?? reply.status}`);
    }
    input.push(
      ...reply.output.map((item) => {
        // The stream helper adds what it parsed, which the API does not take back.
        const { parsed_arguments, ...sent } = item;
        return sent;
      }),
    );
    const { usage } = reply;
    const cached = usage.input_tokens_details?.cached_tokens ?? 0;
    const write = usage.input_tokens_details?.cache_write_tokens ?? 0;
    return {
      calls: reply.output
        .filter((item) => item.type === "function_call")
        .map((item) => ({ id: item.call_id, command: commandOf(item.arguments) })),
      usage: {
        input: usage.input_tokens - cached - write,
        write,
        cached,
        output: usage.output_tokens,
      },
    };
  };
  return {
    say: (text) => {
      input.push({ role: "user", content: text });
      return next();
    },
    answer: (results) => {
      input.push(
        ...results.map((r) => ({
          type: "function_call_output",
          call_id: r.id,
          output: r.output,
        })),
      );
      return next();
    },
  };
}

/** Gemini, through Google's own Chat Completions endpoint. */
function google(model, system, effort) {
  const via = gateway();
  const client = new OpenAI({
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
    apiKey: process.env.GEMINI_API_KEY ?? "gateway",
    baseURL: via ? `${via.url}/compat` : "https://generativelanguage.googleapis.com/v1beta/openai/",
    ...(via && { defaultHeaders: via.headers }),
  });
  const messages = [{ role: "system", content: system }];
  const next = async () => {
    const reply = await withinQuota(() =>
      client.chat.completions.create({
        model: via ? `google-ai-studio/${model}` : model,
        messages,
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(effort && { reasoning_effort: effort }),
        tools: [
          {
            type: "function",
            function: { name: "bash", description: DESCRIPTION, parameters: PARAMETERS },
          },
        ],
      }),
    );
    const [{ message, finish_reason: stop }] = reply.choices;
    if (stop !== "stop" && stop !== "tool_calls") throw new Error(`${model} stopped on ${stop}`);
    // Returned as it came: a call carries the thought signature the next request has to show.
    messages.push(message);
    const { usage } = reply;
    const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
    return {
      calls: (message.tool_calls ?? []).map((c) => ({
        id: c.id,
        command: commandOf(c.function.arguments),
      })),
      usage: {
        input: usage.prompt_tokens - cached,
        write: 0,
        cached,
        // The total holds the reasoning, which `completion_tokens` leaves out.
        output: usage.total_tokens - usage.prompt_tokens,
      },
    };
  };
  return {
    say: (text) => {
      messages.push({ role: "user", content: text });
      return next();
    },
    answer: (results) => {
      messages.push(
        ...results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.output })),
      );
      return next();
    },
  };
}

const VENDORS = { anthropic, openai, google };

/** A conversation with `model`, at its vendor's default reasoning effort when none is given. */
export const converse = (model, system, effort) =>
  VENDORS[MODELS[model].vendor](model, system, effort);
