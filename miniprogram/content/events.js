// 由 tools/sync-content.js 从 reference/content/events.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('events', {
  "_note": "past 是电商页上列出的真实赛事。upcoming 是三种卡片样式的示例，方括号内全部是占位，上线后由后台或配置提供。",
  "types": ["赛事", "试用装", "抽奖"],
  "empty": {
    "_note": "「即将开始」里没有活动时显示。文案由项目方给定。配图沿用赛事卡片的照片和海拔线。",
    "title": "敬请期待",
    "image": "assets/photos/web/trail-sunset.jpg", "graphic": "assets/graphics/ridge-line.svg"
  },
  "news": {
    "_note": "活动页「即将开始」最下面的一行：订阅新活动通知。设计稿里没有，是加这个功能时补的。",
    "title": "有新活动通知我",
    "body": "点一次，有新活动时提醒你一次。",
    "action": "通知我", "actionDone": "已订阅"
  },
  "upcoming": [
    {
      "style": "poster", "type": "赛事", "tag": "会员优先报名",
      "title": "[活动名称]", "date": "[活动日期]", "city": "[城市]", "signupOpens": "[开放时间]",
      "image": "assets/photos/web/trail-sunset.jpg", "graphic": "assets/graphics/ridge-line.svg",
      "action": "提醒我", "actionDone": "已设提醒"
    },
    {
      "style": "lime", "type": "试用装", "tag": "会员专享 · 试用装",
      "title": "[试用装活动名称]", "window": "[报名时间]", "quota": "[名额]",
      "image": "assets/product/energy-gel-pro-pineapple-v2.png", "action": "报名"
    },
    {
      "style": "row", "type": "抽奖", "title": "[抽奖活动名称]", "drawAt": "[开奖时间]", "icon": "ticket"
    }
  ],
  "detail": {
    "fields": [
      { "k": "日期", "v": "[活动日期]" }, { "k": "城市", "v": "[城市]" }, { "k": "名额", "v": "[名额]" },
      { "k": "时间", "v": "[活动日期与时间]" }, { "k": "地点", "v": "[城市与场地]" }, { "k": "报名", "v": "[报名起止时间]" }
    ],
    "memberBanner": { "title": "会员优先报名", "body": "会员报名 [会员开放时间] 开始" },
    "about": { "eyebrow": "ABOUT", "title": "活动介绍", "body": "[活动介绍文案]" },
    "group": { "title": "加入活动群", "body": "后续通知在群内发布", "button": "加群" },
    "reminderHint": "点一次“提醒我”，报名开放时收到一条微信提醒。",
    "calendar": {
      "_note": "报名后的「加到日历」：设计稿里没有，是加这个功能时补的。按钮在活动详情底栏，报了名、活动还没开始时出现，点了把活动写进手机日历，开始前提醒。",
      "button": "加到日历",
      "added": "已加到手机日历，活动前会提醒你",
      "denied": "没有日历权限，可以在右上角「…」的设置里打开",
      "failed": "没加上，请稍后再试",
      "description": "在 SPORTSIX 小程序报名的活动，详情在小程序的活动页查看。"
    },
    "signupNote": {
      "_note": "报名须知，设计稿里没有，是加积分报名时补的。活动要用积分或填了联系方式时显示。confirm 是要用积分的活动点报名时的确认，confirmFree 是不用积分的，防止误点占名额。",
      "title": "报名须知",
      "cost": "报名需要 [积分] 积分",
      "noCancel": "报名后不能自行取消，需要调整请联系我们",
      "contact": "联系方式",
      "confirmTitle": "确认报名",
      "confirm": "报名将使用 [积分] 积分。报名后不能自行取消，需要调整请联系我们。",
      "confirmFree": "报名后不能自行取消，需要调整请联系我们。"
    },
    "buttons": ["提醒我", "立即报名"]
  },
  "past": [
    { "year": "2026", "name": "韩国汉江跑步节", "nameEn": "Hangang Running Festival", "image": "assets/photos/endorsement/2026-hangang-running-festival.jpg" },
    { "year": "2026", "name": "乌兰巴托马拉松", "nameEn": "Ulaanbaatar Marathon", "image": "assets/photos/endorsement/2026-ulaanbaatar-marathon.jpg" },
    { "year": "2026", "name": "蔚州九峰越野赛", "nameEn": "APTRC 亚太越野跑锦标赛", "image": "assets/photos/endorsement/2026-ulju-nine-peaks-trail.jpg" },
    { "year": "2025", "name": "韩国自由跑", "nameEn": "Hangang StyleRun", "image": "assets/photos/endorsement/2025-hangang-stylerun.jpg" }
  ]
});
