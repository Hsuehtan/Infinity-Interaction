<h1 align="center"><img src="docs/showcase/banner.png" alt="Infinite Interaction · Branching scenes on the story canvas" width="100%"></h1>

[简体中文](README.md) · **English**　｜　[Story canvas](#story-canvas) · [Scene editor](#scene-editor) · [Media library](#media-library) · [References](#references) · [Interactions](#interactions) · [AI agents](#create-with-ai-agents) · [Creator skills](#creator-skills)

**Infinite Interaction** is a browser-based editor for interactive video. Connect scenes, then add choices, hotspots or timed challenges that let viewers decide what happens next.

## Story canvas

Each card is a scene. Follow the lines to see where a choice leads. Here, a blue sky and an orange sunset lead to different storefronts. Both routes can bring the viewer back to the same window display. Switch to thumbnails to trace a route, then open a card to edit that scene.

![Seven scene cards show how two paths split and meet again at the shop window](docs/showcase/canvas.jpg)

## Scene editor

Arrange video, still images and audio on the timeline. Select a clip to adjust its start time, duration and position. Interactions have their own track. In this three-shot sequence, two choices appear just as the camera returns to the wide shot.

![Scene editor with media, a preview, clip properties and separate media and interaction tracks](docs/showcase/editor.jpg)

## Media library

Filter by media type or search by name. Shortlist the daylight and sunset versions of the shop, compare them, then choose the clip to replace. You can also trace an asset back to the scenes or references that use it.

![Two versions of the storefront selected for comparison in the media library](docs/showcase/assets.jpg)

## References

Keep characters, locations, voices and props consistent across scenes. Give each reference a description and attach images or audio. Here, separate cards for the same street capture the daytime palette and the glow of the windows at dusk.

![Scene reference cards with descriptions, file counts and images of the street](docs/showcase/references.jpg)

## Interactions

### Built-in tools

Open 交互 (Interactions) in the scene editor. Place an interaction on the timeline, set its active area and completion rules, and choose what happens next. In this scene, each of the two buttons leads to a different destination in the inspector.

![The interaction palette, two on-screen choices and their destinations in the inspector](docs/showcase/interactions.jpg)

The screenshot above shows the editor. These **eight animated illustrations** show how each interaction works at a corner bakery. The pointer turns gold while pressed.

#### Triggers and branches

| Tap · Light the window | Choice · Day or night |
| :---: | :---: |
| ![A tap on the pendant lamp lights the croissant on the counter](docs/showcase/native/tap.gif) | ![Choosing the moon switches the storefront from day to night](docs/showcase/native/choice.gif) |
| Tap the lamp to light the window. Buttons and moving targets work too. | Choose the moon for night. Text or objects can lead to new scenes. |

#### Timing and duration

| Timed action · Ring the bell | Hold · Pour coffee |
| :---: | :---: |
| ![The bell rings three times before the timer runs out and a check mark appears](docs/showcase/native/timed.gif) | ![Holding the machine button fills a progress ring as coffee pours into the cup](docs/showcase/native/hold.gif) |
| Ring three times before time runs out, or set a tap or keypress. | Hold until the ring fills, or set the action to trigger on release. |

#### Position and movement

| Mark · Find the bakery | Drag and drop · Pack a pastry |
| :---: | :---: |
| ![A pin lands on the spot the viewer selects on the neighborhood map](docs/showcase/native/mark.gif) | ![The viewer drags a croissant into the outlined bag opening and releases it](docs/showcase/native/drag.gif) |
| Mark the bakery on the map to record its coordinates. | Drag the croissant into the outlined area and release it. |

#### Input and recall

| Input · Order number | Results · Pickup board |
| :---: | :---: |
| ![The viewer enters 2, 7 and 4, then confirms to print ticket 274](docs/showcase/native/input.gif) | ![The pickup board reads the earlier submission and displays 274 automatically](docs/showcase/native/result.gif) |
| Enter **274** and confirm. Fields accept numbers or text. | The next scene displays **274** on the read-only pickup board. |

### Custom interactions with AI and the SDK

What if viewers could balance the display stand in the shop window? An AI assistant can write, check and package the interaction with the [component SDK](InfiniteInteraction/component-sdk/README.md). With component support enabled, an authorized assistant can use [MCP V2](skills/ii-mcp-ops/references/mcp-workflow.md) to import the package, place it on the timeline and route the result to a story branch.

To do this by hand, open 交互 → 自定义组件 (Interactions → Custom components), import the SDK’s JSON package and choose 插入播放头 (Insert at playhead). Use the inspector to adjust the settings. The editor shows a static outline of the component.

![The custom component panel, the balance component on the timeline and its settings in the inspector](docs/showcase/sdk.jpg)

## Create with AI agents

Connect your preferred agent to Infinite Interaction through **MCP V2**. Select a logo for setup instructions or the product page.

<p align="center">
  <a href="https://code.claude.com/docs/en/mcp"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/claude-code.svg" width="48%"><img src="docs/showcase/agents/claude-code.svg" width="24%" alt="Claude Code"></picture></a>
  <a href="https://learn.chatgpt.com/docs/extend/mcp?surface=cli"><picture><source media="(max-width: 600px)" srcset="docs/showcase/agents/codex.svg" width="48%"><img src="docs/showcase/agents/codex.svg" width="24%" alt="Codex"></picture></a>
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

> A connection covers all current and future projects in your account. Set your agent to ask before spending credits or publishing. Revoke access anytime under 外部 Agent. [Codex setup example](skills/ii-mcp-ops/references/connection.md#codex)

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

**Turn the bell animation above into a story branch**

> Check the assets in the project I specify. Use `ii-gameplay-design` to plan a bakery scene where ringing the bell three times in three seconds brings a clerk to the counter. On timeout, direct the viewer to self-service pickup. Show me both paths and any missing assets. Wait for my approval, then use `ii-game-assembly` to edit the timeline and simulate each outcome. Do not generate assets or publish the project.

---

[Run locally](docs/guides/getting-started.en.md#run-locally) · [Create your first story](docs/guides/getting-started.en.md#create-your-first-story) · [Connect an AI assistant](docs/guides/getting-started.en.md#optional-tools) · [Development](docs/guides/getting-started.en.md#development)

## Licensing

See the [application license](InfiniteInteraction/LICENSE) and [licensing notes for code, branding and media](LICENSING.md).
