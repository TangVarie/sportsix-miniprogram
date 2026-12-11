// 由 tools/sync-content.js 从 reference/content/products.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('products', {
  "_note": "文案取自 SPORTSIX 电商详情页、折页和《SPORTSIX产品介绍文档（教练版）》。keyPoints、scenes、compare 三块来自教练版文档：点名其他品牌的对比没有收录，绝对化和医疗化的用词改成了平实说法，功效说法照原文保留并标 confirm。标 confirm 的条目上线前需要品牌方确认。产品款名统一用「能量胶」「能量胶PRO」，不用颜色区分。lineup 是全站的产品目录（miniprogram/utils/catalog.js）：首页产品线、首屏入口卡、跳转、详情页、购买入口都从这里读。每款的详情内容在本文件里，键名是 id 的驼峰写法（booster-gel → boosterGel）；detail 为 true 且有详情内容才能点开；pick 为 true 的放在首页首屏下面的入口卡上。加一款产品见 docs/07-add-product.md。",
  "lineup": [
    {
      "stage": "运动前", "stageEn": "BEFORE",
      "products": [
        { "id": "booster-gel", "name": "焕能凝胶", "role": "体能激活", "image": "assets/product/booster-gel.png", "detail": true, "fact": "2000mg 精氨酸 · 64 千卡", "pick": 3 },
        { "id": "clear-shot", "name": "CLEAR SHOT 电解质活力饮", "role": "电解质调节 · 运动前、运动后", "image": "assets/product/clear-shot.png", "detail": false }
      ]
    },
    {
      "stage": "运动中", "stageEn": "DURING",
      "products": [
        { "id": "energy-gel", "name": "能量胶BASIC", "role": "赛中补给 · 青葡萄味 / 桃子味", "fact": "45mg 咖啡因 · 120 千卡", "image": "assets/product/energy-gel-grape-v2.png", "detail": true, "pick": 1 },
        { "id": "energy-gel-pro", "name": "能量胶PRO", "role": "赛中补给 · 菠萝味", "fact": "0 咖啡因 · 85 千卡", "image": "assets/product/energy-gel-pro-pineapple-v2.png", "detail": true, "pick": 2 }
      ]
    },
    {
      "stage": "运动后", "stageEn": "AFTER",
      "products": [
        { "id": "revital-drink", "name": "REVITAL DRINK 焕活复原饮品", "role": "赛后恢复", "image": "assets/product/revital-drink.png", "detail": false },
        { "id": "hydration-mix", "name": "电解质冲饮粉", "role": "电解质调节 · 运动中、运动后", "image": "assets/product/hydration-mix.png", "detail": true, "fact": "4 大电解质 · 9 千卡", "pick": 4 }
      ]
    }
  ],
  "compare": {
    "_note": "产品速选对比，两款详情页底部共用，当前产品一列加粗。",
    "eyebrow": "QUICK PICK", "title": "产品速选对比",
    "columns": [
      { "id": "energy-gel", "name": "能量胶BASIC", "image": "assets/product/energy-gel-grape-v2.png" },
      { "id": "energy-gel-pro", "name": "能量胶PRO", "image": "assets/product/energy-gel-pro-pineapple-v2.png" }
    ],
    "rows": [
      {"label": "一句话定位", "energyGel": "高能续航 + 天然提神", "energyGelPro": "极速排空 + 护胃抗损"},
      {"label": "规格与热量", "energyGel": "45g / 120 kcal", "energyGelPro": "45g / 85 kcal"},
      {"label": "能量密度", "energyGel": "2.67 kcal/g", "energyGelPro": "1.89 kcal/g"},
      {"label": "碳水方案", "energyGel": "麦芽糊精 + 帕拉金糖", "energyGelPro": "HBCD + 麦芽糊精 + 果糖"},
      {"label": "渗透压", "energyGel": "等渗，水感良好，甜度适中", "energyGelPro": "超低渗，胃排空快"},
      {"label": "功能复方", "energyGel": "瓜拉纳咖啡因 + VB3 + 氨基酸", "energyGelPro": "谷氨酰胺 + 精氨酸 + 胶原蛋白肽 + BCAA"},
      {"label": "口感", "energyGel": "顺滑果汁感，清爽不齁甜、不糊喉咙", "energyGelPro": "近似水感果冻，易下咽"},
      {"label": "咖啡因", "energyGel": "约 45mg / 支", "energyGelPro": "0 咖啡因，晚课 / 敏感人群友好"}
    ]
  },
  "energyGel": {
    "id": "energy-gel",
    "name": "能量胶BASIC",
    "tag": "运动中 · 赛中补给",
    "headline": ["长距离不撞墙", "SPORTSIX 双碳能量胶"],
    "flavors": [
      { "key": "grape", "label": "青葡萄味", "image": "assets/product/energy-gel-grape-v2.png" },
      { "key": "peach", "label": "桃子味", "image": "assets/product/energy-gel-peach-v2.png" }
    ],
    "positioning": "高能续航 + 天然提神",
    "keyPoints": {
      "eyebrow": "KEY POINTS",
      "items": [
        {"n": "01", "title": "能量超顶且“不倒糖”", "body": "一支 45g 就有 120 千卡。采用缓释帕拉金糖，血糖像平原一样稳定，不容易出现“刚吃完很猛、20 分钟后突然虚脱”的情况。"},
        {"n": "02", "title": "温和提神不心慌", "body": "提取自天然瓜拉纳，比人工合成咖啡因起效更柔和、持续时间更长。"},
        {"n": "03", "title": "告别“糊嘴与齁甜”", "body": "水感果汁质地，单手撕开吸一口就能咽下，跑动中不需要停下来找水稀释。"}
      ]
    },
    "scenes": {
      "eyebrow": "SCENES", "title": "场景推荐", "link": { "label": "分段补给计算", "to": "fuel" },
      "items": [
        {"title": "Hyrox 赛场", "body": "比赛开始前 15~20 分钟喝 1 支，或者在赛程过半时补 1 支。高心率动作转换中迅速唤醒神经，为后半程提供扎实体能底气。"},
        {"title": "公路 / 山地骑行", "body": "集团巡航或上坡攻坚时，骑行途中单手持把即可无阻力吸入，高热量密度无需在骑行服后兜塞满大包小包。"},
        {"title": "越野跑日常拉练 / 半程前段", "body": "适合起跑前及赛程前 30 公里作为主力快碳来源，维持输出功率稳定。"}
      ],
      "_note": "教练版原文写的是「第4站划船/滑雪机转折点」「后半程推雪橇与波比跳」，与 HYROX 的固定站序不符，这里改成了「赛程过半时」「后半程」。2026-12-11 项目方说可以保留，照现在的上线"
    },
    "facts": [
      { "value": "45", "unit": "g", "label": "大容量" },
      { "value": "45", "unit": "mg", "label": "温和咖啡因" },
      { "value": "30", "unit": "g", "label": "快慢碳水" },
      { "value": "120", "unit": "kcal", "label": "每支能量" }
    ],
    "sections": [
      {
        "key": "sources", "eyebrow": "5 SOURCES", "title": "5 维能量方案", "sub": "终结耐力短板",
        "graphic": "assets/graphics/radar-5-sources.svg",
        "items": ["一水结晶葡萄糖", "玉米糖浆", "天然植物咖啡因", "帕拉金糖", "麦芽糊精"]
      },
      {
        "key": "dualCarb", "eyebrow": "DUAL CARB", "title": ["快慢双碳", "告别能量过山车"],
        "body": "即时补能 + 长效续航双向兼顾，长距离耐力运动不掉速、不撞墙。",
        "graphic": "assets/graphics/chart-pace.svg",
        "legend": ["SPORTSIX 复配：麦芽糊精 + 帕拉金糖，更稳定", "其他胶：只有单糖，波动大"],
        "footnote": "马拉松 30KM 前后配速稳定性对比，曲线为示意。食用 2 支 SPORTSIX 能量胶BASIC。数据参考自《International Journal of Sport Nutrition and Exercise Metabolism》发表的《Improved Marathon Performance by In-Race Nutritional Strategy Intervention》研究论文。",
        "_note": "是否在小程序引用这项研究。2026-12-11 项目方说可以保留，照现在的上线"
      },
      {
        "key": "density", "eyebrow": "ENERGY DENSITY", "title": "高配比能量胶", "sub": "高碳水储备，续航更持久",
        "highlight": { "label": "单位能量提升约", "value": "11%" },
        "bars": [
          { "label": "常规补水型水胶", "value": 481 },
          { "label": "其他能量胶", "value": 1004 },
          { "label": "SPORTSIX BASIC", "value": 1115, "highlight": true }
        ],
        "footnote": "单位：KJ/100g。水胶、市面上其他能量胶数据来源市场某品牌，增长幅度来源于 SPORTSIX。"
      },
      {
        "key": "caffeine", "eyebrow": "CAFFEINE", "title": ["45mg 轻咖啡因", "稳状态冲 PB"],
        "body": "瓜拉纳提取物的植物来源咖啡因，每包含有 45mg。",
        "bars": [
          { "label": "美式咖啡", "sub": "（规格不一）", "value": 125, "unit": "mg" },
          { "label": "罐装咖啡", "sub": "（200ml）", "value": 118, "unit": "mg" },
          { "label": "BASIC", "sub": "（2 支）", "value": 90, "unit": "mg", "highlight": true },
          { "label": "BASIC", "sub": "（1 支）", "value": 45, "unit": "mg", "highlight": true }
        ],
        "note": "每运动 30 分钟补充 1 支，1 小时最多 2 支，避免咖啡因叠加心慌。",
        "footnote": "按食品分类的咖啡因平均含量。出处：食品药品安全部。"
      },
      {
        "key": "electrolytes", "eyebrow": "ELECTROLYTES", "title": "钠钾同补的电解质", "sub": "缓解高温肌肉不适",
        "compare": {
          "columns": ["其他胶", "SPORTSIX BASIC"],
          "rows": [
            { "item": "电解质构成", "other": "单一钠元素", "ours": "钠 + 钾 + 柠檬酸钠复配，添加 VB3" },
            { "item": "补给方式", "other": "只补细胞外盐分，钾持续缺失", "ours": "细胞内 + 细胞外，两头都补" },
            { "item": "高温长跑表现", "other": "电解质配比不全，失衡概率偏高", "ours": "贴合汗液流失结构，长效稳定肌肉状态" }
          ]
        },
        "_note": "「缓解高温肌肉不适」属于功效说法，2026-12-11 项目方说合规没问题"
      },
      {
        "key": "clean", "eyebrow": "CLEAN LABEL", "title": ["全球甄选进口原料", "口感清爽不齁腻"],
        "zero": ["人工色素", "反式脂肪", "防腐剂", "人工甜味剂"],
        "body": "拒绝人参 / 灵芝等冗余添加。青葡萄款采用智利进口青葡萄浓缩汁，桃子款采用以色列进口桃子浓缩汁。"
      },
      {
        "key": "howTo", "eyebrow": "HOW TO FUEL", "title": "科学补给，续航更稳", "sub": "科学分段补给参考 · 马拉松赛中适配",
        "banner": { "image": "assets/photos/web/race-motion-blur.jpg", "eyebrow": "EVERY 30 MIN", "title": "每运动 30 分钟补充 1 支" },
        "timeline": [
          { "label": "补充 1 支", "minutes": 30 },
          { "label": "累计 2 支", "minutes": 60 },
          { "label": "累计 3 支", "minutes": 90 }
        ],
        "timelineNote": "可根据个人体能、出汗量灵活微调补给节奏。",
        "race": {
          "title": "比赛时怎么吃", "rule": "每运动 30 分钟补充 1 支",
          "rows": [
            { "k": "赛前", "v": "肠胃适应人群起跑前 15 分钟可吃半支打底" },
            { "k": "赛中", "v": "每 30 分钟补充 1 支" },
            { "k": "赛后", "v": "高强度完赛 30 分钟内按需补充，快速恢复体能" }
          ]
        },
        "training": {
          "title": "训练时怎么吃", "rule": "满足任一情况补充 1 支",
          "rows": ["单次跑步距离 ＞ 10km", "单次运动时长 ＞ 60 分钟", "高强度间歇 / 爬坡训练 ＞ 30–40 分钟", "90 分钟以上长距离拉练，每 30 分钟定时补充"]
        },
        "footnote": "初次食用建议先吃半支适应肠胃。咖啡因敏感者减量食用。"
      }
    ],
    "nutrition": {
      "per": "每份 45g",
      "rows": [["能量", "120 千卡"], ["碳水化合物", "30 g"], ["糖类", "9 g"], ["钠", "20 mg"], ["脂肪", "0 g"]],
      "footnote": "规格：360 克（45 克 / 支 × 8 支）。食品类型：混合饮料。"
    },
    "crossLink": { "to": "energy-gel-pro", "title": "能量胶PRO", "sub": "0 咖啡因 · 菠萝味" }
  },
  "energyGelPro": {
    "id": "energy-gel-pro",
    "name": "能量胶PRO",
    "tag": "运动中 · 赛中补给",
    "headline": ["重新定义“零负担”能量胶", "长跑不胀肚，夜跑不失眠"],
    "chips": ["缓释", "超低渗", "HBCD"],
    "flavor": "菠萝味",
    "image": "assets/product/energy-gel-pro-pineapple-v2.png",
    "positioning": "极速排空 + 护胃抗损",
    "keyPoints": {
      "eyebrow": "KEY POINTS",
      "items": [
        {"n": "01", "title": "“秒排空”，胃里不晃荡", "body": "采用 HBCD（高支链环状糊精），分子超大、渗透压极低，像喝清水一样迅速穿过胃部进入肠道，跑步跳跃时胃里没有“水晃荡”和胀气感。"},
        {"n": "02", "title": "边跑边修护肠道与关节", "body": "额外添加了谷氨酰胺（防止高温剧烈运动下的肠道黏膜痉挛反胃）与小分子胶原蛋白肽 + BCAA（缓冲下坡冲坠对膝盖软骨与韧带的微损伤）。"},
        {"n": "03", "title": "纯 0 咖啡因，不抢心率", "body": "不含咖啡因，晚上训练吃完也不影响睡眠。"}
      ],
      "_note": "「护胃抗损」「修护肠道与关节」「防止…肠道黏膜痉挛反胃」「缓冲…微损伤」属于功效说法，2026-12-11 项目方说合规没问题"
    },
    "scenes": {
      "eyebrow": "SCENES", "title": "场景推荐", "link": { "label": "分段补给计算", "to": "fuel" },
      "items": [
        {"title": "越野跑 50km+ 后半程 / 夜赛", "body": "越野跑后程由于脱水、高温，很多跑者肠胃罢工、“闻到甜味就恶心甚至呕吐”。此时能量胶PRO 更容易顺畅吞入。"},
        {"title": "Hyrox 晚间大强度团课", "body": "下班后 19:00-21:00 上高强度大课，既需要快速供能，又怕摄入咖啡因导致整夜失眠，可以选能量胶PRO。"},
        {"title": "长距离下坡与多日耐力挑战", "body": "连续高落差下坡肌肉离心收缩剧烈时，胶原蛋白肽与多种氨基酸能直接在行进间延缓肌肉与结缔组织损伤。"}
      ],
      "_note": "「延缓肌肉与结缔组织损伤」属于功效说法，2026-12-11 项目方说合规没问题"
    },
    "facts": [
      { "value": "0", "unit": "", "label": "咖啡因" },
      { "value": "-26", "unit": "%", "label": "甜度，相比 BASIC" },
      { "value": "85", "unit": "kcal", "label": "每支能量" },
      { "value": "21", "unit": "g", "label": "优质碳水" }
    ],
    "sections": [
      {
        "key": "hbcd", "eyebrow": "HBCD", "title": ["排空快，吸收慢", "肠胃负担小"],
        "body": "HBCD（高支链环状糊精）被称为“高分子循环型糊精”的碳水化合物成分，是运动员良好的能量来源。",
        "trio": [
          { "title": "快排空", "body": "胃里不积食，长距离无“坠重感”" },
          { "title": "慢吸收", "body": "像打点滴一样匀速供能，拒绝血糖骤升骤降" },
          { "title": "强实证", "body": "有效降低疲劳值，加速赛后恢复" }
        ],
        "flow": [
          { "n": "01", "title": "摄入 HBCD" },
          { "n": "02", "small": "通过低渗透压快速从上部排出", "title": "快速清空胃部，缓解饱胀感" },
          { "n": "03", "small": "通过 α-(1,6) 结合缓慢消化", "title": "长时间提供能量" },
          { "n": "04", "small": "运动所需", "title": "快速且持久地提供健康能量" }
        ],
        "footnote": "此为原料说明，非产品本身。胃排空提速来源于《高支链环状糊精（HBCD）及其对运动员运动表现的增效作用简要综述》。",
        "_note": "「肠胃救星」「降低疲劳值」「加速赛后恢复」属于功效说法，2026-12-11 项目方说合规没问题"
      },
      {
        "key": "release", "eyebrow": "RELEASE", "title": "吸收集中，还是持续释放",
        "columns": [
          { "label": "其他胶", "title": "吸收集中", "body": ["血糖波动大", "肠胃易不适"], "graphic": "assets/graphics/chart-absorb-spike.svg" },
          { "label": "SPORTSIX 能量胶PRO", "title": "持续释放", "body": ["供能更稳定", "降低疲劳感"], "graphic": "assets/graphics/chart-absorb-steady.svg", "highlight": true }
        ],
        "footnote": "曲线为示意。来源于《高支链环状糊精（HBCD）及其对运动员运动表现的增效作用简要综述》。"
      },
      {
        "key": "taste", "eyebrow": "TASTE", "title": ["菠萝水感胶", "清爽到忘记它的存在"],
        "points": [
          { "title": "0 咖啡因 · 全时段友好", "body": "专为咖啡因敏感体质、夜跑党、青少年运动员打造。提神靠自己，补能交给我。" },
          { "title": "降甜 26% · 顺滑不糊喉", "body": "菠萝酸甜口，水感凝胶质地，高强度颠簸中食用也不呛喉，无糖渣残留。" }
        ],
        "bars": [
          { "label": "能量胶PRO", "value": 44, "unit": "Brix", "highlight": true },
          { "label": "能量胶BASIC", "value": 60, "unit": "Brix" }
        ]
      },
      {
        "key": "lean", "type": "grid", "eyebrow": "85 KCAL", "title": "85 千卡的精致补给", "sub": "拒绝无效填充，只留有效能量",
        "quad": [
          { "title": "21g 优质碳水", "body": "持久续航" },
          { "title": "8g 轻糖", "body": "减少身体负担" },
          { "title": "BCAA / 精氨酸", "body": "补糖、抗疲劳、肌肉保护" },
          { "title": "电解质钠", "body": "预防长距离抽筋" }
        ],
        "_note": "「抗疲劳」「肌肉保护」「预防长距离抽筋」属于功效说法，2026-12-11 项目方说合规没问题"
      },
      {
        "key": "ingredients", "eyebrow": "6 INGREDIENTS", "title": "SPORTSIX 精心严选", "sub": "为运动而生的 6 种协同原料",
        "graphic": "assets/graphics/radar-6-ingredients.svg",
        "items": ["胶原蛋白", "脯氨酸", "丙氨酸", "谷氨酰胺", "支链氨基酸", "精氨酸"]
      },
      {
        "key": "guide", "type": "steps", "eyebrow": "RACE DAY", "title": "食用指南",
        "banner": { "image": "assets/photos/web/marathon-aerial.jpg" },
        "steps": [
          { "when": "赛前 30 分钟", "what": "打底储备", "qty": "1 支" },
          { "when": "第 20 分钟", "what": "缓释续航", "qty": "1 支" },
          { "when": "每 20 分钟", "what": "HBCD 稳血糖", "qty": "1 支" },
          { "when": "最后 15 分钟", "what": "不用再补", "qty": "" },
          { "when": "完赛" }
        ],
        "note": "按比赛每小时约 60g 碳水排，一支能量胶PRO 含 21g。训练强度低，可以隔 30 到 40 分钟 1 支。能量胶PRO 不含咖啡因，全天都能补。",
        "_noteGuide": "节奏和分段补给计算一致（reference/fuel-plan.js）：赛前 30 分钟 1 支，赛中按每小时 60g 碳水，21g 一支就是每 20 分钟 1 支，结束前 15 分钟不再安排。原来写的是「开赛 1 支、40~60min、60~90min，赛中 45 分钟 1 支」，和计算结果对不上。"
      },
      {
        "key": "qa", "eyebrow": "Q&A", "title": "新手吃胶 Q&A",
        "items": [
          { "n": "01", "q": "第一次吃，肠胃会不会抗议？", "a": "HBCD 本身比葡萄糖 / 麦芽糊精温和，建议首次长距离前用一次 LSD（长距离慢跑）试胶。" },
          { "n": "02", "q": "要不要配水？", "a": "PRO 是 44Brix 水感凝胶，不需要配水。" },
          { "n": "03", "q": "和 BASIC 怎么搭？", "a": "白天比赛用含咖啡因的 BASIC 提神。夜跑、咖啡因敏感、下午比赛怕失眠，用 0 咖啡因的 PRO。也可以前半程用 BASIC，后半程换 PRO。" },
          { "n": "04", "q": "一场全马带几支够？", "a": "看完赛时间。4 小时左右完赛，按补给计算是 9 支上下，赛前 1 支，前半程每 30 分钟 1 支 BASIC，后半程每 20 分钟 1 支 PRO。跑得快就少带。自己的情况用分段补给计算排一遍。" },
          {"n": "05", "q": "运动时容易反酸、拉肚子，能吃能量胶吗？", "a": "可以选能量胶PRO。它用的是极低渗透压的 HBCD，还加了谷氨酰胺，喝进胃里负担小。"}
        ]
      }
    ],
    "nutrition": {
      "per": "每份 45g",
      "rows": [["能量", "85 千卡"], ["碳水化合物", "21 g"], ["糖类", "8 g"], ["钠", "25 mg"], ["脂肪", "0 g"], ["蛋白质", "0 g"]],
      "footnote": "规格：总重 270g（45g × 6 支）。食品类型：混合饮料。"
    },
    "crossLink": { "to": "energy-gel", "title": "能量胶BASIC", "sub": "45mg 咖啡因 · 青葡萄味 / 桃子味" }
  },
  "boosterGel": {
    "_note": "焕能凝胶。文案取自项目方给的中文详情图，量词按项目规则把「包」改成「支」。首屏是一支包装加弧线（和能量胶PRO 一样）；中段的 POINT.01 到 POINT.04 用通用四格 grid，使用建议放在场景推荐，食用方法用 steps。资料里没有问答，没放 qa。不在产品速选对比里，scenes 不带 link（补给计算只算能量胶）。功效说法（「降低乳酸堆积」「缓解运动疲劳感」）2026-12-11 项目方说合规没问题。",
    "id": "booster-gel",
    "name": "焕能凝胶",
    "tag": "运动前 · 体能激活",
    "headline": ["运动前 30 分钟补充", "告别赛前血糖“过山车”"],
    "chips": ["低渗缓释", "帕拉金糖", "精氨酸 + 牛磺酸"],
    "flavor": "苹果风味",
    "image": "assets/product/booster-gel.png",
    "positioning": "充实能量 + 补充活力",
    "keyPoints": {
      "eyebrow": "KEY POINTS",
      "items": [
        {"n": "01", "title": "优质帕拉金糖（ISO）", "body": "缓慢分解持续供能，运动前储备扎实能量，避免能量骤升骤降。"},
        {"n": "02", "title": "精氨酸 + 牛磺酸", "body": "降低乳酸堆积，缓解运动疲劳感。"},
        {"n": "03", "title": "复配 B 族维生素", "body": "深度参与能量代谢，100% 满足每日所需摄入量。"}
      ]
    },
    "scenes": {
      "eyebrow": "SCENES",
      "title": "使用建议",
      "items": [
        {"title": "运动前有明显的疲劳感时", "body": ""},
        {"title": "运动前肠胃负担大，却需要补充能量时", "body": ""},
        {"title": "计划骑行或长时间运动时", "body": ""},
        {"title": "需要一款同时补充活力与能量的运动补给时", "body": ""}
      ]
    },
    "facts": [
      {"value": "30", "unit": "min", "label": "运动前补充"},
      {"value": "64", "unit": "kcal", "label": "每支能量"},
      {"value": "2000", "unit": "mg", "label": "精氨酸"},
      {"value": "1000", "unit": "mg", "label": "牛磺酸"}
    ],
    "sections": [
      {
        "key": "slow",
        "type": "grid",
        "eyebrow": "POINT.01",
        "title": "平稳慢升糖",
        "sub": "含有能够持续供应能量的帕拉金糖",
        "quad": [
          {"title": "平稳 · 低渗缓释", "body": "避免血糖剧烈波动导致的状态起伏"},
          {"title": "扎实 · 能量储备", "body": "推荐运动前 30 分钟服用，储存运动所需的扎实能量"},
          {"title": "缓慢分解", "body": "以 1/5 的速度分解，使能量逐渐上升，长时间维持"},
          {"title": "长效供能", "body": "运动前储备扎实能量，避免能量骤升骤降"}
        ],
        "_note": "「以 1/5 的速度分解」资料后面的注释被截掉了（帕拉金糖一般是和蔗糖比）。2026-12-11 项目方让开发判断，照资料原样留着，没有自己补比较对象"
      },
      {
        "key": "energyUp",
        "type": "grid",
        "eyebrow": "POINT.02",
        "title": "精氨酸 + 牛磺酸配方",
        "sub": "每支含 2000mg 精氨酸与 1000mg 牛磺酸，降低乳酸堆积，缓解前期运动疲劳感",
        "quad": [
          {"title": "精氨酸 2,000mg", "body": "100% 韩国产精氨酸，每支保证含有 2,000mg"},
          {"title": "牛磺酸 1,000mg", "body": "能量助推牛磺酸，每支保证含有 1,000mg"},
          {"title": "精氨酸", "body": "构成身体的 20 种氨基酸之一，生成一氧化氮（NO），在蛋白质合成和抗氧化方面发挥重要作用"},
          {"title": "牛磺酸", "body": "构成身体的器官和骨骼肌中高浓度存在的成分，主要用作能量饮料的主要成分"}
        ]
      },
      {
        "key": "easy",
        "type": "grid",
        "eyebrow": "POINT.03",
        "title": "开袋即饮，独立包装携带便捷",
        "sub": "口感与风味并存，补充无负担",
        "quad": [
          {"title": "苹果风味", "body": "精选优质浓缩果汁原料调配"},
          {"title": "水凝胶剂型", "body": "口感清爽，无需水即可简便食用"}
        ]
      },
      {
        "key": "formula",
        "type": "grid",
        "eyebrow": "POINT.04",
        "title": "该加则加，该减则减",
        "quad": [
          {"title": "添加", "body": "维生素 B2（RDA 100%）、烟酸（RDA 100%）、氨基酸"},
          {"title": "减少", "body": "二氧化硅、阿斯巴甜、咖啡因 / 甲基纤维素、硬脂酸"}
        ],
        "_note": "资料的「添加」里还有「水蜜桃果汁提取物」，英文产品资料的配料里没有桃，有的是西瓜浓缩汁（Watermelon concentrate），像是译错了，不放。RDA% 指每日营养成分基准值的比例"
      },
      {
        "key": "usage",
        "type": "steps",
        "eyebrow": "BEFORE",
        "title": "食用方法",
        "steps": [
          {"when": "运动前", "what": "储备扎实能量", "qty": "1 支"}
        ],
        "note": "推荐运动前 30 分钟服用，1 次 1 支。开袋即饮，无需水即可简便食用。"
      }
    ],
    "nutrition": {
      "per": "每支 60g",
      "rows": [
        ["能量", "64 千卡"],
        ["碳水化合物", "16 g"],
        ["糖类", "9 g"],
        ["赤藓糖醇", "3 g"],
        ["蛋白质", "3 g"],
        ["钠", "10 mg"],
        ["脂肪", "0 g"],
        ["维生素 B2", "1.4 mg"],
        ["维生素 B6", "1.5 mg"],
        ["烟酸", "15 mg NE"]
      ],
      "footnote": "规格：总内容量 600g（60g × 10 支）。食品类型：糖果（水凝胶）。配料：纯净水、帕拉金糖-S（水、白砂糖）、赤藓糖醇、L-精氨酸、增稠剂、牛磺酸、红参浓缩液、菠萝浓缩汁（菠萝）、苹果浓缩汁（苹果）、食用香精（能量饮料风味）、柠檬酸、瓜尔胶、氯化钠、烟酰胺、氯化钾、复合氨基酸、西瓜浓缩汁、维生素 B6、维生素 B2。",
      "_note": "配料和食品类型按英文产品资料（SPORTSIX Product Overview）的 Ingredients、Type/Texture 译。2026-12-11 项目方让开发判断，定下来的：「帕拉金糖-S」「复合氨基酸」（原文 Aminomix）照现在的译法；红参照配料原样列出；资料营养表里写成「维生素B12 15mg NE」的一行按烟酸放（英文配料里有烟酰胺、没有 B12，mg NE 是烟酸的单位，和 POINT.04 的「烟酸 RDA 100%」对得上）；每 100g 那一列和每支的数对不上，只用每支的；盒子上印的整盒 625 kcal 和每支 64 千卡乘 10 支的 640 对不上，页面不写整盒能量"
    }
  },
  "clearShot": {
    "_note": "还没上线：中文资料到之前，下面全是方括号占位。资料到了按占位填（文案只用品牌方给的原文），填完把 lineup 里这一款的 detail 改成 true，就能从首页产品线点进来。首屏是一支包装加弧线（和能量胶PRO 一样），有 chips 和 flavor 就显示成标签；中段用通用模块拼：grid 四格、steps 食用步骤（可以带 banner 照片）、qa 问答，写法见 miniprogram/pages/product/sections/common.wxml，哪块不要就删掉。scenes 不带 link（补给计算只算能量胶）。不在产品速选对比里。步骤见 docs/07-add-product.md。",
    "confirm": "款名按产品目录里现在的「CLEAR SHOT 电解质活力饮」，地方小时简写 CLEAR SHOT（2026-12-11 定）。包装（韩文）上能看到：西柚味，20mL，30 千卡；只作核对用，不能直接当中文文案。英文产品资料（NUCARE SPORTSIX Introduction，2026.02）里有卖点、规格、用法和配料，开卖时也可以拿来核对。电解质相关的功效说法要过合规。款名开头是英文，首屏大标题会折成几行，开卖时再定标题怎么排",
    "id": "clear-shot",
    "name": "CLEAR SHOT 电解质活力饮",
    "tag": "[标签]",
    "headline": ["[标题第一行]", "[标题第二行]"],
    "chips": ["[特点一]", "[特点二]"],
    "flavor": "[口味]",
    "image": "assets/product/clear-shot.png",
    "positioning": "[一句话定位]",
    "keyPoints": {
      "eyebrow": "KEY POINTS",
      "items": [
        {"n": "01", "title": "[卖点一]", "body": "[卖点一的说明]"},
        {"n": "02", "title": "[卖点二]", "body": "[卖点二的说明]"},
        {"n": "03", "title": "[卖点三]", "body": "[卖点三的说明]"}
      ]
    },
    "scenes": {
      "eyebrow": "SCENES",
      "title": "场景推荐",
      "items": [
        {"title": "[场景一]", "body": "[场景一的说明]"},
        {"title": "[场景二]", "body": "[场景二的说明]"},
        {"title": "[场景三]", "body": "[场景三的说明]"}
      ]
    },
    "facts": [
      {"value": "[数字一]", "unit": "", "label": "[数字一的说明]"},
      {"value": "[数字二]", "unit": "", "label": "[数字二的说明]"},
      {"value": "[数字三]", "unit": "", "label": "[数字三的说明]"},
      {"value": "[数字四]", "unit": "", "label": "[数字四的说明]"}
    ],
    "sections": [
      {
        "key": "points",
        "type": "grid",
        "eyebrow": "[英文小标签]",
        "title": "[成分与原理的标题]",
        "sub": "[一句说明]",
        "quad": [
          {"title": "[成分一]", "body": "[成分一的作用]"},
          {"title": "[成分二]", "body": "[成分二的作用]"},
          {"title": "[成分三]", "body": "[成分三的作用]"},
          {"title": "[成分四]", "body": "[成分四的作用]"}
        ]
      },
      {
        "key": "usage",
        "type": "steps",
        "eyebrow": "[英文小标签]",
        "title": "[食用方法的标题]",
        "steps": [
          {"when": "[什么时候一]", "what": "[做什么]", "qty": "[吃多少]"},
          {"when": "[什么时候二]", "what": "[做什么]", "qty": "[吃多少]"}
        ],
        "note": "[食用方法的补充说明]"
      },
      {
        "key": "qa",
        "type": "qa",
        "eyebrow": "Q&A",
        "title": "[问答的标题]",
        "items": [
          {"n": "01", "q": "[问题一]", "a": "[回答一]"},
          {"n": "02", "q": "[问题二]", "a": "[回答二]"}
        ]
      }
    ],
    "nutrition": {
      "per": "[每份多少]",
      "rows": [["[项目一]", "[含量]"], ["[项目二]", "[含量]"], ["[项目三]", "[含量]"]],
      "footnote": "[规格、食品类型]"
    }
  },
  "hydrationMix": {
    "_note": "电解质冲饮粉（蜜桃味），和 CLEAR SHOT 电解质活力饮不是同一款。文案取自项目方给的中文详情图，2026-12-11 按品牌方的产品说明书（상품기술서，韩文、中文两页）核过一遍，量词按项目规则把「条」改成「支」。产品线里放在「运动后」的最后（资料的产品线图上，冲饮粉在运动中和运动后两栏）。包装图是从详情图里白底那张抠的透明底。资料里没有问答，没放 qa。功效说法（「状态快速回来」）2026-12-11 项目方说合规没问题。",
    "id": "hydration-mix",
    "name": "电解质冲饮粉",
    "tag": "运动后 · 电解质调节",
    "headline": ["水分与电解质", "一步到位"],
    "chips": ["低渗透压", "4 大电解质", "低糖"],
    "flavor": "蜜桃味",
    "image": "assets/product/hydration-mix.png",
    "positioning": "运动后及时补充电解质，状态快速回来",
    "keyPoints": {
      "eyebrow": "KEY POINTS",
      "_note": "卖点 02 和 POINT.02 的说明，中文详情图写的是「接近体液浓度」「贴近人体体液水平」。产品 Brief 写「贴近汗液浓度」，产品说明书写「以流汗时的汗液内电解质浓度为基础」（韩文「흘리는 땀 내 전해질 농도를 기반으로」），页面上那组浓度（钠 23 mmol/L 等）也是照汗液配的，按说明书写「汗液」",
      "items": [
        {"n": "01", "title": "低渗透压补水吸收设计", "body": "贴合身体的水分渗透压，添加助力水分吸收的氨基酸组合。"},
        {"n": "02", "title": "接近汗液浓度的电解质配比", "body": "精准补充，只补刚刚好的 4 大电解质。"},
        {"n": "03", "title": "低糖轻负担，安心补水无压力", "body": "清香甜蜜的蜜桃风味，好喝不腻口。"},
        {"n": "04", "title": "小巧支装，随身携带更方便", "body": "单支即可调配 400mL 水，开袋即冲即饮。"}
      ]
    },
    "scenes": {
      "eyebrow": "SCENES",
      "title": "推荐使用场景",
      "items": [
        {"title": "高强度运动后，需随水分补充电解质时", "body": ""},
        {"title": "炎热夏季、户外活动大量出汗时", "body": ""},
        {"title": "干燥的冬季、办公室、机舱等场景", "body": ""},
        {"title": "想天天喝，也毫无糖负担地补水时", "body": ""}
      ]
    },
    "facts": [
      {"value": "9", "unit": "kcal", "label": "每支能量"},
      {"value": "400", "unit": "mL", "label": "每支调配"},
      {"value": "4", "unit": "", "label": "大电解质"},
      {"value": "12", "unit": "cm", "label": "小巧轻便支装"}
    ],
    "sections": [
      {
        "key": "hydrate",
        "type": "grid",
        "eyebrow": "POINT.01",
        "title": "电解质冲饮粉的补水吸收配方",
        "quad": [
          {"title": "低渗透压设计", "body": "按低于体液渗透压设计的低渗（Hypotonic）水合配方，贴合身体的水分渗透压"},
          {"title": "氨基酸组合", "body": "添加助力水分吸收的 L-谷氨酰胺 + L-丙氨酸"}
        ]
      },
      {
        "key": "minerals",
        "type": "grid",
        "eyebrow": "POINT.02",
        "title": "“小身材”大能量",
        "sub": "单支即可调配 400mL 水，开袋即冲即饮。精准补充，只补刚刚好的 4 大电解质，电解质浓度贴近人体汗液水平",
        "quad": [
          {"title": "钠 Na", "body": "23 mmol/L"},
          {"title": "钙 Ca", "body": "1 mmol/L"},
          {"title": "镁 Mg", "body": "0.8 mmol/L"},
          {"title": "钾 K", "body": "5 mmol/L"}
        ]
      },
      {
        "key": "light",
        "type": "grid",
        "eyebrow": "POINT.03",
        "title": "无论何时何地",
        "sub": "分量与负担都轻盈",
        "quad": [
          {"title": "低糖", "body": "喝得轻盈无负担"},
          {"title": "蜜桃风味", "body": "清香甜蜜，好喝不腻口"},
          {"title": "12cm 小巧轻便", "body": "公园、健身房、家中、办公室，无论在哪轻松享用"},
          {"title": "随时随地", "body": "需要补水的每个瞬间都有它"}
        ]
      },
      {
        "key": "formula",
        "type": "grid",
        "eyebrow": "POINT.04",
        "title": "该加的加，该减的减",
        "quad": [
          {"title": "添加", "body": "L-谷氨酰胺、L-丙氨酸"},
          {"title": "减少", "body": "二氧化硅、阿斯巴甜、羧甲基纤维素钙、硬脂酸"}
        ]
      },
      {
        "key": "usage",
        "type": "steps",
        "eyebrow": "HYDRATION",
        "title": "这样喝",
        "steps": [
          {"when": "运动后", "what": "400mL 水冲调", "qty": "1 支"}
        ],
        "note": "每次 1 支，用 400mL 水冲调后饮用。开袋即冲即饮，无需任何等待。"
      }
    ],
    "nutrition": {
      "per": "每支 3g",
      "rows": [
        ["能量", "9 千卡"],
        ["碳水化合物", "2 g"],
        ["糖", "0.02 g"],
        ["赤藓糖醇", "0.27 g"],
        ["蛋白质", "0.5 g"],
        ["脂肪", "0.04 g"],
        ["钠", "210 mg"],
        ["钾", "80 mg"],
        ["钙", "16 mg"],
        ["镁", "8 mg"]
      ],
      "footnote": "规格：总净含量 90g（3g × 30 支）。食品类型：饮料基底（粉末制品）。配料：精制盐〔海水（韩国产）、天日盐（澳大利亚产）〕、柠檬酸、柠檬酸钾、赤藓糖醇（甜味剂）、L-谷氨酰胺、DL-苹果酸、桃果汁粉〔糊精、桃果汁浓缩液（桃，韩国产）〕、酶改性甜菊糖苷（甜味剂）、L-丙氨酸、食用香精（蜜桃味）、柠檬酸钙、竹汁提取物粉末（德国产）、氧化镁、三氯蔗糖（甜味剂）。含桃。可能混入蛋类（禽蛋）、牛奶、荞麦、花生、大豆、小麦、鲭鱼、蟹、虾、猪肉、番茄、亚硫酸盐类、核桃、鸡肉、牛肉、鱿鱼、贝类（包括牡蛎、鲍鱼、贻贝）、松子。",
      "_note": "配料照资料的原材料表，和韩文包装上的原材料名一一对得上。2026-12-11 项目方让开发判断：「대나무수액분말」写资料注的备案定译「竹汁提取物粉末」（资料正文写「竹汁粉」，产品说明书中文页写「竹液粉末」）。产品说明书的中文页配料有几处译错，没有用：「구연산칼륨」译成了「柠檬酸钙」（应为柠檬酸钾），「구연산칼슘」译成了「乳酸钙」（应为柠檬酸钙），「국산」照字面写成「国产」，中文里会读成中国产，页面写「韩国产」。最后一句「可能混入……」按韩文包装上的「…혼입 가능성 있습니다」译，资料的中文注意事项写成「含有特定过敏原」，意思反了，没用。每支的糖类，产品 Brief 和产品说明书写 0.2 g，韩文包装和中文详情图的营养表是 0.02 g（包装上整盒标「1 g 미만」，30 支只有 0.02 g 对得上），照包装写"
    }
  }
});
