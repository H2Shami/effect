import * as LanguageModel from "@effect/ai/LanguageModel"
import * as Prompt from "@effect/ai/Prompt"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { NodeHttpClient, NodeRuntime } from "@effect/platform-node"
import { HeliconeLanguageModel } from "../src/index.js"

const main = Effect.gen(function*() {
  const HELICONE_API_KEY = process.env.HELICONE_API_KEY

  if (!HELICONE_API_KEY) {
    console.error("Please set HELICONE_API_KEY env var.")
    return
  }

  const model = HeliconeLanguageModel.model("gpt-4o-mini", undefined, {
    apiKey: Redacted.make(HELICONE_API_KEY),
    // Optionally add custom properties for Helicone analytics
    properties: { Project: "effect-helicone-demo" }
  })

  const result = yield* LanguageModel.generateText({
    model,
    prompt: [
      { role: "system", content: "You are an expert in machine learning" },
      {
        role: "user",
        content: [{ type: "text", text: "What is machine learning?" }]
      }
    ]
  })

  console.log(result.text)
})

NodeRuntime.runMain(Effect.provide(main, NodeHttpClient.layerUndici))
