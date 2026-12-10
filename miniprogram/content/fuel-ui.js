// 由 tools/sync-content.js 从 reference/content/fuel-ui.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('fuel-ui', {
  "_note": "补给计划分段展示与保存状态，不改既定营养参数。",
  "stages": "分段查看时间表",
  "stageHint": "每段最多 6 小时，支数和营养统计仍是整场合计。",
  "stageCount": "本段 [支数] 支",
  "start": "出发",
  "range": "[开始] 到 [结束]",
  "fixedDay": "超过 24 小时的计划，从出发起按 0 到 24 小时、24 到 48 小时分别计算咖啡因额度。",
  "save": "保存到我的",
  "saving": "正在保存",
  "savedSnapshot": "正在查看已保存的时间表。修改任一输入后，会按当前规则重新计算。"
});
