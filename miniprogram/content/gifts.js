// 由 tools/sync-content.js 从 reference/content/gifts.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('gifts', {
  "_note": "「我的礼品」页和「我的」菜单里的入口。设计稿里没有这一页，文字是加这个功能时写的，可以直接在这里改，改完运行 npm run content。每份礼品的名称和怎么用是运营在电脑端后台填的，不在这里。领礼品不能和订阅消息挂钩（运营规范 2.5.21 不允许订阅后给奖励），这一页上不放订阅按钮。",
  "menu": "我的礼品",
  "waiting": "[n] 份待领取",
  "eyebrow": "GIFTS",
  "title": "我的礼品",
  "waitingUnit": "份待领取",
  "note": "我们送你的礼品会放在这里。点「领取」拿到兑换码，按礼品上写的方法使用。",
  "empty": "还没有礼品",
  "claim": "领取",
  "claiming": "正在领取",
  "codeLabel": "兑换码",
  "copy": "复制",
  "endAt": "[时间] 前领取",
  "expired": "已过领取时间",
  "claimedAt": "[时间] 领取",
  "errors": {
    "no_codes": "这份礼品暂时领完了，请稍后再来",
    "ended": "已过领取时间",
    "not_found": "这份礼品已经不在了",
    "busy": "领取的人有点多，请稍后再试",
    "network": "网络异常，请稍后再试"
  }
});
