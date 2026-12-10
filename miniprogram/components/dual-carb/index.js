const products = require('../../content/products.js');
const { withAssets } = require('../../utils/assets.js');
const overrides = require('../../utils/overrides.js');

// 首页版本的脚注不含「食用 2 支…」那一句（设计稿的首页，content/home 的 dualCarb.note）。
// 按句子开头的「食用」去掉，这句里别的字改了（后台也能改）照样去得掉
const EATEN = /食用[^。]*。/;

/** 每次都从 content 现取：后台改过的字可能在组件加载之后才到 */
function build() {
  const section = withAssets(products.energyGel.sections.find((s) => s.key === 'dualCarb'));
  return { s: section, shortFootnote: section.footnote.replace(EATEN, '') };
}

/**
 * 快慢双碳：配速对比曲线。首页和能量胶详情共用，文案来自 products.json#energyGel.sections[dualCarb]。
 * short  首页用，脚注去掉「食用 2 支」那一句
 * shown  进入视口后置为 true，触发曲线绘制
 */
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    short: { type: Boolean, value: false },
    shown: { type: Boolean, value: false }
  },
  data: build(),
  lifetimes: {
    // 后台改的字和图在组件加载之后才到时，当场换上
    attached() { this.offContent = overrides.follow(this, build); },
    detached() { if (this.offContent) this.offContent(); }
  }
});
