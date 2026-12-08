# Homework Paper — Orbit private MVP

Mobile-first, bilingual practice study tool. One button: photograph or type a practice question, get an explanation and labeled handwritten-style study notes. No model selectors, mode switches, templates, or extra confirmation screens. The explanation remains editable for optional regeneration. Outputs are AI-labeled and for study or permitted educational uses.

## Local launch (Node 22)

```sh
node experiments/handwriting-lab/server.mjs --self-test
railway run --service backend --environment production node experiments/handwriting-lab/server.mjs
```

Open http://127.0.0.1:8788. Railway CLI must be linked to the existing nyu-ai-recruiting-agent project. Existing credentials remain server-side. No new Railway service is required.

## Configuration and workflow

- QWEN_API_KEY (or DASHSCOPE_API_KEY), QWEN_BASE_URL (or QWEN_IMAGE_URL override), QWEN_MODEL, QWEN_VISION_MODEL.
- Allowed official workspace-specific Model Studio HTTPS hosts only. Verify the actual image endpoint and image model access using real credentials before release.
- Typed question: reasoning model. Photo: vision model directly explains the question, without a separate OCR request. The app then calls the image endpoint with the explanation. Normally two paid calls per completed workflow. If image generation fails, the explanation remains available and regeneration costs one additional call.
- Local photo resizing and JPEG re-encoding, no server-side archive; inputs are sent to the selected provider after pressing Generate.
- Shared 20-call per-process cap, no automatic retries, loopback only. Not a production quota.
- Generic handwriting style with AI label; no personal handwriting or signature replication.

## References
- https://github.com/QwenLM/Qwen-Image
- https://github.com/saurabhdaware/text-to-handwriting
- https://github.com/Donaldcwl/browser-image-compression
- https://github.com/KaTeX/KaTeX

No third-party code or fonts copied; uses native Node HTTP, fetch, and browser Canvas.

## Release gate
Run self-test, verify actual provider endpoint/model support and costs, test real mobile Safari/Chrome photo capture, review generated answer accuracy and image text fidelity, implement persistent authenticated production quota and HTTPS route. Planned public path /homework/ is not deployed. Existing Orbit website and production backend are unchanged.
