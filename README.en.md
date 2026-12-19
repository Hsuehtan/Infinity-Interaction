<h1 align="center"><img src="docs/showcase/banner.png" alt="Infinite Interaction · Branching scenes on the story canvas" width="100%"></h1>

[简体中文](README.md) · **English**　｜　[Story canvas](#story-canvas) · [Scene editor](#scene-editor) · [Media library](#media-library) · [References](#references) · [Interactions](#interactions)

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
| Tap the lamp’s hotspot to light the window. Text buttons and moving objects can also be targets. | Pick the sun for daytime or the moon for night. Text options and objects on screen can lead to different scenes. |

#### Timing and duration

| Timed action · Ring three times | Hold · Pour a coffee |
| :---: | :---: |
| ![The bell rings three times before the timer runs out and a check mark appears](docs/showcase/native/timed.gif) | ![Holding the machine button fills a progress ring as coffee pours into the cup](docs/showcase/native/hold.gif) |
| Ring the bell three times before time runs out. Authors can also set a single tap or keypress and route success and timeout to different scenes. | Hold the button until the ring fills. You can also trigger an action when the viewer releases after charging up. |

#### Position and movement

| Mark · Locate the bakery | Drag and drop · Bag the pastry |
| :---: | :---: |
| ![A pin lands on the spot the viewer selects on the neighborhood map](docs/showcase/native/mark.gif) | ![The viewer drags a croissant into the outlined bag opening and releases it](docs/showcase/native/drag.gif) |
| Point to the bakery on the map. The interaction records the coordinates of the selected spot. | Drag the croissant off the plate and release it inside the target area at the top of the bag. |

#### Input and recall

| Input · Submit an order number | Results · Show the saved number |
| :---: | :---: |
| ![The viewer enters 2, 7 and 4, then confirms to print ticket 274](docs/showcase/native/input.gif) | ![The pickup board reads the earlier submission and displays 274 automatically](docs/showcase/native/result.gif) |
| Enter **274** and confirm the order number. Input fields can accept numbers or text. | In the next scene, the pickup board displays **274** from the earlier submission. The result is read-only. |

### Custom interactions with AI and the SDK

What if viewers could balance the display stand in the shop window? An AI assistant can write, check and package the interaction with the [component SDK](InfiniteInteraction/component-sdk/README.md). With component support enabled, an authorized assistant can use [MCP V2](skills/ii-mcp-ops/references/mcp-workflow.md) to import the package, place it on the timeline and route the result to a story branch.

To do this by hand, open 交互 → 自定义组件 (Interactions → Custom components), import the SDK’s JSON package and choose 插入播放头 (Insert at playhead). Use the inspector to adjust the settings. The editor shows a static outline of the component.

![The custom component panel, the balance component on the timeline and its settings in the inspector](docs/showcase/sdk.jpg)

---

[Run locally](docs/guides/getting-started.en.md#run-locally) · [Create your first story](docs/guides/getting-started.en.md#create-your-first-story) · [Connect an AI assistant](docs/guides/getting-started.en.md#optional-tools) · [Development](docs/guides/getting-started.en.md#development)

## Licensing

See the [application license](InfiniteInteraction/LICENSE) and [licensing notes for code, branding and media](LICENSING.md).
