import { strFromU8, strToU8 } from 'fflate';

// Frozen player bundles include these display strings in their embedded locale.
const replacements = [
  [' · 基于 OpenFMV', ''],
  ['选择 OpenFMV 的界面语言。语言偏好会保存在本地。', '选择界面语言。语言偏好会保存在本地。'],
  ['选择 OpenFMV 用于生成故事、分支和镜头提示词的本地 CLI。这里会扫描 PATH、读取版本，并保存每个 CLI 的默认模型。', '选择用于生成故事、分支和镜头提示词的本地 CLI。应用会检测 PATH 中的 CLI 及其版本，并保存每个 CLI 的默认模型。'],
  ['导出 Web 可玩包需要在 OpenFMV 桌面端中使用', '此 Web 可玩包需要在桌面端导出'],
  ['启动 OpenFMV 编辑器...', '正在启动编辑器…'],
  ['OpenFMV 本地编辑器', '本地编辑器'],
  ['OpenFMV 当前是本地优先桌面应用，不提供账号、云同步或托管后端。', '此说明适用于本地编辑器。'],
  ['OpenFMV 面向本地创作工作流，不包含账号或云端同步。', '本地编辑器用于在此设备上创作互动作品。'],
  ['OpenFMV AI 调试', 'AI 调试'],
] as const;

function escapeBundleText(text: string) {
  // Match the hexadecimal escapes used by the offline player build.
  return text.replace(/[^\x00-\x7F]/g, (char) => {
    const code = char.charCodeAt(0);
    const hex = code.toString(16).toUpperCase();
    return code <= 0xFF ? '\\x' + hex.padStart(2, '0') : '\\u' + hex.padStart(4, '0');
  });
}

export function removeRetiredPlayerCredits(bytes: Uint8Array) {
  const original = strFromU8(bytes);
  let source = original;
  for (const [oldText, newText] of replacements) {
    source = source.replaceAll(oldText, newText);
    source = source.replaceAll(escapeBundleText(oldText), escapeBundleText(newText));
  }
  return source === original ? bytes : strToU8(source);
}
