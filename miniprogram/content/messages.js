// 由 tools/sync-content.js 从 reference/content/messages.json 生成，不要手改。
module.exports = {
  "_note": "操作结果的提示语。设计稿和交接文案里没有这些，是开发时按最平实的说法定的，可以直接在这里改，改完运行 npm run content。",
  "plan": {
    "saved": "已保存到我的",
    "saveFailed": "保存失败，请稍后再试"
  },
  "inbox": {
    "_note": "站内消息（报名被取消、活动取消、运营按会员编号或手机号发的）弹出来时按钮上的字。带去处的消息（比如发了礼品）多一个「去看看」",
    "confirm": "知道了",
    "go": "去看看"
  },
  "fuel": {
    "_note": "补给计算里加减到头时的提示。到头了要说一句为什么，不能点了没反应。",
    "minMinutes": "最短算 30 分钟",
    "maxMinutes": "最长算到 48 小时，更长的赛事请分段算",
    "minKg": "体重最小填 40 公斤",
    "maxKg": "体重最大填 110 公斤",
    "lock": {
      "_note": "没加入会员时，补给计算只显示带几支，每一支什么时候吃的时间表和排法说明加入后才显示。这里是那块提示上的字。",
      "title": "加入会员，看每一支什么时候吃",
      "body": "完整的时间表和排法说明加入后可看，还能把计划保存到我的。新会员送 500 积分。",
      "button": "手机号快捷登录"
    }
  },
  "register": {
    "needAgree": "请先阅读并同意用户协议和隐私政策",
    "ok": "欢迎加入，已送 500 积分",
    "back": "欢迎回来",
    "failed": "登录失败，请稍后再试"
  },
  "nickname": {
    "saved": "昵称已更新",
    "rejected": "这个昵称不能使用，请换一个",
    "failed": "保存失败，请稍后再试"
  },
  "remind": {
    "declined": "提醒没设上，请在右上角设置里打开订阅消息",
    "failed": "网络异常，请稍后再试"
  },
  "news": {
    "declined": "没订阅上，请在右上角设置里打开订阅消息",
    "failed": "网络异常，请稍后再试"
  },
  "update": {
    "title": "更新提示",
    "content": "新版本已经准备好，重启后生效。",
    "confirm": "重启",
    "cancel": "稍后"
  },
  "signup": {
    "ok": "报名成功",
    "not_open": "报名还没有开放",
    "closed": "报名已结束",
    "full": "名额已满",
    "insufficient_points": "积分不够，这场需要 [积分] 积分",
    "cost_changed": "报名所需积分有变化，请再确认一次",
    "not_found": "活动已下线",
    "network": "网络异常，请稍后再试"
  }
};
