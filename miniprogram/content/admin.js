// 由 tools/sync-content.js 从 reference/content/admin.json 生成，不要手改。
module.exports = {
  "_note": "运营后台的文字。只有管理员能看到这些页面（会员记录上有 admin: true）。设计稿里没有后台，文字是开发时写的，可以直接在这里改，改完运行 npm run content。",
  "entry": "运营后台",
  "title": "运营后台",
  "tabs": [
    {
      "key": "events",
      "text": "活动"
    },
    {
      "key": "interact",
      "text": "互动"
    },
    {
      "key": "past",
      "text": "往期"
    },
    {
      "key": "notice",
      "text": "公告"
    },
    {
      "key": "members",
      "text": "会员"
    },
    {
      "key": "points",
      "text": "积分"
    },
    {
      "key": "web",
      "text": "电脑端"
    }
  ],
  "events": {
    "create": "新建活动",
    "empty": "还没有活动",
    "edit": "编辑",
    "publish": "上架",
    "unpublish": "下架",
    "status": {
      "published": "已上架",
      "draft": "未上架",
      "ended": "已结束",
      "cancelled": "已取消"
    },
    "signups": "已报名 [人数] 人",
    "published": "已上架，小程序里能看到了",
    "unpublished": "已下架",
    "subscribers": "[人数] 人订阅了新活动通知",
    "signupList": "名单",
    "toPast": "加到往期",
    "toPastNoCover": "这场活动没有头图，请在下面选一张照片",
    "announce": "发公告",
    "announceConfirmTitle": "发成公告",
    "announceConfirm": "用户下次打开小程序时会弹出这条公告，活动结束后自动不再弹。现在的公告会被它换掉。",
    "announceTitle": "新活动",
    "announceContent": "「[名称]」上线了，[时间][地点]。到活动页查看和报名。",
    "announced": "公告已发出",
    "notify": "通知订阅的人",
    "notifyConfirmTitle": "通知订阅的人",
    "notifyConfirm": "现在有 [人数] 人订阅了新活动通知。确认后每人收到一条微信提醒，这场活动只能通知一次。",
    "notifyQueued": "已安排，几分钟内发出",
    "notifyPending": "通知发送中",
    "notifyDone": "已通知 [人数] 人",
    "notifyFailed": "[人数] 人没发到"
  },
  "signups": {
    "title": "报名名单",
    "count": "[人数] 人报名",
    "countPartial": "[人数] 人报名，名单太长，这里只显示前 [显示] 人",
    "empty": "还没有人报名",
    "memberNo": "会员编号 [会员编号]",
    "noName": "没填昵称",
    "cost": "用了 [积分] 积分",
    "call": "拨打",
    "copy": "复制名单",
    "copied": "名单已复制",
    "cancel": "取消报名",
    "cancelTitle": "取消报名",
    "cancelConfirm": "取消「[会员]」的报名。名额让出来，积分退回，对方会收到通知。",
    "cancelled": "已取消",
    "cancelEvent": "取消整场活动",
    "cancelEventTitle": "取消整场活动",
    "cancelEventConfirm": "活动会下架，[人数] 位报名的人全部撤销，积分退回，每个人都会收到通知。这一步不能撤回。",
    "cancelEventDone": "活动已取消",
    "cancelling": "正在处理，还剩 [人数] 人",
    "loadFailed": "没有读到当前内容，请重试",
    "retry": "重新读取",
    "formTitle": "报名表",
    "formMissing": "报名表还没填齐",
    "formEmptyValue": "—",
    "formRemoved": "（已删掉的项）",
    "showForm": "看报名表",
    "hideForm": "收起",
    "copyHint": "复制出来的名单每人一行，各项用制表符隔开，可以直接贴进表格",
    "copyHeader": [
      "昵称",
      "会员编号",
      "手机号"
    ]
  },
  "past": {
    "hint": "活动页「往期」里的赞助赛事。保存后小程序里马上能看到，不用重新发版。",
    "create": "添加赛事",
    "empty": "还没有往期赛事",
    "edit": "编辑",
    "delete": "删除",
    "titleNew": "添加赛事",
    "titleEdit": "编辑赛事",
    "labels": {
      "year": "年份",
      "name": "名称",
      "nameEn": "英文名或副标题",
      "image": "照片",
      "home": "放在首页"
    },
    "homeTag": "首页",
    "homeHint": "打开后出现在首页「众多专业机构选择 SPORTSIX 产品」那一排里，关掉只在活动页的往期里显示。",
    "placeholders": {
      "year": "比如 2027",
      "name": "比如 首尔马拉松",
      "nameEn": "比如 Seoul Marathon，可以不填"
    },
    "chooseImage": "选择照片",
    "changeImage": "换一张",
    "uploading": "正在上传",
    "save": "保存",
    "cancel": "取消",
    "saved": "已保存",
    "deleteTitle": "删除赛事",
    "deleteConfirm": "把「[名称]」从往期里删掉",
    "deleted": "已删除"
  },
  "form": {
    "titleNew": "新建活动",
    "titleEdit": "编辑活动",
    "groups": {
      "basic": "基本信息",
      "signup": "报名",
      "more": "头图和介绍",
      "form": "报名表"
    },
    "labels": {
      "type": "类型",
      "title": "名称",
      "date": "活动时间",
      "city": "城市",
      "venue": "场地",
      "cost": "报名所需积分",
      "contact": "联系方式",
      "quota": "名额",
      "quotaText": "名额写法",
      "memberSignupStart": "会员提前报名",
      "signupStart": "报名开始",
      "signupEnd": "报名结束",
      "drawAt": "开奖时间",
      "cover": "头图",
      "intro": "介绍",
      "status": "上架",
      "form": "报名表"
    },
    "placeholders": {
      "title": "活动名称",
      "city": "比如 上海",
      "venue": "比如 徐汇滨江",
      "cost": "不填就是不用积分",
      "contact": "报名的人有事找谁，比如 客服电话",
      "quota": "不填就不限",
      "quotaText": "比如 限 200 份，不填就显示数字",
      "intro": "活动介绍，可以分段",
      "date": "选日期",
      "time": "选时间"
    },
    "hints": {
      "cost": "报名时扣掉，积分不够的人报不了。取消报名或取消活动时自动退回。",
      "contact": "显示在活动详情里。报名后会员不能自己取消，要找这里联系你们。",
      "memberSignupStart": "填了，活动卡片上显示「会员优先报名」，提醒也按这个时间发。",
      "status": "打开后保存，小程序里就能看到。",
      "cover": "不选就用默认配图。",
      "form": "有报名表的活动，用户点报名先填表，提交才算报上名，报名后到活动开始前可以改。已经有人报名后再加必填项，已报名的人会在活动详情里看到「去补填」。"
    },
    "clear": "清除",
    "chooseCover": "选择图片",
    "changeCover": "换一张",
    "uploading": "正在上传",
    "save": "保存",
    "saved": "已保存",
    "loading": "正在读取，请稍等",
    "loadFailed": "没有读到当前内容，请重试",
    "retry": "重新读取",
    "conflict": "活动已被其他管理员修改。你的填写已保留，重新读取后再编辑。",
    "draftRestored": "已恢复上次没填完的内容",
    "draftClear": "清空重填",
    "formEmpty": "没有报名表，用户点报名直接报上",
    "formAdd": "添加一项",
    "formCopy": "沿用别的活动的报名表",
    "formCopyEmpty": "别的活动都没有报名表",
    "formCopied": "已沿用「[名称]」的报名表",
    "formField": {
      "label": "标题",
      "labelPlaceholder": "这一项问什么，比如 微信号",
      "hint": "填写说明",
      "hintPlaceholder": "选填，显示在标题下面，比如 方便拉活动群",
      "required": "必填",
      "options": "选项，一行一个",
      "optionsPlaceholder": "比如\n男\n女",
      "up": "上移",
      "down": "下移",
      "remove": "删除"
    },
    "formKinds": {
      "text": "填空",
      "textarea": "多行填空",
      "phone": "电话",
      "idno": "证件号码",
      "date": "日期",
      "single": "单选",
      "multi": "多选"
    },
    "formPresets": [
      {
        "key": "name",
        "text": "姓名",
        "kind": "text",
        "label": "姓名"
      },
      {
        "key": "phone",
        "text": "手机号",
        "kind": "phone",
        "label": "手机号"
      },
      {
        "key": "gender",
        "text": "性别",
        "kind": "single",
        "label": "性别",
        "options": [
          "男",
          "女"
        ]
      },
      {
        "key": "birth",
        "text": "出生日期",
        "kind": "date",
        "label": "出生日期"
      },
      {
        "key": "idno",
        "text": "证件号码",
        "kind": "idno",
        "label": "证件号码"
      },
      {
        "key": "size",
        "text": "服装尺码",
        "kind": "single",
        "label": "服装尺码",
        "options": [
          "XS",
          "S",
          "M",
          "L",
          "XL",
          "XXL"
        ]
      },
      {
        "key": "emergencyName",
        "text": "紧急联系人",
        "kind": "text",
        "label": "紧急联系人"
      },
      {
        "key": "emergencyPhone",
        "text": "紧急联系电话",
        "kind": "phone",
        "label": "紧急联系电话"
      },
      {
        "key": "single",
        "text": "单选题",
        "kind": "single",
        "label": "",
        "options": []
      },
      {
        "key": "multi",
        "text": "多选题",
        "kind": "multi",
        "label": "",
        "options": []
      },
      {
        "key": "text",
        "text": "填空",
        "kind": "text",
        "label": ""
      },
      {
        "key": "textarea",
        "text": "多行填空",
        "kind": "textarea",
        "label": ""
      }
    ],
    "formSensitive": "证件号码属于敏感个人信息，只在确实需要时（比如办理保险）加这一项。",
    "formCopyConfirm": "用「[名称]」的报名表换掉现在的 [项数] 项"
  },
  "notice": {
    "labels": {
      "title": "标题",
      "content": "内容",
      "enabled": "打开小程序时弹出",
      "follow": "活动结束后不再弹"
    },
    "placeholders": {
      "title": "最多 20 个字，可以不填",
      "content": "最多 200 个字"
    },
    "hint": "保存后，每位用户下次打开小程序时弹一次。改了再保存，会再弹一次。",
    "follow": "这条公告跟着「[名称]」，活动结束、取消或下架后自动不再弹。关掉这项就一直弹。",
    "followOver": "「[名称]」已经结束，这条公告现在不弹了。",
    "save": "保存",
    "saved": "公告已保存",
    "defaultTitle": "公告",
    "confirm": "知道了",
    "loading": "正在读取，请稍等",
    "loadFailed": "没有读到当前内容，请重试",
    "retry": "重新读取"
  },
  "members": {
    "stats": {
      "total": "会员总数",
      "today": "今天新加入",
      "week": "近 7 天新加入",
      "month": "近 30 天新加入",
      "points": "会员手里的积分",
      "signups": "报名人次",
      "plans": "存了补给计划",
      "news": "订阅着新活动通知"
    },
    "partial": "会员太多，积分合计和每天的柱状图只算了最近加入的两万人",
    "chartTitle": "近 30 天每天新加入",
    "chartMax": "最多的一天 [人数] 人",
    "listTitle": "会员名单",
    "noName": "没填昵称",
    "adminTag": "管理员",
    "memberNo": "会员编号 [会员编号]",
    "joined": "[日期] 加入",
    "signups": "报名 [场数] 场",
    "pointsUnit": "积分",
    "adjust": "调积分",
    "more": "再看 30 位",
    "empty": "还没有会员",
    "refresh": "刷新"
  },
  "points": {
    "queryPlaceholder": "手机号或会员编号",
    "find": "查找",
    "memberNo": "会员编号 [会员编号]",
    "current": "当前积分",
    "add": "加积分",
    "sub": "减积分",
    "amountPlaceholder": "数量",
    "reasonPlaceholder": "原因，会员在积分记录里能看到",
    "submit": "确认调整",
    "confirmTitle": "确认调整积分",
    "confirmAdd": "给 [会员] 加 [数量] 积分",
    "confirmSub": "给 [会员] 减 [数量] 积分",
    "done": "已调整"
  },
  "errors": {
    "forbidden": "没有权限",
    "not_found": "没有找到",
    "bad_type": "请选择类型",
    "missing_title": "请填写名称",
    "missing_date": "请选择活动时间",
    "missing_time": "活动时间要选到几点几分",
    "bad_signup_time": "请检查报名时间，会员开始不晚于公开开始，结束晚于开始且不晚于活动时间",
    "not_published": "活动上架后才能通知",
    "event_ended": "活动已经结束了",
    "notified": "这场活动已经通知过了",
    "no_subscribers": "还没有人订阅新活动通知",
    "signup_closed": "报名已经截止，通知了也报不了名",
    "full": "名额已满，通知了也报不了名",
    "has_unredeemed": "还有人中了奖没领取，删掉后他们就找不到领奖码了。可以先关掉这个互动",
    "bad_cost": "报名积分请填 0 到 1000000 的整数",
    "not_signed": "这个人已经不在名单里了",
    "cancel_incomplete": "还有人没处理完，请再点一次「取消整场活动」",
    "bad_year": "年份填四位数字",
    "missing_name": "请填写名称",
    "missing_image": "请选择照片",
    "missing_content": "请填写公告内容",
    "missing_query": "请填写手机号或会员编号",
    "bad_delta": "请填写正整数数量",
    "delta_too_large": "一次最多调整 100000 积分",
    "uploading_wait": "图片还在上传，等一下再保存",
    "missing_reason": "请填写原因",
    "insufficient": "积分不够减",
    "upload": "图片上传失败，请再试一次",
    "network": "网络异常，请稍后再试",
    "bad_quota": "名额请填正整数，留空表示不限",
    "conflict": "活动已被修改，请重新读取后再编辑",
    "operation_conflict": "这笔调整的内容已变更，请重新填写",
    "load_first": "当前内容还没读到，请稍后再试",
    "bad_form": "报名表有一项不对，请检查",
    "form_too_long": "报名表最多 20 项",
    "missing_field_label": "报名表的每一项都要写标题",
    "missing_options": "单选和多选至少要有两个选项",
    "too_many_options": "每项最多 20 个选项",
    "bad_kind": "请选择类型",
    "missing_event": "只给报名的人参与时，要选关联活动；关联的活动要存在",
    "missing_prizes": "请添加奖品",
    "too_many_prizes": "最多 8 个奖品",
    "missing_prize_name": "每个奖品都要写名称",
    "bad_prize_total": "奖品数量填 0 到 100000 的整数",
    "bad_chance": "中奖机会填 0 到 100，最多两位小数，加起来不超过 100",
    "bad_tries": "每人能抽几次填 1 到 20",
    "bad_url": "网页地址要以 https:// 开头",
    "bad_mini": "请填 wx 开头的 AppID，或者 #小程序:// 开头的链接",
    "prize_below_won": "奖品数量不能比已经抽中的少",
    "code_failed": "小程序码没生成出来。正式版要等带互动页面的版本发布后才能生成",
    "closed": "这个互动已经关掉了",
    "option_too_long": "每个选项最多 20 个字",
    "prize_has_winners": "已经有人抽中的奖品不能删，有人中过奖的大转盘也不能改成别的类型。不想再抽出来的话，把数量改成已经抽中的数"
  },
  "web": {
    "title": "在电脑上用后台",
    "steps": [
      "在电脑浏览器里打开下面的网址。",
      "点「获取登录码」，把 12 位数字填到网页上。"
    ],
    "urlLabel": "网址",
    "urlEmpty": "还没有配置网址",
    "copy": "复制网址",
    "copied": "已复制",
    "get": "获取登录码",
    "again": "重新获取",
    "codeHint": "5 分钟内有效，只能用一次。登录一次管 12 小时。"
  },
  "editor": {
    "loading": "正在读取，请稍等",
    "loadFailed": "没有读到当前内容，请重试",
    "retry": "重新读取",
    "unsaved": "修改还没有保存，离开会丢失。",
    "discardTitle": "放弃未保存的修改",
    "discard": "放弃修改",
    "keep": "继续编辑"
  },
  "interact": {
    "hint": "活动现场的互动。新建后是关着的，小程序里看不到；点「打开」后，活动页顶上和关联活动的详情里出现入口，也可以生成小程序码打印出来让现场的人扫。里面的内容随时可以换，不用发版。",
    "create": "新建互动",
    "empty": "还没有互动",
    "edit": "编辑",
    "open": "打开",
    "close": "关掉",
    "wins": "中奖名单",
    "code": "小程序码",
    "delete": "删除",
    "status": {
      "on": "进行中",
      "off": "已关"
    },
    "kinds": {
      "wheel": "大转盘",
      "web": "网页",
      "mini": "其他小程序"
    },
    "audiences": {
      "all": "所有人",
      "member": "会员",
      "signed": "报了关联活动的会员"
    },
    "stats": "抽了 [次数] 次，中奖 [中奖] 人，已领 [已领] 人",
    "opened": "已打开，小程序里有入口了",
    "closed": "已关掉，入口不再显示",
    "deleteTitle": "删除互动",
    "deleteConfirm": "删掉「[名称]」。入口会消失，扫码也进不来，抽奖和领奖的记录还留着。",
    "deleted": "已删除",
    "codeTitle": "小程序码",
    "codeHint": "扫码直接进这个互动。互动关着的时候扫进来，看到的是「现在没有开放」。",
    "codeSave": "保存到相册",
    "codeSaved": "已保存到相册",
    "codeSaveFailed": "没保存上，请在设置里允许保存到相册",
    "codeLoading": "正在生成",
    "form": {
      "titleNew": "新建互动",
      "titleEdit": "编辑互动",
      "labels": {
        "kind": "类型",
        "title": "名称",
        "note": "说明",
        "event": "关联活动",
        "audience": "谁能参与",
        "prizes": "奖品",
        "tries": "每人能抽几次",
        "url": "网页地址",
        "appId": "AppID",
        "path": "页面路径",
        "shortLink": "小程序链接",
        "prizeName": "奖品名称",
        "prizeTotal": "数量",
        "prizeChance": "中奖机会 %"
      },
      "placeholders": {
        "title": "比如 幸运大转盘",
        "note": "显示在互动页面上，比如 领奖地点和时间",
        "url": "https:// 开头",
        "appId": "wx 开头的 18 位",
        "path": "比如 pages/index/index，可以不填",
        "shortLink": "#小程序:// 开头，填了就不用填 AppID",
        "prizeName": "比如 运动毛巾",
        "prizeTotal": "个数",
        "prizeChance": "比如 10"
      },
      "noEvent": "不关联",
      "hints": {
        "event": "关联后，这场活动的详情里也有入口。",
        "audience": "「会员」「报了关联活动的会员」只对大转盘在云端核对；网页和其他小程序只在打开前提示。",
        "prizes": "每个奖品单独设机会，加起来不超过 100%，剩下的是谢谢参与，某个奖品发完后抽中它也算谢谢参与。正好 100% 时转盘上只放奖品，抽中已发完的奖品改发机会最大的那个，它也发完了才算谢谢参与。",
        "url": "网页的域名要先加进小程序后台的业务域名，否则打不开。",
        "mini": "填小程序链接，或者填 AppID 加页面路径。"
      },
      "chanceSum": "加起来 [合计]%，谢谢参与 [剩下]%",
      "chanceFull": "加起来 100%，转盘上只放奖品。抽中已发完的奖品时改发[奖品]，它也发完了才算谢谢参与",
      "backupAny": "机会最大的奖品",
      "addPrize": "添加奖品",
      "removePrize": "删除",
      "wonText": "已抽中 [个数]",
      "save": "保存",
      "saved": "已保存",
      "conflict": "互动已被其他管理员修改。你的填写已保留，重新读取后再编辑。"
    },
    "draws": {
      "title": "中奖名单",
      "count": "抽了 [次数] 次，中奖 [中奖] 人，已领 [已领] 人",
      "empty": "还没有人中奖",
      "search": "输入领奖码",
      "noMatch": "没有这个领奖码",
      "redeem": "核销",
      "undo": "撤回",
      "redeemed": "已领取",
      "unredeemed": "待领取",
      "redeemTitle": "核销领奖码",
      "redeemConfirm": "[领奖码] · [奖品]，确认已经发给对方",
      "redeemDone": "已核销",
      "already": "这个领奖码已经核销过",
      "undoTitle": "撤回核销",
      "undoConfirm": "把 [领奖码] 改回待领取",
      "notMember": "不是会员",
      "copy": "复制名单",
      "copied": "名单已复制",
      "undone": "已改回待领取",
      "partial": "中奖的人太多，这里只列出先中奖的 [显示] 人。输入完整的 6 位领奖码可以查到所有人"
    },
    "codeClose": "关闭",
    "statusConflict": "互动已被其他管理员修改，已重新读取，请再看一下"
  }
};
