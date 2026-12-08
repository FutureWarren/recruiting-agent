# Orbit Handwriting Lab (private experiment)

A standalone, dependency-free Node.js 22 local lab for comparing generic handwritten-style study-note illustrations from Qwen Image 3.0, Qwen Image 2.1 Turbo, and a configured BytePlus Seedream deployment. This does not change the existing public website, its build pipeline, backend, credits, or analytics. Not a production service or a homework submission tool.

## Run

From the repository root, on this branch:

```sh
node experiments/handwriting-lab/server.mjs --self-test
node experiments/handwriting-lab/server.mjs
```

Open http://127.0.0.1:8788. Without credentials the UI loads but generation is disabled.

Configure the following environment variables in your local shell or secret manager (do not commit keys):

| Variable | Description |
|---|---|
| QWEN_API_KEY | Existing Orbit Railway backend key (preferred) |
| DASHSCOPE_API_KEY | Optional alternative Alibaba Model Studio key |
| QWEN_BASE_URL | Existing Orbit Qwen base URL; reused if it matches the official regional workspace endpoint |
| QWEN_IMAGE_URL | Optional override: full regional OpenAI-compatible image-generation endpoint from your workspace; e.g. https://YOUR_WORKSPACE.us-east-1.maas.aliyuncs.com/compatible-mode/v1/images/generations |
| ARK_API_KEY | BytePlus ModelArk API key |
| SEEDREAM_IMAGE_URL | Full image-generation endpoint shown in your ModelArk console |
| SEEDREAM_MODEL | Exact enabled Seedream model or inference endpoint ID from your console |
| PORT | Optional local port, default 8788 |

### Reuse Orbit's existing Railway variables

The existing `nyu-ai-recruiting-agent / production / backend` service already has `QWEN_API_KEY` and `QWEN_BASE_URL`. In a locally linked Railway CLI project, inject those variables into the lab process without creating a deployment:

```sh
railway run --service backend --environment production node experiments/handwriting-lab/server.mjs
```

If the existing base URL is not an official workspace-specific Model Studio compatible-mode URL, set QWEN_IMAGE_URL to the official image endpoint in the same region as the existing key. The lab intentionally refuses unrelated hosts to prevent leaking a production key. A future isolated Railway service in the same environment may use the reference variable `QWEN_API_KEY=${{backend.QWEN_API_KEY}}` and `QWEN_BASE_URL=${{backend.QWEN_BASE_URL}}`; no value needs to be copied. No production deployment or variable changes are required for the local test.

Each provider can be configured independently. Verify model availability and regional billing before using real credentials. Do not put secrets in front-end code, chat, GitHub issues, or URLs.

## Test protocol

1. Choose the calculus, linear algebra, economics, or English sample. All sample solutions are reviewed text supplied before rendering.
2. Select the same paper and the models you want to compare. Each selected model is called once, sequentially; no automatic retries.
3. Compare output against the original source; mark exact / minor error / major error. Record generation latency, provider usage, and actual cost from the vendor dashboard.
4. Repeat at least three times per sample across promising models (the app caps attempts at 20 per process, so split sessions if needed).
5. Evaluate cost per correct page, not cost per attempted generation. Different model output resolutions mean latency and quality are not perfectly normalized; Qwen requests portrait 1024x1536, Seedream requests 2K automatic aspect ratio.

The export has a visible AI-generated study-notes header, and the provider watermark is requested. No personal handwriting samples or signatures are collected. The first version isolates rendering rather than auto-solving assignments. Use only reviewed notes and permitted learning material.

## Boundaries

The local server binds to loopback, checks the Host and POST Origin, rejects arbitrary model IDs, caps input length, restricts concurrency, and limits each process to 20 generation attempts (including failures). The limit resets when restarted and is not a production billing control. No account, database, file archive, or payment flow is included. The text is sent to whichever external provider you select; do not paste private or sensitive content. Review provider policies separately.

The self-test checks validation and mocked API success/failure paths; it is not a live provider benchmark. Run it locally before the first real call. Public deployment would require authenticated server-side quotas, privacy review, persistent rate limits, and a separate explicit approval.

## References

- https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
- https://docs.byteplus.com/en/docs/modelark/image-generation-api
- https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/image-generation.md
- https://github.com/dashscope/dashscope-sdk-python

Implementation uses native Node HTTP and fetch, not copied third-party source.
