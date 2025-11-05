import { describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { strictEqual } from "@effect/vitest/utils"

import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse
} from "@effect/platform"
import { NodeHttpClient, NodeHttpServer } from "@effect/platform-node"
import * as OpenAiClient from "@effect/ai-openai/OpenAiClient"

import { layer as HeliconeLayer } from "../src/HeliconeClient.js"

// A minimal embedding response as per OpenAI schema
const EmbeddingResponse = Schema.Struct({
  object: Schema.Literal("list"),
  data: Schema.Array(
    Schema.Struct({
      index: Schema.Int,
      embedding: Schema.Array(Schema.Number),
      object: Schema.Literal("embedding")
    })
  ),
  model: Schema.String,
  usage: Schema.Struct({ prompt_tokens: Schema.Int, total_tokens: Schema.Int })
})

describe("HeliconeClient", () => {
  it.effect("adds Helicone and auth headers on requests", () =>
    Effect.gen(function*() {
      const seen = yield* Ref.make<Record<string, string>>({})

      // Server handler that captures headers and returns minimal embedding response
      const app = HttpRouter.empty.pipe(
        HttpRouter.post(
          "/v1/embeddings",
          Effect.gen(function*() {
            const req = yield* HttpServerRequest.HttpServerRequest
            yield* Ref.set(seen, req.headers as any)
            return HttpServerResponse.schemaJson(EmbeddingResponse)({
              object: "list",
              data: [{ index: 0, embedding: [0.1, 0.2, 0.3], object: "embedding" }],
              model: "text-embedding-3-small",
              usage: { prompt_tokens: 1, total_tokens: 1 }
            })
          })
        ),
        HttpServer.serveEffect
      )

      // Start server on ephemeral port and provide undici-based http client
      const serverLayer = Layer.provide(app, NodeHttpServer.layer(() => require("node:http").createServer(), { port: 0 }))
      const clientLayer = NodeHttpClient.layerUndici

      // Run test with server + client
      yield* Effect.gen(function*() {
        // Compute base URL of server
        const base = yield* HttpServer.addressFormattedWith((addr) => Effect.succeed(addr))

        const apiKey = Redacted.make("test-helicone-key")

        // Provide Helicone OpenAI-compatible client configured for this server
        const helicone = HeliconeLayer({
          apiKey,
          apiUrl: `${base}/v1`,
          properties: { Project: "unit-tests" }
        })

        const client = yield* OpenAiClient.OpenAiClient.pipe(Effect.provide(helicone))

        // Perform a minimal embeddings call
        yield* client.createEmbedding({ model: "text-embedding-3-small", input: "hello" })

        const headers = yield* Ref.get(seen)

        strictEqual(headers["authorization"], `Bearer ${Redacted.value(apiKey)}`)
        strictEqual(headers["helicone-property-project"], "unit-tests")
      }).pipe(Effect.provide(clientLayer))
    }).pipe(Effect.provide(serverLayer)))
})
