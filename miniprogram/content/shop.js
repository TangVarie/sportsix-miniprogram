// 由 tools/sync-content.js 从 reference/content/shop.json 生成，不要手改。
module.exports = require('../utils/overrides.js').apply('shop', {
  "_note": "购买渠道的入口：首页两款产品下面、产品详情页底部、「我的」菜单里各有一个，点了跳到店铺小程序里对应的商品。设计稿里没有，文字是加这个入口时写的，可以直接在这里改，改完运行 npm run content。links 是各款产品在店铺里的小程序链接，键是产品目录（products.json 的 lineup）里的 id（在店铺的商品页点右上角菜单「复制链接」得到），没填的那款不显示购买入口。现在两款能量胶用的是同一条链接（店铺里一个商品页，两款都能选），所以点了直接过去，不用先选。card.body 不限定品类（2026-12-11 项目方定为「前往购买 SPORTSIX」），别的产品填了链接也不用改。",
  "confirm": "页面上不写店铺的名字，也不提优惠（全渠道控价）。说法保持中性，和一般小程序里的购买入口一样。改文案时保持这几点",
  "card": { "title": "购买", "body": "前往购买 SPORTSIX", "action": "去购买" },
  "menu": "购买",
  "sheet": { "title": "选一款去购买", "close": "取消" },
  "failed": "没打开，请稍后再试",
  "links": {
    "energy-gel": "#小程序://E家海纳购/商品/23jsdWFIAhYwQoG",
    "energy-gel-pro": "#小程序://E家海纳购/商品/23jsdWFIAhYwQoG"
  }
});
