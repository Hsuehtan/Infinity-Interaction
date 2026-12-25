# Infinite Interaction · 本地版

适用 Apple 芯片 Mac 和支持本地 Skill 的 Codex。验证环境为 macOS 26.5。开始前将压缩包完整解压，并保留 II-Local 文件夹内的全部内容。

1. 双击 Install.command，看到「已安装」即可关闭安装窗口。首次使用按系统提示授予目录访问权限。无需管理员、开发环境、平台账户或单独的媒体工具。
2. 在 Codex 的新对话输入「$ii-local-studio 复制随包的灯塔通讯样例到我的工作目录，做成一个双结局互动短片并给我可玩的链接。」没看到该 Skill 时重启宿主。Agent 可能需联网推理，作品页面和素材在本机。
3. 点开本机链接编辑并保存，再让 AI 修改指定场景。请始终把用户工程放到安装目录外。也可以双击 payload/open.command 自选包含 project.json 的工程目录。
4. 升级或移除前先让 Agent 对每个运行的工程执行 open.command 加工程目录和 --stop。再次安装可更新，双击 Uninstall.command 只将已安装 Skill 移至备份区。工程和历史备份仍在。

默认安装目录是 ~/.codex/skills/ii-local-studio。若进程环境提供 CODEX_HOME，则安装至其 skills 子目录。旧版保存在同一 Codex 目录下的 ii-local-studio-backups。若仅在终端配置了自定义 CODEX_HOME，请在该终端执行安装与卸载。

此为本地测试包，未做整包开发者签名或 Apple 公证。收到系统安全拦截时请停止安装并核对来源，不要关闭系统保护。运行时许可见 payload/NODE-LICENSE.txt，说明见 payload/NOTICE.md。此阶段没有图片生成、视频生成或 MCP 接口。

可用「$ii-local-studio 把夜班放映员样例复制到新目录并给我可试玩链接」体验完整五幕。分支、设定、字幕、SDK 2、成就、可编辑副本和独立播放见 payload/README.md。玩家包同样面向 Apple 芯片 Mac。恢复旧安装请先停止该安装启动的工程，再卸载当前版本，将指定备份内的 ii-local-studio 目录复制到空置的 skills/ii-local-studio。旧版不负责编辑新版能力，请一并保留升级前的工程副本。
