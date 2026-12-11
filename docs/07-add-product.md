# 07 加一款产品

2026-12-10 加的。小程序原来只认两款能量胶，产品页、跳转、购买入口、首页入口卡都写死了这两款。现在改成一份产品目录，加一款产品基本只改 content，不改页面代码。

## 产品目录

`reference/content/products.json` 的 `lineup`（首页「全周期运动产品线」）就是全站唯一的产品清单，`miniprogram/utils/catalog.js` 负责读它：

| 谁在用 | 怎么用 |
|---|---|
| 首页产品线 | 能点开的带箭头，点了进详情 |
| 首页首屏的主图 | 不从目录读，是 `home.json` 的 `hero.slides`：分几组轮流出现，每组是 `{ packs, product }`，`packs` 是图片列表（现在是两款能量胶一组，焕能凝胶、电解质冲饮粉各一组）。写了 `product`（产品 id）的组，主句换成这款详情的 `headline`；没写的用 `hero.headline`。加一款要不要轮上去另定，要的话加一组，在 `pages/home/index.wxss` 里给 `.hm-hero__pack--<组>-<序号>` 写位置，并按那里注释改一轮的时长和每组的延迟（包装和主句两套），`npm test` 会核对 |
| 首页首屏下面的入口卡 | 写了 `pick` 的几款，按数字排（现在是能量胶BASIC、能量胶PRO、焕能凝胶、电解质冲饮粉，横向滑动） |
| 跳转 `go(id)` | 能点开的产品都认，`go('booster-gel')` 这样写 |
| 产品详情页 `pages/product/index?id=` | 打不开的 id（旧链接、还没上线的）显示能量胶BASIC |
| 购买入口 `shop-entry` | `shop.json` 的 `links` 按产品 id 填，填了的出现 |

lineup 里每一条：

| 字段 | 说明 |
|---|---|
| `id` | 产品 id，全站用它认产品。详情内容的键名是它的驼峰写法：`booster-gel` → `boosterGel` |
| `name`、`role`、`image` | 产品线卡片上的款名、一句用途、包装图 |
| `fact` | 可以没有。首屏入口卡上「咖啡因 · 千卡」那一行，两段用「 · 」隔开，分两行显示 |
| `detail` | `true` 而且写了详情内容，才能点开 |
| `pick` | 写了的放在首屏入口卡上，要能点开。写数字（1、2、3…）按数字从小到大排；包装形状和能量胶不一样的，在 `pages/home/index.wxss` 里按 id 调位置和大小（`.hm-pick__pack--<id>`、`.hm-pick__img--<id>`） |

## 详情页

所有产品共用一个页面，骨架固定：首屏 → 四个数字 → 直白卖点 → 成分与原理 → 场景推荐 → 食用方法 → 营养成分表 → 速选对比 → 购买 → 成为会员。

- **首屏**有两种：写了 `flavors`（多个口味）的是两支包装前后摆、可以切换口味（能量胶BASIC）；没写的是一支包装加弧线，`chips` 和 `flavor` 显示成标签（能量胶PRO 和新加的产品）。各款包装的形状不一样，在 `pages/product/index.wxss` 里按 id 微调（`.pd-hero__pack--<id>`、`.pd-hero__img--<id>`）。
- **成分与原理、食用方法**由 `sections` 拼成。每块写 `key`（这一块的名字，同一款里不重复）和 `type`（用哪种模块，没写的用 `key`），页面按 `type` 调用 `pages/product/sections/` 里同名的 template。从第一块 `howTo`、`steps`、`qa` 起算食用方法，排在场景推荐后面。
- **场景推荐**的 `scenes.link` 是底部去补给计算的按钮，没写就不显示。补给计算只算能量胶，新产品不写。
- **速选对比**只在 `compare.columns` 里有的产品上显示，现在是两款能量胶之间二选一。

模块：

| type | 样子 | 内容 | 在哪 |
|---|---|---|---|
| `grid` | 四格 | `eyebrow`、`title`、`sub`（可以没有）、`quad: [{ title, body }]` | `common.wxml`，能量胶PRO 的「85 千卡」 |
| `steps` | 食用步骤，深色，竖线加圆点 | `eyebrow`、`title`、`banner: { image }`（可以没有）、`steps: [{ when, what, qty }]`、`note`（可以没有） | `common.wxml`，能量胶PRO 的食用指南 |
| `qa` | 问答，点开收起 | `eyebrow`、`title`、`items: [{ n, q, a }]` | `common.wxml`，能量胶PRO 的新手吃胶 Q&A |
| `sources` `dualCarb` `density` `caffeine` `electrolytes` `clean` `howTo` | 能量胶BASIC 的雷达图、双碳曲线、柱形图等 | 见 `energyGel.sections` | `basic.wxml` |
| `hbcd` `release` `taste` `ingredients` | 能量胶PRO 的流程、曲线、甜度条、雷达图 | 见 `energyGelPro.sections` | `pro.wxml` |

新产品没有专门的图表时用 `grid`、`steps`、`qa` 拼，不用写页面代码。品牌方给了值得专门画的数据（像能量胶的渗透压、甜度对比），再在 `sections/` 里加一种模块，样式写进 `index.wxss`，在这张表里补一行。模块里拿到的数据是 `{ sec: 这一块, seen, loaded, packImage, qaOpen }`，进场动效用 `id="rv-{{sec.key}}"` 和 `seen[sec.key]`。

## 步骤

1. **产品线**：在 `lineup` 对应的阶段里加一条，加在这个阶段的末尾。后台「文字和图片」改过的字按位置记，插在中间，后面几条的改动会对不上、不再生效。
2. **详情内容**：在 `products.json` 里加一段，键名是 id 的驼峰写法。照 `clearShot` 的占位结构填（填好的样子看 `boosterGel`），文案只用品牌方给的原文，待品牌方确认的说法标 `confirm`。
3. **包装图**：透明底 PNG 放进 `assets/product/`，跑 `npm run cdn` 挑出来上传到云存储。
4. **购买**：店铺链接填进 `shop.json` 的 `links`，键是产品 id。入口卡片上的字（`card.body`）是「前往购买 SPORTSIX」，不限定品类，加产品不用改。
5. **上线**：`detail` 改成 `true`，跑 `npm run content`（后台「文字和图片」里会多出这一款），再跑 `npm test`。工程自检会检查：id 不重复、能点开的都有详情内容、每块的模块都存在、店铺链接的 id 都在目录里。
6. **看样子**：`node tools/preview/shot.js --route pages/product/index --query "id=<id>" --out out/<id>.png`，调首屏包装的位置。没有设计稿的产品，最终以开发者工具和真机为准。
7. **发布**：content 改了要重新上传 `api`（`content-catalog.json` 变了），再发小程序版本。
8. **款名规则**：`CLAUDE.md` 的规则一节里加上新产品的正式款名和简称。

## 不会自动跟着变的

- **分段补给计算**只算两款能量胶。`fuel-plan.js` 里的 `GEL`、`PRO`，云函数 `api` 保存补给计划时只接受 `gel`、`pro`（`savePlan`），补给页和会员页的图例、圆点、格子都是两种样式。新产品要进补给计算，先由品牌方定怎么搭配，再按 `CLAUDE.md` 的做法改公式（先改测试、改 `VERSION`），并补设计。
- **首页**首屏的两支包装、「三个词」、快慢双碳、三个规格讲的是能量胶，换成讲整个品牌的内容由品牌方定，改的是 `home.json`。首页「6 款产品全周期覆盖」是产品线的款数，加了产品要一起改。
- **会员页**加入页上摆的是两款能量胶的包装（`pages/me/index.js`）。

## 焕能凝胶、电解质冲饮粉、CLEAR SHOT

2026-12-10 项目方给了焕能凝胶和电解质冲饮粉的品牌中文详情图，说没有更多资料，按这些来。文案照图上的原文摘，只按 `CLAUDE.md` 的规则改了量词（「包」「条」改成「支」）和 kcal（正文写千卡）。资料里对不上的地方没有照抄，记在各段的 `_note` 和 `confirm` 里。2026-12-11 项目方又给了焕能凝胶的英文产品资料（SPORTSIX Product Overview）、冲饮粉的韩文包装照片和产品说明书（상품기술서），定了款名按产品目录里现在的写：焕能凝胶的配料、食品类型按英文资料译，营养表补上烟酸；冲饮粉配料后面补了按韩文包装译的「可能混入……」，卖点 02 的「体液浓度」按产品说明书改成「汗液浓度」。译法和取舍项目方让开发按资料判断，已经定下，理由记在各段的 `_note` 里；两款的功效说法项目方说合规没问题。

**焕能凝胶**（`boosterGel`，已上线）：首屏一支吸嘴袋；中段是资料的 POINT.01 到 POINT.04，都用四格 `grid`；「使用建议」的四种情况放在场景推荐（只有一句，没有说明，组件不摆空的说明）；食用方法用 `steps`。资料里没有问答，没放 `qa`。

**电解质冲饮粉**（`hydrationMix`，已上线）：和 CLEAR SHOT 电解质活力饮不是同一款（冲饮粉是 3g 粉末、蜜桃味，CLEAR SHOT 是 20mL 液体、西柚味）。项目方确认是新加的一款，不替换 CLEAR SHOT。放在产品线「运动后」的最后（资料的产品线图上，冲饮粉在运动中和运动后两栏），首页的款数跟着改成 6。中段是资料的 POINT.01 到 POINT.04，都用四格 `grid`；「这样喝」的四种情况放在场景推荐；冲调方法用 `steps`；配料照资料的原材料表放在营养成分表下面。包装图 `assets/product/hydration-mix.png` 是从资料里白底的那张抠的透明底（高 900px），首屏长条的位置在 `.pd-hero__pack--hydration-mix`，名字 6 个字，左边的字已经放宽到一行摆得下。

**CLEAR SHOT**（`clearShot`）：电解质活力饮，项目方说 2026-12-10 还没开卖，先留在产品线上不能点开。还是方括号占位，`detail` 是 `false`。品牌方的英文产品介绍（NUCARE SPORTSIX Introduction，2026.02）里有它的卖点、规格、用法和配料，可以拿来核对，中文文案还是要等品牌方给。开卖前等品牌方给：

1. 首屏的标签、两行标题、特点标签、口味。
2. 四个数字。
3. 一句话定位和三条卖点。
4. 成分与原理（四格）的标题和四项。
5. 三个使用场景。
6. 食用方法：什么时候喝、喝多少、要不要配水。
7. 中文营养成分表和规格。
8. 功效说法的合规意见。
9. 店铺链接。

款名按产品目录里现在的「CLEAR SHOT 电解质活力饮」，地方小时简写 CLEAR SHOT（2026-12-11 定）。

CLEAR SHOT 的款名开头是英文，首屏大标题会折成三行，开卖时再定标题怎么排。

## 以后

- 产品多到七八款以上，可以加一个「全部产品」页，按运动前、中、后或者品类列出来，读的还是这份目录。
- 想在后台上新品、不发版本：模块化以后，新产品的详情只是一段 content，把产品目录和详情挪到云端（像往期赛事那样存一个集合），页面改成读云端的，包装图走现有的「文字和图片」上传。
