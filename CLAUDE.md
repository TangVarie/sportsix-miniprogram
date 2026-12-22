# SPORTSIX 微信小程序

SPORTSIX 是韩国大象集团旗下的运动营养品牌，主推两款能量胶。这个小程序做三件事：品牌和产品介绍、活动通知、会员沉淀。不做商城。

设计已经定稿，你的任务是按设计稿和开发计划把小程序写出来。

## 先读

1. `docs/05-dev-plan.md`：技术约定、目录、分阶段任务和验收标准。按阶段顺序做。
2. `docs/01-product-plan.md`：页面清单、每页的交互、数据来源。
3. `docs/02-design-spec.md`：颜色、字体、字号、组件、动效、小程序里的实现注意点。
4. `docs/03-fuel-formula.md`：分段补给计算的公式说明。
5. `docs/04-open-items.md`：还没定的事。遇到这里列出的问题，不要自己决定。
6. `docs/06-audit-fixes.md`：整体复查修了什么、发布顺序和回滚办法。
7. `docs/07-add-product.md`：产品目录和产品详情的模块，加一款产品怎么做。

## 东西在哪

| 要什么 | 去哪找 |
|---|---|
| 每个页面长什么样 | `design/screens/*.png`（2 倍图，设计宽度 390px） |
| 精确的尺寸、颜色、字号、间距 | `design/html/*.html`（内联样式的静态页面，浏览器打开即可查看） |
| 交互逻辑的原型 | `design/canvas-source/*.dc.html`（设计画板源文件，底部的 script 是状态逻辑，仅作参考） |
| 颜色、字号等变量 | `design/tokens.wxss`、`design/tokens.json` |
| 页面文案和数据 | `reference/content/*.json` |
| 补给公式 | `reference/fuel-plan.js`、`reference/fuel-plan.test.js` |
| 图片、图形、图标、字体、视频 | `assets/` |

## 规则

- 文案一律用 `reference/content/*.json` 里的原文，不要改写、补写或自己编文案。缺文案就留方括号占位并在回复里说明。
- 不要自己造词。产品款名以产品目录（`products.json` 的 `lineup`）里的 `name` 为准，不自己起名。现在能点开的是「能量胶BASIC」「能量胶PRO」（地方小时简写 BASIC、PRO）、「焕能凝胶」和「电解质冲饮粉」，不用颜色、「含咖款」这类说法指代。款名 2026-12-11 项目方定为按产品目录里现在的写，资料里出现过的「助推凝胶」「焕能能量胶」「电解质水冲饮粉」「电解质水冲剂」「活力恢复饮」都不用，以前的「增效凝胶」「激活凝胶」也不再用。「电解质冲饮粉」（蜜桃味）和「CLEAR SHOT 电解质活力饮」是两款，不混用；CLEAR SHOT 地方小时简写 CLEAR SHOT。「能量胶」只作品类的统称（「其他能量胶」「新手吃胶」），不指其中某一款。别的品牌的胶写「其他胶」。品牌卖点的说法是「缓释」，不是「持久」。
- `fuel-plan.js` 是公式的唯一实现，原样复制到小程序里使用，页面只负责输入和展示。要改公式，先改测试，并保持 `node fuel-plan.test.js` 通过。
- 尺寸换算：`rpx = px × 750 ÷ 390`。设计稿里的所有数值都是 390px 宽度下的 px。
- 写给用户看的字要互相对得上，也要像人说的话：
  - 量词一律用「支」，不用条、包、袋；能量单位用「千卡」，不用大卡。
  - 入口按钮叫「手机号快捷登录」，结果提示说「加入」「登录」，不说「注册」；积分说「新会员送 500 积分」。
  - 产品页上的数字要和补给计算的结果对得上（全马带几支、能量胶PRO 食用指南的间隔）。改一处，查另一处；`fuel-plan.test.js` 里有对应的用例。
  - 句子里不用冒号、破折号和「不仅…更是…」这类句式，数字范围写「到」；不用全链路、矩阵这类词。标签式的「规格：…」「单位：…」不算。
- 界面上不加多余的小标签和说明文字，让布局自己把事情讲清楚。原话是 Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
- 设计稿里方括号括起来的内容是占位，保留为占位或接数据，不要替换成编造的内容。
- JSON 里带 `confirm` 字段的条目是待品牌方确认的内容，照常实现，但不要删掉 `confirm` 标记。
- 微信的接口和限制（包体积、自定义 tabBar、字体加载、手机号快速验证、订阅消息）以官方文档的现行说明为准，用之前先查，不要凭印象写。
- 后台已定为微信云开发（见「工程约定」）。会员权益规则、积分怎么兑换、加群方式等见 `docs/04-open-items.md`，仍然不要自己决定。已定的：会员编号按注册先后发，从 100001 起；昵称由用户自己填、可以改；注册送 500 积分。
- 图片、视频、字体不要打进主包，按 `05-dev-plan.md` 走统一的资源前缀；图标可以随包。
- 中文字体用系统字体，不加载中文字库。只有数字和英文加载 Barlow Condensed。

## 每个阶段做完后

- 对照 `design/screens/` 里对应的截图检查，说明哪些地方与设计稿不一致以及原因。
- 跑一遍 `fuel-plan.test.js`（第二阶段起）。
- 列出这一阶段里留下的占位和待确认项。

## 工程约定

工程已经建好，下面是写页面时要遵守的做法。交接包原样放在仓库根目录（`docs/`、`design/`、`reference/`、`assets/`），小程序代码在 `miniprogram/`。

### 目录

```
miniprogram/
  app.js  app.json  app.wxss     全局样式：styles/tokens.wxss 加几个原子类和动效类
  config.js                      资源前缀 assetBase、本机后台开关等
  custom-tab-bar/                自定义底部导航
  pages/<页面>/index.*           home、fuel、events、event-detail、product（各款共用，模块在 product/sections/）、me、points（积分）、gifts（我的礼品）、doc（用户协议和隐私政策）、
                                 signup-form（报名表）、interact（现场互动）、webview（现场互动里的网页）、
                                 admin、admin-event、admin-signups、admin-interact 和 admin-draws（运营后台，只有管理员能进）
  components/<组件>/index.*      member-cta、dual-carb 等
  utils/                         assets.js、page.js、fonts.js、cloud.js、store.js、events.js、format.js、admin.js（运营后台的接口）、fuel-plan.js（原样复制，不改）、
                                 event-state.js（一场活动现在能不能报、按钮上写什么）、pending-action.js（去登录之前想做的事）、
                                 signup-form.js（报名表的显示和本机检查）、interact.js（现场互动的读取、抽奖和转盘的格子）、
                                 overrides.js（后台「文字和图片」改过的字和图，换到 content 上）、
                                 catalog.js（产品目录：哪几款能点开、哪几款放首屏，见 docs/07-add-product.md）
  content/*.js                   由 reference/content/*.json 生成，不要手改（能在后台改的文件套了一层 overrides.apply）
  assets/icons/                  图标随包；另补了 chevron-*、back-* 两组箭头
cloudfunctions/
  api/                           云函数：会员、活动、报名、提醒、补给计划的接口
  remind/                        定时云函数：报名开放后发订阅消息；运营点了「通知」的活动，发新活动通知
  wxpush/                        收微信的消息推送（经 HTTP 网关）：用户撤回授权、注销微信时自动删数据
web-admin/
  index.html                     电脑端运营后台：一个网页，传到云开发的静态网站上用。文字直接写在这个文件里
tools/
  sync-content.js                改了 reference/content/*.json 之后跑 npm run content，同时生成 cloudfunctions/api/content-catalog.json
  content-catalog.js             后台「文字和图片」能改哪些字和图的挑法
  serve-assets.js                npm run assets：把根目录 assets/ 当 CDN，默认 http://127.0.0.1:8787
  pack-assets.js                 npm run cdn：把用到的资源挑到 out/cdn/assets/，用来上传到云存储
  preview/                       本地预览和设计稿对照，见 tools/preview/README.md
  cloud-mock.js  test-cloud.js   wx-server-sdk 的内存替身和云开发测试
  test-cloud-integrity.js  test-client-state.js  test-client-flows.js  test-fuel-ui.js  test-admin-safety.js
                                 整体复查时加的测试（npm run test:audit，npm test 里会一起跑）：出错、重试、并发、弱网时数据和页面对不对
  check-cloud-sdk.js             npm run check:sdk：拿锁定的真实 wx-server-sdk 核对事务的用法（要先在两个云函数目录里装依赖）
  test-web-admin.js              npm run test:web：用浏览器打开电脑端后台，接到替身上走一遍（需要 Playwright）
```

### 文案和资源

- 产品：`products.json` 的 `lineup` 是全站唯一的产品清单，页面经 `utils/catalog.js` 读，不要再写死某几款的 id。所有产品共用 `pages/product`，详情由 `sections` 里的模块拼（`type` 对应 `pages/product/sections/` 里的 template），加一款产品只改 content；还没上线的写着、`detail` 留 `false`。做法见 `docs/07-add-product.md`。
- 页面 JS 里 `require('../../content/xxx.js')` 取文案，用 `withAssets()`（`utils/assets.js`）把其中的 `assets/...` 换成地址后放进 `data`。WXML 里不能调函数，地址都在 JS 里算好。
- 图片、图形、字标、视频一律 `assetUrl('assets/...')`，不放进 `miniprogram/`。只有图标用本地路径 `/assets/icons/<名称>-<颜色>.svg`（navy、blue、lime、grey、white）。
- 设计稿 HTML 里内联的 `<svg>`：先在 `assets/graphics/`、`assets/icons/`、`assets/logo/` 里找对应文件，用 `image` 显示；随数据变化的图形（时间轴、横条等）用 `view` 画。
- content 里没有的文案（按钮名、表头等设计稿上有但 JSON 里没有的字）：以设计稿 HTML 里的原文为准写在 WXML 里。设计稿上也没有的，留方括号占位。
- 操作结果的提示语（保存、注册、报名的成功和失败）在 `reference/content/messages.json`，协议正文在 `legal.json`，这两份不是交接包原有的，是开发时补的。

### 样式

- 数值从 `design/html/*.html` 的内联样式里读，换算成 rpx（`px × 750 ÷ 390`，四舍五入到整数）。1px 的线保留 `1px`。
- 盒模型是默认的 `content-box`，和设计稿 HTML 一致：设计稿里写了 `box-sizing: border-box` 的元素照写；设计稿里的 `<button>` 在浏览器里天然是 border-box，换成 `view` 后带边框的要自己加 `box-sizing: border-box`。
- 只用类选择器，类名带页面或组件前缀（如 `.ev-poster__name`）。WXSS 里属性选择器不生效，也不支持带参数的伪类（`:nth-child()`、`:not()`），不要用；`wx:for` 里用 `index` 判断首尾。
- 全局原子类在 `app.wxss`：`sx-num` / `sx-num-700`（Barlow 斜体，只套数字和英文）、`sx-eyebrow`、`sx-grid-bg`、`sx-slant`、`sx-check`、`sx-photo` + `sx-photo__img`（深蓝单色照片）、`sx-pressable` + `hover-class="sx-press"`（按压）、`sx-btn-reset`。
- 上下相邻的深色块共用一个 `sx-grid-bg` 容器（如首页的 `hm-top`），不要每块各铺一层：网格从各自的顶边起算，接缝处对不齐会多出一道横线。
- 可点的元素用 `view` 加 `bindtap`，不用 `button`；只有需要 `open-type` 的地方才用 `button class="sx-btn-reset"`。
- `image` 默认 320×240，必须写宽高或用 `mode="widthFix"` / `heightFix"`。`scroll-view` 横滑时里面套一层 `view` 做 flex 行。
- 自定义组件一律 `options: { styleIsolation: 'apply-shared' }`，wxss 里写 `:host { display: block; }`。

### 状态栏和底部导航

- 全局 `navigationStyle: custom`。每个页面的根节点写 `style="--sx-safe-top: {{safeTop}}px"`，`data` 用 `baseData()`（`utils/page.js`）初始化并在 `onLoad` 里再 `setData(baseData())`。
- 首屏头部：高度写 `calc(设计高度 + var(--sx-safe-top))`，头部里绝对定位的内容 `top` 也加上 `var(--sx-safe-top)`，背景图形贴底。
- 底部导航页（home、fuel、events、me）：根节点加 `sx-tab-page`，`onShow` 里 `selectTab(this, 序号)`。
- 每个页面都要写 `onShareAppMessage() { return shareCard(路径, 标题); }`（`utils/page.js`），否则右上角菜单里的「转发」是灰的；`npm test` 会检查。会员页有个人信息，注册后用 `wx.hideShareMenu` 收起转发。「分享到朋友圈」只开了首页和产品页（`onShareTimeline` 加页面 json 里的 `singlePage`），其他页面依赖跳转或云开发，单页模式下用不了。
- 跳转用 `go()`（`utils/page.js`）：`go('fuel')`、`go('join')`、`go(产品 id)`（产品目录里能点开的，如 `go('energy-gel')`、`go('energy-gel-pro')`）、`go('event-detail', { id })`、`go('signup-form', { id })`、`go('interact', { id })`、`go('points')`、`go('admin')`、`go('admin-event', { id })`、`go('admin-signups', { id })`、`go('admin-interact', { id })`、`go('admin-draws', { id })`、`go('doc', { type: 'agreement' | 'privacy' })`。

### 动效

- 类在 `app.wxss`：容器是 `sx-in` 或 `sx-wait`，里面要动的元素加 `sx-rise`（入场）、`sx-draw`（从左到右展开）、`sx-grow-x` / `sx-grow-y`（生长）、`sx-pop`；延迟用 `style="animation-delay: .15s"`。持续动效：`sx-float`、`sx-glow`。
- 首屏内容的容器直接写 `sx-in`。首屏以下的分区用 `id="rv-<key>" class="{{seen.key ? 'sx-in' : 'sx-wait'}}"`，在 `onReady` 里 `watchReveal(this, [keys])`，`onUnload` 里调用它返回的函数。
- 弧线图形在 SVG 文件里是「光晕 + 实体」合在一起的，光晕的呼吸动效做不了，保持静止即可。
- 照片和产品图加载完再淡入：节点写 `class="... sx-img-fade {{loaded.key ? '' : 'sx-img-wait'}}" data-img="key" bindload="onImgLoad" binderror="onImgLoad"`，页面上写 `onImgLoad(e) { imgLoaded(this, e); }`（`utils/page.js`）。已经带 `sx-draw` 等动效类的图形不要加。
- 列表在等云端数据时用 `sx-skeleton` 占位块；点选、加减这类操作调 `tick()` 轻震一下。

### 后台相关

- 后台用微信云开发，说明和部署步骤见 `cloudfunctions/README.md`。`config.js` 的 `cloudEnv` 留空时不走云开发，只存本机。
- 小程序端只调一个云函数 `api`（`utils/cloud.js` 的 `call(action, data)`），数据库集合不对小程序端开放。加接口时在 `cloudfunctions/api/index.js` 的 `actions` 里加，并在 `tools/test-cloud.js` 里补用例。
- 会员、报名、提醒、新活动通知、补给计划统一走 `utils/store.js`：读是同步的（读本机缓存），写返回 Promise；进入小程序时 `store.sync()` 用云端数据覆盖缓存，页面用 `store.onChange()` 订阅后重读。活动数据走 `utils/events.js`。页面不要直接读写存储或调云函数。
- 往期的赞助赛事存在云端（`past_events` 集合），运营在后台增删改，页面经 `utils/events.js` 的 `listPast()` / `refreshPast()` 读。`reference/content/events.json` 的 `past` 是初始的那几场，和 `api/index.js` 的 `PAST_SEED` 是同一份，改一处要改另一处（`npm test` 会核对）。
- 报名可以用积分（活动上的 `cost`）。点报名都先弹一次确认（不用积分的也弹，防止误点占名额，文字是 `events.json` 的 `signupNote.confirm` / `confirmFree`）。会员不能自己取消，运营在名单页取消报名或取消整场活动，退积分并通知：一条站内消息（`inbox` 集合，进小程序时由 `app.js` 的 `showInbox` 弹出），报名时同意了订阅的再发一条订阅消息（「截止时间」一栏填取消的时间）。订阅不能当成报名的条件。`cloudfunctions/api/template.js` 和 `remind/template.js` 是同一份，改一处要改另一处（`npm test` 会核对）。
- 报名（占名额、扣积分、写记录）和取消报名（删记录、放名额、退积分、留消息）各是一个数据库事务（`db.runTransaction`）。事务里只能按 `_id` 操作单条记录，不能用 `where`。
- 事务里读一条可能不存在的记录，用 `api/index.js` 的 `transactionDoc(t, 集合, id)`（不存在返回 `null`，别的错误照抛），不要直接 `doc().get()`，也不要把所有错误都当成不存在。事务里要写的集合先 `ensureCollection`。
- 积分的每一次增减都和它的积分记录在同一个事务里写。后台调积分带操作编号（`operationId`），同一个编号重试只算一次；页面上重试时要用同一个编号。
- 活动的保存、上下架、取消带 `version`：页面把读到时的 `version` 交回去，云端对不上返回 `conflict`，页面保留填好的内容并提示重新读取。新加会改活动的接口照做。
- 报名时间的规则写在两处，改一处要改另一处：云端 `api/index.js` 的 `eventData`（保存时检查）和 `signupClosesAt`（没填结束时间的到活动时间截止），页面 `utils/event-state.js` 的 `eventState`（按钮上显示什么）。`remind/index.js` 里也用同样的截止时间。
- 活动没有结束时间：开始后 24 小时内显示「活动已开始」（不能报名），过了才算「活动已结束」，和「即将开始」列表留一天余量一致（`utils/event-state.js`）。上架着被整场取消的活动（`cancelledPublic`）谁都能看详情，显示「活动已取消」；草稿时取消的不公开。
- 活动详情按 ID 读（`events.fetchEvent`），我的活动走 `events.fetchMyEvents`，不要从「即将开始」的列表里找。列表、详情、积分记录都要分清「正在读、没有、读失败、显示的是旧内容」四种情况，文字在 `reference/content/client-state.json`。
- 没登录时点报名：`pendingAction.setSignup(活动id)` 记下来再去加入页，加入完回到这场活动，由用户再点一次确认，不自动报名扣积分。
- 补给计划保存的是完整结果加公式版本（`fuel-plan.js` 的 `snapshot` 和 `VERSION`）。改了公式要改 `VERSION`；已保存的计划照原样显示，用户改了输入才按新公式重算。
- 首页的赞助赛事只显示往期里 `home` 不是 `false` 的那些。
- 补给计算对没加入会员的人只显示带几支，时间表和排法说明加入后才有。不要把整个功能锁在注册后面，微信不允许要求手机号才能用和手机号无关的功能。
- 时间在云端存时间戳，显示格式统一用 `utils/format.js`。
- 购买渠道：小程序自己不卖东西，`components/shop-entry` 把人带到店铺小程序里对应的商品（首页产品卡片下面、产品详情页底部、「我的」菜单）。文案和各款产品的小程序链接在 `reference/content/shop.json`，链接按产品 id 填；某一款的链接留空，这款就不显示购买入口。
- 运营后台：页面只经过 `utils/admin.js` 调云函数；云函数里 `admin` 开头的接口第一句都是 `await requireAdmin(openid)`，新加的后台接口照做，并在 `tools/test-cloud.js` 的 `adminTests` 里测「普通会员调不通」。后台的文字在 `reference/content/admin.json`。
- 新建活动填到一半的内容会留成草稿（小程序经 `utils/admin.js` 的 `getEventDraft` 等存在本机，电脑端存在浏览器里），下次点「新建活动」摆回来，存成功或点「清空重填」后清掉。新建的表单退出时不拦；编辑已有活动时没保存的修改会丢，退出前要问。电脑端点表单外面的空白处不关表单。
- 报名表：活动上的 `form` 是运营按模块拼的几项（`[{ id, kind, label, hint, required, options }]`，`hint` 是填写说明，可以没有，类型见 `api/index.js` 的 `FORM_KINDS`）。有报名表的活动点报名先进 `signup-form` 页，填的内容和报名一起交（`store.signup` 的 `answers`），在报名的事务里写进报名记录；报名后经 `store.saveAnswers` 改。检查规则写在两处，改一处要改另一处：云端 `cleanAnswers`、页面 `utils/signup-form.js`。保存活动时不带 `form` 的不动已有的报名表（照顾更新前的后台页面）；报名时不带 `answers` 的是旧版小程序，照常报上，之后补填。报名表的文字在 `reference/content/signup-form.json`。
- 现场互动：`interactions` 集合，平时关着没有入口；运营打开后入口跟着活动列表（`events` 接口的 `live`）和活动详情（`event` 接口的 `live`）下发，只放在内存里，不进缓存。大转盘的输赢只在云端 `draw` 里定，页面只按结果转（机会加起来正好 100% 的转盘只放奖品，抽中已发完的改发保底奖，见 `cloudfunctions/README.md`）；谁能参与、次数、奖品数量、领奖码（`draw_codes` 保证同一个互动里不重复）、记录在一个事务里核对和写。网页互动走 `pages/webview`（地址每次按 id 从云端取，不从页面参数里拿）。小程序码的 scene 是互动的 8 位 id，`interact` 页用 `decodeURIComponent(query.scene)` 读。互动的文字在 `reference/content/interact.json`，后台的在 `admin.json` 的 `interact`。
- 用户撤回授权、注销微信：云函数 `wxpush` 经 HTTP 网关收微信的消息推送自动处理（只收安全模式，Token 和 EncodingAESKey 在它的环境变量里）；推送没收到的，运营在电脑端后台的「撤回授权」里贴 OpenID 补（`adminRevokeAuth`）；找客服要求注销的会员，在同一处按会员编号删。说明和配置步骤见 `cloudfunctions/README.md`。撤回手机号只删手机号，撤回昵称只清昵称，会员、积分、报名留着；注销的人全删（`privacy.js` 的 `eraseUser`）。`api/privacy.js` 和 `wxpush/privacy.js` 是同一份，改一处要改另一处（`npm test` 会核对）。新加了按 openid 存东西的集合，要在 `eraseUser` 里一起删，并在 `tools/test-cloud.js` 的 `privacyTests` 里补一项。
- 公告：`settings` 集合里 `_id` 为 `notice` 的那条。从活动「发公告」发出的带 `eventId`，活动结束（开始后 24 小时）、取消或下架后 `bootstrap` 就不下发了，不用运营记着去关（`api/index.js` 的 `noticeEventOver`）；公告页上关掉「活动结束后不再弹」再保存，改成一直弹。
- 站内消息：`inbox` 集合，进小程序时由 `app.js` 的 `showInbox` 弹出。除了取消报名、取消活动时自动写的，运营在电脑端后台「站内消息」里按会员编号或手机号发（`adminSendInbox` 的 `memberNos`、`phones`，手机号在云端对上会员；可以从 .xlsx、CSV 导入，表格在浏览器里读，不引外部库）。同一次发送带操作编号，重试和补人不会让人收到两条。发送记录在 `inbox_sends`，不记发给了谁。不要拿订阅消息的额度发这类通知。
- 「有新活动通知我」除了活动页那个按钮，还在这几处顺带订上（同一个模板，`utils/events.js` 的 `askNewsAlong`、`addNewsAlong`）：加入后会员页的「有新活动时通知你」、报名时的那次订阅（`askSubscribe` 同意了也登记新活动通知）、抽奖那一下（没订阅时先问，同不同意都照常抽）。订阅弹窗只能在点击里最先调，前面不能先等别的接口；手机号授权完成后也弹不出来。不能把订阅当条件，不能换抽奖机会或礼品，领礼品时不问。
- 礼品：`gifts`（礼品）、`gift_codes`（每人一个不同的码）、`gift_grants`（发给了谁）。运营在电脑端后台「礼品」里建、加码、按会员编号或手机号发（可以同时留一条带「去看看」的站内消息，`inbox` 的 `link: 'gifts'`）；会员在 `pages/gifts` 里领（`store.fetchGifts` / `claimGift`），码在领取时才分，分码靠条件更新，不用事务。领礼品不能和订阅消息挂钩（运营规范 2.5.21），礼品页上不放订阅按钮。以后加别的领取方式在礼品的 `claim` 上加。说明见 `cloudfunctions/README.md` 的「礼品」。
- 文字和图片：运营在电脑端后台「文字和图片」里改 content 里的字、换照片和产品图，不用发版本（`settings` 集合里 `_id` 为 `content` 的那条，`adminContent`、`adminSaveText`、`adminSaveImage`）。能改哪些由 `npm run content` 生成在 `cloudfunctions/api/content-catalog.json`，挑法在 `tools/content-catalog.js`：不收 `legal.json`、`admin.json`，不收下划线开头的和 `confirm`、`id`、`key` 这类（`products.json` 里的 `type` 也不收），还没上线的产品详情不收，整句只是一个方括号的不收，句子里的方括号要原样留着。content 里新加给代码认的值（不是给人看的字），要在挑法里排除；代码拿显示的字去对照的（会员页的权益按名称找图标），对照打包进来的原文 `overrides.original(文件名)`，或者也排除（协议那句话的书名号决定打开哪份正文，已排除）。改了 content 要重新上传 `api`。小程序进来时 `bootstrap` 带回改动，`utils/overrides.js` 存在本机、换到 content 上；一条改动只在包里的原文还是它的 `base` 时才用，发版本改了原文，旧改动自动不生效。改动常常在页面、组件加载之后才到，所以 content 里的字和图（包括 `assetUrl` 算出来的地址）不要在模块加载时抄成常量或放进 `Page`/`Component` 的 `data` 定义，要在用的时候现取；已经开着的页面、组件也要跟着换（扫码、点转发卡片直接进来的页面，同步完成前就在屏幕上）：组件和底部导航页用 `overrides.follow(this, 摆数据的函数)`，其他页面在 onLoad 里订阅 `overrides.onChange` 重摆来自 content 的部分，onUnload（组件是 detached）里退订；重摆时不要打断用户正在做的事（填了一半的表、正在转的转盘）。从云端读回来再按 content 整理的数据（活动卡片的默认配图等），整理它的模块（`utils/events.js`）跟着改动重新整理。`tools/test-client-flows.js` 的 `contentEverywhereFlow` 把每句都改一遍、每张图都换一遍，比较「改动早就缓存在手机上」和「所有页面开着时才到」两种情况下每个页面、组件摆出来的样子，新页面、新组件要加进去。换上的图在云存储 `assets/custom/` 下，`assetUrl` 自动换过去。说明见 `cloudfunctions/README.md` 的「文字和图片」。
- 电脑端后台（`web-admin/index.html`）没有微信身份，调的也是 `api`。新加的后台接口要让网页能用，把名字加进 `api/index.js` 的 `WEB_ACTIONS`；不在这个名单里的接口，没有微信身份一律调不通，不要为了省事放宽。改了网页跑 `npm run test:web`。

### 只有真机和审核才会暴露的事

本地预览看不到这些，写新页面、新按钮时逐条过一遍：

- 页面要有 `onShareAppMessage` 和 `navigationBarTitleText`（`npm test` 会检查）。
- 按钮在「现在不能用」的时候点了要有提示，不能没反应（没勾选协议点注册、订阅消息被拒绝后点提醒）。
- 给用户看的地方不能露出方括号占位；没有数据就不显示或显示「—」。
- 调用手机号验证的页面上不能出现「微信」字样和微信的图标。
- 有 `web-view` 的页面自定义导航不生效，`pages/webview` 用微信自带的导航栏；web-view 要配业务域名，个人主体不能用。
- 跳到其他小程序（`navigateToMiniProgram`）必须由点击直接触发，微信会先弹确认；用户点取消时不提示。
- 加到日历（`wx.addPhoneCalendar`，基础库 2.15.0 起）同样只能在点击里直接调，第一次要用户同意日历权限（`scope.addPhoneCalendar`），隐私保护指引里要声明「日历（仅写入）」。按钮在活动详情底栏，报了名、活动还没开始时出现（`utils/events.js` 的 `calendarReady`）；用户点取消不提示，没给权限时说去哪里打开。
- 复制（`wx.setClipboardData`）算隐私接口，小程序后台的用户隐私保护指引里要声明「剪切板」并写上用途（现在用在「我的礼品」复制兑换码和后台复制名单），没声明的话调用报错 112。新加复制的地方，隐私政策第 11 条和后台指引一起改。
- 页面顶部右侧留给微信的胶囊按钮，内容不要伸到那里；有个人信息的页面不让转发。
- 发新版本后靠 `app.js` 的 `watchUpdate` 提示重启；页面路径改了，旧的转发卡片由 `onPageNotFound` 兜到首页。

### 检查

- `npm test`：补给公式测试、content 同步检查、工程自检（`tools/check-project.js`）、云开发测试（`tools/test-cloud.js`）、整体复查时加的测试（`npm run test:audit`）。
- `npm run verify`：`npm test` 加电脑端后台的浏览器测试和包体检查。推到 GitHub 的 PR 会自动跑这一条（`.github/workflows/check.yml`）。本机的 Chromium 不在默认位置时，用环境变量 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指给它。
- `node tools/preview/shot.js --route pages/<页面>/index --compare design/screens/<截图>.png --out out/<名字>.png`：渲染并和设计稿并排对照，逐张看 `out/*-cmp-N.png`。`--do` 可以先调页面方法走到某个状态。
- 预览只是近似，最终以微信开发者工具和真机为准。
