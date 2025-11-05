/**
 * @since 1.0.0
 */
import * as LanguageModel from "@effect/ai/LanguageModel"
import * as AiModel from "@effect/ai/Model"
import * as Layer from "effect/Layer"
import type * as Redacted from "effect/Redacted"
import * as OpenAiLanguageModel from "@effect/ai-openai/OpenAiLanguageModel"
import * as OpenAiClient from "@effect/ai-openai/OpenAiClient"
import * as HttpClient from "@effect/platform/HttpClient"
import { layer as heliconeClientLayer } from "./HeliconeClient.js"

/**
 * Models supported are the same as OpenAI since Helicone is an OpenAI-compatible proxy.
 * Re-exporting the OpenAI model type for convenience.
 *
 * @since 1.0.0
 */
// Allow any model id string. Helicone can route to many upstreams.
export type Model = string

/**
 * Build a LanguageModel layer that talks to the chosen model via Helicone.
 *
 * @since 1.0.0
 */
export const layer = (options: {
  readonly model: Model
  readonly config?: Omit<OpenAiLanguageModel.Config.Service, "model">
  readonly client?: {
    readonly apiKey?: Redacted.Redacted | undefined
    readonly apiUrl?: string | undefined
    readonly organizationId?: Redacted.Redacted | undefined
    readonly projectId?: Redacted.Redacted | undefined
    readonly properties?: Readonly<Record<string, string>> | undefined
    readonly transformClient?: ((client: HttpClient.HttpClient) => HttpClient.HttpClient) | undefined
  }
}): Layer.Layer<LanguageModel.LanguageModel, never, HttpClient.HttpClient> => {
  const clientL = heliconeClientLayer(options.client ?? {})
  const lmL = OpenAiLanguageModel.layer({ model: options.model, config: options.config })
  // Provide the OpenAI client configured for Helicone to the OpenAI language model
  return Layer.provide(lmL, clientL as Layer.Layer<OpenAiClient.OpenAiClient>)
}

/**
 * Convenience constructor that returns an AiModel with provider id `helicone`.
 *
 * @since 1.0.0
 */
export const model = (
  model: Model,
  config?: Omit<OpenAiLanguageModel.Config.Service, "model">,
  client?: Parameters<typeof heliconeClientLayer>[0]
): AiModel.Model<"helicone", LanguageModel.LanguageModel, HttpClient.HttpClient> =>
  AiModel.make("helicone", layer({ model, config, client }))
