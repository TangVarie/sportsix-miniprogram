// 由 tools/sync-content.js 从 reference/content/member.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('member', {
  "_note": "会员权益是常规项，规则后续补充；权益下面的一句话说明是设计写的，规则定了再改。注册只取微信身份和手机号。注册按钮原文是「微信手机号一键注册」，平台审核不允许手机号验证的前置页面出现「微信」字样，已按审核建议改为「手机号快捷登录」。昵称由用户自己填（输入框是昵称键盘，可以一键选用微信昵称），可以随时改，没填时显示「SPORTSIX 会员」；会员编号按注册先后发 6 位数字，从 100001 起；注册送 500 积分（数值在 cloudfunctions/api/index.js 的 WELCOME_POINTS，改的时候两边一起改），积分后续用于兑换和参与活动，具体规则还没定。",
  "join": {
    "eyebrow": "MEMBER",
    "title": ["成为", "SPORTSIX", "会员"],
    "perks": [
      { "icon": "flag", "title": "优先报名", "body": "活动报名对会员先开放" },
      { "icon": "gift", "title": "试用装", "body": "会员可申领试用装" },
      { "icon": "star", "title": "积分", "body": "新会员送 500 积分" },
      { "icon": "ticket", "title": "抽奖", "body": "会员专享抽奖" }
    ],
    "button": "手机号快捷登录",
    "agreement": "我已阅读并同意《用户协议》《隐私政策》"
  },
  "me": {
    "profile": { "nickname": "SPORTSIX 会员", "phone": "[手机号]", "edit": { "title": "修改昵称", "placeholder": "请输入昵称", "cancel": "取消", "save": "保存" } },
    "card": { "memberNo": "会员编号 [会员编号]", "pointsLabel": "积分", "points": "[积分]", "pointsNote": "后续可用于兑换和参与活动" },
    "points": { "eyebrow": "POINTS", "title": "我的积分", "note": "积分后续可用于兑换和参与活动。", "logTitle": "积分记录", "empty": "还没有积分记录", "reasons": { "welcome": "新会员赠送" } },
    "perksTitle": "会员权益",
    "perks": ["优先报名", "试用装", "积分", "抽奖"],
    "plan": { "title": "我的补给计划", "line1": "[项目] · [预计时长]", "line2": "BASIC [支数] 支 · PRO [支数] 支", "to": "fuel" },
    "events": { "title": "我的活动", "states": ["已报名", "已设提醒"] },
    "menu": [
      { "icon": "group", "text": "加入社群" },
      { "icon": "doc", "text": "隐私政策" },
      { "icon": "chat", "text": "联系我们" }
    ]
  },
  "tabBar": [
    { "key": "home", "text": "介绍", "icon": "home" },
    { "key": "fuel", "text": "补给", "icon": "bolt", "raised": true },
    { "key": "events", "text": "活动", "icon": "cal" },
    { "key": "me", "text": "我的", "icon": "user" }
  ]
});
