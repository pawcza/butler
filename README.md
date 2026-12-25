# Butler

A self-hosted voice assistant with a ferrofluid face. Point it at a model or an agent, over the OpenAI API or AG-UI, and talk to it in your browser.

Butler is the face: it listens, shows the conversation and speaks. The thinking happens in whatever you point it at.

![Butler answering, with its ferrofluid shape above the chat](docs/screenshot.png)

- **Talk or type:** hold click or space to speak, or use the chat box. The wake word is switched off for now (`WAKE_WORD_ENABLED` in `utils/consts.ts`).
- **Any brain:** Ollama, OpenAI, an agent, or anything else with a streaming `/chat/completions` or an AG-UI endpoint.
- **Answers out loud:** it starts speaking while the model is still writing, sentence by sentence, and highlights the word it is on. Stop it (button or Escape), pause it, or talk over it.
- **Tools:** connect MCP servers and the model can use them.

Built with Nuxt, Vue, TypeScript and WebGL2.

## How it works

- **A streaming voice pipeline:** the browser sends microphone audio over WebSocket. The server transcribes it, streams a model response and queues sentences for speech as they become available.
- **Interruptible by design:** a new utterance can stop playback and cancel a response in progress, including a pending tool call. Text already received remains in the conversation.
- **An animated interface:** a comic-shaded liquid shape changes with the assistant's state, and you can herd its stray droplets into it until it bursts; the chat highlights an estimate of the words being spoken.
- **Open integrations:** the model and optional speech services use OpenAI-compatible endpoints. MCP servers can supply tools over stdio or HTTP.
- **Testable boundaries:** speech and transcription components accept injected engines, and the tests use a scripted OpenAI-compatible server and an MCP fixture instead of real model calls.

The frontend and backend live in one Nuxt project. Nitro handles the API and WebSocket, while conversation threads are stored as local JSON files.

## Run it

You need Node 22 or newer and [pnpm](https://pnpm.io).

```bash
pnpm install
cp .env.example .env
```

Point `.env` at your model, then start it:

```bash
# .env, for Ollama
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=qwen2.5:7b
```

```bash
pnpm dev
```

For development, `pnpm type-check` checks the project and `pnpm test` runs the tests. `pnpm mock` starts a scripted OpenAI-compatible server for local development.

Open <http://localhost:3000>. For a hosted provider, change the base URL and model and add `LLM_API_KEY`.

For voice, set `STT_BASE_URL` and `TTS_BASE_URL` to anything with OpenAI-style audio endpoints, such as [Speaches](https://github.com/speaches-ai/speaches). `.env.example` lists every option.

Butler speaks with the voice in `TTS_MODEL` and `TTS_VOICE`, or with the one in `TTS_VOICES` for a reply in that language. Replies are synthesized one sentence at a time (a long first sentence is split at a comma or dash, so the first audio arrives early), and only the words are read: markdown marks are dropped and a link is read as its label. If the engine is unreachable or times out, or fails twice in one turn, the rest of that reply is not spoken and the error shows once; the next reply tries again. A slow engine is fine: after 2 seconds of waiting, a "Warming up the speech model" note shows in the chat, like a tool call does. For a self-hosted engine that unloads its model when idle, set `TTS_WARMUP=1`: each turn then starts with one throwaway word of speech in the background, unless something was spoken in the last 30 seconds. The highlight follows an estimate of where each word falls in the sentence, since speech engines don't report word times.

While Butler speaks, the stop button next to the status (or `Escape`) silences it at once and drops the rest of that reply's speech. The text still arrives and is saved. The pause button holds the current speech and resumes it where it stopped. Pressing to talk while Butler speaks stops it and starts listening right away. If the model is still writing, the press also interrupts the reply: the request and any tool wait are cancelled, the text written so far stays in the chat and is saved, and a tool call that was already running is not repeated.

While you speak, the browser streams your microphone to Butler, and your words appear as you talk. Butler gets them by sending the audio so far to `/audio/transcriptions` about every half second, then once more when you let go. A local speech server handles this easily. On a hosted, pay-per-request one, expect several requests for each thing you say. The microphone stays open while the page is, so words said just before you press still get through.

Tool support varies by model. If replies wander, try a stronger model.

Optional request settings, each sent only when set:

- `LLM_SYSTEM_PROMPT`: a system message. Leave it empty for a server that brings its own prompt.
- `LLM_LOCALE`: sent as `metadata.locale`, for servers that localise their replies.
- `LLM_USER`: sent as the OpenAI `user` field. With login on (see Safety) the signed-in user's OIDC subject id is sent instead, never a name or email.
- `LLM_PERSONA_EVENTS`: `1` sends `x-persona-events: 1`, so a persona server adds its named events and the tools it runs itself show as they run. Leave it empty for any other server.

If your server runs tools itself and streams `persona.tool_activity` events (`{"name": "...", "phase": "start" | "end", "label": "..."}`), Butler shows them like its own tool calls. Servers that don't send them are unaffected.

## Brains

Butler speaks two protocols. Both get the same face, voice, chat history and MCP tools.

**OpenAI Chat Completions** is the default: set `LLM_BASE_URL` (ending in `/v1`), `LLM_MODEL` and, if needed, `LLM_API_KEY`. Models and most agent servers offer it, among them OpenClaw (its HTTP endpoint is off until you enable it) and Hermes.

**[AG-UI](https://docs.ag-ui.com)** is made for agents and the interfaces in front of them: set `AG_UI_URL` to the agent's full endpoint. `LLM_MODEL` and `LLM_USER` go in `forwardedProps`. Tools the agent runs itself show as they run. Butler cannot yet answer an agent that stops to ask for approval.

For persona, create an app key and set:

```bash
AG_UI_URL=https://<your persona>/v1/ag-ui
LLM_API_KEY=<app key>
LLM_MODEL=persona/butler
LLM_USER=<a stable id, letters, digits, - and _>
LLM_SYSTEM_PROMPT=
```

A persona server without the AG-UI endpoint works over Chat Completions, with `LLM_PERSONA_EVENTS=1`. Leave `MCP_SERVERS` empty when the brain has its own tools: persona also refuses more than 16 tools from a client, or a tool description over 1024 characters.

## Tools

Set `MCP_SERVERS` to JSON, or to a path to a JSON file:

```json
{
  "time": { "command": "uvx", "args": ["mcp-server-time"] },
  "notes": { "url": "https://mcp.example.com/mcp", "headers": { "Authorization": "Bearer your-token" } }
}
```

## Safety

Butler has no login unless you set `OIDC_ISSUER`, so keep it on a trusted network.

With `OIDC_ISSUER` set, every page, API call and the `/ws` socket needs a session from your OpenID Connect provider (authorization code with PKCE, tested against Authentik). Only `/api/health` and the `/auth/*` routes stay open.

```bash
OIDC_ISSUER=https://authentik.example.com/application/o/butler/
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_REDIRECT_URI=https://butler.example.com/auth/callback
OIDC_ALLOWED_GROUPS=butler-owners
SESSION_SECRET=...   # 32+ characters
```

- Register `OIDC_REDIRECT_URI` as the redirect URI, and `https://butler.example.com/` as a post-logout redirect URI.
- Members of `OIDC_ALLOWED_GROUPS` get in, read from the `groups` claim. Leave it empty to admit anyone the provider signs in.
- Sessions last 7 days. The public origin comes from `OIDC_REDIRECT_URI`, not the `Host` header, so it works behind a reverse proxy.

## License

MIT. See [LICENSE](LICENSE).
