// AC-28. Import one background only. All interactions and edits go through the workbench.
import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { strToU8, zipSync } from "fflate";
import { provisionUser } from "../server/auth";
import { database } from "../server/db";
import { commitProjectImport } from "../server/project-import";
import { getProject } from "../server/projects";
import type { ActivityV1 } from "../shared/activity";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const library = process.argv.includes("--library");
const receipt = process.argv.includes("--receipt");
const timed = process.argv.includes("--timed");
const dir = library
  ? "../tasks/requirements/REQ-027-interactive-clips/evidence/v3/library/"
  : "../tasks/requirements/REQ-027-interactive-clips/evidence/v2/" +
    (receipt ? "receipt/" : timed ? "timed-editor/" : "editor/");
async function main() {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser("area-" + randomUUID().slice(0, 10), password);
  const path = "assets/archive.png",
    assetId = randomUUID(),
    title = "空白画面 · 圈选练习";
  const bytes = zipSync({
    [path]: readFileSync(
      "../tasks/requirements/REQ-027-interactive-clips/evidence/v2/source/archive.png",
    ),
    [projectArchiveManifest]: strToU8(
      JSON.stringify({
        format: projectArchiveFormat,
        schemaVersion: projectArchiveVersion,
        title,
        assets: [
          {
            id: assetId,
            type: "image",
            name: "暗场",
            path,
            relativePath: path,
          },
        ],
        metadata: { ratio: "9:16", language: "zh-CN" },
        graphData: {
          nodes: [
            {
              id: "desk",
              type: "start",
              position: { x: 0, y: 0 },
              data: {
                type: "start",
                title,
                bodyText: "",
                timeline: {
                  version: 2,
                  duration: 6,
                  tracks: [
                    {
                      id: "base",
                      type: "media",
                      mediaRole: "main",
                      name: "底片",
                      clips: [
                        {
                          id: "background",
                          type: "image",
                          enabled: true,
                          assetId,
                          name: "暗场",
                          src: "",
                          fit: "contain",
                          startTime: 0,
                          duration: 6,
                        },
                      ],
                    },
                  ],
                },
              },
            },
            {
              id: "exit",
              type: "end",
              position: { x: 350, y: 0 },
              data: {
                type: "end",
                title: "离开展馆",
                bodyText: "",
                timeline: {
                  version: 2,
                  duration: 6,
                  tracks: [
                    {
                      id: "last",
                      type: "media",
                      mediaRole: "main",
                      name: "结束",
                      clips: [
                        {
                          id: "end-frame",
                          type: "image",
                          enabled: true,
                          assetId,
                          name: "闭馆",
                          src: "",
                          fit: "contain",
                          startTime: 0,
                          duration: 6,
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
          edges: [
            {
              id: "leave",
              source: "desk",
              target: "exit",
              sourceHandle: "node:default",
            },
          ],
        },
      }),
    ),
  });
  const project = await commitProjectImport(actor, bytes, "desk.zip", randomUUID());
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1500, height: 980 },
  });
  const login = await context.newPage();
  const url = "http://127.0.0.1:3100/?id=" + project.id + "&scene=desk#studio";
  await login.goto(url, { timeout: 60000 });
  await login.locator("[name=username]").fill(actor.username);
  await login.locator("[name=password]").fill(password);
  await login.locator("form button").last().click();
  const editor = await browser.newContext({
    storageState: await (async () => {
      await login
        .getByRole("button", { name: "交互", exact: true })
        .first()
        .waitFor();
      return context.storageState();
    })(),
    viewport: { width: 1500, height: 980 },
    recordVideo: { dir: "/tmp/cc-videos", size: { width: 1200, height: 784 } },
  });
  await context.close();
  const page = await editor.newPage();
  page.setDefaultTimeout(7500);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  const shot = async (name: string) => {
    console.log(name);
    await page.waitForTimeout(220);
    await page.screenshot({ path: dir + name + ".jpg", quality: 86 });
  };
  const current = () => getProject(actor, project.id);
  const clips = (p: typeof project) =>
    p.graph.nodes
      .find((n) => n.id === "desk")!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .filter((c) => c.type === "button");
  const timedTarget = (p: typeof project) => {
    const activity = clips(p)[0]?.activity;
    return activity?.version === 2 && activity.kind === "native"
      ? activity.targets[0]
      : undefined;
  };
  const saved = (p: typeof project) => clips(p)[0]?.activity as ActivityV1;
  const history: unknown[] = [];
  let revision = project.revision;
  async function wait(name: string, validate: (p: typeof project) => boolean) {
    for (let i = 0; i < 55; i++) {
      const p = await current();
      if (p.revision > revision && validate(p)) {
        revision = p.revision;
        history.push({ name, revision, clips: clips(p) });
        console.log(name, revision);
        return p;
      }
      await page.waitForTimeout(180);
    }
    throw Error("未收到预期修订 " + name);
  }
  const field = async (label: string, value: string) => {
    const el = page
      .locator(".ii-editor-inspector, .ic-skin[open]")
      .getByLabel(label, { exact: true })
      .first();
    await el.fill(value);
    if (!label.endsWith("色")) await el.press("Tab");
    await page.waitForTimeout(250);
  };
  const openSkin = async () => {
    if (!(await page.locator(".ic-skin[open]").isVisible())) {
      await page.locator(".ic-area-move").first().focus();
      await button("状态").click();
    }
  };
  const undo = () => page.locator(".sidebar-save [aria-label=撤销]").click();
  const redo = () => page.locator(".sidebar-save [aria-label=重做]").click();
  try {
    await page.goto(url, { timeout: 60000 });
    await button("交互").click();
    if (library) {
      const panel = page.locator(".ii-editor-inspector");
      const openTool = async (name: string) =>
        page.locator(".ic-tools").getByRole("button", { name, exact: true }).click();
      const inspect = async (name: string) => {
        await panel.evaluate((el: HTMLElement) => {
          el.scrollTop = 0;
        });
        await shot(name);
        history.push({
          name,
          visible: await panel.innerText(),
          decisions: await panel
            .locator("input:visible,select:visible,button[role=switch]:visible")
            .count(),
        });
      };
      const revert = async () => {
        await undo();
        await wait("撤销", (p) => !clips(p).length);
      };
      await shot("library");
      for (const name of [
        "点击",
        "限时操作",
        "长按",
        "输入",
        "标记",
        "拖放",
        "选择",
      ]) {
        await openTool(name);
        const state = await wait(name, (p) => clips(p).length === 1);
        const action = clips(state)[0];
        assert.equal(action.relatedMediaClipId, "background");
        await inspect(name);
        let edits = 1;
        if (name === "限时操作") {
          const control = panel.getByLabel("限时动作", { exact: true });
          for (const value of ["repeat", "key", "once"]) {
            await control.selectOption(value);
            await wait(value, (p) => {
              const q = timedTarget(p);
              return (
                !!q &&
                q.key === (value === "key" ? "Space" : undefined) &&
                q.clickCount === (value === "repeat" ? 5 : 1)
              );
            });
            await inspect(value);
            edits++;
          }
          const prompt = panel.getByLabel("操作提示", { exact: true });
          await prompt.fill("接通");
          await prompt.blur();
          await wait("提示写入", (p) => timedTarget(p)?.hint === "接通");
          await control.selectOption("repeat");
          const count = panel.getByLabel("需要次数", { exact: true });
          await count.fill("9");
          await count.blur();
          await wait("九次", (p) => timedTarget(p)?.clickCount === 9);
          await control.selectOption("key");
          await button("更改按键").click();
          await page.keyboard.press("k");
          await wait("按键K", (p) => timedTarget(p)?.keyLabel === "K");
          for (const value of ["once", "repeat", "key"]) {
            await control.selectOption(value);
            await wait("恢复" + value, (p) => {
              const q = timedTarget(p);
              return value === "key"
                ? q?.keyLabel === "K"
                : !!q && !q.key && q.clickCount === (value === "repeat" ? 9 : 1);
            });
            await inspect("restore-" + value);
          }
          await page.reload();
          await page
            .locator('[data-node-timeline-clip-id="' + action.id + '"]')
            .first()
            .click();
          await prompt.waitFor();
          assert.equal(await prompt.inputValue(), "接通");
          await prompt.fill("");
          await prompt.blur();
          await wait("提示清空", (p) => !timedTarget(p)?.hint);
          await inspect("prompt-cleared");
          await page
            .locator('[data-node-timeline-clip-id="' + action.id + '"]')
            .first()
            .click();
          await page
            .locator('[data-node-timeline-clip-id="' + action.id + '"]')
            .first()
            .click({ button: "right" });
          await page.getByText("删除", { exact: true }).last().click();
          await wait("删除限时", (p) => !clips(p).length);
          await button("交互").click();
          await page
            .locator("[data-node-timeline-ruler]")
            .click({ position: { x: 1, y: 15 } });
          continue;
        }
        if (name === "点击" || name === "输入") {
          const label = name === "点击" ? "点击方式" : "输入类型";
          await panel
            .getByLabel(label)
            .first()
            .selectOption(name === "点击" ? "button" : "number");
          await wait(label, (p) =>
            name === "点击"
              ? !!saved(p).targets[0].style?.normal?.showLabel
              : saved(p).targets[0].kind === "number",
          );
          edits++;
          await inspect(label);
          await page.locator(".ic-area-move").first().click();
          await button("位置").click();
          await inspect(label + "-advanced");
        }
        if (name === "选择") {
          const toggle = panel
            .locator("label")
            .filter({ hasText: "逐项定位" })
            .getByRole("switch");
          await toggle.click();
          const shapes = panel.getByLabel("命中形状");
          await shapes.first().selectOption("ellipse");
          await wait(
            "首项椭圆",
            (p) => saved(p).targets[0].options?.[0].hit?.type === "ellipse",
          );
          await shapes.nth(1).selectOption("polygon");
          const box = await page.locator(".ic-areas").boundingBox();
          for (const [x, y] of [
            [0.62, 0.12],
            [0.88, 0.15],
            [0.72, 0.35],
          ])
            await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
          await button("完成圈选").click();
          const before = await wait(
            "次项三角",
            (p) => saved(p).targets[0].options?.[1].hit?.type === "polygon",
          );
          for (const layout of ["text", "objects", "text"]) {
            await toggle.click();
            const after = await wait(
              layout,
              (p) => saved(p).targets[0].layout === layout,
            );
            assert.deepEqual(
              saved(after).targets[0].options,
              saved(before).targets[0].options,
            );
            if (layout === "objects") await shot("restored-shapes");
          }
          break;
        }
        while (--edits) {
          await undo();
          await wait("撤销设置", () => true);
        }
        await revert();
      }
      const original = clips(await current())[0];
      const frame = await page
        .locator('[data-node-timeline-clip-id="' + original.id + '"]')
        .first()
        .boundingBox();
      await page
        .locator("[data-node-timeline-ruler]")
        .click({ position: { x: frame.width * 1.06, y: 15 } });
      await openTool("结果展示");
      const pair = await wait("结果展示", (p) => clips(p).length === 2);
      await inspect("结果展示");
      await page.reload();
      await page
        .locator('[data-node-timeline-clip-id="' + clips(pair)[1].id + '"]')
        .first()
        .click();
      await inspect("重开");
      assert.deepEqual(clips(await current()), clips(pair));
      await button("试玩当前场景").click();
      const start = button("开始试玩");
      await page.locator(".native-player").or(start).first().waitFor();
      if (await start.isVisible()) await start.click();
      await page
        .locator(".native-player")
        .getByRole("button", { name: "选项一", exact: true })
        .click();
      const result = page.locator(".native-player output[data-target]");
      await result.waitFor({ timeout: 15000 });
      assert.match(await result.innerText(), /选项一/);
      await shot("player-result");
      await editor.close();
      await page.video().saveAs(dir + "editor.webm");
      writeFileSync(dir + "history.json", JSON.stringify({ url, history }, null, 2));
      return;
    }
    if (receipt) {
      await button("选择").click();
      const choice = await wait("选择", (p) => !!saved(p));
      const id = clips(choice)[0].id;
      const origin = saved(choice);
      const action = page
        .locator('[data-node-timeline-clip-id="' + id + '"]')
        .first();
      const frame = await action.boundingBox();
      const ruler = page.locator("[data-node-timeline-ruler]");
      await ruler.click({ position: { x: frame.width * 1.06, y: 15 } });
      await button("结果展示").click();
      const output = (p: typeof project) =>
        clips(p).find((c) => c.id !== id)?.activity as ActivityV1;
      const display = output(await wait("显示记录", (p) => !!output(p)));
      assert.equal(display.targets[0].source?.record, origin.record);
      assert.equal(display.targets[0].source?.field, origin.targets[0].id);
      assert.equal(display.targets[0].options?.[0].label, "选项一");
      await shot("01-binding");
      await page.getByText("标题与空值", { exact: true }).click();
      await field("展示标题", "你选择了");
      await wait("结果标题", (p) => output(p).targets[0].name === "你选择了");
      const play = async (label: string, prefix: string) => {
        await page.reload();
        await button("试玩当前场景").click();
        const start = button("开始试玩");
        await page.locator(".native-player").or(start).first().waitFor();
        if (await start.isVisible()) await start.click();
        const choice = page
          .locator(".native-player")
          .getByRole("button", { name: label, exact: true });
        await choice.waitFor();
        await shot(prefix + "-choice");
        await choice.click();
        const result = page.locator(".native-player output[data-target]");
        await result.waitFor({ timeout: 14000 });
        const shown = await result.innerText();
        await shot(prefix + "-result");
        assert(
          shown.includes(label) && !shown.includes(origin.targets[0].options![0].id),
          shown,
        );
        history.push({ revision, label, shown });
      };
      await play("选项一", "02");
      await page.goto(url);
      await page.reload();
      await action.click();
      await field("选项 1", "保留相片");
      const rename = await wait(
        "更改选项文字",
        (p) => saved(p).targets[0].options?.[0].label === "保留相片",
      );
      assert.equal(
        saved(rename).targets[0].options?.[0].id,
        origin.targets[0].options![0].id,
      );
      await shot("03-rename");
      await play("保留相片", "04");
      await editor.close();
      await page.video().saveAs(dir + "editor.webm");
      writeFileSync(dir + "history.json", JSON.stringify({ url, history }, null, 2));
      return;
    }
    if (timed) {
      await button("点击").click();
      await wait("点击", (p) => !!saved(p));
      await page
        .locator(".ic-target")
        .getByLabel("命中形状")
        .selectOption("ellipse");
      await button("重画区域").click();
      const b = await page.locator(".ic-areas").boundingBox();
      await page.mouse.move(
        b.x + (275 * b.width) / 540,
        b.y + (294 * b.height) / 960,
      );
      await page.mouse.down();
      await page.mouse.move(
        b.x + (501 * b.width) / 540,
        b.y + (520 * b.height) / 960,
        { steps: 10 },
      );
      await page.mouse.up();
      await page.getByText("提示与反馈", { exact: true }).click();
      await field("辅助名称", "喇叭");
      await field("提示", "点击喇叭");
      await openSkin();
      await field("描边色", "#f5c07a");
      await field("描边宽度", "2");
      const source = saved(
        await wait(
          "椭圆与样式",
          (p) => saved(p).targets[0].style?.normal?.strokeWidth === 2,
        ),
      );
      await shot("01-area");
      await page
        .locator(".ic-editor")
        .getByLabel("等待方式")
        .selectOption("playing");
      const get = (p: typeof project) =>
        clips(p)[0]?.activity as import("../shared/temporal").TemporalActivity;
      const result = get(await wait("播放中点按", (p) => get(p).mode === "playing"));
      assert.equal(result.preset, undefined);
      assert.equal(result.record, source.record);
      assert.deepEqual(result.targets[0], {
        ...source.targets[0],
        action: "tap",
      });
      await shot("02-timed");
      await page.getByText("时窗与移动轨迹", { exact: true }).click();
      await field("结束", "3.5");
      await wait("调整子窗", (p) => get(p).targets[0].window?.[1] === 3.5);
      await page.locator(".ic-area-move").first().press("ArrowLeft");
      await wait(
        "移动椭圆",
        (p) => get(p).targets[0].rect.x < source.targets[0].rect.x,
      );
      await shot("03-window");
      await openSkin();
      await field("描边宽度", "4");
      const revised = get(
        await wait(
          "外观微调",
          (p) => get(p).targets[0].style?.normal?.strokeWidth === 4,
        ),
      );
      assert.equal(revised.targets[0].hit?.type, "ellipse");
      assert.equal(revised.timeout.resume, true);
      await shot("04-skin");
      await page.reload();
      await page
        .locator(
          '[data-node-timeline-clip-id="' + clips(await current())[0].id + '"]',
        )
        .first()
        .click();
      await page.locator(".ic-areas").waitFor();
      await shot("05-reopen");
      assert.deepEqual(get(await current()), revised);
      await editor.close();
      await page.video().saveAs(dir + "editor.webm");
      writeFileSync(dir + "history.json", JSON.stringify({ url, history }, null, 2));
      return;
    }
    await shot("01-library");
    assert(
      !/试色对照|同镜查验|分档调节/.test(await page.locator("body").innerText()),
    );
    for (const name of ["限时操作", "选择", "拖放", "点击"]) {
      await page
        .locator(".ic-tools")
        .getByRole("button", { name, exact: true })
        .click();
      await wait(name, (p) => clips(p).length === 1);
      if (name !== "点击") {
        await shot("add-" + name);
        if (name === "选择") {
          await page
            .locator(".ic-target label")
            .filter({ hasText: "逐项定位" })
            .getByRole("switch")
            .click();
          await wait("逐项定位", (p) => !!saved(p).targets[0].options?.[0].rect);
          await page
            .locator(".ic-target")
            .getByLabel("命中形状")
            .first()
            .selectOption("ellipse");
          await wait(
            "椭圆选项",
            (p) => saved(p).targets[0].options?.[0].hit?.type === "ellipse",
          );
          await shot("add-options");
          await undo();
          await wait("撤销椭圆", (p) => !saved(p).targets[0].options?.[0].hit);
          await undo();
          await wait("撤销逐项定位", (p) => !saved(p).targets[0].options?.[0].rect);
        }
        if (name === "拖放") {
          await page
            .locator(".ic-target")
            .getByLabel("物件图片")
            .selectOption({ index: 1 });
          await wait("物件图片", (p) => !!saved(p).targets[0].assetId);
          await page.locator(".ic-area-move").last().press("ArrowLeft");
          await wait("落区移动", (p) => saved(p).targets[0].drop!.x < 0.65);
          await shot("add-drop");
          await undo();
          await wait("撤销落区", (p) => saved(p).targets[0].drop!.x === 0.65);
          await undo();
          await wait("撤销图片", (p) => !saved(p).targets[0].assetId);
        }
        await undo();
        await wait("撤销" + name, (p) => !clips(p).length);
      }
    }
    const frame = page.locator(".ic-areas");
    const b = await frame.boundingBox();
    assert(b && Math.abs(b.width / b.height - 9 / 16) < 0.01);
    const point = (x: number, y: number) =>
      [b.x + (b.width * x) / 540, b.y + (b.height * y) / 960] as const;
    const drag = async (x: number, y: number, x2: number, y2: number) => {
      await page.mouse.move(...point(x, y));
      await page.mouse.down();
      await page.mouse.move(...point(x2, y2), { steps: 10 });
      await page.mouse.up();
    };
    const shape = async (type: string) =>
      page.locator(".ic-target").getByLabel("命中形状").first().selectOption(type);
    await page.getByText("提示与反馈", { exact: true }).click();
    await field("辅助名称", "相框");
    await button("重画区域").click();
    await drag(36, 318, 246, 615);
    await wait("矩形", (p) => saved(p)?.targets[0].rect.x < 0.1);
    await shot("02-rect");
    await shape("ellipse");
    await button("重画区域").click();
    await drag(275, 294, 501, 520);
    await wait("椭圆", (p) => saved(p)?.targets[0].rect.x > 0.5);
    await shot("03-ellipse");
    await shape("polygon");
    const circle = async (points: number[][]) => {
      for (const [x, y] of points) await page.mouse.click(...point(x, y));
    };
    await circle([
      [36, 318],
      [246, 517],
    ]);
    await button("完成圈选").click();
    await page.locator(".ic-target [role=alert]").first().waitFor();
    await shot("04-incomplete");
    await circle([
      [36, 517],
      [246, 318],
    ]);
    await button("完成圈选").click();
    await shot("05-crossing");
    for (let i = 0; i < 4; i++) await button("撤销点").click();
    await circle([
      [36, 318],
      [36, 420],
      [36, 517],
    ]);
    await button("完成圈选").click();
    await shot("06-collinear");
    await button("取消绘制").click();
    await shape("polygon");
    await circle([
      [36, 318],
      [246, 318],
      [246, 517],
      [178, 517],
      [178, 615],
      [36, 615],
    ]);
    await button("撤销点").click();
    await button("恢复点").click();
    await shot("07-drawing");
    await button("完成圈选").click();
    const poly = saved(
      await wait("自由圈选", (p) => saved(p)?.targets[0].hit?.type === "polygon"),
    ).targets[0];
    await shot("08-polygon");
    await drag(100, 400, 30, 400);
    await page.locator(".ic-target [role=alert]").first().waitFor();
    await shot("09-outside");
    await drag(100, 400, 110, 412);
    await wait("移动", (p) => saved(p).targets[0].rect.x > poly.rect.x);
    await undo();
    await wait("撤销移动", (p) => saved(p).targets[0].rect.x === poly.rect.x);
    await button("在顶点 1 后插入点").click();
    const count = (p: typeof project) => {
      const h = saved(p)?.targets[0].hit;
      return h?.type === "polygon" ? h.points.length : 0;
    };
    await wait("新增顶点", (p) => count(p) === 7);
    await button("顶点 2").press("Delete");
    await wait("删除顶点", (p) => count(p) === 6);
    await button("顶点 2").press("ArrowDown");
    await wait("键盘微调", (p) => count(p) === 6);
    await undo();
    await wait("撤销", (p) => count(p) === 6);
    await redo();
    await wait("重做", (p) => count(p) === 6);
    await drag(246, 318, 236, 330);
    const edited = saved(await wait("拖动顶点", (p) => count(p) === 6)).targets[0];
    await shot("10-edit");
    await openSkin();
    await field("填充色", "#41200a");
    await field("填充不透明度 %", "72");
    await field("描边色", "#f5c07a");
    await field("描边宽度", "3");
    await field("字号", "21");
    await field("可见文字", "翻看相片");
    await page.locator(".ic-skin[open] .ic-row").getByRole("switch").click();
    await wait("暖色", (p) => saved(p).targets[0].style?.normal?.showLabel === true);
    await shot("11-normal");
    await page.locator(".ic-skin[open]").getByLabel("预览状态").selectOption("done");
    await field("填充色", "#094635");
    await field("描边色", "#85f0fb");
    await field("字号", "16");
    const final = saved(
      await wait(
        "已操作状态",
        (p) => saved(p).targets[0].style?.done?.fontSize === 16,
      ),
    );
    assert.deepEqual(final.targets[0].hit, edited.hit);
    assert.deepEqual(final.targets[0].rect, edited.rect);
    assert.equal(final.targets[0].style?.normal?.opacity, 0.72);
    await shot("12-done");
    await page.reload();
    await page
      .locator('[data-node-timeline-clip-id="' + clips(await current())[0].id + '"]')
      .first()
      .click();
    await page.locator(".ic-areas").waitFor();
    assert.deepEqual(saved(await current()), final);
    await shot("13-reopen");
    const previous = clips(await current())[0].id;
    await button("交互").click();
    await page
      .locator(".ic-tools")
      .getByRole("button", { name: "点击", exact: true })
      .click();
    const added = await wait("第二个热区", (p) => clips(p).length === 2);
    const next = clips(added).find((c) => c.id !== previous)!;
    await shape("ellipse");
    await button("重画区域").click();
    await drag(43, 340, 180, 492);
    await page.locator(".ic-target [role=alert]").first().waitFor();
    await shot("14-overlap");
    await drag(275, 294, 501, 520);
    await wait(
      "重画并避让",
      (p) =>
        (clips(p).find((c) => c.id === next.id)?.activity as ActivityV1).targets[0]
          .rect.x > 0.5,
    );
    await shot("15-multi");
    await page
      .locator('[data-node-timeline-clip-id="' + next.id + '"]')
      .first()
      .click({ button: "right" });
    await page.getByText("删除", { exact: true }).last().click();
    await wait(
      "删除第二轨",
      (p) => clips(p).length === 1 && clips(p)[0].id === previous,
    );
    await page
      .locator('[data-node-timeline-clip-id="' + previous + '"]')
      .first()
      .click();
    await openSkin();
    const appearance = page.locator(".ic-skin[open]");
    await appearance.getByText("恢复默认外观").click();
    const restored = saved(
      await wait("恢复默认外观", (p) => !saved(p).targets[0].style),
    );
    assert.deepEqual(restored.targets[0].hit, edited.hit);
    assert.deepEqual(restored.targets[0].rect, edited.rect);
    await shot("16-restored");
    await page.reload();
    await button("试玩当前场景").click();
    const start = button("开始试玩");
    await page.locator(".native-player").or(start).first().waitFor();
    if (await start.isVisible()) await start.click();
    const visible = page.locator(".native-player .ic-control[aria-label=相框]");
    await visible.waitFor();
    await page.mouse.move(4, 4);
    await page.waitForTimeout(250);
    await shot("17-preplay");
    await page.locator(".native-player button").first().focus();
    for (
      let i = 0;
      i < 300 &&
      !(await visible.evaluate((el: HTMLElement) => el.matches(":focus-visible")));
      i++
    )
      await page.keyboard.press("Tab");
    assert(
      await visible.evaluate((el: HTMLElement) => el.matches(":focus-visible")),
    );
    await shot("18-focus");
    await page.keyboard.press("Enter");
    await visible.waitFor({ state: "hidden" });
    await shot("19-resume");
    assert.equal((await current()).revision, revision);
    await editor.close();
    await page.video().saveAs(dir + "editor.webm");
    writeFileSync(dir + "history.json", JSON.stringify({ url, history }, null, 2));
  } catch (e) {
    console.error(
      e,
      await page
        .locator("body")
        .innerText()
        .then((s: string) => s.slice(-1250)),
    );
    await page.screenshot({ path: "/tmp/area-error.jpg" });
    throw e;
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database().end();
    (await import("../server/storage")).storage().destroy();
  });
