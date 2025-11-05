/**
 * @since 1.0.0
 */
import * as HttpClient from "@effect/platform/HttpClient"
import * as HttpClientRequest from "@effect/platform/HttpClientRequest"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as OpenAiClient from "@effect/ai-openai/OpenAiClient"

/**
 * Options to configure the Helicone OpenAI-compatible client.
 *
 * @since 1.0.0
 */
export interface Options {
  /**
   * Helicone API key. Sent as `Authorization: Bearer <key>`.
   */
  readonly apiKey?: Redacted.Redacted | undefined
  /**
   * Override base URL. Defaults to `https://oai.helicone.ai/v1`.
   */
  readonly apiUrl?: string | undefined
  /**
   * Optional OpenAI org ID passthrough.
   */
  readonly organizationId?: Redacted.Redacted | undefined
  /**
   * Optional OpenAI project ID passthrough.
   */
  readonly projectId?: Redacted.Redacted | undefined
  /**
   * Add custom Helicone property headers. Each entry becomes `Helicone-Property-<key>: <value>`.
   */
  readonly properties?: Readonly<Record<string, string>> | undefined
  /**
   * Add arbitrary headers to every request (e.g., other Helicone headers).
   */
  readonly headers?: Readonly<Record<string, string>> | undefined
  /**
   * Transform the underlying HttpClient after base headers are set.
   */
  readonly transformClient?: ((client: HttpClient.HttpClient) => HttpClient.HttpClient) | undefined
}

/**
 * A `Layer` that provides an OpenAI client configured to route through Helicone.
 *
 * @since 1.0.0
 */
export const layer = (options: Options): Layer.Layer<OpenAiClient.OpenAiClient, never, HttpClient.HttpClient> =>
  OpenAiClient.layer({
    // Helicone expects the API key in the standard Authorization header
    apiKey: options.apiKey,
    // Helicone AI Gateway host; include "/v1" so OpenAI client-relative paths (e.g. "/responses") resolve to "/v1/responses"
    apiUrl: options.apiUrl ?? "https://ai-gateway.helicone.ai/v1",
    organizationId: options.organizationId,
    projectId: options.projectId,
    transformClient: (client) => {
      const withHeliconeHeaders = HttpClient.mapRequest((request: HttpClientRequest.HttpClientRequest) => {
        let next = request
        if (options.properties) {
          for (const [k, v] of Object.entries(options.properties)) {
            next = HttpClientRequest.setHeader(`Helicone-Property-${k}`, v)(next)
          }
        }
        if (options.headers) {
          for (const [k, v] of Object.entries(options.headers)) {
            next = HttpClientRequest.setHeader(k, v)(next)
          }
        }
        return next
      })(client)
      return options.transformClient ? options.transformClient(withHeliconeHeaders) : withHeliconeHeaders
    }
  })
