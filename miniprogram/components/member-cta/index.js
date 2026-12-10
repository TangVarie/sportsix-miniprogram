const home = require('../../content/home.js');
const { go } = require('../../utils/page.js');
const overrides = require('../../utils/overrides.js');

const build = () => ({ cta: home.memberCta });

/** 「成为 SPORTSIX 会员」：首页和产品详情底部共用。文案来自 home.json#memberCta。 */
Component({
  options: { styleIsolation: 'apply-shared' },
  data: build(),
  lifetimes: {
    // 后台改的字和图在组件加载之后才到时，当场换上
    attached() { this.offContent = overrides.follow(this, build); },
    detached() { if (this.offContent) this.offContent(); }
  },
  methods: {
    onJoin() { go(this.data.cta.to); }
  }
});
