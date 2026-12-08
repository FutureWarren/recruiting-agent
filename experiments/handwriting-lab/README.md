# Homework Paper — Orbit private experiment

A mobile-first bilingual study tool, built as a standalone Node.js 22 app. It is not a public production deployment.

## Start locally
```sh
node experiments/handwriting-lab/server.mjs --self-test
railway run --service backend --environment production node experiments/handwriting-lab/server.mjs
```
Open http://127.0.0.1:8788. The Railway CLI must already be linked to the nyu-ai-recruiting-agent project. No new API key or service is required. Without configured credentials, paid actions are disabled.

## Environment
- QWEN_API_KEY (or DASHSCOPE_API_KEY): existing server-side key.
- QWEN_BASE_URL: official workspace-specific Model Studio compatible-mode base URL. QWEN_IMAGE_URL can override it with an approved official image endpoint in the same region.
- QWEN_MODEL: text reasoning model for practice explanations.
- QWEN_VISION_MODEL: photo transcription and layout classification model.
- PORT: optional local port, default 8788.

The application accepts only the allowed official workspace HTTPS hosts for the shared key. It does not expose model identifiers, usage or secrets in the UI.

## Workflow
- Existing notes: take a photo or choose an image, explicitly request recognition, edit the text and generate labeled study notes.
- Practice: photograph or enter a practice problem, request a step-by-step explanation, verify and edit the result before generating study notes. Changing the problem invalidates the previous explanation.
- Optional notebook reference: upload a layout photo, explicitly request paper type and generic spacing classification, then adjust the paper selection. The reference is not sent to the image generator and is not used to reproduce personal handwriting or signatures.
- Each paid action uses one request from a shared in-memory cap of 20 per process. No automatic retries. Export includes an AI-generated study notes label.
- Images are resized and re-encoded locally; only explicitly requested recognition/classification sends them to the provider. No server-side archive.

## Open-source references and reuse decisions
- https://github.com/saurabhdaware/text-to-handwriting (MIT): deterministic text layout and export architecture; not imported in this MVP.
- https://github.com/QwenLM/Qwen-Image (Apache 2.0): official model examples; use hosted compatible API, not self-hosted weights.
- https://github.com/Donaldcwl/browser-image-compression (MIT): browser compression reference. Existing Canvas code suffices for MVP; no dependency added.
- https://github.com/KaTeX/KaTeX (MIT): potential later formula renderer for exact typesetting; no dependency added.
- https://github.com/SXP-Simon/Panache (AGPL 3.0): feature reference only; no source copied.
- https://docs.modelstudio.console.alibabacloud.com/en/model-studio/qwen-image-generation-and-editing-api-reference
- https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions

No third-party source or fonts have been copied. Current implementation uses native Node fetch, HTTP and browser Canvas. Model outputs may be wrong; manually compare them against the source.

## Release gate
Run the Node self-test, test mobile Safari and Chrome camera/photo inputs, verify actual API model availability, latency, cost, mathematical accuracy and output fidelity. Public launch requires authenticated/persistent abuse and billing controls, HTTPS deployment, review of privacy and course-permitted uses. The local process limit is not a production quota. This branch does not change the public Orbit build or production backend.
