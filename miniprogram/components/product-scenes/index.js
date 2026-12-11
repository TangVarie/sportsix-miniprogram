const { go } = require('../../utils/page.js');

/**
 * 场景推荐：三个使用场景，底部按钮跳分段补给计算。各款产品详情共用。
 * scenes  各款的 scenes：{ eyebrow, title, link: { label, to }, items: [{ title, body }] }。
 *         没有 link 的不显示底部按钮（补给计算只算能量胶，别的产品不带这个按钮）
 * shown   进入视口后置为 true，触发卡片入场
 */
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    scenes: { type: Object, value: {} },
    shown: { type: Boolean, value: false }
  },
  methods: {
    onLink() {
      const link = this.data.scenes && this.data.scenes.link;
      if (link && link.to) go(link.to);
    }
  }
});
