/**
 * 用户撤回授权、注销微信时删数据（说明见 cloudfunctions/README.md 的「用户撤回授权、注销微信」）。
 *
 * api（运营后台手动处理）和 wxpush（收微信的推送自动处理）各放一份同样的文件：
 * 云函数之间不能共用文件，改一处要把另一处也改了（npm test 会核对两份一样）。
 * 新加了按 openid 存东西的集合，要在 eraseUser 里一起删。
 *
 * 用法：const privacy = require('./privacy.js')(db);
 */
module.exports = function privacyOf(db) {
  const _ = db.command;
  /** 注销时一个集合一次最多读几轮（每轮 100 条）。超过了说明这个人的记录特别多，这次先删这些，报「没删完」，再处理一次接着删 */
  const ERASE_ROUNDS = 20;
  /**
   * 管理员操作时记在别的记录上的「是谁操作的」：集合 → 字段。他注销了，只去掉这一项，记录本身是大家的，留着。
   * 新加了这种字段要加在这里。
   */
  const OPERATOR_FIELDS = [
    ['point_logs', 'by'], ['privacy_log', 'by'], ['settings', 'updatedBy'], ['interactions', 'updatedBy'],
    ['events', 'notifyBy'], ['draws', 'redeemedBy'], ['inbox_sends', 'by'],
    ['gifts', 'updatedBy'], ['gift_grants', 'by']
  ];
  const incomplete = () => Object.assign(new Error('erase_incomplete'), { code: 'erase_incomplete' });

  const errText = (e) => String(e && (e.errMsg || e.message));
  const missingCollection = (e) => /collection.*(?:not exist|does not exist)/i.test(errText(e));

  // 事务里读一条可能不存在的记录：只把明确的「文档不存在」当作空，别的错误照抛
  async function transactionDoc(t, name, id) {
    try { return (await t.collection(name).doc(id).get()).data || null; }
    catch (e) {
      if (/document.*(?:not exist|does not exist|not found)/i.test(errText(e))) return null;
      throw e;
    }
  }

  const ensured = {};
  async function ensureCollection(name) {
    if (ensured[name]) return;
    try {
      await db.collection(name).limit(1).get();
    } catch (e) {
      if (!missingCollection(e)) throw e;
      try { await db.createCollection(name); } catch (e2) {
        if (!/exist/i.test(errText(e2))) throw e2;
      }
    }
    ensured[name] = true;
  }

  // 下面几个在集合还没建时当作没有记录；别的错误照抛
  async function listWhere(name, cond) {
    try { return (await db.collection(name).where(cond).limit(100).get()).data; }
    catch (e) { if (missingCollection(e)) return []; throw e; }
  }
  async function removeWhere(name, cond) {
    try { return (await db.collection(name).where(cond).remove()).stats.removed || 0; }
    catch (e) { if (missingCollection(e)) return 0; throw e; }
  }
  async function removeDoc(name, id) {
    try { return (await db.collection(name).doc(id).remove()).stats.removed || 0; }
    catch (e) { if (missingCollection(e)) return 0; throw e; }
  }
  async function updateWhere(name, cond, data) {
    try { await db.collection(name).where(cond).update({ data: data }); }
    catch (e) { if (!missingCollection(e)) throw e; }
  }

  /** 会员记录按 100 个一批处理。change 为空时只数一数；返回其中几个是会员 */
  async function eachMembers(ids, change) {
    let found = 0;
    for (let i = 0; i < ids.length; i += 100) {
      const cond = { _id: _.in(ids.slice(i, i + 100)) };
      found += (await db.collection('members').where(cond).count()).total;
      if (change) await db.collection('members').where(cond).update({ data: change });
    }
    return found;
  }

  return {
    missingCollection: missingCollection,

    /** 其中几个是会员 */
    countMembers: (ids) => eachMembers(ids, null),

    /** 撤回了手机号：删掉会员记录上的手机号和区号。会员、会员编号、积分、报名都留着 */
    clearPhone: (ids) => eachMembers(ids, { phone: _.remove(), countryCode: _.remove() }),

    /** 撤回了昵称，或者平台清理了他的资料：昵称清空，会员可以再填 */
    clearNickname: (ids) => eachMembers(ids, { nickname: '' }),

    /**
     * 注销了微信的人：把他在小程序里的东西全删，返回删了几条记录（0 是本来就没有这个人）。
     * 报名逐条在事务里删，同时把活动的报名人数减一，名额让出来；不退积分（会员记录也删了），不发消息。
     * 会员记录最后删：中途出错、记录太多一次没删完（报 erase_incomplete），再处理一次会接着删剩下的。
     */
    async eraseUser(openid) {
      let removed = 0;
      for (let round = 0; ; round++) {
        const list = await listWhere('signups', { openid: openid });
        if (!list.length) break;
        if (round >= ERASE_ROUNDS) throw incomplete();
        for (const s of list) {
          let gone = false;
          await db.runTransaction(async (t) => {
            gone = false;
            const now = await transactionDoc(t, 'signups', s._id);
            if (!now) return;
            await t.collection('signups').doc(s._id).remove();
            const ev = now.eventId ? await transactionDoc(t, 'events', now.eventId) : null;
            if (ev && ev.signupCount >= 1) await t.collection('events').doc(now.eventId).update({ data: { signupCount: _.inc(-1) } });
            gone = true;
          });
          if (gone) removed += 1;
        }
      }
      // 抽奖记录：中了的领奖码在 draw_codes 里还占着一条（记着是哪一次抽的），一起删
      for (let round = 0; ; round++) {
        const list = await listWhere('draws', { openid: openid });
        if (!list.length) break;
        if (round >= ERASE_ROUNDS) throw incomplete();
        for (const d of list) {
          if (d.code && d.interactionId) await removeDoc('draw_codes', d.interactionId + '_' + d.code);
          removed += await removeDoc('draws', d._id);
        }
      }
      for (const name of ['draw_users', 'reminders', 'news_subs', 'subscription_batches', 'plans', 'inbox', 'point_logs', 'admin_web', 'gift_grants']) {
        removed += await removeWhere(name, { openid: openid });
      }
      // 他当过管理员的话，公告、互动、活动通知、积分记录、领奖核销、撤回授权的处理记录、站内消息的发送记录、礼品和发给别人的礼品上记着是他操作的
      for (const [name, field] of OPERATOR_FIELDS) await updateWhere(name, { [field]: openid }, { [field]: _.remove() });
      removed += await removeDoc('members', openid);
      return removed;
    },

    /**
     * 记一条处理记录：scope（phone / nickname / cancel）、total、found、source（admin 后台手动 / push 微信推送）、
     * by（后台处理的管理员）。不记是哪些人。
     */
    async log(entry) {
      await ensureCollection('privacy_log');
      await db.collection('privacy_log').add({ data: Object.assign({}, entry, { createdAt: db.serverDate() }) });
    }
  };
};
