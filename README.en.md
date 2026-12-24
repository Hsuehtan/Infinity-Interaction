<h1 align="center"><img src="docs/showcase/banner-en.png" alt="Infinite Interaction · Let viewers choose what happens next · Shunlu branches on the story canvas" width="100%"></h1>

[简体中文](README.md) · **English**　｜　[Play Shunlu](#play-shunlu) · [Story canvas](#story-canvas) · [Scene editor](#scene-editor) · [Media library](#media-library) · [References](#references) · [Interactions](#interactions) · [AI agents](#create-with-ai-agents) · [Creator skills](#creator-skills) · [App license (MIT)](#licensing)

**Infinite Interaction** is a browser-based interactive video editor. Connect scenes and place interactions on the timeline so viewers can uncover the clues that lead to the next scene.

https://github.com/user-attachments/assets/9bed48c2-e0f1-4b91-b0a0-f5d903585e30

**36-second product tour** · From story branches to side-by-side replays in Shunlu · [Original MP4 (1080p, 60 fps)](docs/showcase/Infinite-Interaction-Shunlu.mp4) · [Run the editor locally](docs/guides/getting-started.en.md#run-locally)

## Play Shunlu

At 8:12 a.m., a pet feeder records a white cat. Expand the frame and someone else comes into view. A cropped chat screenshot holds the next clue. What was left out of the conversation?

![Shunlu gameplay showing the feeder recording, chat search and side-by-side replays](docs/showcase/shunlu-scenes.jpg)

**[Download Shunlu for offline play](docs/showcase/shunlu.zip)**　87 MiB · Simplified Chinese · No account required

Extract the ZIP. In the folder containing `start.py`, run `python3 start.py` or `py -3 start.py` on Windows. You’ll need Python 3. We recommend desktop Chrome. Select **开始游戏** (Start), then choose **快速调查** (about 2 minutes) or **三集连看** (about 15 minutes). Both modes tell the same story. Timings exclude player input.

> The download uses revision 7 of Shunlu. The scenes, routes and interactions were assembled through MCP. The standalone player adds the cover screen, Enter to search, mouse-wheel scrolling and search term recall.

## Story canvas

Shunlu connects 11 scenes with 12 links. Follow the quick investigation along the upper route. Mark the moment the person peeks into the hallway to see a brief replay. Mark the wave to go straight to the next scene. The lower route keeps all three episodes.

![Shunlu story canvas with a short investigation above and three episodes below](docs/showcase/canvas.jpg)

## Scene editor

In the second scene, the hallway replay cuts to a WeChat search field. Arrange video, images and audio, then scrub the timeline to see exactly when the input appears on the interaction track.

![The hallway recording above separate media and interaction tracks in the Shunlu editor](docs/showcase/editor.jpg)

## Media library

Filter by type or search by name. Compare the morning and winter evening frames to decide which gestures to show side by side. Trace any asset back to the scenes and references that use it.

![Morning and evening frames selected together in the Shunlu media library](docs/showcase/assets.jpg)

## References

Keep character, location, voice and prop details alongside the relevant media. These four example cards use Shunlu footage to track timestamps and positions across scenes. They were created for this illustration and are not saved in the playable project.

![Example cards for the morning recording, hallway, chat history and winter evening](docs/showcase/references.jpg)

## Interactions

### Built-in tools

In the scene editor, open **交互** (Interactions), place a tool on the timeline and set its target, completion rules and destinations. In Shunlu, playback pauses when the chat search field appears.

![The search field and its input settings on the Shunlu timeline](docs/showcase/interactions.jpg)

These animations illustrate **eight built-in tools** using Shunlu footage. The timed photo and drag-to-compare exercises are design examples. The playable story uses custom components for the feeder and synchronized replays.

| Click · Expand the frame | Choice · Pick a route |
| :---: | :---: |
| ![Click to expand the feeder recording](docs/showcase/native/tap.gif) | ![Select the quick investigation](docs/showcase/native/choice.gif) |
| Reveal the room beyond the cropped image. | Send each option to a different route. |
| **Timed action · Capture the wave** | **Hold · Zoom into the hallway** |
| ![Catch the wave before the timer ends](docs/showcase/native/timed.gif) | ![Hold to magnify the figure in the hallway](docs/showcase/native/hold.gif) |
| Take a photo before time runs out. Success and timeout can lead to different scenes. | Keep pressing until the ring fills to trigger a closer look. |
| **Mark · Locate a figure** | **Drag and drop · Compare frames** |
| ![Mark the figure by the doorway](docs/showcase/native/mark.gif) | ![Drag the morning frame next to the evening footage](docs/showcase/native/drag.gif) |
| Record the selected coordinates and check the target area. | Drop the morning frame beside the evening footage. |
| **Input · Search the chat** | **Result · Recall a clue** |
| ![Type 晚上 to search the chat](docs/showcase/native/input.gif) | ![Display the matched line with the previous search term](docs/showcase/native/result.gif) |
| Enter 晚上 (evening) and check it against the accepted keywords. | Show the previous entry without asking the viewer to type it again. |

### Custom interactions with AI and the SDK

Shunlu lets viewers scrub two recordings independently and compare a gesture with the frame they marked earlier. Ask an AI agent to build, validate and package this type of interaction with the [component SDK](InfiniteInteraction/component-sdk/README.md). With component support enabled, an authorized agent can use [MCP V2](skills/ii-mcp-ops/references/mcp-workflow.md) to import the package, place it on the timeline and connect its output to a story branch.

To do this by hand, open 交互 → 自定义组件 (Interactions → Custom components), import the SDK’s JSON package and choose 插入播放头 (Insert at playhead). Use the inspector to adjust the settings.

## Create with AI agents

Connect your preferred agent to Infinite Interaction through **MCP V2**. Select a logo for setup instructions or the product page.

<p align="center">
  <a href="https://code.claude.com/docs/en/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/claude.svg" width="48%"><img src="docs/showcase/agents/claude.svg" width="24%" alt="Claude"></picture></a>
  <a href="https://docs.trae.ai/ide/add-mcp-servers"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/trae.svg" width="48%"><img src="docs/showcase/agents/trae.svg" width="24%" alt="TRAE"></picture></a>
  <a href="https://open.workbuddy.cn/docs/connector"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/workbuddy.svg" width="48%"><img src="docs/showcase/agents/workbuddy.svg" width="24%" alt="WorkBuddy"></picture></a>
  <a href="https://docs.qoder.com/qoder/connectors"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/qoder.svg" width="48%"><img src="docs/showcase/agents/qoder.svg" width="24%" alt="Qoder"></picture></a>
  <a href="https://cursor.com/docs/context/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/cursor.svg" width="48%"><img src="docs/showcase/agents/cursor.svg" width="24%" alt="Cursor"></picture></a>
  <a href="https://www.doubao.com/work"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/doubao-work.svg" width="48%"><img src="docs/showcase/agents/doubao-work.svg" width="24%" alt="Doubao Work"></picture></a>
  <a href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/chatgpt.svg" width="48%"><img src="docs/showcase/agents/chatgpt.svg" width="24%" alt="ChatGPT"></picture></a>
  <a href="https://docs.qwenwork.cn/features/connectors"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/qwenwork.svg" width="48%"><img src="docs/showcase/agents/qwenwork.svg" width="24%" alt="QwenWork"></picture></a>
</p>

Clients that support Streamable HTTP and Bearer authentication can connect directly. ChatGPT requires a reachable remote MCP service. Some clients need admin approval or an authentication adapter.

### Copy the setup prompt

[Enable MCP V2](docs/guides/getting-started.en.md#optional-tools), then create a connection under 外部 Agent → 新建连接 (External Agent → New connection). Click the copy button in the code block and paste the prompt into your agent.

```text
Connect me to Infinite Interaction.
Ask for my MCP V2 URL (/api/mcp/v2).
Use Streamable HTTP. Show me where
to save the Bearer token securely.
Never ask for it in chat.
Call only mcp_get_account and
mcp_list_projects. Show my account,
API version and projects.
```

> A connection covers all current and future projects in your account. Set your agent to ask before spending credits or publishing. Revoke access anytime under 外部 Agent. [MCP setup guide](skills/ii-mcp-ops/references/connection.md#通用客户端)

| Task | What your agent can do |
| --- | --- |
| Produce video | Use a configured model to generate images and clips, track progress and add the results to the project. |
| Add interactions | Add choices, hotspots or timed challenges to the timeline and link each outcome to a scene. |
| Test branches | Simulate success, failure and timeouts to check which scene plays next and find dead ends. |
| Export and publish | Export an editable project archive. With your approval, freeze a version and publish a share link. |

## Creator skills

MCP gives your agent access to a project. The [18 creator skills](skills/README.md) provide workflows, templates and examples from scriptwriting through testing. Start with Game direction or Lesson direction for a complete project, or use Story and branches to revise a single scene.

Load the skills separately using your client’s instructions. Keep the [`skills/`](skills/) directory structure intact when using the full suite so shared references resolve. You can write scripts, plan shots and render VibeMotion animations locally. Connect to MCP when you need to read or edit a project on the platform.

| Task | Skills |
| --- | --- |
| Interactive games | [Game direction](skills/infinite-interaction-game-creator/SKILL.md) · [Story and branches](skills/ii-story-design/SKILL.md) · [Gameplay and achievements](skills/ii-gameplay-design/SKILL.md) · [Environments](skills/ii-environment-design/SKILL.md) · [Characters, props and voices](skills/ii-character-prop-design/SKILL.md) · [First-person framing](skills/ii-first-person/SKILL.md) |
| Interactive lessons | [Lesson direction](skills/ii-edu-director/SKILL.md) · [Learning design](skills/ii-edu-learning-design/SKILL.md) · [Fact-checking](skills/ii-edu-content-review/SKILL.md) · [Scripts](skills/ii-edu-scriptwriting/SKILL.md) · [Practice and feedback](skills/ii-edu-interaction-design/SKILL.md) · [Visual direction](skills/ii-edu-visual-direction/SKILL.md) |
| AI video | [Shot planning](skills/ii-storyboard-design/SKILL.md) · [Video generation and continuity](skills/ii-video-production/SKILL.md) |
| VibeMotion animation | [Motion storyboards](skills/ii-vibemotion-storyboard/SKILL.md) · [Local rendering and audio sync](skills/ii-vibemotion-production/SKILL.md) |
| Assembly and testing | [Timeline and interaction assembly](skills/ii-game-assembly/SKILL.md) · [MCP operations and branch simulation](skills/ii-mcp-ops/SKILL.md) |

**Ask an agent to check both routes in Shunlu**

> In the Shunlu project I specify, use `ii-gameplay-design` to trace the feeder footage. Where does the story go when the player marks the peek or the wave? Check that both paths reach 等她下班. Show me the scenes and links first. After I confirm, use `ii-game-assembly` to adjust the interaction and simulate both paths. Do not generate media or publish the project.

---

[Run locally](docs/guides/getting-started.en.md#run-locally) · [Create your first story](docs/guides/getting-started.en.md#create-your-first-story) · [Connect an AI assistant](docs/guides/getting-started.en.md#optional-tools) · [Development](docs/guides/getting-started.en.md#development)

## Licensing

The Infinite Interaction application declares the **MIT License** in [package.json](InfiniteInteraction/package.json). It incorporates code from OpenFMV. The [LICENSE](InfiniteInteraction/LICENSE) file preserves the original OpenFMV copyright notice and the full MIT license text. Include the copyright and permission notices when distributing copies or substantial portions of MIT-licensed software.

No single license covers the entire repository. Check the permissions for creator skills, documentation, branding, Shunlu media and third-party materials before reusing them. See [Licensing and credits](LICENSING.md).
