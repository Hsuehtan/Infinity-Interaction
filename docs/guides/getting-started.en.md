# Getting started with Infinite Interaction

[Project overview](../../README.en.md) · [简体中文](getting-started.md)

## Run locally

Install Git, Node.js (24.x recommended), npm and Docker Compose v2 with `--wait` support. These commands work in Bash and Zsh on macOS and Linux.

### 1. Install dependencies and start the services

```bash
git clone https://github.com/Hsuehtan/Infinity-Interaction.git
cd Infinity-Interaction/InfiniteInteraction
npm ci
cp -n .env.example .env.local
docker compose up -d --wait postgres storage
npm run db:migrate
```

The [example settings](../../InfiniteInteraction/.env.example) match the [Compose services](../../InfiniteInteraction/compose.yaml). PostgreSQL stores project data on local port `55432`. Garage provides private S3-compatible media storage on port `53900`. Keep the sample credentials local.

### 2. Create a local account

Run this once. Choose a password of 12 to 256 characters for `creator`. The terminal hides your input.

```bash
(
  printf 'Choose a password for creator '
  IFS= read -rs INITIAL_PASSWORD
  printf '\n'
  INITIAL_PASSWORD="$INITIAL_PASSWORD" npm run user:create -- creator
)
```

### 3. Open the editor

```bash
npm run dev
```

Sign in at [http://127.0.0.1:3100](http://127.0.0.1:3100) with `creator` and your password. The dev command starts the web app, media verifier and generation worker. Paid generation is disabled by default.

For subsequent sessions on the same version, make sure both containers are running and run `npm run dev` again. All remaining commands run from `InfiniteInteraction/`.

## Create your first story

Use the [three sample files](../../InfiniteInteraction/__tests__/fixtures/media/) to build *Midnight Radio*. At one second, the video pauses for a choice. Both endings show the same image, but only one plays a tone.

```mermaid
flowchart LR
    A["Midnight Radio"] --> B{"Answer the call?"}
    B -->|Reply| C["Connected · tone"]
    B -->|Disconnect| D["Silence"]
```

1. **Import the media.** Create a project. Open 素材库 (Media library) → 上传素材 (Upload) and select `test-motion.mp4`, `test-purple.png` and `test-tone.wav`. Wait until each is marked 可使用 (Ready).
2. **Build the branches.** On the 故事画布 (Story canvas), create a start scene and two more scenes named *Connected* and *Silence*. Open 场景资料 (Scene details) for each of the last two, set 类型 (Type) to 结局 (Ending) and save.
3. **Add media.** In 场景剪辑 (Scene editor), put the video in the start scene and the image in both endings. Add the tone only to *Connected*.
4. **Add a choice.** Move the playhead to one second in the start scene. Choose 交互 (Interaction) → 选择 (Choice). Name the options *Reply* and *Disconnect*. Set 选这项后 (Destination) to *Connected* and *Silence* respectively.
5. **Test both outcomes.** In 试玩 (Playtest), choose 从头试玩 (Play from start). Try each option in a separate run and listen for the tone.

## Publish and play offline

Keep the editor running and start the publish worker in a second terminal.

```bash
npm run worker:publish
```

Open 发布 (Publish), select 固定当前版本 (Save a snapshot), then 发布此版本 (Publish this version). Review who can access the link. When the status shows 已发布 (Published), open the link or choose 下载离线播放包 (Download offline package). Further edits leave the published snapshot unchanged.

Anyone with the link who can reach the server can view the published version. A `127.0.0.1` link works only on your own device.

## Optional tools

- **AI Workshop** can generate images and video. Review [model configuration](../../docs/specs/08-model-source-modes.md) before setting server credentials, budgets and provider switches.
- **MCP V2** connects external agents. In `.env.local`, set `MCP_ENABLED=true` and `MCP_V2_ENABLED=true`. Use `openssl rand -hex 32` to generate a private `MCP_PREFLIGHT_SIGNING_KEY`, then restart the server. Choose 外部 Agent → 新建连接 (New connection). Store the token securely when it appears. See the [connection guide](../../skills/ii-mcp-ops/references/connection.md).
- **[18 creator skills](../../skills/README.md)** cover story design, gameplay, lesson planning, storyboards, video production and project assembly.

## Development

The editor uses Next.js, React and TypeScript. Explore the [source](../../InfiniteInteraction/), [architecture and data contracts](../../docs/specs/03-architecture-and-contracts.md) and [component SDK](../../InfiniteInteraction/component-sdk/README.md). Most technical references are in Chinese.

Generate the IPC contract before testing. Stop the dev server before building because both processes use `.next`.

```bash
node scripts/build-ipc-contract.js
npm run typecheck
npm run lint
npm run test:run
npm run build
```
