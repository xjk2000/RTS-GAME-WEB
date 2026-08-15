import { existsSync } from "node:fs";

import { buildingVisualSpecRows } from "../client/assets/buildingVisualSpecs";
import { buildingHandbookFor } from "../client/buildingCatalog";

export function renderBuildingAssetBriefMarkdown() {
  const rows = buildingVisualSpecRows();
  const table = rows
    .map((spec) => {
      const handbook = buildingHandbookFor(spec.id);
      return [
        handbook.label,
        `\`${spec.id}\``,
        `\`${spec.assetId}\``,
        `\`${spec.blenderObjectPrefix}\``,
        handbook.footprintLabel,
        spec.approximateHeight.toFixed(1),
        spec.topSilhouette,
        spec.blenderBrief,
        spec.originalityGuardrails.join("<br/>"),
        `${spec.meshBudget.target}/${spec.meshBudget.max}`,
      ].join(" | ");
    })
    .map((line) => `| ${line} |`)
    .join("\n");

  const cards = rows
    .map((spec) => {
      const handbook = buildingHandbookFor(spec.id);
      return [
        `### ${handbook.label} \`${spec.id}\``,
        "",
        `- 玩法身份：${handbook.clarity.battlefieldRole}`,
        `- 摆放规则：${handbook.clarity.placementRule}`,
        `- 一眼读法：${handbook.clarity.instantRead}`,
        `- 风险信号：${handbook.clarity.riskTell}`,
        `- 资产 ID：\`${spec.assetId}\``,
        `- Blender 对象前缀：\`${spec.blenderObjectPrefix}\``,
        `- 占地 / 高度：${handbook.footprintLabel} / 约 ${spec.approximateHeight.toFixed(1)}`,
        `- 低模签名：${spec.primitiveSignature.join("、")}`,
        `- 必须可读部件：${spec.primaryReadCues.join("、")}`,
        `- Mesh 预算：目标 ${spec.meshBudget.target}，上限 ${spec.meshBudget.max} 个主要部件`,
        `- 建模 Brief：${spec.blenderBrief}`,
        `- 原创禁区：${spec.originalityGuardrails.join("；")}`,
        `- 验收点：${handbook.acceptance.join("；")}`,
      ].join("\n");
    })
    .join("\n\n");

  const generatedAssetEvidence = rows
    .filter((spec) => existsSync(`art/source/buildings/${spec.assetId}.blend`) && existsSync(`src/client/assets/buildings/${spec.assetId}.glb`))
    .map(
      (spec) =>
        `- \`${spec.assetId}\` 已生成源文件 \`art/source/buildings/${spec.assetId}.blend\`、运行时文件 \`src/client/assets/buildings/${spec.assetId}.glb\` 和预览图 \`art/reviews/buildings/${spec.assetId}.png\`。`,
    );

  return [
    "# Blender 建筑资产交接 Brief",
    "",
    "| 状态 | 内容 |",
    "| --- | --- |",
    `| 覆盖范围 | ${rows.length} 座第一阶段建筑 |`,
    "| 数据来源 | `src/client/buildingCatalog.ts`、`src/client/assets/buildingVisualSpecs.ts` |",
    `| 当前资产状态 | ${rows.length} 座第一阶段建筑均已有程序化兜底；已有 GLB 会优先加载，缺失时回退 Three.js 程序化低模 |`,
    "| GLB 接入目录 | `src/client/assets/buildings/{assetId}.glb`；不存在时状态为 `missing-source` 并自动回退程序化低模 |",
    "| 原创要求 | 不复刻任何现有 RTS 的建筑外形、标志、UI、地图用途、声音或具体数值 |",
    "",
    "## 总览矩阵",
    "",
    "| 建筑 | ID | assetId | Blender 前缀 | 占地 | 高度 | 俯视剪影 | 建模 Brief | 原创禁区 | 部件预算 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    table,
    "",
    "## 单体交接卡",
    "",
    cards,
    "",
    "## 接入验收清单",
    "",
    ...generatedAssetEvidence,
    "- `.blend/.glb` 对象命名必须以对应 `blenderObjectPrefix` 开头。",
    "- GLB 文件名必须使用 `src/client/assets/buildings/{assetId}.glb`，根对象建议命名为 `{blenderObjectPrefix}_ROOT`。",
    "- 替换运行时资产时必须沿用 `assetId`，不能新造一套与许可台账断开的 ID。",
    "- 没有 GLB 文件时，`RuntimeGlbAssetLibrary` 必须保持 `missing-source → procedural-three fallback`，不得阻塞对局。",
    `- 俯视常用战斗视角下，${rows.length} 座建筑不依赖颜色也能区分。`,
    "- 每座建筑至少保留 `minimumDistinctParts` 个可读部件，但不得超过 `meshBudget.max`。",
    "- 导入后使用 `?scenario=building-gallery` 检查手册、选中资料卡、功能叠加层和浏览器性能。",
    "- 任何外部参考、纹理或生成式资产都必须进入 `src/content/licenses/licenses.json` 后才能候选演示。",
  ].join("\n");
}
