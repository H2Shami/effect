# @effect/ai-helicone

Lightweight Effect integration for Helicone’s AI Gateway.

- Uses the standard Authorization header with your Helicone API key.
- Overrides only the base URL and lets OpenAI-compatible flows do the rest.
- Supports two API surfaces:
  - Responses API: `HeliconeLanguageModel`
  - Chat Completions API: `HeliconeChatCompletionsLanguageModel` (streaming + tool-calls)

Default base URL: `https://ai-gateway.helicone.ai/v1`

Model IDs: use any string. See Helicone’s model directory for available IDs:
- https://www.helicone.ai/models

Optional headers: no special headers are set by default. You can add Helicone headers via the `headers` option if needed. See header reference:
- https://docs.helicone.ai/helicone-headers/header-directory

Quick start

Responses API

```ts
import * as LanguageModel from "@effect/ai/LanguageModel"
import * as Prompt from "@effect/ai/Prompt"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { NodeHttpClient, NodeRuntime } from "@effect/platform-node"
import { HeliconeLanguageModel } from "@effect/ai-helicone"

const main = Effect.gen(function*() {
  const model = HeliconeLanguageModel.model("gpt-4o-mini", undefined, {
    apiKey: Redacted.make(process.env.HELICONE_API_KEY!)
  })

  const res = yield* LanguageModel.generateText({
    model,
    prompt: Prompt.text("Say hello")
  })

  console.log(res.text)
})

NodeRuntime.runMain(Effect.provide(main, NodeHttpClient.layerUndici))
```

Chat Completions (streaming + tool-calls)

```ts
import * as LanguageModel from "@effect/ai/LanguageModel"
import * as Prompt from "@effect/ai/Prompt"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import { NodeHttpClient, NodeRuntime } from "@effect/platform-node"
import { HeliconeChatCompletionsLanguageModel } from "@effect/ai-helicone"

const main = Effect.gen(function*() {
  const model = HeliconeChatCompletionsLanguageModel.model("gpt-4o-mini", {
    apiKey: Redacted.make(process.env.HELICONE_API_KEY!)
  })

  yield* LanguageModel.streamText({
    model,
    prompt: Prompt.text("Stream a haiku about Effect")
  }).pipe(Stream.runForEach((part) => Effect.log(part)))
})

NodeRuntime.runMain(Effect.provide(main, NodeHttpClient.layerUndici))
```

