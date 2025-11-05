/**
 * @since 1.0.0
 */
import * as AiError from "@effect/ai/AiError"
import * as LanguageModel from "@effect/ai/LanguageModel"
import * as AiModel from "@effect/ai/Model"
import * as Response from "@effect/ai/Response"
import * as Tool from "@effect/ai/Tool"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as HttpClient from "@effect/platform/HttpClient"
import * as HttpClientRequest from "@effect/platform/HttpClientRequest"
import * as HttpBody from "@effect/platform/HttpBody"
import * as Sse from "@effect/experimental/Sse"
import { identity } from "effect/Function"
import * as Redacted from "effect/Redacted"

/**
 * Model id type. Accept any string so we don't constrain users to OpenAI enums.
 *
 * @since 1.0.0
 */
export type Model = string

/**
 * Lightweight Chat Completions LanguageModel over Helicone.
 *
 * Notes:
 * - generateText supports simple system/user/assistant text content.
 * - streaming and tools can be added later as needed.
 *
 * @since 1.0.0
 */
export const layer = (options: {
  readonly model: Model
  readonly client?: {
    readonly apiKey?: Redacted.Redacted | undefined
    readonly apiUrl?: string | undefined
    readonly properties?: Readonly<Record<string, string>> | undefined
    readonly headers?: Readonly<Record<string, string>> | undefined
  }
}): Layer.Layer<LanguageModel.LanguageModel, never, HttpClient.HttpClient> =>
  Layer.effect(LanguageModel.LanguageModel, make(options))

/**
 * AiModel constructor with provider id `helicone-chat`.
 *
 * @since 1.0.0
 */
export const model = (
  model: Model,
  client?: Parameters<typeof layer>[0]["client"]
): AiModel.Model<"helicone-chat", LanguageModel.LanguageModel, HttpClient.HttpClient> =>
  AiModel.make("helicone-chat", layer({ model, client }))

export const make = (options: { readonly model: Model; readonly client?: Parameters<typeof layer>[0]["client"] }) =>
  Effect.gen(function*() {
    const baseUrl = options.client?.apiUrl ?? "https://ai-gateway.helicone.ai/v1"
    const root = (yield* HttpClient.HttpClient).pipe(
      HttpClient.mapRequest((request) =>
        request.pipe(
          HttpClientRequest.prependUrl(baseUrl),
          options.client?.apiKey ? HttpClientRequest.bearerToken(options.client.apiKey) : identity,
          options.client?.properties
            ? (req) =>
              Object.entries(options.client!.properties!).reduce(
                (r, [k, v]) => HttpClientRequest.setHeader(`Helicone-Property-${k}`, v)(r),
                req
              )
            : identity,
          options.client?.headers
            ? (req) =>
              Object.entries(options.client!.headers!).reduce(
                (r, [k, v]) => HttpClientRequest.setHeader(k, v)(r),
                req
              )
            : identity,
          HttpClientRequest.acceptJson
        )
      )
    )
    const http = HttpClient.filterStatusOk(root)

    const toFinishReason = (reason: string | null | undefined): Response.FinishReason => {
      switch (reason) {
        case "stop":
          return "stop"
        case "length":
          return "length"
        case "content_filter":
          return "content-filter"
        case "tool_calls":
        case "function_call":
          return "tool-calls"
        default:
          return "unknown"
      }
    }

    const prepareMessages = (prompt: LanguageModel.ProviderOptions["prompt"]): any[] => {
      const messages: any[] = []
      for (const msg of prompt.content) {
        if (msg.role === "system") {
          messages.push({ role: "system", content: msg.content })
        } else if (msg.role === "user") {
          const text = msg.content.map((p) => (p.type === "text" ? p.text : "")).join("")
          messages.push({ role: "user", content: text })
        } else if (msg.role === "assistant") {
          const text = msg.content.map((p) => (p.type === "text" ? p.text : "")).join("")
          messages.push({ role: "assistant", content: text })
        }
      }
      return messages
    }

    // Schemas
    const ChatCompletionResponse = Schema.Struct({
      id: Schema.String,
      model: Schema.String,
      choices: Schema.Array(
        Schema.Struct({
          index: Schema.Int,
          finish_reason: Schema.Nullish(Schema.String),
          message: Schema.Struct({ role: Schema.String, content: Schema.NullOr(Schema.String) })
        })
      ),
      usage: Schema.optionalWith(
        Schema.Struct({ prompt_tokens: Schema.Int, completion_tokens: Schema.Int, total_tokens: Schema.Int }),
        { nullable: true }
      )
    })

    const ChatCompletionStreamChunk = Schema.Struct({
      id: Schema.String,
      model: Schema.String,
      object: Schema.String, // "chat.completion.chunk"
      choices: Schema.Array(
        Schema.Struct({
          index: Schema.Int,
          finish_reason: Schema.NullOr(Schema.String),
          delta: Schema.Struct({
            role: Schema.optional(Schema.String),
            content: Schema.optional(Schema.String),
            tool_calls: Schema.optional(
              Schema.Array(
                Schema.Struct({
                  index: Schema.Int,
                  id: Schema.optional(Schema.String),
                  type: Schema.optional(Schema.String),
                  function: Schema.Struct({
                    name: Schema.optional(Schema.String),
                    arguments: Schema.optional(Schema.String)
                  })
                })
              )
            )
          })
        })
      ),
      usage: Schema.optional(
        Schema.Struct({ prompt_tokens: Schema.Int, completion_tokens: Schema.Int, total_tokens: Schema.Int })
      )
    })

    const decodeChunk = Schema.decodeUnknown(ChatCompletionStreamChunk)
    const decodeResponse = Schema.decodeUnknown(ChatCompletionResponse)

    return yield* LanguageModel.make({
      generateText: Effect.fnUntraced(function*(opts) {
        const messages = prepareMessages(opts.prompt)
        const req = HttpClientRequest.post("/chat/completions", { body: HttpBody.unsafeJson({ model: options.model, messages }) })
        const raw = yield* http.execute(req).pipe(
          Effect.flatMap((res) => res.json),
          Effect.flatMap(decodeResponse),
          Effect.catchTags({
            RequestError: (error) =>
              AiError.HttpRequestError.fromRequestError({ module: "HeliconeChatCompletionsLanguageModel", method: "generateText", error }),
            ResponseError: (error) =>
              AiError.HttpResponseError.fromResponseError({ module: "HeliconeChatCompletionsLanguageModel", method: "generateText", error }),
            ParseError: (error) =>
              AiError.MalformedOutput.fromParseError({ module: "HeliconeChatCompletionsLanguageModel", method: "generateText", error })
          })
        )

        const parts: Array<Response.Part<any>> = []
        parts.push(
          Response.responseMetadataPart({
            id: Option.some(raw.id),
            modelId: Option.some(raw.model),
            timestamp: Option.some(yield* DateTime.now)
          })
        )

        const choice = raw.choices?.[0]
        if (Predicate.isUndefined(choice)) {
          return yield* new AiError.MalformedOutput({
            module: "HeliconeChatCompletionsLanguageModel",
            method: "generateText",
            description: "No choices in chat completion response"
          })
        }

        const text = choice.message?.content ?? ""
        if (text.length > 0) {
          parts.push(Response.textPart({ text }))
        }

        parts.push(
          Response.finishPart({
            reason: toFinishReason((choice as any).finish_reason),
            usage: new Response.Usage({
              inputTokens: raw.usage?.prompt_tokens,
              outputTokens: raw.usage?.completion_tokens,
              totalTokens: raw.usage?.total_tokens
            })
          })
        )

        return parts
      }),
      streamText: (opts) => {
        const messages = prepareMessages(opts.prompt)
        const request = HttpClientRequest.post("/chat/completions", {
          body: HttpBody.unsafeJson({ model: options.model, messages, stream: true })
        })

        let idCounter = 0
        let responseMetaEmitted = false
        let activeTextId: string | undefined
        let finishReason: Response.FinishReason = "unknown"
        const activeToolCalls: Record<number, { index: number; id: string; name: string; params: string }> = {}

        const stream = http.execute(request).pipe(
          Effect.map((r) => r.stream),
          Stream.unwrapScoped,
          Stream.decodeText(),
          Stream.pipeThroughChannel(Sse.makeChannel()),
          Stream.takeWhile((event) => event.data !== "[DONE]"),
          Stream.mapEffect((event) => decodeChunk(JSON.parse(event.data))),
          Stream.mapEffect(Effect.fnUntraced(function*(chunk) {
            const parts: Array<Response.StreamPartEncoded> = []

            if (!responseMetaEmitted) {
              parts.push({
                type: "response-metadata",
                id: chunk.id,
                modelId: chunk.model,
                timestamp: Option.some(yield* DateTime.now)
              })
              responseMetaEmitted = true
            }

            const choice = chunk.choices[0]
            if (Predicate.isUndefined(choice)) {
              return yield* new AiError.MalformedOutput({
                module: "HeliconeChatCompletionsLanguageModel",
                method: "streamText",
                description: "No choices in stream chunk"
              })
            }

            const delta = choice.delta
            if (Predicate.isNotUndefined(delta.content) && delta.content.length > 0) {
              if (Predicate.isUndefined(activeTextId)) {
                activeTextId = (idCounter++).toString()
                parts.push({ type: "text-start", id: activeTextId, metadata: {} })
              }
              parts.push({ type: "text-delta", id: activeTextId, delta: delta.content, metadata: {} })
            }

            // Tool calls (function calling)
            if (Predicate.isNotUndefined(delta.tool_calls)) {
              for (const tool of delta.tool_calls) {
                let active = activeToolCalls[tool.index]
                if (Predicate.isUndefined(active)) {
                  const id = tool.id ?? `tool_${idCounter++}`
                  const name = tool.function.name ?? ""
                  const args = tool.function.arguments ?? ""
                  active = { index: tool.index, id, name, params: args }
                  activeToolCalls[tool.index] = active
                  parts.push({ type: "tool-params-start", id, name, metadata: {} })
                  if (args.length > 0) {
                    parts.push({ type: "tool-params-delta", id, delta: args, metadata: {} })
                  }
                } else {
                  const deltaArgs = tool.function.arguments ?? ""
                  if (deltaArgs.length > 0) {
                    active.params += deltaArgs
                    parts.push({ type: "tool-params-delta", id: active.id, delta: deltaArgs, metadata: {} })
                  }
                }

                // Try to close tool call when JSON args complete
                try {
                  const params = Tool.unsafeSecureJsonParse(active.params)
                  parts.push({ type: "tool-params-end", id: active.id, metadata: {} })
                  parts.push({ type: "tool-call", id: active.id, name: active.name, params, providerExecuted: false, metadata: {} })
                  delete activeToolCalls[tool.index]
                } catch {}
              }
            }

            if (Predicate.isNotNullable(choice.finish_reason)) {
              finishReason = toFinishReason(choice.finish_reason)
              // Close active text if any
              if (Predicate.isNotUndefined(activeTextId)) {
                parts.push({ type: "text-end", id: activeTextId, metadata: {} })
                activeTextId = undefined
              }
              // If tool-calls, flush remaining active tools
              if (finishReason === "tool-calls") {
                for (const tool of Object.values(activeToolCalls)) {
                  const params = yield* Effect.try(() => Tool.unsafeSecureJsonParse(tool.params)).pipe(
                    Effect.catchAll(() => Effect.succeed({}))
                  )
                  parts.push({ type: "tool-params-end", id: tool.id, metadata: {} })
                  parts.push({ type: "tool-call", id: tool.id, name: tool.name, params, providerExecuted: false, metadata: {} })
                  delete activeToolCalls[tool.index]
                }
              }

              parts.push({
                type: "finish",
                reason: finishReason,
                usage: {
                  inputTokens: chunk.usage?.prompt_tokens,
                  outputTokens: chunk.usage?.completion_tokens,
                  totalTokens: chunk.usage?.total_tokens
                },
                metadata: {}
              })
            }

            return parts
          })),
          Stream.flattenIterables
        )
        return stream
      }
    })
  })
