// 由 tools/sync-content.js 从 reference/content/signup-form.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('signup-form', {
  "_note": "报名表（设计稿里没有，后加的）。运营在后台按模块给每场活动拼一张表；有报名表的活动，点报名后先填表，提交才算报上名，报名后到活动开始前可以改。文字是开发时写的，可以直接在这里改，改完运行 npm run content。",
  "title": "报名表",
  "intro": "带星号的必须填。报名后到活动开始前都可以修改。",
  "required": "必填",
  "placeholders": {
    "text": "请填写",
    "textarea": "请填写",
    "phone": "请填写电话号码",
    "idno": "请填写证件号码",
    "date": "请选择日期"
  },
  "multiHint": "可以选多项",
  "agree": {
    "before": "我已阅读并同意",
    "link": "《隐私政策》",
    "after": "，以上信息用于这场活动的组织和联系"
  },
  "needAgree": "请先勾选同意隐私政策",
  "submit": "提交报名",
  "save": "保存修改",
  "saved": "已保存",
  "closed": "活动已经开始，报名表不能再修改",
  "noForm": "这场活动不用填报名表",
  "errors": {
    "missing": "还有必填项没有填",
    "phone": "电话号码格式不对，请检查",
    "idno": "证件号码格式不对，请检查",
    "form_incomplete": "还有必填项没有填",
    "form_changed": "报名表刚刚有更新，请检查后再提交",
    "bad_answer": "有一项格式不对，请检查",
    "form_closed": "活动已经开始，报名表不能再修改",
    "not_signed": "你已经不在这场活动的报名名单里",
    "no_form": "这场活动不用填报名表",
    "network": "网络异常，请稍后再试"
  },
  "card": {
    "title": "报名表",
    "done": "已填写，活动开始前可以修改",
    "todo": "还有必填项没填，请补填",
    "closed": "活动已开始，可以查看填过的内容",
    "edit": "查看和修改",
    "fill": "去补填",
    "view": "查看"
  }
});
