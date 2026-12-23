// AC-35. Import one background only. All interactions and edits go through the workbench.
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
const dir = "../tasks/requirements/REQ-027-interactive-clips/evidence/v3/play/";
async function test(name: string) {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser("area-" + randomUUID().slice(0, 10), password);
  const path = "assets/archive.png",
    assetId = randomUUID(),
    title = "操作验证 · " + name;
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
  const shot = async (step: string) => {
    console.log(name, step);
    await page.waitForTimeout(220);
    await page.screenshot({
      path: dir + name + "-" + step + ".jpg",
      quality: 86,
    });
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
      .locator(".ii-editor-inspector")
      .getByLabel(label, { exact: true })
      .first();
    await el.fill(value);
    if (!label.endsWith("色")) await el.press("Tab");
    await page.waitForTimeout(250);
  };
  try {
    const timed = ["once", "repeat", "key"].includes(name);
    await page.goto(url);
    await button("交互").click();
    await page
      .locator(".ic-tools")
      .getByRole("button", { name: timed ? "限时操作" : name, exact: true })
      .click();
    if (timed) {
      await wait("添加限时", (p) => clips(p)[0]?.activity?.version === 2);
      if (name !== "once") {
        await page.getByLabel("限时动作").selectOption(name);
        await wait(name, (p) =>
          name === "key"
            ? timedTarget(p)?.key === "Space"
            : timedTarget(p)?.clickCount === 5,
        );
      }
      for (let i = 0; i < 2; i++) {
        await page
          .getByLabel(i === 0 ? "成功去向" : "超时去向", { exact: true })
          .selectOption("exit");
        await wait("出口", (p) => p.graph.edges.length === i + 2);
      }
      await page.reload();
      await button("试玩当前场景").click();
      const start = button("开始试玩");
      await page.locator(".native-player").or(start).first().waitFor();
      if (await start.isVisible()) await start.click();
      const control = page.locator(".native-player [data-target]").first();
      await control.waitFor();
      await shot("start");
      if (name === "key") await page.keyboard.press("Space");
      else
        for (let i = 0; i < (name === "repeat" ? 5 : 1); i++) await control.click();
      await page
        .locator(".native-player")
        .getByRole("button", { name: "重新开始" })
        .waitFor({ timeout: 2400 });
      await shot("success");
      await editor.close();
      await page.video().saveAs(dir + name + ".webm");
      writeFileSync(
        dir + name + ".json",
        JSON.stringify({ name, url, history }, null, 2),
      );
      return;
    }
    await wait("添加", (p) => !!saved(p));
    if (name === "输入") {
      await page.getByLabel("必填", { exact: true }).uncheck();
      await wait("选填", (p) => !saved(p).targets[0].required);
    } else if (name === "拖放") {
      await field("需要放几次", "3");
      await wait("三次", (p) => saved(p).targets[0].requiredCount === 3);
      await page.getByLabel("完成后再点确认", { exact: true }).click();
      await wait("自动", (p) => saved(p).completion === "auto");
    } else {
      await page.getByText("提示与反馈", { exact: true }).click();
      await field("即时反馈", "已看过展品");
      await wait("即时", (p) => saved(p).targets[0].feedback === "已看过展品");
    }
    await shot("edit");
    await page.reload();
    await button("试玩当前场景").click();
    const start = button("开始试玩");
    await page.locator(".native-player").or(start).first().waitFor();
    if (await start.isVisible()) await start.click();
    const stage = page.locator(".native-player .ic-basic");
    await stage.waitFor();
    await shot("start");
    if (name === "输入") {
      const input = stage.locator("input");
      await input.fill("小禾");
      await input.press("Tab");
      await page.waitForTimeout(300);
      assert.equal(await input.inputValue(), "小禾");
      await shot("filled");
      await input.fill("");
      await input.press("Tab");
      await page.waitForTimeout(300);
      assert.equal(await input.inputValue(), "");
      await shot("empty");
      await stage.locator(".ic-submit").click();
    } else if (name === "拖放") {
      for (let i = 1; i <= 3; i++) {
        await stage.locator(".ic-control").first().click();
        await stage.getByRole("button", { name: /放到这里/ }).click();
        await page.waitForTimeout(250);
        if (i < 3) {
          assert(await stage.isVisible());
          assert((await stage.innerText()).includes(String(i)));
          history.push({ step: i, text: await stage.innerText() });
          await shot("placed-" + i);
        }
      }
    } else {
      const box = await stage.boundingBox();
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page
        .locator(".native-player")
        .getByText("已看过展品", { exact: true })
        .waitFor({ timeout: 1800 });
      assert.equal(
        await page.getByRole("dialog", { name: "已看过展品" }).count(),
        0,
      );
    }
    await stage.waitFor({ state: "hidden", timeout: 2500 });
    await shot("resumed");
    assert.equal((await current()).revision, revision);
    history.push({ resumed: true, revision });
    await editor.close();
    await page.video().saveAs(dir + name + ".webm");
    writeFileSync(
      dir + name + ".json",
      JSON.stringify({ name, url, history }, null, 2),
    );
  } catch (error) {
    console.error(
      error,
      await page
        .locator("body")
        .innerText()
        .then((s: string) => s.slice(-750)),
    );
    await shot("failed");
    throw error;
  } finally {
    await browser.close();
  }
}
async function main() {
  for (const name of (process.argv[2] ?? "输入,拖放,点击").split(","))
    await test(name);
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database().end();
    process.exit(process.exitCode ?? 0);
  });
