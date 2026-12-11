/**
 * 云开发部分的测试。运行：node tools/test-cloud.js
 * 用 tools/cloud-mock.js 的内存替身代替 wx-server-sdk：
 *   第一部分直接调云函数，检查业务规则；
 *   第二部分把小程序端（预览工具的运行环境）接到替身上，走一遍「保存 → 注册 → 提醒 → 报名」。
 * 替身不能代替真实的云开发环境，真实的手机号换取和订阅消息发送要在开发者工具里验证。
 */
const assert = require('assert');
const { createCloud } = require('./cloud-mock.js');

// 云函数在预期内的失败路径上会打错误日志，测试里不需要看
console.error = () => {};

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
let n = 0;
let completed = false;
let currentStage = '初始化';
// 未解决的 Promise 不会让 Node 保持运行，必须避免测试中途退出却被 CI 当成通过。
process.on('beforeExit', () => {
  if (!completed) { console.log('云开发测试未完成：' + currentStage); process.exitCode = 1; }
});
const watchdog = setTimeout(() => {
  console.log('云开发测试超时：' + currentStage);
  process.exit(1);
}, 30000);
watchdog.unref();
const ok = (cond, name) => { assert.ok(cond, name); n += 1; };
const eq = (a, b, name) => { assert.deepStrictEqual(a, b, name); n += 1; };

function seed(cloud) {
  const now = cloud.state.now;
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678' };
  cloud.state.data.events = [
    { _id: 'race', type: '赛事', title: '春季路跑', status: 'published', date: new Date(now + 30 * DAY), city: '上海', venue: '滨江', quota: 1,
      signupStart: new Date(now + 2 * DAY), signupEnd: new Date(now + 10 * DAY), memberSignupStart: new Date(now + 1 * DAY), intro: '介绍' },
    { _id: 'trial', type: '试用装', title: '试用装申领', status: 'published', date: new Date(now + 5 * DAY), signupStart: new Date(now - DAY), signupEnd: new Date(now + 3 * DAY) },
    { _id: 'draft', type: '抽奖', title: '草稿', status: 'draft', date: new Date(now + 5 * DAY) },
    { _id: 'old', type: '赛事', title: '过期', status: 'published', date: new Date(now - 10 * DAY) }
  ];
}

async function functionTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const remind = cloud.load('remind');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const input = { sport: 'road', scene: 'race', start: 'am', minutes: 240, kg: 65, caffeineSensitive: false, hot: false, firstTime: false };

  eq(await call('nope'), { ok: false, code: 'unknown_action' }, '未知接口');

  let r = await call('bootstrap');
  eq(r.data, { content: { version: 0, texts: [], images: [] }, gifts: 0, inbox: [], member: null, news: false, notice: null, plan: null, reminders: [], signups: [] }, '新用户');

  eq((await call('savePlan', { input: input })).code, 'not_member', '未注册不能保存计划');
  eq((await call('points')).code, 'not_member', '未注册不能看积分');
  eq((await call('signup', { eventId: 'trial' })).code, 'not_member', '未注册不能报名');
  eq((await call('register', {})).code, 'missing_code', '注册缺 code');
  eq((await call('register', { code: 'bad' })).code, 'phone_failed', '换不到手机号');

  r = await call('register', { code: 'code-a' });
  eq(r.data.member.phoneMasked, '138****1234', '手机号打码');
  eq(r.data.member.memberNo, '100001', '第一位会员的编号是 100001');
  eq(cloud.col('members')[0].memberNo, '100001', '编号存进会员记录');
  eq(cloud.col('counters')[0].next, 100002, '计数集合自动建好，记着下一个号');
  eq(r.data.member.points, 500, '注册送 500 积分');
  eq(r.data.isNew, true, '第一次注册是新会员');
  eq(r.data.member.nickname, '', '昵称一开始是空的');
  ok(!JSON.stringify(r.data).includes('13800001234'), '不把完整手机号返回给小程序端');
  eq(cloud.col('members')[0].phone, '13800001234', '库里存完整手机号');
  r = await call('register', { code: 'whatever' });
  eq(r.data.member.phoneMasked, '138****1234', '重复注册返回已有会员');
  eq(cloud.col('members').length, 1, '不重复建会员');
  eq(r.data.member.memberNo, '100001', '重复注册不换编号');
  eq(r.data.member.points, 500, '重复注册不重复送积分');
  eq(r.data.isNew, false, '已经是会员的再登录不算新会员');

  // 积分页：当前积分和积分记录
  r = await call('points');
  eq(r.data.member.points, 500, '积分页返回当前积分');
  eq(r.data.logs.map((l) => [l.delta, l.reason]), [[500, 'welcome']], '注册赠送记了一条积分记录');
  eq(typeof r.data.logs[0].at, 'number', '记录的时间是时间戳');
  eq(cloud.col('point_logs').length, 1, '积分记录的集合自动建好');
  // 手动加的记录（运营在控制台里加的）排在前面，原因原样返回
  cloud.col('point_logs').push({ _id: 'manual-1', openid: 'user-a', delta: -100, reason: '兑换试用装', createdAt: new Date(cloud.state.now + 1000) });
  r = await call('points');
  eq(r.data.logs.map((l) => l.reason), ['兑换试用装', 'welcome'], '新的记录在前');
  cloud.col('point_logs').splice(cloud.col('point_logs').findIndex((d) => d._id === 'manual-1'), 1);

  // 编号规则定下来之前注册的会员没有编号：下次进入时补发，按取号先后往下排
  cloud.col('members').push({ _id: 'user-old', openid: 'user-old', phone: '13900005678', memberNo: null, points: 0, createdAt: new Date(cloud.state.now) });
  cloud.state.openid = 'user-old';
  r = await call('bootstrap');
  eq(r.data.member.memberNo, '100002', '老会员进入时补发编号');
  eq(r.data.member.points, 500, '老会员补送注册积分');
  eq((await call('points')).data.logs.map((l) => l.reason), ['welcome'], '补送的也记了积分记录');
  r = await call('bootstrap');
  eq(r.data.member.memberNo, '100002', '补发过的不再换号');

  // 同一个老会员的两个请求同时进来：两边拿到同一个编号，和库里存的一致，积分只送一次
  cloud.col('members').push({ _id: 'user-twice', openid: 'user-twice', phone: '13900009999', memberNo: null, points: 0, createdAt: new Date(cloud.state.now) });
  cloud.state.openid = 'user-twice';
  const both = await Promise.all([call('bootstrap'), call('bootstrap')]);
  const kept = cloud.col('members').find((d) => d._id === 'user-twice');
  eq(both.map((x) => x.data.member.memberNo), [kept.memberNo, kept.memberNo], '同时进来的两个请求拿到同一个编号');
  ok(/^\d{6}$/.test(kept.memberNo), '编号已经发下来');
  eq(both.map((x) => x.data.member.points), [500, 500], '同时进来也只送一次积分');
  cloud.col('members').splice(cloud.col('members').findIndex((d) => d._id === 'user-twice'), 1);
  cloud.state.openid = 'user-old';
  eq(r.data.member.points, 500, '补送过的不再送');

  eq((await call('setNickname', { nickname: '   ' })).code, 'bad_nickname', '昵称不能为空');
  r = await call('setNickname', { nickname: '  跑\n者小王  ' });
  eq(r.data.member.nickname, '跑者小王', '昵称去掉换行和首尾空格');
  r = await call('setNickname', { nickname: '一二三四五六七八九十一二三四五六七八九十多出来的' });
  eq(Array.from(r.data.member.nickname).length, 20, '昵称最多 20 个字');
  eq((await call('bootstrap')).data.member.nickname, r.data.member.nickname, '昵称存进会员记录');
  cloud.col('members').splice(cloud.col('members').findIndex((d) => d._id === 'user-old'), 1);
  cloud.state.openid = 'user-a';

  eq((await call('savePlan', { input: { sport: 'road' } })).code, 'bad_input', '计划输入不完整');
  r = await call('savePlan', { input: Object.assign({ extra: 'x' }, input), result: { total: 9, gelCount: 4, proCount: 5 } });
  eq(r.data.plan.input, input, '只保存公式的八项输入');
  await call('savePlan', { input: Object.assign({}, input, { kg: 70 }), result: { total: 9, gelCount: 4, proCount: 5 } });
  eq(cloud.col('plans').length, 1, '只保留最近一份计划');
  eq(cloud.col('plans')[0].input.kg, 70, '后一次覆盖前一次');
  r = await call('savePlan', { input: Object.assign({}, input, { weather: 'rain' }), result: { total: 9, gelCount: 4, proCount: 5 } });
  eq(r.data.plan.input.weather, 'rain', '计划里带上天气');

  r = await call('events');
  eq(r.data.events.map((e) => e.id), ['trial', 'race'], '只返回已发布、未过期的活动，按日期排序');
  eq(typeof r.data.events[0].date, 'number', '时间转成时间戳');

  eq((await call('remind', { eventId: 'draft', templateId: 't' })).code, 'not_found', '未发布的活动不能设提醒');
  eq((await call('remind', { eventId: 'race' })).code, 'missing_template', '提醒要带模板');
  await call('remind', { eventId: 'race', templateId: 'tmpl' });
  await call('remind', { eventId: 'race', templateId: 'tmpl' });
  eq(cloud.col('reminders').length, 1, '同一场活动重复点只登记一条');

  eq((await call('signup', { eventId: 'race' })).code, 'not_open', '会员报名还没开放');
  eq(await cloud.run(() => remind.main()), { sent: 0, failed: 0, newsSent: 0, newsFailed: 0 }, '没开放不发提醒');

  cloud.state.now += 1 * DAY + HOUR; // 会员报名开放
  eq(await cloud.run(() => remind.main()), { sent: 1, failed: 0, newsSent: 0, newsFailed: 0 }, '开放后发提醒');
  eq(cloud.state.sent[0].touser, 'user-a', '发给设了提醒的人');
  eq(cloud.state.sent[0].templateId, 'tmpl', '用登记时的模板');
  eq(cloud.state.sent[0].page, 'pages/event-detail/index?id=race', '点消息进活动详情');
  const msg = cloud.state.sent[0].data;
  eq(Object.keys(msg).sort(), ['thing1', 'thing4', 'thing8', 'time3', 'time7'], '消息带齐模板的五个字段');
  eq(msg.thing1.value, '春季路跑', '活动名称');
  eq(msg.thing4.value, '报名已开放', '温馨提示');
  eq(msg.thing8.value, '上海 滨江', '活动地点');
  const timeRe = /^\d{4}年\d{1,2}月\d{1,2}日 \d{2}:\d{2}$/;
  ok(timeRe.test(msg.time7.value) && timeRe.test(msg.time3.value) && msg.time7.value !== msg.time3.value, '开始时间和截止时间');
  ok(Object.keys(msg).every((k) => msg[k].value && msg[k].value.length <= 20), '每个字段都有值且不超长');
  eq(await cloud.run(() => remind.main()), { sent: 0, failed: 0, newsSent: 0, newsFailed: 0 }, '不重复发');
  eq((await call('bootstrap')).data.reminders, [], '发过的提醒不再算「已设提醒」');

  r = await call('signup', { eventId: 'race' });
  eq([r.data.eventId, r.data.already, r.data.member.points], ['race', false, 500], '报名成功（这场不用积分，积分没动）');
  eq((await call('signup', { eventId: 'race' })).data.already, true, '重复报名不重复登记');
  eq(cloud.col('events').find((e) => e._id === 'race').signupCount, 1, '名额只占一次');

  cloud.state.openid = 'user-b';
  await call('register', { code: 'code-b' });
  eq((await call('signup', { eventId: 'race' })).code, 'full', '名额满了');
  eq((await call('signup', { eventId: 'trial' })).data.already, false, '没有名额限制的活动可以报');
  eq((await call('bootstrap')).data.signups, ['trial'], '各人只看到自己的报名');

  // 发送失败：记下原因，不重试
  await call('remind', { eventId: 'trial', templateId: 'tmpl' });
  cloud.state.sendError = 43101;
  eq(await cloud.run(() => remind.main()), { sent: 0, failed: 1, newsSent: 0, newsFailed: 0 }, '发送失败');
  ok(cloud.col('reminders').find((x) => x._id === 'user-b_trial').sent === true, '失败的也标记，不重试');
  cloud.state.sendError = null;

  eq(cloud.col('reminders').find((x) => x._id === 'user-b_trial').status, 'failed', '失败的记成 failed');
  cloud.state.sendError = null;

  cloud.state.now += 20 * DAY;
  cloud.state.openid = 'user-a';
  eq((await call('signup', { eventId: 'trial' })).code, 'closed', '报名已结束');
}

/** 报名写入的两种异常：没写进去，和写进去了但响应丢了 */
/** 运营后台：只有管理员能用；活动的新建、编辑、上下架；公告；积分调整 */
async function adminTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const now = cloud.state.now;
  const DAY = 24 * 3600 * 1000;

  // 不是会员、是会员但不是管理员：都不能用
  for (const action of ['adminEvents', 'adminSaveEvent', 'adminSetEventStatus', 'adminNotifyEvent', 'adminSignups', 'adminCancelSignup', 'adminCancelEvent', 'adminPastEvents', 'adminSavePast', 'adminDeletePast', 'adminNotice', 'adminSaveNotice', 'adminFindMember', 'adminAdjustPoints', 'adminMemberStats', 'adminMembers',
    'adminInteractions', 'adminSaveInteraction', 'adminSetInteractionStatus', 'adminDeleteInteraction', 'adminDraws', 'adminRedeem', 'adminInteractionCode',
    'adminRevokeAuth', 'adminPrivacyLog']) {
    eq((await call(action, {})).code, 'forbidden', '没注册不能用 ' + action);
  }
  await call('register', { code: 'code-a' });
  eq((await call('bootstrap')).data.member.admin, false, '普通会员没有管理员标记');
  eq((await call('adminEvents')).code, 'forbidden', '普通会员不能用运营后台');
  eq((await call('adminAdjustPoints', { memberNo: '100001', delta: 100, reason: '自己给自己加' })).code, 'forbidden', '普通会员不能改积分');

  // 在控制台里给会员记录加上 admin: true 之后才是管理员
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;
  eq((await call('bootstrap')).data.member.admin, true, '管理员有标记，小程序据此显示入口');

  // 活动：全部列出来，含草稿和过期的
  let r = await call('adminEvents');
  eq(r.data.events.map((e) => e.id).sort(), ['draft', 'old', 'race', 'trial'], '后台能看到草稿和过期的活动');
  eq(r.data.events.find((e) => e.id === 'draft').status, 'draft', '带上状态');

  // 新建：必填项
  eq((await call('adminSaveEvent', { event: { title: '没有类型', date: now + DAY } })).code, 'bad_type', '类型必须是三种之一');
  eq((await call('adminSaveEvent', { event: { type: '赛事', date: now + DAY } })).code, 'missing_title', '要有名称');
  eq((await call('adminSaveEvent', { event: { type: '赛事', title: '没有日期' } })).code, 'missing_date', '要有日期');
  eq((await call('adminSaveEvent', { event: { type: '赛事', title: 'x', date: now + DAY, signupStart: now + DAY, signupEnd: now } })).code, 'bad_signup_time', '报名结束不能早于开始');

  r = await call('adminSaveEvent', { event: {
    type: '赛事', title: '  上海半程马拉松\n ', date: now + 20 * DAY, city: '上海', venue: '徐汇滨江', quota: 200, quotaText: '',
    signupStart: now + DAY, signupEnd: now + 10 * DAY, memberSignupStart: now, intro: '第一行\n第二行', status: 'draft', hacked: 'x', signupCount: 999
  } });
  const id = r.data.event.id;
  eq(r.data.event.title, '上海半程马拉松', '名称去掉换行和首尾空格');
  eq(r.data.event.intro, '第一行\n第二行', '介绍保留换行');
  eq([r.data.event.status, r.data.event.signupCount, r.data.event.quota], ['draft', 0, 200], '新建的是草稿，报名人数从 0 开始，不认表单里带来的数');
  ok(!('hacked' in cloud.col('events').find((e) => e._id === id)), '只存认识的字段');
  ok(cloud.col('events').find((e) => e._id === id).date instanceof Date, '时间存成日期类型');
  eq((await call('events')).data.events.some((e) => e.id === id), false, '草稿在小程序里不显示');

  // 上架、编辑、下架
  r = await call('adminSetEventStatus', { id: id, status: 'published' });
  eq(r.data.event.status, 'published', '上架');
  eq((await call('events')).data.events.some((e) => e.id === id), true, '上架后小程序里能看到');
  cloud.col('events').find((e) => e._id === id).signupCount = 3;
  r = await call('adminSaveEvent', { id: id, event: { type: '赛事', title: '上海半马', date: now + 21 * DAY, status: 'published', quota: null, venue: '' } });
  eq([r.data.event.title, r.data.event.quota, r.data.event.venue, r.data.event.signupCount], ['上海半马', null, '', 3], '编辑：清掉的项变空，已报名人数不动');
  eq((await call('adminSaveEvent', { id: 'nope', event: { type: '赛事', title: 'x', date: now + DAY } })).code, 'not_found', '改不存在的活动');
  r = await call('adminSetEventStatus', { id: id, status: 'draft' });
  eq((await call('events')).data.events.some((e) => e.id === id), false, '下架后小程序里不显示');

  // 不限名额的活动也记已报名人数；之后加上名额限制，已经报的人算在里面，不会超额
  await call('adminSaveEvent', { id: id, event: { type: '赛事', title: '上海半马', date: now + 21 * DAY, status: 'published', quota: null } });
  cloud.col('events').find((e) => e._id === id).signupCount = 0;
  eq((await call('signup', { eventId: id })).data.already, false, '不限名额时报名');
  eq(cloud.col('events').find((e) => e._id === id).signupCount, 1, '不限名额的活动也记已报名人数');
  eq((await call('adminEvents')).data.events.find((e) => e.id === id).signupCount, 1, '后台看到已报名 1 人');
  // 以前报的名没记数（老数据）：加名额限制时按报名记录重数
  cloud.col('events').find((e) => e._id === id).signupCount = 0;
  r = await call('adminSaveEvent', { id: id, event: { type: '赛事', title: '上海半马', date: now + 21 * DAY, status: 'published', quota: 1 } });
  eq(r.data.event.signupCount, 1, '加名额限制时，已报名人数按报名记录对准');
  cloud.state.openid = 'user-c';
  cloud.col('members').push({ _id: 'user-c', openid: 'user-c', phone: '13600002222', memberNo: '100900', numbered: true, points: 500, welcomeBonus: true, createdAt: new Date(now) });
  eq((await call('signup', { eventId: id })).code, 'full', '名额 1 个，已经有人报了，后面的人报不上');
  cloud.state.openid = 'user-a';
  // 有人正在报名（人数已经加一、报名记录还没写进去）时保存活动：不能把他占的名额抹掉
  cloud.col('signups').splice(cloud.col('signups').findIndex((s) => s.eventId === id), 1);
  eq(cloud.col('events').find((e) => e._id === id).signupCount, 1, '人数 1，记录 0：相当于有一个人报到一半');
  await call('adminSaveEvent', { id: id, event: { type: '赛事', title: '上海半马', date: now + 21 * DAY, status: 'published', quota: 1 } });
  eq(cloud.col('events').find((e) => e._id === id).signupCount, 1, '保存活动不把正在报名的人占的名额抹掉');
  cloud.state.openid = 'user-c';
  eq((await call('signup', { eventId: id })).code, 'full', '名额还是满的');
  cloud.state.openid = 'user-a';
  await call('adminSetEventStatus', { id: id, status: 'draft' });

  // 活动超过 100 场：后台分页取全，最早的一场也在
  for (let i = 0; i < 130; i++) cloud.col('events').push({ _id: 'bulk' + i, type: '赛事', title: '批量 ' + i, status: 'draft', date: new Date(now - (i + 1) * DAY) });
  r = await call('adminEvents');
  ok(r.data.events.length >= 134 && r.data.events.some((e) => e.id === 'bulk129'), '活动超过 100 场时后台也能列全');
  cloud.state.data.events = cloud.col('events').filter((e) => !/^bulk/.test(e._id));

  // 公告：没设过时是空的；保存后所有人打开小程序都能拿到；关掉就没有
  eq((await call('adminNotice')).data.notice, { title: '', content: '', enabled: false, eventId: '', eventTitle: '', eventOver: false }, '没设过公告');
  eq((await call('adminSaveNotice', { notice: { enabled: true } })).code, 'missing_content', '开着的公告要有内容');
  r = await call('adminSaveNotice', { notice: { title: '双十一活动', content: '11 月 11 日起，\n会员下单有礼。', enabled: true } });
  eq(r.data.notice.enabled, true, '保存公告');
  cloud.state.openid = 'user-b';
  r = await call('bootstrap');
  eq([r.data.notice.title, r.data.notice.content], ['双十一活动', '11 月 11 日起，\n会员下单有礼。'], '没注册的人打开小程序也能拿到公告');
  const v1 = r.data.notice.version;
  cloud.state.openid = 'user-a';
  cloud.state.now += 1000;
  await call('adminSaveNotice', { notice: { title: '双十一活动', content: '改了一个字', enabled: true } });
  ok((await call('bootstrap')).data.notice.version > v1, '再保存一次算新版本，会再弹一次');
  await call('adminSaveNotice', { notice: { title: '双十一活动', content: '改了一个字', enabled: false } });
  eq((await call('bootstrap')).data.notice, null, '关掉以后不再下发');
  eq((await call('adminNotice')).data.notice.content, '改了一个字', '关掉以后内容还在，下次可以接着改');

  // 从活动「发公告」发的公告跟着活动：活动结束（开始后 24 小时）、取消或下架后不再弹，不用运营记着去关
  eq((await call('adminSaveNotice', { notice: { title: '新活动', content: 'x', enabled: true, eventId: 'nope' } })).code, 'not_found', '跟着的活动要存在');
  cloud.col('events').push({ _id: 'nt', type: '赛事', title: '公告活动', status: 'published', date: new Date(cloud.state.now + 2 * DAY), version: 1 });
  const nt = cloud.col('events').find((e) => e._id === 'nt');
  r = await call('adminSaveNotice', { notice: { title: '新活动', content: '公告活动上线了', enabled: true, eventId: 'nt' } });
  eq([r.data.notice.eventId, r.data.notice.eventTitle, r.data.notice.eventOver], ['nt', '公告活动', false], '公告跟着活动');
  eq((await call('bootstrap')).data.notice.content, '公告活动上线了', '活动还没结束：照常弹');
  nt.status = 'draft';
  eq((await call('bootstrap')).data.notice, null, '活动下架了：不再弹');
  nt.status = 'published';
  nt.cancelled = true;
  eq((await call('bootstrap')).data.notice, null, '活动取消了：不再弹');
  delete nt.cancelled;
  const noticeNow = cloud.state.now;
  cloud.state.now = nt.date.getTime() + DAY - 1;
  ok((await call('bootstrap')).data.notice, '活动开始后 24 小时之内还弹');
  cloud.state.now = nt.date.getTime() + DAY;
  eq((await call('bootstrap')).data.notice, null, '活动结束（开始后 24 小时）：不再弹');
  r = await call('adminNotice');
  eq([r.data.notice.enabled, r.data.notice.eventTitle, r.data.notice.eventOver], [true, '公告活动', true], '后台看得到公告开着、跟着的活动已经结束');
  r = await call('adminSaveNotice', { notice: { title: '新活动', content: '公告活动上线了', enabled: true, eventId: '' } });
  eq([r.data.notice.eventId, (await call('bootstrap')).data.notice.content], ['', '公告活动上线了'], '保存时不带活动：改成一直弹');
  cloud.state.now = noticeNow;
  cloud.state.data.events = cloud.col('events').filter((e) => e._id !== 'nt');
  await call('adminSaveNotice', { notice: { title: '双十一活动', content: '改了一个字', enabled: false } });

  // 积分调整：按会员编号或手机号找人，加减都记一笔
  cloud.state.openid = 'user-b';
  await call('register', { code: 'code-b' });
  const noB = cloud.col('members').find((d) => d._id === 'user-b').memberNo;
  cloud.state.openid = 'user-a';
  eq((await call('adminFindMember', { query: '' })).code, 'missing_query', '要填查找的内容');
  eq((await call('adminFindMember', { query: '19900000000' })).code, 'not_found', '查无此人');
  r = await call('adminFindMember', { query: ' ' + cloud.col('members').find((d) => d._id === 'user-b').phone + ' ' });
  eq([r.data.member.memberNo, r.data.member.points], [noB, 500], '按手机号找到');
  ok(!JSON.stringify(r.data).includes('user-b') && !JSON.stringify(r.data).includes(cloud.col('members').find((d) => d._id === 'user-b').phone), '不返回 openid 和完整手机号');
  eq((await call('adminFindMember', { query: noB })).data.member.memberNo, noB, '按会员编号找到');

  eq((await call('adminAdjustPoints', { memberNo: noB, delta: 0, reason: 'x' })).code, 'bad_delta', '加减的数不能是 0');
  eq((await call('adminAdjustPoints', { memberNo: noB, delta: 1.5, reason: 'x' })).code, 'bad_delta', '要是整数');
  eq((await call('adminAdjustPoints', { memberNo: noB, delta: 100, reason: '  ' })).code, 'missing_reason', '要写原因');
  eq((await call('adminAdjustPoints', { memberNo: '999999', delta: 100, reason: 'x' })).code, 'not_found', '会员编号不存在');
  r = await call('adminAdjustPoints', { memberNo: noB, delta: 200, reason: '线下活动签到' });
  eq(r.data.member.points, 700, '加积分');
  eq((await call('adminAdjustPoints', { memberNo: noB, delta: -800, reason: '兑换' })).code, 'insufficient', '不够减，不会减成负数');
  r = await call('adminAdjustPoints', { memberNo: noB, delta: -300, reason: '兑换试用装' });
  eq(r.data.member.points, 400, '减积分');
  eq((await call('adminAdjustPoints', { memberNo: '100002', delta: 100001, reason: '太多' })).code, 'delta_too_large', '一次加太多：说清楚是超了上限，不是没填');
  const logs = cloud.col('point_logs').filter((l) => l.openid === 'user-b');
  eq(logs.map((l) => [l.delta, l.reason]), [[500, 'welcome'], [200, '线下活动签到'], [-300, '兑换试用装']], '每次调整都记一条');
  eq(logs[1].by, 'user-a', '记下是哪位管理员操作的');
  // 会员自己在积分页能看到这些记录
  cloud.state.openid = 'user-b';
  r = await call('points');
  eq(r.data.member.points, 400, '会员看到调整后的积分');
  eq(r.data.logs.map((l) => l.reason).sort(), ['welcome', '兑换试用装', '线下活动签到'].sort(), '会员在积分页看到调整记录');
  ok(!JSON.stringify(r.data.logs).includes('user-a'), '记录里不带操作人');
}

/** 报名表：后台按模块拼表单，用户报名时一起交，报名后可以改到活动开始，后台名单里看得到 */
async function formTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const now = cloud.state.now;
  const signupDoc = (openid, id) => cloud.col('signups').find((s) => s._id === openid + '_' + id);
  await call('register', { code: 'code-a' });
  cloud.col('members').find((m) => m._id === 'user-a').admin = true;
  await as('user-b', 'register', { code: 'code-b' });
  await as('user-c', 'register', { code: 'code-c' });

  const form = [
    { id: 'name', kind: 'text', label: ' 姓名 ', required: true },
    { id: 'gender', kind: 'single', label: '性别', required: true, options: ['男', '女', '男'] },
    { id: 'idno', kind: 'idno', label: '证件号码', required: true },
    { id: 'birth', kind: 'date', label: '出生日期', required: false },
    { id: 'size', kind: 'multi', label: '想要的补给', required: false, options: ['能量胶BASIC', '能量胶PRO'] },
    { id: 'tel', kind: 'phone', label: '紧急联系电话', required: true },
    { id: 'memo', kind: 'textarea', label: '备注', required: false, hacked: 1, hint: '  有什么想告诉我们的，比如 第一次跑半马  ' }
  ];
  const base = { type: '赛事', title: '带报名表的跑', status: 'published', date: now + 9 * DAY, signupStart: now - DAY };
  // 报名表的检查
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: [{ id: 'a', kind: 'nope', label: 'x' }] }) })).code, 'bad_form', '不认识的类型');
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: [{ id: 'a', kind: 'text', label: ' ' }] }) })).code, 'missing_field_label', '每项要有标题');
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: [{ id: 'a', kind: 'single', label: '单选', options: ['只有一个'] }] }) })).code, 'missing_options', '单选至少两个选项');
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: [{ id: 'a', kind: 'single', label: '单选', options: ['短', '一二三四五六七八九十一二三四五六七八九十多'] }] }) })).code, 'option_too_long', '选项超过 20 个字报错，不悄悄截断');
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: [{ id: 'a', kind: 'text', label: 'x' }, { id: 'a', kind: 'text', label: 'y' }] }) })).code, 'bad_form', '项的 id 不能重复');
  eq((await call('adminSaveEvent', { event: Object.assign({}, base, { form: Array.from({ length: 21 }, (v, i) => ({ id: 'f' + i, kind: 'text', label: '第' + i })) }) })).code, 'form_too_long', '最多 20 项');
  let r = await call('adminSaveEvent', { event: Object.assign({}, base, { form: form }) });
  const id = r.data.event.id;
  eq(r.data.event.form.map((f) => f.label), ['姓名', '性别', '证件号码', '出生日期', '想要的补给', '紧急联系电话', '备注'], '标题去掉首尾空格');
  eq(r.data.event.form[1].options, ['男', '女'], '重复的选项去掉');
  ok(!('hacked' in r.data.event.form[6]), '只存认识的字段');
  eq(r.data.event.form[3].required, false, '可以设成选填');
  eq([r.data.event.form[6].hint, 'hint' in r.data.event.form[0]], ['有什么想告诉我们的，比如 第一次跑半马', false], '填写说明去掉首尾空格，没写的不存');
  eq((await as('user-b', 'events')).data.events.find((e) => e.id === id).form.length, 7, '小程序拿到报名表');
  // 更新前的后台页面不带 form：保存别的内容时不把报名表清掉
  r = await call('adminSaveEvent', { id: id, event: Object.assign({}, base, { title: '改了名字' }) });
  eq([r.data.event.title, r.data.event.form.length], ['改了名字', 7], '没带报名表的保存不动报名表');

  // 报名时一起交
  const good = { name: '王小明', gender: '男', idno: '11010519491231002x', tel: '138 0000 1111', size: ['能量胶PRO'], memo: '第一行\n第二行' };
  eq((await as('user-b', 'signup', { eventId: id, answers: { name: '王小明' } })).code, 'form_incomplete', '必填项没填齐报不上');
  eq(signupDoc('user-b', id), undefined, '没留报名记录');
  eq((await as('user-b', 'signup', { eventId: id, answers: Object.assign({}, good, { idno: '110105194912310021' }) })).code, 'bad_answer', '身份证号最后一位对不上');
  eq((await as('user-b', 'signup', { eventId: id, answers: Object.assign({}, good, { gender: '其他' }) })).code, 'bad_answer', '选了不在选项里的');
  eq((await as('user-b', 'signup', { eventId: id, answers: Object.assign({}, good, { tel: '打电话' }) })).code, 'bad_answer', '电话格式不对');
  eq((await as('user-b', 'signup', { eventId: id, answers: Object.assign({}, good, { birth: '2001-02-30' }) })).code, 'bad_answer', '日期不存在');
  eq((await as('user-b', 'signup', { eventId: id, answers: Object.assign({}, good, { size: ['别的胶'] }) })).code, 'bad_answer', '多选选了不在选项里的');
  r = await as('user-b', 'signup', { eventId: id, answers: good });
  eq(r.data.already, false, '填齐了报上名');
  const saved = signupDoc('user-b', id).answers;
  eq(saved.map((a) => [a.id, a.value]), [['name', '王小明'], ['gender', '男'], ['idno', '11010519491231002X'], ['size', ['能量胶PRO']], ['tel', '13800001111'], ['memo', '第一行\n第二行']], '回答整理好存进报名记录，空着的选填项不存');
  eq(saved[0].label, '姓名', '带上当时的标题');
  r = await as('user-b', 'event', { id: id });
  eq([r.data.mine.complete, r.data.mine.answers.name, r.data.mine.answers.size], [true, '王小明', ['能量胶PRO']], '活动详情里拿到本人填的内容');
  eq((await as('user-c', 'event', { id: id })).data.mine, null, '没报名的人没有这一项');
  // 旧版小程序不带 answers：照常报上，之后补填
  r = await as('user-c', 'signup', { eventId: id });
  eq([r.ok, signupDoc('user-c', id).answers], [true, []], '旧版小程序照常报名');
  eq((await as('user-c', 'event', { id: id })).data.mine.complete, false, '旧版报的名显示还没填');
  // 报名后改
  eq((await as('user-c', 'saveAnswers', { eventId: id, answers: { name: '老陈' } })).code, 'form_incomplete', '补填也要填齐必填项');
  r = await as('user-c', 'saveAnswers', { eventId: id, answers: Object.assign({}, good, { name: '老陈' }) });
  eq([r.data.complete, r.data.answers.name], [true, '老陈'], '补填好了');
  r = await as('user-b', 'saveAnswers', { eventId: id, answers: Object.assign({}, good, { size: [], memo: '' }) });
  eq(signupDoc('user-b', id).answers.map((a) => a.id), ['name', 'gender', 'idno', 'tel'], '改成空的选填项整个去掉，不留旧值');
  eq((await call('saveAnswers', { eventId: id, answers: good })).code, 'not_signed', '没报名的人改不了');
  eq((await as('user-b', 'saveAnswers', { eventId: 'trial', answers: good })).code, 'not_signed', '别的活动改不了');
  // 运营后来加了必填项：已经报名的人算没填齐，名单上看得到
  const more = form.concat([{ id: 'shirt', kind: 'single', label: '服装尺码', required: true, options: ['S', 'M', 'L'] }]);
  await call('adminSaveEvent', { id: id, event: Object.assign({}, base, { form: more.filter((f) => f.id !== 'memo') }) });
  eq((await as('user-b', 'event', { id: id })).data.mine.complete, false, '加了必填项以后要补填');
  r = await call('adminSignups', { id: id });
  eq(r.data.form.map((f) => f.id), ['name', 'gender', 'idno', 'birth', 'size', 'tel', 'shirt'], '名单带上现在的报名表');
  eq(r.data.signups.map((s) => s.complete), [false, false], '名单上看得出谁还没填齐');
  eq(r.data.signups[1].answers.find((a) => a.id === 'memo').value, '第一行\n第二行', '删掉的项，之前填的内容还在');
  // 删掉的项之后，他再改报名表：现在报名表上的项换成新的，删掉的那项之前填的内容还留着
  r = await as('user-c', 'saveAnswers', { eventId: id, answers: Object.assign({}, good, { name: '陈老师', shirt: 'L' }) });
  eq(r.data.complete, true, '补填好了');
  eq(signupDoc('user-c', id).answers.find((a) => a.id === 'memo').value, '第一行\n第二行', '再改报名表，删掉的项之前填的内容不丢');
  eq(signupDoc('user-c', id).answers.find((a) => a.id === 'name').value, '陈老师', '现在的项换成新填的');
  eq((await as('user-b', 'adminSignups', { id: id })).code, 'forbidden', '普通会员看不了名单');
  // 用户填表时运营改了报名表：报名的事务里按新的报名表核对
  cloud.state.beforeTx = async () => {
    cloud.state.beforeTx = null;
    cloud.col('events').find((e) => e._id === id).form = more.concat([{ id: 'late', kind: 'text', label: '刚加的', required: true }]);
  };
  eq((await call('signup', { eventId: id, answers: Object.assign({}, good, { shirt: 'M' }) })).code, 'form_changed', '报名表刚改过：报不上，页面重新读取');
  eq(signupDoc('user-a', id), undefined, '没报上就没有记录');
  // 活动开始以后不能再改
  cloud.state.now = now + 10 * DAY;
  eq((await as('user-b', 'saveAnswers', { eventId: id, answers: Object.assign({}, good, { shirt: 'M' }) })).code, 'form_closed', '活动开始以后不能改');
  cloud.state.now = now;
  // 没有报名表的活动照常报名
  r = await as('user-b', 'signup', { eventId: 'trial', answers: {} });
  eq([r.ok, signupDoc('user-b', 'trial').answers], [true, []], '没有报名表的活动照常报名');
  eq((await as('user-b', 'saveAnswers', { eventId: 'trial', answers: {} })).code, 'no_form', '没有报名表的活动没什么可改');
  // 清掉报名表
  r = await call('adminSaveEvent', { id: id, event: Object.assign({}, base, { form: [] }) });
  eq(r.data.event.form, [], '可以清掉报名表');
}

/** 现场互动：运营在后台建、开、关；大转盘在云端抽，每人次数和奖品数量不超；中奖后现场核销 */
async function interactTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const realRandom = require('crypto').randomInt;
  const rolls = [];
  // 抽奖用的随机数：测试里按顺序给定；没给的时候取最大的数，落在「没中」那一段
  require('crypto').randomInt = (n) => (rolls.length ? rolls.shift() : n - 1);

  eq((await call('liveNope')).code, 'unknown_action', '未知接口');
  eq((await call('events')).data.live, [], '没有互动时没有入口');
  eq((await call('interaction', { id: 'nope' })).code, 'not_found', '互动不存在');
  for (const action of ['adminInteractions', 'adminSaveInteraction', 'adminSetInteractionStatus', 'adminDeleteInteraction', 'adminDraws', 'adminRedeem', 'adminInteractionCode']) {
    eq((await call(action, {})).code, 'forbidden', '没加入的人不能用 ' + action);
  }
  await call('register', { code: 'code-a' });
  await as('user-b', 'register', { code: 'code-b' });
  for (const action of ['adminInteractions', 'adminSaveInteraction', 'adminSetInteractionStatus', 'adminDeleteInteraction', 'adminDraws', 'adminRedeem', 'adminInteractionCode']) {
    eq((await call(action, {})).code, 'forbidden', '普通会员不能用 ' + action);
  }
  cloud.col('members').find((m) => m._id === 'user-a').admin = true;

  // 新建：检查
  const wheel = { kind: 'wheel', title: '幸运大转盘', note: '每人两次', audience: 'all', tries: 2,
    prizes: [{ id: 'p1', name: '运动毛巾', total: 1, chance: 30 }, { id: 'p2', name: '能量胶PRO 一支', total: 100, chance: 20.5 }] };
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { kind: 'x' }) })).code, 'bad_kind', '类型要认识');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { title: '' }) })).code, 'missing_title', '要有名称');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { prizes: [] }) })).code, 'missing_prizes', '大转盘要有奖品');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { prizes: [{ id: 'p1', name: 'a', total: 1, chance: 60 }, { id: 'p2', name: 'b', total: 1, chance: 50 }] }) })).code, 'bad_chance', '机会加起来不能超过 100%');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { prizes: [{ id: 'p1', name: 'a', total: 1, chance: 1.234 }] }) })).code, 'bad_chance', '机会最多两位小数');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { prizes: [{ id: 'p1', name: 'a', total: -1, chance: 1 }] }) })).code, 'bad_prize_total', '数量不能是负数');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { tries: 0 }) })).code, 'bad_tries', '每人至少抽一次');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { audience: 'signed' }) })).code, 'missing_event', '只给报名的人参与时要关联活动');
  eq((await call('adminSaveInteraction', { interaction: { kind: 'web', title: '答题', url: 'http://a.com/x' } })).code, 'bad_url', '网页要 https');
  eq((await call('adminSaveInteraction', { interaction: { kind: 'mini', title: '别家', appId: 'abc' } })).code, 'bad_mini', '小程序要有 AppID 或链接');
  let r = await call('adminSaveInteraction', { interaction: wheel });
  const id = r.data.interaction.id;
  ok(/^[a-z0-9]{8}$/.test(id), '互动的 id 是 8 位，放得进小程序码');
  eq([r.data.interaction.status, r.data.interaction.prizes.map((p) => [p.name, p.total, p.chance, p.won])], ['off', [['运动毛巾', 1, 30, 0], ['能量胶PRO 一支', 100, 20.5, 0]]], '新建的是关着的');
  eq((await call('events')).data.live, [], '关着的不出现入口');
  eq((await as('user-b', 'draw', { id: id })).code, 'closed', '关着的不能抽');
  r = await as('user-b', 'interaction', { id: id });
  eq([r.data.interaction.open, r.data.interaction.prizes, r.data.blocked], [false, [{ id: 'p1', name: '运动毛巾' }, { id: 'p2', name: '能量胶PRO 一支' }], ''], '扫码进来看到现在没开放');
  ok(!JSON.stringify(r.data).includes('chance') && !JSON.stringify(r.data).includes('total'), '小程序拿不到机会和数量');

  // 打开：入口出现
  r = await call('adminSetInteractionStatus', { id: id, status: 'on' });
  eq(r.data.interaction.status, 'on', '打开');
  eq((await as('user-b', 'events')).data.live, [{ id: id, title: '幸运大转盘', kind: 'wheel', eventId: '' }], '活动页拿到入口');
  // 抽：第一次落在毛巾上，第二次落在毛巾上但毛巾发完了，第三次没机会了
  rolls.push(100, 2000, 2000);
  r = await as('user-b', 'draw', { id: id });
  eq([r.data.result.win, r.data.result.prizeName, r.data.mine.used, r.data.mine.left], [true, '运动毛巾', 1, 1], '抽中毛巾');
  ok(/^[1-9]\d{5}$/.test(r.data.result.code), '中了有 6 位领奖码，第一位不是 0');
  const code = r.data.result.code;
  r = await as('user-c', 'draw', { id: id });
  eq([r.data.result.win, r.data.result.code], [false, ''], '毛巾只有一条，落在毛巾上的第二个人算没中');
  r = await as('user-b', 'draw', { id: id });
  eq(r.ok, true, '第二次');
  eq((await as('user-b', 'draw', { id: id })).code, 'no_tries', '每人两次，抽完了');
  r = await as('user-b', 'interaction', { id: id });
  eq([r.data.mine.used, r.data.mine.left, r.data.mine.results[0].prizeName, r.data.mine.results[0].code], [2, 0, '运动毛巾', code], '页面上看到自己的结果');
  eq(cloud.col('interactions').find((x) => x._id === id).prizes[0].won, 1, '毛巾记着抽中了一条');
  // 同一个人同时点两次：两次都算，不多出第三次
  cloud.state.openid = 'user-d';
  const both = await Promise.all([call('draw', { id: id }), call('draw', { id: id })]);
  cloud.state.openid = 'user-a';
  eq(both.map((x) => x.ok), [true, true], '同时点两次都返回');
  eq(cloud.col('draws').filter((d) => d.openid === 'user-d').length, 2, '两次都记上，不多不少');
  eq((await as('user-d', 'draw', { id: id })).code, 'no_tries', '再抽就没了');

  // 后台：中奖名单、核销
  r = await call('adminDraws', { id: id });
  eq([r.data.draws, r.data.wins.length, r.data.wins[0].code, r.data.wins[0].memberNo, r.data.wins[0].phone], [5, 1, code, '100002', '13900005678'], '名单里有中奖的人和领奖码');
  eq([r.data.interaction.draws, r.data.interaction.wins], [5, 1], '名单上的互动也带着抽奖次数和中奖人数');
  const drawId = r.data.wins[0].id;
  r = await call('adminRedeem', { id: drawId });
  eq([r.data.redeemed, r.data.already], [true, false], '核销');
  eq((await call('adminRedeem', { id: drawId })).data.already, true, '重复核销说已经领过');
  eq((await as('user-b', 'interaction', { id: id })).data.mine.results[0].redeemed, true, '本人看到已领取');
  eq((await call('adminRedeem', { id: drawId, redeemed: false })).data.redeemed, false, '点错了可以撤回');
  r = await call('adminInteractions');
  eq([r.data.interactions[0].draws, r.data.interactions[0].wins, r.data.interactions[0].redeemed], [5, 1, 0], '列表上有抽奖次数和中奖人数');

  // 修改：版本对不上不让改；数量不能少于已经抽中的
  eq((await call('adminSaveInteraction', { id: id, version: 1, interaction: wheel })).code, 'conflict', '被改过了要重新读取');
  const ver = (await call('adminInteractions')).data.interactions[0].version;
  eq((await call('adminSaveInteraction', { id: id, version: ver, interaction: Object.assign({}, wheel, { prizes: [{ id: 'p1', name: '运动毛巾', total: 0, chance: 30 }] }) })).code, 'prize_below_won', '数量不能少于已经抽中的');
  r = await call('adminSaveInteraction', { id: id, version: ver, interaction: Object.assign({}, wheel, { tries: 3, prizes: [{ id: 'p1', name: '速干毛巾', total: 5, chance: 30 }, { id: 'p3', name: '帽子', total: 2, chance: 10 }] }) });
  eq(r.data.interaction.prizes.map((p) => [p.name, p.won]), [['速干毛巾', 1], ['帽子', 0]], '按 id 留着已经抽中的数');
  eq(r.data.interaction.status, 'on', '改内容不改开关');
  // 编辑页打开时奖品还没人中，保存前有人抽中了：删掉它的保存不能通过（按事务里的数核对）
  const before = (await call('adminInteractions')).data.interactions.find((x) => x.id === id);
  cloud.col('interactions').find((x) => x._id === id).prizes.find((p) => p.id === 'p3').won = 1;
  eq((await call('adminSaveInteraction', { id: id, version: before.version, interaction: Object.assign({}, wheel, { tries: 3, prizes: [{ id: 'p1', name: '速干毛巾', total: 5, chance: 30 }] }) })).code, 'prize_has_winners', '已经有人抽中的奖品不能删');
  eq((await call('adminSaveInteraction', { id: id, version: before.version, interaction: { kind: 'web', title: '改成网页', url: 'https://a.com/x' } })).code, 'prize_has_winners', '有人中过奖的大转盘不能改成别的类型');
  eq(cloud.col('interactions').find((x) => x._id === id).prizes.length, 2, '奖品还在');
  cloud.col('interactions').find((x) => x._id === id).prizes.find((p) => p.id === 'p3').won = 0;
  eq((await as('user-b', 'draw', { id: id })).data.mine.left, 0, '加到每人三次，抽过两次的人还能抽一次');

  // 只给会员、只给报名了的会员
  await call('adminSaveInteraction', { id: id, interaction: Object.assign({}, wheel, { audience: 'member' }) });
  eq((await as('user-z', 'draw', { id: id })).code, 'not_member', '只给会员时没加入的人抽不了');
  eq((await as('user-z', 'interaction', { id: id })).data.blocked, 'not_member', '页面上提示先加入');
  await call('adminSaveInteraction', { id: id, interaction: Object.assign({}, wheel, { audience: 'signed', eventId: 'trial' }) });
  await as('user-c', 'register', { code: 'code-c' });
  eq((await as('user-c', 'draw', { id: id })).code, 'not_signed', '只给报名的人时没报名的抽不了');
  await as('user-c', 'signup', { eventId: 'trial' });
  eq((await as('user-c', 'draw', { id: id })).ok, true, '报了名就能抽');
  eq((await call('event', { id: 'trial' })).data.live.map((x) => x.id), [id], '关联活动的详情里有入口');
  eq((await call('event', { id: 'race' })).data.live, [], '别的活动没有');
  eq((await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { eventId: 'nope' }) })).code, 'missing_event', '关联的活动要存在');

  // 小程序码
  r = await call('adminInteractionCode', { id: id, envVersion: 'trial' });
  eq([cloud.state.codes[0].scene, cloud.state.codes[0].page, cloud.state.codes[0].envVersion, cloud.state.codes[0].checkPath], [id, 'pages/interact/index', 'trial', false], '码里是互动的 id，打开互动页');
  ok(r.data.fileID.indexOf('interact/' + id) >= 0 && r.data.url, '码存进云存储，返回地址');
  cloud.state.codeError = 41030;
  eq((await call('adminInteractionCode', { id: id })).code, 'code_failed', '生成失败时说清楚');
  cloud.state.codeError = null;

  // 网页、其他小程序
  r = await call('adminSaveInteraction', { interaction: { kind: 'web', title: '现场答题', url: 'https://h5.example.com/quiz?a=1', audience: 'all' } });
  const web = r.data.interaction.id;
  await call('adminSetInteractionStatus', { id: web, status: 'on' });
  r = await as('user-b', 'interaction', { id: web });
  eq([r.data.interaction.url, r.data.mine], ['https://h5.example.com/quiz?a=1', null], '网页互动给地址');
  eq((await as('user-b', 'draw', { id: web })).code, 'bad_kind', '网页互动不能抽奖');
  r = await call('adminSaveInteraction', { interaction: { kind: 'mini', title: '别家抽奖', shortLink: '#小程序://抽奖助手/abc', appId: 'wx0123456789abcdef' } });
  eq([r.data.interaction.shortLink, r.data.interaction.appId], ['#小程序://抽奖助手/abc', ''], '填了链接就用链接');
  r = await call('adminSaveInteraction', { interaction: { kind: 'mini', title: '别家抽奖', appId: 'wx0123456789abcdef', path: 'pages/index?x=1' } });
  eq([r.data.interaction.appId, r.data.interaction.path], ['wx0123456789abcdef', 'pages/index?x=1'], '或者 AppID 加路径');
  eq((await as('user-b', 'events')).data.live.length, 2, '两个开着的互动都有入口');

  // 删除：还有中了奖没领的不让删（删了中奖的人找不到领奖码），都领了以后关掉、不再列出，记录还在
  eq((await call('adminDeleteInteraction', { id: id })).code, 'has_unredeemed', '还有没领的奖不让删');
  ok(cloud.col('interactions').find((x) => x._id === id).deleted !== true, '没删');
  for (const d of cloud.col('draws').filter((x) => x.interactionId === id && x.win && !x.redeemed)) await call('adminRedeem', { id: d._id });
  await call('adminDeleteInteraction', { id: id });
  eq((await call('adminInteractions')).data.interactions.some((x) => x.id === id), false, '删掉的不再列出');
  eq((await as('user-b', 'interaction', { id: id })).code, 'not_found', '删掉的扫码也进不来');
  eq((await as('user-b', 'events')).data.live.map((x) => x.id), [web], '入口跟着消失');
  ok(cloud.col('draws').some((d) => d.interactionId === id), '抽奖记录还在');
  eq((await call('adminDeleteInteraction', { id: id })).code, 'not_found', '删过的再删');

  // 事务提交了、结果没传回来：按写下的记录返回，不多抽
  r = await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { tries: 1 }) });
  const once = r.data.interaction.id;
  await call('adminSetInteractionStatus', { id: once, status: 'on' });
  cloud.state.txFails = 'after';
  rolls.push(100);
  r = await as('user-b', 'draw', { id: once });
  eq([r.ok, r.data.result.win, r.data.mine.used], [true, true, 1], '结果没传回来也按抽过一次返回');
  eq((await as('user-b', 'draw', { id: once })).code, 'no_tries', '没有多出一次');

  // 领奖码在一个互动里不重复：第二个人先抽到和第一个人一样的码，换一个
  const crypto = require('crypto');
  const realBytes = crypto.randomBytes;
  let sameCode = 0;
  crypto.randomBytes = (size) => {
    if (sameCode > 0 && (size === 1 || size === 10)) { if (size === 10) sameCode -= 1; return Buffer.alloc(size); }
    return realBytes(size);
  };
  try {
    r = await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { tries: 1, prizes: [{ id: 'p1', name: '必中', total: 10, chance: 100 }] }) });
    const sure = r.data.interaction.id;
    await call('adminSetInteractionStatus', { id: sure, status: 'on' });
    sameCode = 1;
    const first = (await as('user-b', 'draw', { id: sure })).data.result.code;
    sameCode = 1;
    const second = (await as('user-c', 'draw', { id: sure })).data.result.code;
    eq(first, '100000', '第一个人拿到 100000');
    ok(/^[1-9]\d{5}$/.test(second) && second !== first, '第二个人撞上了，换了一个不重复的码');
    eq(cloud.col('draw_codes').filter((c) => c.interactionId === sure).map((c) => c.code).sort(), [first, second].sort(), '每个发出去的码占一条');
  } finally { crypto.randomBytes = realBytes; }

  // 谁能参与在事务里再核对一次：刚好被改成只给报名的人，没加入的人抽不到
  r = await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { audience: 'all', tries: 1, prizes: [{ id: 'p1', name: '必中', total: 10, chance: 100 }] }) });
  const open = r.data.interaction.id;
  await call('adminSetInteractionStatus', { id: open, status: 'on' });
  cloud.state.beforeTx = async () => {
    cloud.state.beforeTx = null;
    Object.assign(cloud.col('interactions').find((x) => x._id === open), { audience: 'signed', eventId: 'trial' });
  };
  eq((await as('user-y', 'draw', { id: open })).code, 'not_member', '抽的时候范围刚收紧：不是会员的抽不到');
  eq(cloud.col('draws').filter((d) => d.interactionId === open).length, 0, '没有留下抽奖记录');
  // 报名刚被取消：抽不到
  cloud.col('members').push({ _id: 'user-s', openid: 'user-s', phone: '13300003333', memberNo: '100777', numbered: true, points: 0, welcomeBonus: true, ledgerVersion: 1, createdAt: new Date(cloud.state.now) });
  await as('user-s', 'signup', { eventId: 'trial', answers: {} });
  cloud.state.beforeTx = async () => {
    cloud.state.beforeTx = null;
    cloud.state.data.signups = cloud.col('signups').filter((x) => x._id !== 'user-s_trial');
  };
  eq((await as('user-s', 'draw', { id: open })).code, 'not_signed', '抽的时候报名刚被取消：抽不到');

  // 中奖的人超过名单上限：说明没列全，按完整的领奖码能查到后面的人
  const many = cloud.col('interactions').find((x) => x._id === open);
  for (let i = 0; i < 2001; i++) {
    cloud.col('draws').push({ _id: open + '_bulk' + i + '_1', interactionId: open, openid: 'bulk' + i, n: 1, win: true, prizeId: 'p1', prizeName: '必中',
      code: String(200000 + i), redeemed: false, createdAt: new Date(cloud.state.now + i) });
  }
  r = await call('adminDraws', { id: many._id });
  eq([r.data.wins.length, r.data.winsTotal, r.data.partial], [2000, 2001, true], '名单最多 2000 人，说明没列全');
  ok(!r.data.wins.some((w) => w.code === '202000'), '最后一个人不在名单里');
  r = await call('adminDraws', { id: many._id, code: '202000' });
  eq([r.data.wins.map((w) => w.code), r.data.partial, r.data.winsTotal], [['202000'], false, 2001], '按领奖码直接查到');
  eq((await call('adminRedeem', { id: r.data.wins[0].id })).data.redeemed, true, '查到的就能核销');

  // 机会加起来正好 100%：转盘上只放奖品；抽中已发完的改发保底奖（机会最大的），保底奖也发完了才算谢谢参与
  r = await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { audience: 'all', tries: 1, prizes: [
    { id: 'p1', name: '贴纸', total: 2, chance: 60 }, { id: 'p2', name: '号码挂带', total: 1, chance: 20 },
    { id: 'p3', name: '抽绳袋', total: 1, chance: 15 }, { id: 'p4', name: '能量胶PRO 一盒', total: 1, chance: 5 }] }) });
  const full = r.data.interaction.id;
  await call('adminSetInteractionStatus', { id: full, status: 'on' });
  eq([(await as('user-f1', 'interaction', { id: full })).data.interaction.full, (await as('user-f1', 'interaction', { id: once })).data.interaction.full], [true, false],
    '加起来 100% 的转盘不放谢谢参与，不到 100% 的照旧');
  const roll = async (who, at) => { rolls.push(at); return (await as(who, 'draw', { id: full })).data.result; };
  let got = await roll('user-f1', 9600);
  eq([got.win, got.prizeName], [true, '能量胶PRO 一盒'], '落在最后 5% 上抽中能量胶');
  got = await roll('user-f2', 9999);
  eq([got.win, got.prizeId, got.prizeName], [true, 'p1', '贴纸'], '能量胶发完了，落在它上面改发保底的贴纸');
  ok(/^[1-9]\d{5}$/.test(got.code), '改发的也有领奖码');
  got = await roll('user-f3', 0);
  eq([got.win, got.prizeName], [true, '贴纸'], '贴纸发完最后一份');
  eq((await as('user-f3', 'interaction', { id: full })).data.interaction.full, false, '保底奖发完了，转盘上要放谢谢参与');
  got = await roll('user-f4', 6000);
  eq([got.win, got.prizeName], [true, '号码挂带'], '还有剩的奖照常抽中');
  got = await roll('user-f5', 100);
  eq([got.win, got.prizeId, got.code], [false, '', ''], '落在发完的保底奖上算谢谢参与');
  got = await roll('user-f6', 9500);
  eq(got.win, false, '能量胶和保底奖都发完了算谢谢参与');
  eq(cloud.col('interactions').find((x) => x._id === full).prizes.map((p) => p.won), [2, 1, 0, 1], '改发的记在保底奖上，没有超发');
  // 机会一样大时保底奖取排在前面的
  r = await call('adminSaveInteraction', { interaction: Object.assign({}, wheel, { audience: 'all', tries: 1, prizes: [
    { id: 'a', name: '帽子', total: 5, chance: 50 }, { id: 'b', name: '毛巾', total: 0, chance: 50 }] }) });
  const tie = r.data.interaction.id;
  await call('adminSetInteractionStatus', { id: tie, status: 'on' });
  rolls.push(7000);
  eq((await as('user-f1', 'draw', { id: tie })).data.result.prizeId, 'a', '一样大时改发排在前面的');
  require('crypto').randomInt = realRandom;
}

/** 电脑端后台：网页没有微信身份，靠小程序里取的一次性登录码登录，之后带着凭证调后台接口 */
async function webTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  // 网页来的调用：没有 openid
  const web = async (action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = '';
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };

  await call('register', { code: 'code-a' });
  eq((await call('adminWebCode')).code, 'forbidden', '普通会员取不了登录码');
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;

  // 没有微信身份、也没登录：什么都做不了
  eq((await web('nope')).code, 'unknown_action', '网页调不存在的接口');
  for (const action of ['bootstrap', 'register', 'savePlan', 'signup', 'points', 'setNickname', 'subscribeNews', 'pastEvents', 'readInbox', 'adminWebCode']) {
    eq((await web(action, { webToken: 'x' })).code, 'no_openid', '网页不能调小程序用户的接口 ' + action);
  }
  for (const action of ['adminEvents', 'adminSaveEvent', 'adminNotice', 'adminAdjustPoints', 'adminUploadCover', 'webMe']) {
    eq((await web(action)).code, 'web_expired', '没登录调不了 ' + action);
    eq((await web(action, { webToken: 'f'.repeat(64) })).code, 'web_expired', '凭证是瞎编的调不了 ' + action);
  }

  // 登录码：12 位数字，只能用一次
  let r = await call('adminWebCode');
  const code = r.data.code;
  ok(/^\d{12}$/.test(code) && r.data.expiresIn === 300, '登录码是 12 位数字，5 分钟内有效');
  eq((await web('webLogin', { code: '000000000000' === code ? '111111111111' : '000000000000' })).code, 'bad_code', '登录码不对');
  eq((await web('webLogin', { code: code.slice(0, 8) })).code, 'bad_code', '只输了前 8 位');
  eq((await web('webLogin', { code: '123' })).code, 'bad_code', '登录码位数不对');
  r = await web('webLogin', { code: code.slice(0, 4) + ' ' + code.slice(4, 8) + ' ' + code.slice(8) });
  const token = r.data.token;
  ok(/^[0-9a-f]{64}$/.test(token), '登录成功拿到凭证（中间带空格也认）');
  eq((await web('webLogin', { code: code })).code, 'bad_code', '登录码用过一次就作废');
  const stored = JSON.stringify(cloud.col('admin_web'));
  ok(stored.indexOf(code) < 0 && stored.indexOf(token) < 0, '库里不存登录码和凭证的原文');

  // 带着凭证：能调后台接口，不能调别的
  eq((await web('adminEvents', { webToken: token })).data.events.length, 4, '登录后能看到活动');
  eq((await web('webMe', { webToken: token })).data.memberNo, '100001', '知道登录的是谁');
  eq((await web('register', { webToken: token, code: 'code-b' })).code, 'no_openid', '凭证不能拿来调小程序用户的接口');
  r = await web('adminSaveNotice', { webToken: token, notice: { title: '网页发的', content: '内容', enabled: true } });
  eq(cloud.col('settings')[0].updatedBy, 'user-a', '网页上的操作记在这位管理员名下');

  // 传头图：只收图片，有大小上限
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
  eq((await web('adminUploadCover', { webToken: token, data: '' })).code, 'missing_file', '没有文件');
  eq((await web('adminUploadCover', { webToken: token, data: Buffer.from('<script>alert(1)</script>').toString('base64') })).code, 'bad_file', '不是图片不收');
  eq((await web('adminUploadCover', { webToken: token, data: Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]).toString('base64') })).code, 'file_too_large', '超过 2MB 不收');
  r = await web('adminUploadCover', { webToken: token, data: png.toString('base64') });
  ok(/^cloud:\/\/mock-env\/events\/\d+-[0-9a-f]{8}\.png$/.test(r.data.fileID) && r.data.url.indexOf('https://') === 0, '图片存进云存储的 events/ 目录，返回 fileID 和预览地址');
  ok(cloud.state.files[r.data.fileID].equals(png), '存的就是传上来的内容');
  const fileID = r.data.fileID;
  r = await web('adminFileUrls', { webToken: token, ids: [fileID, 'https://evil.test/x.png', 42] });
  eq(Object.keys(r.data.urls), [fileID], '只给云存储里的文件换地址');
  eq((await call('adminUploadCover', { data: png.toString('base64') })).ok, true, '小程序里的管理员也能用这个接口');

  // 凭证过期、退出登录
  const session = cloud.col('admin_web').find((d) => d.kind === 'session');
  const realExpiry = session.expiresAt;
  ok(realExpiry - cloud.state.now > 11 * 3600 * 1000 && realExpiry - cloud.state.now <= 12 * 3600 * 1000, '登录一次管 12 小时');
  session.expiresAt = cloud.state.now - 1;
  eq((await web('adminEvents', { webToken: token })).code, 'web_expired', '凭证过期后要重新登录');
  session.expiresAt = realExpiry;
  // 登录之后被撤掉管理员：凭证还在，但后台接口调不通
  cloud.col('members').find((d) => d._id === 'user-a').admin = false;
  eq((await web('adminEvents', { webToken: token })).code, 'forbidden', '被撤掉管理员后，已登录的网页也用不了');
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;
  eq((await web('webLogout', { webToken: token })).ok, true, '退出登录');
  eq((await web('adminEvents', { webToken: token })).code, 'web_expired', '退出后凭证作废');

  // 登录码过期
  const code2 = (await call('adminWebCode')).data.code;
  cloud.col('admin_web').filter((d) => d.kind === 'code' && !d.used).forEach((d) => { d.expiresAt = cloud.state.now - 1; });
  eq((await web('webLogin', { code: code2 })).code, 'bad_code', '登录码过了 5 分钟不能用');

  // 取登录码之后被撤掉管理员：登录不了
  const code3 = (await call('adminWebCode')).data.code;
  cloud.col('members').find((d) => d._id === 'user-a').admin = false;
  eq((await web('webLogin', { code: code3 })).code, 'bad_code', '取码之后被撤掉管理员，登录不了');
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;

  // 乱输多少次都不影响别人登录：网页没有微信身份，分不清谁是谁，要是「输错几次就锁」，
  // 任何人乱输几次就能把管理员挡在外面。输错也不往库里写东西
  const code4 = (await call('adminWebCode')).data.code;
  const before = JSON.stringify(cloud.col('admin_web'));
  for (let i = 0; i < 50; i++) {
    const wrong = String(100000000000 + i);
    eq((await web('webLogin', { code: wrong === code4 ? '999999999999' : wrong })).code, 'bad_code', '第 ' + (i + 1) + ' 次乱输');
  }
  eq(JSON.stringify(cloud.col('admin_web')), before, '乱输不往库里写任何东西');
  ok((await web('webLogin', { code: code4 })).ok, '别人乱输了 50 次，管理员照样能用自己的登录码登录');

  // 登录码每一位都是随机的：取 200 个，没有重复，十个数字都出现过
  const many = [];
  for (let i = 0; i < 200; i++) many.push((await call('adminWebCode')).data.code);
  eq(new Set(many).size, 200, '登录码不重复');
  eq(new Set(many.join('').split('')).size, 10, '十个数字都会出现');
}

async function signupFailureTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.now += DAY + HOUR;
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const count = () => cloud.col('events').find((e) => e._id === 'race').signupCount;
  await call('register', { code: 'code-a' });

  cloud.state.txFails = 'always';
  eq((await call('signup', { eventId: 'race' })).code, 'server_error', '事务一直提交不了时报错');
  cloud.state.txFails = null;
  eq(count(), undefined, '没提交：名额没动');
  eq(cloud.col('signups').length, 0, '没有留下报名记录');

  cloud.state.addFails = 'before';
  eq((await call('signup', { eventId: 'race' })).data.already, false, '事务撞上了一次：自己再试，报上');
  eq([count(), cloud.col('signups').length], [1, 1], '重试不会多占名额');
  cloud.col('signups').length = 0;
  cloud.col('events').find((e) => e._id === 'race').signupCount = 0;

  cloud.state.txFails = 'after';
  eq((await call('signup', { eventId: 'race' })).data.already, false, '提交了但结果没传回来：按成功处理');
  eq([count(), cloud.col('signups').length], [1, 1], '结果丢失时不会再报一次');

  cloud.state.openid = 'user-b';
  await call('register', { code: 'code-b' });
  eq((await call('signup', { eventId: 'race' })).code, 'full', '名额没有被多放出去');
  eq(cloud.col('signups').length, 1, '只有一条报名记录');
}

/** 定时提醒：两次执行重叠不重复发；活动很多时不漏 */
/** 用积分报名、报名名单、取消报名、取消活动 */
async function paidSignupTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const member = (id) => cloud.col('members').find((m) => m._id === id);
  const event = (id) => cloud.col('events').find((e) => e._id === id);
  const logs = (id) => cloud.col('point_logs').filter((l) => l.openid === id).map((l) => [l.delta, l.reason]);

  await call('register', { code: 'code-a' });
  member('user-a').admin = true;
  await as('user-b', 'register', { code: 'code-b' });
  await as('user-c', 'register', { code: 'code-c' });
  await as('user-b', 'setNickname', { nickname: '老李' });

  // 后台给活动设报名积分和联系方式
  eq((await call('adminSaveEvent', { event: { type: '赛事', title: '欢乐爬', status: 'published', date: cloud.state.now + 9 * DAY, cost: 2000000 } })).code, 'bad_cost', '积分数太大');
  let r = await call('adminSaveEvent', { event: { type: '赛事', title: '欢乐爬', status: 'published', date: cloud.state.now + 9 * DAY, quota: 3, cost: 300, contact: '客服电话 021-0000' } });
  const climb = r.data.event.id;
  eq([r.data.event.cost, r.data.event.contact], [300, '客服电话 021-0000'], '活动存下报名积分和联系方式');
  r = (await as('user-b', 'events')).data.events.find((e) => e.id === climb);
  eq([r.cost, r.contact], [300, '客服电话 021-0000'], '小程序里的活动带着这两项');
  eq(event('trial').cost, undefined, '以前的活动没有这一项');
  eq((await as('user-b', 'events')).data.events.find((e) => e.id === 'trial').cost, 0, '没设的按 0 算');

  // 积分够：扣掉，记一笔，返回最新的积分
  r = await as('user-b', 'signup', { eventId: climb });
  eq([r.ok, r.data.member.points, member('user-b').points, event(climb).signupCount], [true, 200, 200, 1], '报名用掉 300 积分');
  eq(logs('user-b').slice(-1)[0], [-300, '报名「欢乐爬」'], '积分记录里有这一笔');
  eq(cloud.col('signups').find((s) => s._id === 'user-b_' + climb).cost, 300, '报名记录里记着用了多少');
  eq([(await as('user-b', 'signup', { eventId: climb })).data.already, member('user-b').points], [true, 200], '重复报名不再扣');

  // 积分不够：报不了，名额不占
  member('user-c').points = 299;
  eq((await as('user-c', 'signup', { eventId: climb })).code, 'insufficient_points', '积分不够不能报');
  eq([member('user-c').points, event(climb).signupCount], [299, 1], '没扣积分，也没占名额');
  // 同一个人两个请求同时进来：只成一个，只扣一次
  member('user-c').points = 300;
  cloud.state.openid = 'user-c';
  const twice = await Promise.all([call('signup', { eventId: climb }), call('signup', { eventId: climb })]);
  cloud.state.openid = 'user-a';
  eq([twice.every((x) => x.ok), member('user-c').points, event(climb).signupCount, logs('user-c').filter((l) => l[0] === -300).length], [true, 0, 2, 1], '同时点两次：只扣一次积分，只占一个名额');
  // 名额满了：不扣积分
  event(climb).quota = 2;
  eq([(await call('signup', { eventId: climb })).code, member('user-a').points], ['full', 500], '名额满了不扣积分');
  // 报名记录没写成：名额和积分都还回去
  await call('adminSaveEvent', { id: climb, event: { type: '赛事', title: '欢乐爬', status: 'published', date: cloud.state.now + 9 * DAY, quota: 5, cost: 300, contact: '客服电话 021-0000' } });
  cloud.state.txFails = 'always';
  eq([(await call('signup', { eventId: climb })).code, member('user-a').points, event(climb).signupCount], ['server_error', 500, 2], '事务没提交：积分和名额都没动');
  cloud.state.txFails = null;
  eq(logs('user-a').filter((l) => l[0] < 0), [], '也没有多出积分记录');

  // 报名名单：只有管理员能看，带完整手机号
  eq((await as('user-b', 'adminSignups', { id: climb })).code, 'forbidden', '普通会员看不了名单');
  eq((await call('adminSignups', { id: 'nope' })).code, 'not_found', '活动不存在');
  r = await call('adminSignups', { id: climb });
  eq(r.data.signups.map((s) => [s.nickname, s.memberNo, s.phone, s.cost]), [['老李', '100002', '13900005678', 300], ['', '100003', '13700002222', 300]], '名单按报名先后排，带昵称、会员编号、完整手机号、用的积分');
  ok(r.data.signups.every((s) => s.at > 0) && !JSON.stringify(r.data).includes('user-b'), '带报名时间，不带 openid');

  // 管理员取消某个人的报名：名额让出来，积分退回，留一条消息；之后他可以重新报
  eq((await as('user-b', 'adminCancelSignup', { id: climb, memberNo: '100002' })).code, 'forbidden', '普通会员不能取消');
  eq((await call('adminCancelSignup', { id: climb, memberNo: '100001' })).code, 'not_signed', '没报名的人取消不了');
  r = await call('adminCancelSignup', { id: climb, memberNo: '100002' });
  eq([r.ok, r.data.event.signupCount, member('user-b').points], [true, 1, 500], '取消后名额让出来，300 积分退回');
  eq(logs('user-b').slice(-1)[0], [300, '退回「欢乐爬」的报名积分'], '积分记录里有退回的一笔');
  eq((await call('adminCancelSignup', { id: climb, memberNo: '100002' })).code, 'not_signed', '再取消一次：已经不在名单里，不会退两次');
  eq(member('user-b').points, 500, '积分没有多退');
  r = (await as('user-b', 'bootstrap')).data;
  eq([r.signups.includes(climb), r.inbox.map((m) => [m.title, m.content])], [false, [['报名已取消', '你在「欢乐爬」的报名已被取消，300 积分已退回。有疑问请联系 客服电话 021-0000。']]], '他下次打开小程序：报名没了，有一条消息');
  await as('user-c', 'readInbox', { ids: [r.inbox[0].id] });
  eq((await as('user-b', 'bootstrap')).data.inbox.length, 1, '别人不能把他的消息标成已读');
  await as('user-b', 'readInbox', { ids: [r.inbox[0].id] });
  eq((await as('user-b', 'bootstrap')).data.inbox, [], '看过以后不再弹');
  ok((await as('user-b', 'signup', { eventId: climb })).ok && member('user-b').points === 200, '被取消的人可以重新报名');

  // 取消整场活动：下架，所有人撤掉、退积分、留消息。人多时分几次做完
  for (let i = 0; i < 60; i++) {
    cloud.col('members').push({ _id: 'm' + i, openid: 'm' + i, phone: '1360000' + (1000 + i), memberNo: String(200000 + i), points: 0, welcomeBonus: true, numbered: true, createdAt: new Date(cloud.state.now) });
    cloud.col('signups').push({ _id: 'm' + i + '_' + climb, openid: 'm' + i, eventId: climb, cost: 300, createdAt: new Date(cloud.state.now) });
  }
  event(climb).signupCount = 62;
  eq((await as('user-b', 'adminCancelEvent', { id: climb })).code, 'forbidden', '普通会员不能取消活动');
  r = await call('adminCancelEvent', { id: climb });
  eq([r.data.remaining, r.data.event.status, r.data.event.cancelled], [22, 'draft', true], '第一次处理 40 人，活动已下架并标成取消');
  eq((await as('user-a', 'signup', { eventId: climb })).code, 'not_found', '取消中的活动不能再报名');
  r = await call('adminCancelEvent', { id: climb });
  eq([r.data.remaining, r.data.event.signupCount], [0, 0], '第二次做完，名单清空');
  eq([member('user-b').points, member('user-c').points, member('m0').points, member('m59').points], [500, 300, 300, 300], '每个人的积分都退回了');
  eq((await as('user-c', 'bootstrap')).data.inbox.map((m) => [m.title, m.content]), [['活动取消', '「欢乐爬」取消了，你的报名已撤销，300 积分已退回。有疑问请联系 客服电话 021-0000。']], '每个人收到活动取消的消息');
  eq((await call('adminCancelEvent', { id: climb })).data.remaining, 0, '再点一次不会出错，也不会多退');
  eq(member('m0').points, 300, '积分没有多退');

  // 报名时同意了订阅消息的：取消时还会用那一条额度发一条微信通知
  await call('adminSaveEvent', { event: { type: '赛事', title: '夜跑', status: 'published', date: cloud.state.now + 6 * DAY, city: '上海', cost: 100 } });
  const night = cloud.col('events').find((e) => e.title === '夜跑')._id;
  await as('user-b', 'signup', { eventId: night, templateId: 'tmpl' });
  await as('user-c', 'signup', { eventId: night });
  cloud.state.sent.length = 0;
  await call('adminCancelSignup', { id: night, memberNo: '100002' });
  eq(cloud.state.sent.map((m) => [m.touser, m.templateId, m.page, m.data.thing1.value, m.data.thing4.value]), [['user-b', 'tmpl', 'pages/event-detail/index?id=' + night, '夜跑', '你的报名已取消，积分已退回']], '同意过订阅的人收到一条微信通知');
  const fmt = require('../cloudfunctions/api/template.js').formatTime;
  eq(cloud.state.sent[0].data.time3.value, fmt(cloud.state.now), '截止时间一栏填的是取消的时间，不是原来的报名截止时间');
  cloud.state.sent.length = 0;
  cloud.state.sendError = 43101;
  ok((await call('adminCancelSignup', { id: night, memberNo: '100003' })).ok, '没订阅的人照样能取消');
  cloud.state.sendError = null;
  eq([cloud.state.sent.length, (await as('user-c', 'bootstrap')).data.inbox.slice(-1)[0].title], [0, '报名已取消'], '没订阅的不发微信通知，站内消息照留');
  // 两个云函数里的模板文件是同一份
  const fs = require('fs');
  const path = require('path');
  eq(fs.readFileSync(path.join(__dirname, '../cloudfunctions/api/template.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '../cloudfunctions/remind/template.js'), 'utf8'), 'api 和 remind 里的订阅消息模板文件一致');

  // 不用积分的活动：取消时不提积分
  ok((await as('user-b', 'signup', { eventId: 'trial' })).ok, '报一场不用积分的');
  await call('adminCancelSignup', { id: 'trial', memberNo: '100002' });
  eq((await as('user-b', 'bootstrap')).data.inbox.slice(-1)[0].content, '你在「试用装申领」的报名已被取消。', '不用积分的活动：消息里不提积分，没填联系方式就不写');
}

/** 往期的赞助赛事：存在云端，运营在后台增删改，不用重新发版 */
/** 报名和取消中途出错、互相撞上时：积分和名额不能对不上 */
async function signupRecoveryTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const member = (id) => cloud.col('members').find((m) => m._id === id);
  const event = (id) => cloud.col('events').find((e) => e._id === id);
  const logs = (id) => cloud.col('point_logs').filter((l) => l.openid === id && l.reason !== 'welcome').map((l) => l.delta);
  const inbox = (id) => (state().inbox || []).filter((m) => m.openid === id).length;
  const state = () => cloud.state.data;
  await call('register', { code: 'code-a' });
  member('user-a').admin = true;
  await as('user-b', 'register', { code: 'code-b' });
  await as('user-c', 'register', { code: 'code-c' });
  const make = async (title) => (await call('adminSaveEvent', { event: { type: '赛事', title: title, status: 'published', date: cloud.state.now + 9 * DAY, cost: 100, quota: 5 } })).data.event.id;
  const run = await make('晨跑');

  // 扣积分那一步做成了但结果没传回来：不会扣了积分却没报上，再点也不会扣第二次
  cloud.state.txFails = 'after';
  let r = await as('user-b', 'signup', { eventId: run });
  eq([r.data.already, member('user-b').points, event(run).signupCount, logs('user-b')], [false, 400, 1, [-100]], '结果丢了：报上了，只扣一次');
  eq([(await as('user-b', 'signup', { eventId: run })).data.already, member('user-b').points, event(run).signupCount], [true, 400, 1], '再点一次：已经报过，不再扣');
  // 一直提交不了：什么都没变
  cloud.state.txFails = 'always';
  eq((await as('user-c', 'signup', { eventId: run })).code, 'server_error', '提交不了时报错');
  cloud.state.txFails = null;
  eq([member('user-c').points, event(run).signupCount, logs('user-c'), cloud.col('signups').length], [500, 1, [], 1], '没扣积分、没占名额、没有记录');

  // 取消报名中途出错：记录还在、积分没动，再点一次能做完，不会漏退也不会多退
  cloud.state.txFails = 'always';
  eq((await call('adminCancelSignup', { id: run, memberNo: '100002' })).code, 'server_error', '取消做不成时报错');
  cloud.state.txFails = null;
  eq([cloud.col('signups').length, member('user-b').points, event(run).signupCount, inbox('user-b')], [1, 400, 1, 0], '没做成：报名还在，积分和名额没动，也没留消息');
  ok((await call('adminCancelSignup', { id: run, memberNo: '100002' })).ok, '再点一次做成');
  eq([cloud.col('signups').length, member('user-b').points, event(run).signupCount, inbox('user-b'), logs('user-b')], [0, 500, 0, 1, [-100, 100]], '报名撤了，积分退回一次，留了一条消息');
  // 取消做成了但结果没传回来：积分已经退好，再点提示不在名单里，不会多退
  await as('user-b', 'signup', { eventId: run });
  cloud.state.txFails = 'after';
  await call('adminCancelSignup', { id: run, memberNo: '100002' });
  eq([cloud.col('signups').length, member('user-b').points], [0, 500], '结果丢了：其实已经撤掉并退回');
  eq([(await call('adminCancelSignup', { id: run, memberNo: '100002' })).code, member('user-b').points], ['not_signed', 500], '再点不会多退');

  // 取消整场活动时，有人的报名正走到一半（已经看过活动是上架的，还没扣积分）：他报不上，也不会被扣积分
  const race2 = await make('夜跑');
  let cancelled = null;
  cloud.state.beforeTx = async () => {
    cloud.state.beforeTx = null;
    cancelled = await as('user-a', 'adminCancelEvent', { id: race2 });
  };
  r = await as('user-c', 'signup', { eventId: race2 });
  eq([cancelled.data.remaining, r.code], [0, 'not_found'], '活动先取消完了，走到一半的报名报不上');
  eq([member('user-c').points, cloud.col('signups').filter((x) => x.eventId === race2).length, event(race2).signupCount || 0, logs('user-c')], [500, 0, 0, []], '没扣积分，取消了的活动上没有留下报名');

  // 取消整场活动时有一个人一时撤不掉：别人照撤，他留在名单里，再调一次撤完
  const race3 = await make('山路');
  await as('user-b', 'signup', { eventId: race3 });
  await as('user-c', 'signup', { eventId: race3 });
  let cancelTransactions = 0;
  cloud.state.beforeTx = () => {
    // 第一个事务是下架活动；让第二个、即第一位会员退款的事务失败。
    if (++cancelTransactions === 2) { cloud.state.txFails = 'before'; cloud.state.beforeTx = null; }
  };
  r = await call('adminCancelEvent', { id: race3 });
  eq([r.ok, r.data.remaining, member('user-b').points + member('user-c').points], [true, 1, 900], '一个没撤成：算在还剩的人数里，另一个已经退了');
  r = await call('adminCancelEvent', { id: race3 });
  eq([r.data.remaining, member('user-b').points, member('user-c').points], [0, 500, 500], '再调一次撤完，每人只退一次');

  // 取消走到一半时，这个人已经被另一个请求撤掉、又按新的积分数重新报了：不动他新报的这一次，也不照旧的数退
  const race4 = await make('湖边');
  await as('user-b', 'signup', { eventId: race4 });
  cloud.state.beforeTx = async () => {
    cloud.state.beforeTx = null;
    const doc = cloud.col('signups').find((x) => x._id === 'user-b_' + race4);
    Object.assign(doc, { token: 'another', cost: 200 });
    member('user-b').points = 300;
  };
  r = await call('adminCancelSignup', { id: race4, memberNo: '100002' });
  eq([r.code, member('user-b').points, cloud.col('signups').filter((x) => x.eventId === race4).length], ['not_signed', 300, 1], '读到之后报名换成了另一次：不撤、不退');
  ok((await call('adminCancelSignup', { id: race4, memberNo: '100002' })).ok && member('user-b').points === 500, '再点一次：撤的是新的这一次，照新的数退');

  // 取消过的活动被重新上架，再取消一次：还是要下架，不然撤完了还能接着报
  const race5 = await make('城墙');
  await call('adminCancelEvent', { id: race5 });
  r = await call('adminSetEventStatus', { id: race5, status: 'published' });
  eq([r.data.event.status, r.data.event.cancelled], ['published', false], '重新上架后不再是已取消');
  await as('user-b', 'signup', { eventId: race5 });
  r = await call('adminCancelEvent', { id: race5 });
  eq([r.data.remaining, r.data.event.status, r.data.event.cancelled, member('user-b').points], [0, 'draft', true, 500], '再取消：下架、标成取消、积分退回');
  eq((await as('user-b', 'signup', { eventId: race5 })).code, 'not_found', '取消以后报不了');
  event(race5).status = 'published';
  r = await call('adminCancelEvent', { id: race5 });
  eq(r.data.event.status, 'draft', '标着已取消但还上架着的活动：取消时照样下架');
  r = await call('adminSaveEvent', { id: race5, event: { type: '赛事', title: '城墙', status: 'published', date: cloud.state.now + 9 * DAY, cost: 100 } });
  eq(r.data.event.cancelled, false, '在表单里重新上架也清掉已取消');

  // 会员确认的是 100 积分，点下去之前运营把这场改成了 400：不扣，告诉页面数变了
  const race6 = await make('海堤');
  await call('adminSaveEvent', { id: race6, event: { type: '赛事', title: '海堤', status: 'published', date: cloud.state.now + 9 * DAY, cost: 400 } });
  r = await as('user-b', 'signup', { eventId: race6, cost: 100 });
  eq([r.code, member('user-b').points, cloud.col('signups').filter((x) => x.eventId === race6).length], ['cost_changed', 500, 0], '积分数和确认时不一样：不扣、不报');
  r = await as('user-b', 'signup', { eventId: race6, cost: 0 });
  eq(r.code, 'cost_changed', '原来不用积分、现在要用了：也不会不问就扣');
  r = await as('user-b', 'signup', { eventId: race6, cost: 400 });
  eq([r.ok, member('user-b').points], [true, 100], '按新的数确认过：扣新的数');
  ok((await as('user-c', 'signup', { eventId: race6 })).ok, '老版本小程序不带确认的数：照常能报');
  // 涨到比他的积分还多：先说数变了（页面去拿新的数），不是照旧的数说积分不够
  const race7 = await make('古道');
  await call('adminSaveEvent', { id: race7, event: { type: '赛事', title: '古道', status: 'published', date: cloud.state.now + 9 * DAY, cost: 9000 } });
  eq((await as('user-b', 'signup', { eventId: race7, cost: 100 })).code, 'cost_changed', '涨到超过余额：提示数变了');
  eq((await as('user-b', 'signup', { eventId: race7, cost: 9000 })).code, 'insufficient_points', '按新的数确认后才说积分不够');

  // 名单特别长：只给前 5000 人，但告诉页面一共多少，不能当成全部
  const big = await make('万人跑');
  for (let i = 0; i < 5001; i++) cloud.col('signups').push({ _id: 'x' + i + '_' + big, openid: 'x' + i, eventId: big, cost: 0, createdAt: new Date(cloud.state.now) });
  r = (await call('adminSignups', { id: big })).data;
  eq([r.signups.length, r.total], [5000, 5001], '名单超过 5000 人：给前 5000 人和总人数');
  r = (await call('adminSignups', { id: race7 })).data;
  eq([r.signups.length, r.total], [0, 0], '平常的名单：总人数就是名单的长度');

  // 页面上的「接着调」：只要人数在减少就一直做；一直不减少就按没做完报错，不当成做完
  const path = require('path');
  const adminJs = path.join(__dirname, '..', 'miniprogram', 'utils', 'admin.js');
  const cloudJs = path.join(__dirname, '..', 'miniprogram', 'utils', 'cloud.js');
  const realCall = require(cloudJs).call;
  let left = 2600; let calls = 0;
  require(cloudJs).call = () => { calls += 1; left = Math.max(0, left - 40); return Promise.resolve({ remaining: left }); };
  delete require.cache[adminJs];
  const seen = [];
  r = await require(adminJs).cancelEvent('x', (n) => seen.push(n));
  eq([r.remaining, calls, seen.length], [0, 65, 65], '2600 人：一直做到完，不在中途当成做完');
  require(cloudJs).call = () => Promise.resolve({ remaining: 7 });
  r = await require(adminJs).cancelEvent('x').then(() => 'done', (e) => e.code);
  eq(r, 'cancel_incomplete', '人数一直不减少：停下来报没做完');
  require(cloudJs).call = realCall;
  delete require.cache[adminJs];
}

/** 会员看板：数字和名单 */
async function memberBoardTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678' };
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const now = cloud.state.now;
  await call('register', { code: 'code-a' });
  await as('user-b', 'register', { code: 'code-b' });
  await as('user-b', 'setNickname', { nickname: '老李' });
  eq((await as('user-b', 'adminMemberStats')).code, 'forbidden', '普通会员看不了看板');
  eq((await as('user-b', 'adminMembers')).code, 'forbidden', '普通会员看不了会员名单');
  cloud.col('members').find((m) => m._id === 'user-a').admin = true;

  // 以前加入的人：3 天前 2 个，10 天前 1 个，40 天前 35 个
  const old = (id, daysAgo, points) => cloud.col('members').push({ _id: id, openid: id, phone: '1350000' + String(1000 + cloud.col('members').length), memberNo: String(200000 + cloud.col('members').length), points: points, createdAt: new Date(now - daysAgo * DAY) });
  old('d3-1', 3, 100); old('d3-2', 3, 0); old('d10', 10, 50);
  for (let i = 0; i < 35; i++) old('d40-' + i, 40 + i, 10);
  await as('user-b', 'signup', { eventId: 'trial' });

  let r = (await call('adminMemberStats')).data;
  eq([r.total, r.today, r.week, r.month], [40, 2, 4, 5], '总数、今天、近 7 天、近 30 天');
  eq(r.daily.length, 30, '每天一格，一共 30 天');
  eq([r.daily[29].count, r.daily[26].count, r.daily[19].count], [2, 2, 1], '人数落在加入的那一天');
  eq(r.daily.reduce((a, d) => a + d.count, 0), 5, '30 天以前加入的不在图上');
  eq(r.points, 500 + 500 + 100 + 50 + 350, '所有人的积分加起来');
  eq([r.named, r.signups, r.plans, r.newsWaiting, r.partial], [1, 1, 0, 0, false], '填了昵称的、报名人次等');

  // 北京时间零点前后算两天：零点前一分钟加入的是昨天
  const midnight = Math.floor((now + 8 * HOUR) / DAY) * DAY - 8 * HOUR;
  old('edge', 0, 0);
  cloud.col('members').find((m) => m._id === 'edge').createdAt = new Date(midnight - 60 * 1000);
  r = (await call('adminMemberStats')).data;
  eq([r.today, r.daily[28].count], [2, 1], '按北京时间分天');

  // 会员特别多（超过一遍能读的两万人）：总数和新加入的人数照样是对的，积分合计和柱状图标成没算全
  const keep = cloud.col('members').slice();
  for (let i = 0; i < 20001; i++) cloud.col('members').push({ _id: 'bulk' + i, openid: 'bulk' + i, points: 1, createdAt: new Date(now) });
  r = (await call('adminMemberStats')).data;
  eq([r.total, r.today, r.week, r.month, r.partial], [keep.length + 20001, 20003, 20006, 20007, true], '两万多人今天加入：新加入的人数没有被截断，并标出没算全');
  cloud.state.data.members = keep;

  r = (await call('adminMembers')).data;
  eq([r.members.length, r.more, r.next], [30, true, 30], '名单一次 30 个');
  const li = r.members.find((m) => m.nickname === '老李');
  eq([li.phoneMasked, li.signups, li.points, li.admin], ['139****5678', 1, 500, false], '名单里手机号打码，带报名场数');
  ok(!('phone' in li) && !('openid' in li) && !('_id' in li), '名单里没有完整手机号和 openid');
  ok(r.members.find((m) => m.memberNo === '100001').admin, '管理员有标记');
  ok(r.members[0].joinedAt >= r.members[29].joinedAt, '新加入的在前');
  // 报名很多的人不会把同一页别人的场数挤掉
  for (let i = 0; i < 1100; i++) cloud.col('signups').push({ _id: 'user-a_many' + i, openid: 'user-a', eventId: 'many' + i });
  r = (await call('adminMembers')).data;
  eq([r.members.find((m) => m.memberNo === '100001').signups, r.members.find((m) => m.nickname === '老李').signups], [1100, 1], '一个人报了一千多场：他和别人的场数都对');
  const second = (await call('adminMembers', { skip: r.next })).data;
  eq([second.members.length, second.more, second.next], [11, false, 41], '第二页是剩下的');
  eq(r.members.concat(second.members).map((m) => m.memberNo).filter((x, i, a) => a.indexOf(x) !== i), [], '两页不重复');
  eq((await call('adminMembers', { skip: 'x' })).data.members.length, 30, '乱填的 skip 从头读');

}

async function pastTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const packaged = require('../reference/content/events.json').past;

  // 第一次读时放初始的几场，中途有一条没写成：这次报错，不交出残缺的列表；下一次接着补齐
  cloud.state.addFails = 'before';
  let r = await call('pastEvents');
  eq(r.code, 'server_error', '初始的几场没放齐：报错，不返回残缺的列表');
  r = await call('pastEvents');
  eq([r.ok, r.data.past.length], [true, 4], '下一次读接着补齐');

  // 两个请求重叠：慢的那个读到的还是「集合是空的」，这期间另一个请求放好了初始的几场、管理员删掉了其中一场。
  // 慢的那个接着往下补的时候，不能把删掉的那场放回来
  {
    const c2 = createCloud();
    seed(c2);
    const api2 = c2.load('api');
    const call2 = (action, data) => c2.run(() => api2.main(Object.assign({ action: action }, data)));
    await call2('register', { code: 'code-a' });
    c2.col('members').find((d) => d._id === 'user-a').admin = true;
    c2.state.afterGet = async (name) => {
      if (name !== 'past_events') return;
      c2.state.afterGet = null;
      await call2('pastEvents');
      ok((await call2('adminDeletePast', { id: 'seed-1' })).ok, '另一个请求放好初始的几场，管理员删掉一场');
    };
    const slowRead = await call2('pastEvents');
    c2.state.afterGet = null;
    eq([slowRead.ok, slowRead.data.past.map((x) => x.id)], [true, ['seed-2', 'seed-3', 'seed-4']], '慢的那个请求没有把删掉的那场放回来');
    eq((await call2('pastEvents')).data.past.length, 3, '之后再读也没有回来');
    eq((await call2('adminSavePast', { id: 'seed-1', item: { year: '2026', name: '改名', image: 'cloud://x/a.jpg' } })).code, 'not_found', '删掉的不能再改');
  }

  // 之后再读：就是包里原有的那几场
  r = await call('pastEvents');
  eq(r.data.past.map((p) => [p.year, p.name, p.nameEn, p.image]), packaged.map((p) => [p.year, p.name, p.nameEn, p.image]), '第一次读到的就是包里原有的那几场，顺序一样');
  ok(r.data.past.every((p) => p.id), '每场带 id');

  await call('register', { code: 'code-a' });
  eq((await call('adminSavePast', { item: { year: '2027', name: '新赛事', image: 'cloud://x/a.jpg' } })).code, 'forbidden', '普通会员不能改');
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;

  eq((await call('adminSavePast', { item: { year: '27', name: '新赛事', image: 'cloud://x/a.jpg' } })).code, 'bad_year', '年份要四位数');
  eq((await call('adminSavePast', { item: { year: '2027', name: ' ', image: 'cloud://x/a.jpg' } })).code, 'missing_name', '要有名称');
  eq((await call('adminSavePast', { item: { year: '2027', name: '新赛事', image: '' } })).code, 'missing_image', '要有照片');
  eq((await call('adminSavePast', { id: 'nope', item: { year: '2027', name: '新赛事', image: 'cloud://x/a.jpg' } })).code, 'not_found', '改不存在的');

  r = await call('adminSavePast', { item: { year: '2027', name: '首尔马拉松', nameEn: 'Seoul Marathon', image: 'cloud://x/seoul.jpg' } });
  eq(r.data.past[0].name, '首尔马拉松', '年份新的排最前');
  cloud.state.now += 1000;
  r = await call('adminSavePast', { item: { year: '2026', name: '济州越野', nameEn: '', image: 'cloud://x/jeju.jpg' } });
  eq(r.data.past.map((p) => p.name).slice(0, 3), ['首尔马拉松', '济州越野', '韩国汉江跑步节'], '同一年里新加的排在前面');
  const jeju = r.data.past[1].id;
  r = await call('adminSavePast', { id: jeju, item: { year: '2026', name: '济州越野赛', nameEn: 'Jeju Trail', image: 'cloud://x/jeju2.jpg' } });
  eq([r.data.past[1].name, r.data.past[1].nameEn, r.data.past[1].image, r.data.past.length], ['济州越野赛', 'Jeju Trail', 'cloud://x/jeju2.jpg', 6], '修改不换位置、不多出一条');

  // 放不放首页：默认放，可以关掉
  ok(r.data.past.every((p) => p.home === true), '没设过的都算放首页');
  r = await call('adminSavePast', { id: jeju, item: { year: '2026', name: '济州越野赛', nameEn: 'Jeju Trail', image: 'cloud://x/jeju2.jpg', home: false } });
  eq(r.data.past.filter((p) => !p.home).map((p) => p.name), ['济州越野赛'], '可以设成不放首页');
  eq((await call('pastEvents')).data.past.find((p) => p.id === jeju).home, false, '小程序读到这个设置');

  r = await call('adminDeletePast', { id: 'seed-1' });
  ok(!r.data.past.some((p) => p.name === '韩国汉江跑步节') && r.data.past.length === 5, '删掉一场');
  eq((await call('adminDeletePast', { id: 'seed-1' })).code, 'not_found', '删不存在的');
  // 读取一时出错：不能把删掉的那场当成「还没建集合」又放回来
  let broke = false;
  cloud.state.getError = (name) => { if (name === 'past_events' && !broke) { broke = true; return true; } return false; };
  r = await call('pastEvents');
  cloud.state.getError = null;
  ok(r.ok && r.data.past.length === 5 && !r.data.past.some((p) => p.id === 'seed-1'), '读取出错后重读，删掉的没有回来');
  cloud.state.openid = 'user-b';
  eq((await call('pastEvents')).data.past.length, 5, '没注册的用户也能看往期');
}

/** 新活动通知：用户点一次订阅，运营在后台对某场活动点「通知」，定时任务给每人发一条 */
async function newsTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const remind = cloud.load('remind');
  const call = (action, data) => cloud.run(() => api.main(Object.assign({ action: action }, data)));
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await call(action, data); } finally { cloud.state.openid = who; }
  };
  const tick = () => cloud.run(() => remind.main());
  const event = (id) => cloud.col('events').find((e) => e._id === id);
  const sentTo = () => cloud.state.sent.map((m) => m.touser).sort();

  await call('register', { code: 'code-a' });
  cloud.col('members').find((d) => d._id === 'user-a').admin = true;

  // 还没有人订阅：通知不出去，这场活动的一次机会也不会被用掉
  eq((await call('adminEvents')).data.newsWaiting, 0, '还没人订阅时人数是 0（集合还没建也不报错）');
  eq((await call('adminNotifyEvent', { id: 'race' })).code, 'no_subscribers', '没人订阅时不能通知');
  ok(event('race').notifyStatus === undefined, '没通知出去，活动上不留记号');

  // 订阅：不用是会员，每人一条记录
  eq((await as('user-b', 'subscribeNews', {})).code, 'missing_template', '没带模板不能订阅');
  eq((await as('user-b', 'bootstrap')).data.news, false, '没订阅时是 false');
  ok((await as('user-b', 'subscribeNews', { templateId: 'tmpl' })).ok, '订阅（集合第一次用到时自己建）');
  await as('user-b', 'subscribeNews', { templateId: 'tmpl' });
  await as('user-c', 'subscribeNews', { templateId: 'tmpl' });
  eq(cloud.col('news_subs').map((s) => s._id).sort(), ['user-b', 'user-c'], '同一个人点两次也只有一条记录');
  eq((await as('user-b', 'bootstrap')).data.news, true, '订阅后小程序里显示已订阅');

  // 谁能通知、哪些活动能通知
  eq((await as('user-b', 'adminNotifyEvent', { id: 'race' })).code, 'forbidden', '普通用户不能发通知');
  eq((await call('adminNotifyEvent', { id: 'nope' })).code, 'not_found', '活动不存在');
  eq((await call('adminNotifyEvent', { id: 'draft' })).code, 'not_published', '没上架的活动不能通知');
  eq((await call('adminNotifyEvent', { id: 'old' })).code, 'event_ended', '已经结束的活动不能通知');
  const trialEv = cloud.col('events').find((e) => e._id === 'trial');
  const trialEnd = trialEv.signupEnd;
  trialEv.signupEnd = new Date(cloud.state.now - 1000);
  eq((await call('adminNotifyEvent', { id: 'trial' })).code, 'signup_closed', '报名截止了的活动不通知（通知了也报不了名）');
  trialEv.signupEnd = trialEnd;
  trialEv.quota = 1; trialEv.signupCount = 1;
  eq((await call('adminNotifyEvent', { id: 'trial' })).code, 'full', '名额满了的活动不通知');
  delete trialEv.quota; trialEv.signupCount = 0;
  let r = await call('adminEvents');
  eq([r.data.newsWaiting, r.data.events.find((e) => e.id === 'race').notify], [2, null], '后台看到有 2 人订阅，活动还没通知过');

  r = await call('adminNotifyEvent', { id: 'race' });
  eq([r.ok, r.data.waiting, r.data.event.notify.status], [true, 2, 'pending'], '登记通知，返回会发给多少人');
  eq((await call('adminNotifyEvent', { id: 'race' })).code, 'notified', '一场活动只能通知一次');
  eq(cloud.col('news_subs').map((s) => s.eventId), ['race', 'race'], '登记时把当时订阅着的人划给这场活动');
  eq((await call('adminNotifyEvent', { id: 'trial' })).code, 'no_subscribers', '人都划给上一场了，另一场通知不出去');
  ok(event('trial').notifyStatus === undefined, '没通知出去的那场，机会还在');
  eq(cloud.state.sent.length, 0, '登记时不发，由定时任务发');

  // 登记之后才订阅的人：这场不发给他，额度留给下一场
  cloud.state.now += 60 * 1000;
  await as('user-d', 'subscribeNews', { templateId: 'tmpl' });

  r = await tick();
  eq([r.newsSent, r.newsFailed], [2, 0], '定时任务发出 2 条');
  eq(sentTo(), ['user-b', 'user-c'], '发给登记之前订阅的两个人');
  const msg = cloud.state.sent[0];
  eq([msg.page, msg.templateId, msg.data.thing1.value, msg.data.thing4.value, msg.data.thing8.value],
    ['pages/event-detail/index?id=race', 'tmpl', '春季路跑', '新活动上线', '上海 滨江'], '消息内容是这场活动，点开进活动详情');
  r = (await call('adminEvents')).data;
  eq([r.events.find((e) => e.id === 'race').notify.status, r.events.find((e) => e.id === 'race').notify.sent, r.newsWaiting], ['done', 2, 1], '发完记成 done 和人数；还剩后来订阅的 1 人');
  eq([(await as('user-b', 'bootstrap')).data.news, (await as('user-d', 'bootstrap')).data.news], [false, true], '收到的人回到未订阅，没收到的人还是已订阅');
  eq((await tick()).newsSent, 0, '发完以后再跑不会重发');
  eq(cloud.state.sent.length, 2, '没有多发');

  // 编辑活动不会把通知记录抹掉
  await call('adminSaveEvent', { id: 'race', event: { type: '赛事', title: '春季路跑（改）', status: 'published', date: cloud.state.now + 30 * DAY } });
  eq(event('race').notifyStatus, 'done', '编辑活动后通知记录还在');
  eq((await call('adminNotifyEvent', { id: 'race' })).code, 'notified', '编辑后也不能再通知一次');

  // 收到一条之后再点一次订阅，下一场才收得到
  await as('user-b', 'subscribeNews', { templateId: 'tmpl' });
  cloud.state.sent.length = 0;
  ok((await call('adminNotifyEvent', { id: 'trial' })).ok, '通知第二场活动');
  eq(cloud.col('news_subs').filter((s) => s.eventId === 'trial').map((s) => s._id).sort(), ['user-b', 'user-d'], '第二场划到重新订阅的人和上次没轮到的人');
  // 划好的人再点一次订阅（比如页面是旧的）：原样留着，不会被从这场活动里拿出来
  await as('user-b', 'subscribeNews', { templateId: 'tmpl' });
  eq(cloud.col('news_subs').find((s) => s._id === 'user-b').eventId, 'trial', '已经订阅着的人重复订阅，不影响划好的那场');

  // 登记后下架了一下、又在定时任务跑之前上架回来：划给它的人还在，别的活动也划不走
  await call('adminSaveEvent', { event: { type: '赛事', title: '另一场', status: 'published', date: cloud.state.now + 12 * DAY } });
  const other = cloud.col('events').find((e) => e.title === '另一场')._id;
  await call('adminSetEventStatus', { id: 'trial', status: 'draft' });
  eq((await call('adminNotifyEvent', { id: other })).code, 'no_subscribers', '下架着的那场名下的人，不会被另一场划走');
  await call('adminSetEventStatus', { id: 'trial', status: 'published' });
  eq((await tick()).newsSent, 2, '上架回来后照常发给划好的人');
  eq(sentTo(), ['user-b', 'user-d'], '第二场发给了划给它的两个人');

  // 登记后下架、定时任务跑的时候还没上架：这场通知停掉，人放回去；还没开始发的，重新上架后可以再通知
  await as('user-b', 'subscribeNews', { templateId: 'tmpl' });
  await call('adminNotifyEvent', { id: other });
  await call('adminSetEventStatus', { id: other, status: 'draft' });
  cloud.state.sent.length = 0;
  eq((await tick()).newsSent, 0, '下架着：不发');
  eq([event(other).notifyStatus, cloud.col('news_subs').find((s) => s._id === 'user-b').eventId, (await as('user-b', 'bootstrap')).data.news],
    [undefined, '', true], '还没开始发就下架：当作没通知过，人放回去，用户那边还是已订阅');
  await call('adminSetEventStatus', { id: other, status: 'published' });
  ok((await call('adminNotifyEvent', { id: other })).ok, '重新上架后可以再通知');
  // 已经开始发了再下架：这一场到此为止，没发到的人放回去留给下一场
  event(other).notifyStarted = true;
  await call('adminSetEventStatus', { id: other, status: 'draft' });
  await tick();
  eq([event(other).notifyStatus, cloud.col('news_subs').find((s) => s._id === 'user-b').eventId, cloud.state.sent.length], ['done', '', 0], '开始发了以后下架：这场结束，人放回去');
  await call('adminSetEventStatus', { id: other, status: 'published' });
  eq((await call('adminNotifyEvent', { id: other })).code, 'notified', '这场不能再通知');
  cloud.col('news_subs').find((s) => s._id === 'user-b').sent = true; // 后面的用例从没人订阅开始

  // 两位管理员同时通知两场活动：人只划给其中一场，另一场通知不出去、机会还在
  await call('adminSaveEvent', { event: { type: '赛事', title: '同时甲', status: 'published', date: cloud.state.now + 13 * DAY } });
  await call('adminSaveEvent', { event: { type: '赛事', title: '同时乙', status: 'published', date: cloud.state.now + 14 * DAY } });
  const both = ['同时甲', '同时乙'].map((title) => cloud.col('events').find((e) => e.title === title)._id);
  for (const u of ['p1', 'p2', 'p3']) await as(u, 'subscribeNews', { templateId: 'tmpl' });
  const pair = await Promise.all(both.map((id) => call('adminNotifyEvent', { id: id })));
  eq(pair.map((x) => x.ok ? x.data.waiting : x.code).sort(), [3, 'no_subscribers'], '同时通知两场：一场划到全部 3 人，另一场通知不出去');
  const lost = both[pair.findIndex((x) => !x.ok)];
  ok(event(lost).notifyStatus === undefined, '通知不出去的那场撤回登记，以后还能通知');
  cloud.state.sent.length = 0;
  eq((await tick()).newsSent, 3, '划到人的那场照常发出');
  eq(sentTo(), ['p1', 'p2', 'p3'], '每人只收到一条');

  // 数据库一时出错：这一场不算发完，下一次执行接着发
  await as('p1', 'subscribeNews', { templateId: 'tmpl' });
  ok((await call('adminNotifyEvent', { id: lost })).ok, '刚才没通知出去的那场，现在通知');
  let broke = false;
  cloud.state.getError = (name) => { if (name === 'news_subs' && !broke) { broke = true; return true; } return false; };
  cloud.state.sent.length = 0;
  eq([(await tick()).newsSent, event(lost).notifyStatus], [0, 'pending'], '查订阅记录时出错：没发，也没有被当成发完');
  cloud.state.getError = null;
  eq([(await tick()).newsSent, event(lost).notifyStatus, event(lost).notifySent], [1, 'done', 1], '下一次执行接着发完');

  // 两次执行重叠，其中一次慢了一步：前一次刚发完，用户马上又订阅了一次。慢的那次不能把新订阅的这条也拿去发
  await call('adminSaveEvent', { event: { type: '赛事', title: '重叠', status: 'published', date: cloud.state.now + 15 * DAY } });
  const overlap = cloud.col('events').find((e) => e.title === '重叠')._id;
  await as('p2', 'subscribeNews', { templateId: 'tmpl' });
  await call('adminNotifyEvent', { id: overlap });
  let release;
  const gate = new Promise((r) => { release = r; });
  let claims = 0;
  cloud.state.onUpdate = (name, cond) => {
    // 第二次去领 p2 这条记录的（慢的那次执行）：等前一次发完、用户重新订阅之后再继续
    if (name === 'news_subs' && cond._id === 'p2' && cond.sent === false && ++claims === 2) return gate;
    return null;
  };
  const realSend = cloud.sdk.openapi.subscribeMessage.send;
  cloud.sdk.openapi.subscribeMessage.send = async (o) => {
    const res = await realSend(o);
    cloud.state.onUpdate = null;
    await as('p2', 'subscribeNews', { templateId: 'tmpl' }); // 用户收到后马上又点了一次
    release();
    return res;
  };
  cloud.state.sent.length = 0;
  const twice = await cloud.run(() => Promise.all([remind.main(), remind.main()]));
  cloud.sdk.openapi.subscribeMessage.send = realSend;
  const p2 = cloud.col('news_subs').find((s) => s._id === 'p2');
  eq([twice[0].newsSent + twice[1].newsSent, cloud.state.sent.length, p2.sent, p2.status, p2.eventId], [1, 1, false, 'waiting', ''], '只发了一条，新订阅的那条原样留给下一场');
  p2.sent = true;

  // 发不出去的（用户关了订阅消息等）记成 failed，不重试
  await call('adminSaveEvent', { event: { type: '抽奖', title: '周年抽奖', status: 'published', date: cloud.state.now + 9 * DAY } });
  const lottery = cloud.col('events').find((e) => e.title === '周年抽奖')._id;
  cloud.col('news_subs').find((s) => s._id === 'user-b').sent = true;
  await as('user-b', 'subscribeNews', { templateId: 'tmpl' });
  await call('adminNotifyEvent', { id: lottery });
  cloud.state.sendError = 43101;
  r = await tick();
  cloud.state.sendError = null;
  eq([r.newsSent, r.newsFailed, event(lottery).notifyFailed, cloud.col('news_subs').find((s) => s._id === 'user-b').status], [0, 1, 1, 'failed'], '发送失败记下来');
  eq((await tick()).newsFailed, 0, '失败的不重试');

  // 人多的时候分几次发：一次执行最多 300 条，剩下的下次接着发；两次执行重叠也不会给同一个人发两条
  await call('adminSaveEvent', { event: { type: '赛事', title: '大活动', status: 'published', date: cloud.state.now + 20 * DAY } });
  const big = cloud.col('events').find((e) => e.title === '大活动')._id;
  for (let i = 0; i < 320; i++) cloud.col('news_subs').push({ _id: 'n' + i, openid: 'n' + i, templateId: 'tmpl', sent: false, status: 'waiting', eventId: '', job: '', subscribedAt: new Date(cloud.state.now - HOUR) });
  await call('adminNotifyEvent', { id: big });
  cloud.state.sent.length = 0;
  r = await tick();
  eq([r.newsSent, event(big).notifyStatus, event(big).notifySent], [300, 'pending', 300], '第一次发 300 条，活动还在发送中');
  const two = await cloud.run(() => Promise.all([remind.main(), remind.main()]));
  eq(two[0].newsSent + two[1].newsSent, 20, '剩下的 20 条，两次执行重叠也只发一遍');
  eq([event(big).notifyStatus, event(big).notifySent], ['done', 320], '全部发完，人数对得上');
  eq(new Set(cloud.state.sent.map((m) => m.touser)).size, 320, '每人只收到一条');

  // 登记之后活动日期过了：剩下的不发，直接收尾
  await call('adminSaveEvent', { event: { type: '赛事', title: '明天的活动', status: 'published', date: cloud.state.now + DAY } });
  const soon = cloud.col('events').find((e) => e.title === '明天的活动')._id;
  await as('user-c', 'subscribeNews', { templateId: 'tmpl' });
  await call('adminNotifyEvent', { id: soon });
  cloud.state.now += 2 * DAY;
  cloud.state.sent.length = 0;
  await tick();
  const c = cloud.col('news_subs').find((s) => s._id === 'user-c');
  eq([cloud.state.sent.length, event(soon).notifyStatus, c.sent, c.eventId], [0, undefined, false, ''], '活动已经过了就不发了，登记撤掉，人放回去，额度留给下一场');
  eq((await call('adminNotifyEvent', { id: soon })).code, 'event_ended', '过了日期的活动不能再通知');
  c.sent = true; // 后面的用例从没人订阅开始

  // 登记到一半中断了（活动记上了、人还没划好）：两分钟后收尾，当作没通知过
  cloud.col('events').push({ _id: 'half', type: '赛事', title: '登记到一半', status: 'published', date: new Date(cloud.state.now + 5 * DAY), notifyStatus: 'pending', notifyId: 'half-job', notifyAt: new Date(cloud.state.now), notifySent: 0, notifyFailed: 0 });
  await tick();
  eq(event('half').notifyStatus, 'pending', '刚登记、人还没划好：先等着');
  cloud.state.now += 3 * 60 * 1000;
  await tick();
  eq(event('half').notifyStatus, undefined, '两分钟还没划好：当作没通知过，以后还能通知');

  // 划人那一步其实做成了、但结果没传回来：登记先留着，两分钟后把人放回去并撤掉登记，之后可以重新通知
  cloud.col('events').push({ _id: 'lostack', type: '赛事', title: '结果没传回来', status: 'published', date: new Date(cloud.state.now + 6 * DAY) });
  const sub1 = () => cloud.col('news_subs').find((s) => s._id === 'q1');
  await as('q1', 'subscribeNews', { templateId: 'tmpl' });
  cloud.state.updateError = (name) => name === 'news_subs';
  r = await call('adminNotifyEvent', { id: 'lostack' });
  cloud.state.updateError = null;
  eq([r.code, event('lostack').notifyStatus, event('lostack').notifyTotal, sub1().eventId], ['server_error', 'pending', undefined, 'lostack'], '划人时出错：登记留着等收尾，人暂时在这场名下');
  cloud.state.sent.length = 0;
  await tick();
  eq([cloud.state.sent.length, event('lostack').notifyStatus], [0, 'pending'], '人数还没写上：不发，先等着');
  cloud.state.now += 3 * 60 * 1000;
  await tick();
  eq([event('lostack').notifyStatus, sub1().eventId, sub1().job, sub1().sent], [undefined, '', '', false], '两分钟后收尾：撤掉登记，人放回去，没有卡住');
  ok((await call('adminNotifyEvent', { id: 'lostack' })).ok, '之后可以重新通知');
  eq((await tick()).newsSent, 1, '重新通知后照常发出');

  // 同一个人的两个订阅请求同时进来（比如两台手机）：先到的写好并被划给了一场活动，
  // 后到的照着自己读到的旧样子写，不能把他从那场活动里挤出去
  for (const [who, seedDoc, title] of [['twin1', null, '同时订阅甲'], ['twin2', { _id: 'twin2', openid: 'twin2', templateId: 'tmpl', sent: true, status: 'sent', eventId: 'race', job: 'old' }, '同时订阅乙']]) {
    if (seedDoc) cloud.col('news_subs').push(seedDoc);
    await call('adminSaveEvent', { event: { type: '赛事', title: title, status: 'published', date: cloud.state.now + 9 * DAY } });
    const ev = cloud.col('events').find((x) => x.title === title)._id;
    cloud.state.afterGet = async (name, cond) => {
      if (!(name === 'news_subs' && cond._id === who)) return;
      cloud.state.afterGet = null;
      // 后到的请求已经读完（读到的是「没有记录」或「已经发过」），这时先到的请求写好了，管理员也点了通知
      await as(who, 'subscribeNews', { templateId: 'tmpl' });
      ok((await as('user-a', 'adminNotifyEvent', { id: ev })).ok, '管理员点了通知');
    };
    ok((await as(who, 'subscribeNews', { templateId: 'tmpl' })).ok, '后到的订阅请求照常成功');
    cloud.state.afterGet = null;
    const rec = cloud.col('news_subs').find((s) => s._id === who);
    eq([rec.sent, rec.eventId, rec.job === event(ev).notifyId], [false, ev, true], (seedDoc ? '已经发过的记录' : '还没有记录') + '：后到的请求没有把他从划好的活动里挤出去');
    cloud.state.sent.length = 0;
    eq([(await tick()).newsSent, sentTo(), event(ev).notifyStatus], [1, [who], 'done'], '这场活动照常发给他');
  }

  // 这次执行的额度被报名提醒用完了：新活动通知一条没发，不能记成「已经开始发」
  cloud.col('events').push({ _id: 'openrace', type: '赛事', title: '报名开放', status: 'published', date: new Date(cloud.state.now + 8 * DAY), signupStart: new Date(cloud.state.now - HOUR) });
  for (let i = 0; i < 300; i++) cloud.col('reminders').push({ _id: 'r' + i + '_openrace', openid: 'r' + i, eventId: 'openrace', templateId: 'tmpl', sent: false });
  cloud.col('events').push({ _id: 'nobudget', type: '赛事', title: '额度用完', status: 'published', date: new Date(cloud.state.now + 7 * DAY) });
  await as('q1', 'subscribeNews', { templateId: 'tmpl' });
  await call('adminNotifyEvent', { id: 'nobudget' });
  r = await tick();
  eq([r.sent, r.newsSent, event('nobudget').notifyStarted], [300, 0, undefined], '额度用完：新活动通知没发，也没记成开始发');
  await call('adminSetEventStatus', { id: 'nobudget', status: 'draft' });
  await tick();
  eq([event('nobudget').notifyStatus, sub1().eventId], [undefined, ''], '这时下架：当作没通知过，重新上架后还能通知');

  // 停到一半中断了（活动已经标成正在停，人还没放回去）：下一次执行接着收尾
  await call('adminSetEventStatus', { id: 'nobudget', status: 'published' });
  await call('adminNotifyEvent', { id: 'nobudget' });
  event('nobudget').notifyStatus = 'stopping';
  cloud.state.sent.length = 0;
  await tick();
  eq([event('nobudget').notifyStatus, sub1().eventId, cloud.state.sent.length], [undefined, '', 0], '停到一半的接着收尾：人放回去，登记撤掉');

  // 两次执行重叠，都看到同一场下架了的活动：前一次收尾后，管理员把它上架回来并重新通知；
  // 慢了一步的那次收尾认的是旧的登记编号，不能把新的登记停掉，也不能把划给新登记的人放走
  await call('adminNotifyEvent', { id: 'nobudget' });
  const firstJob = event('nobudget').notifyId;
  await call('adminSetEventStatus', { id: 'nobudget', status: 'draft' });
  let stops = 0;
  cloud.state.onUpdate = async (name, cond) => {
    if (!(name === 'events' && cond._id === 'nobudget' && cond.notifyStatus === 'pending' && cond.status === 'draft' && ++stops === 2)) return;
    cloud.state.onUpdate = null;
    // 慢的那次停在这里：等前一次收尾完，管理员上架并重新通知
    for (let i = 0; i < 50 && event('nobudget').notifyStatus !== undefined; i++) await new Promise((res) => setImmediate(res));
    await call('adminSetEventStatus', { id: 'nobudget', status: 'published' });
    await call('adminNotifyEvent', { id: 'nobudget' });
  };
  cloud.state.sent.length = 0;
  await cloud.run(() => Promise.all([remind.main(), remind.main()]));
  cloud.state.onUpdate = null;
  ok(event('nobudget').notifyId && event('nobudget').notifyId !== firstJob, '重新通知是一次新的登记');
  eq([stops, event('nobudget').notifyStatus, sub1().eventId, sub1().job === event('nobudget').notifyId], [2, 'pending', 'nobudget', true], '旧登记的收尾碰不到新的登记，划好的人还在');
  eq([(await tick()).newsSent, event('nobudget').notifyStatus, event('nobudget').notifySent], [1, 'done', 1], '新的登记照常发完');
}

async function remindTests() {
  const cloud = createCloud();
  const now = cloud.state.now;
  // 150 场已经开放报名的活动，只有最后一场有人设了提醒；再加一批过期但没撤下的活动
  const events = [];
  for (let i = 0; i < 120; i++) events.push({ _id: 'old' + i, type: '赛事', title: '往期' + i, status: 'published', date: new Date(now - (400 - i) * DAY), signupStart: new Date(now - 500 * DAY) });
  for (let i = 0; i < 150; i++) events.push({ _id: 'e' + i, type: '赛事', title: '活动' + i, status: 'published', date: new Date(now + (i + 2) * DAY), signupStart: new Date(now - HOUR) });
  cloud.state.data.events = events;
  cloud.state.data.reminders = [
    { _id: 'u1_e149', openid: 'u1', eventId: 'e149', templateId: 'tmpl', sent: false },
    { _id: 'u2_e149', openid: 'u2', eventId: 'e149', templateId: 'tmpl', sent: false },
    { _id: 'u1_old5', openid: 'u1', eventId: 'old5', templateId: 'tmpl', sent: false }
  ];
  const remind = cloud.load('remind');
  const results = await cloud.run(() => Promise.all([remind.main(), remind.main()]));
  eq(results[0].sent + results[1].sent, 2, '两次执行重叠：每条提醒只发一次');
  eq(cloud.state.sent.map((m) => m.touser).sort(), ['u1', 'u2'], '排在 100 场以后的活动也检查到了');
  const bare = cloud.state.sent[0].data; // 这些活动没填地点和报名截止时间
  ok(bare.thing8.value === '详见活动详情' && bare.time3.value === bare.time7.value, '没填地点、截止时间时用兜底值，字段不为空');
  eq(cloud.col('reminders').filter((r) => r.status === 'sent').length, 2, '发完记成 sent');
  ok(cloud.col('reminders').find((r) => r._id === 'u1_old5').sent === false, '活动日期已过的不发');

  // 有人点了「提醒我」之后，运营把开放时间清空了（改成上架即开放）：照发，不然这些人永远收不到
  cloud.col('events').push({ _id: 'noopen', type: '赛事', title: '清空了开放时间', status: 'published', date: new Date(now + 3 * DAY) });
  cloud.col('reminders').push({ _id: 'u3_noopen', openid: 'u3', eventId: 'noopen', templateId: 'tmpl', sent: false });
  await cloud.run(() => remind.main());
  eq(cloud.col('reminders').find((r) => r._id === 'u3_noopen').status, 'sent', '没有开放时间的已上架活动按已开放发提醒');
}

async function clientTests() {
  const path = require('path');
  const { createEnv, ROOT } = require('./preview/runtime.js');
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const wxCloud = {
    inited: null,
    init(o) { wxCloud.inited = o.env; },
    callFunction(o) { return cloud.run(() => api.main(o.data)).then((result) => ({ result: result })); }
  };
  const env = createEnv({ wx: { cloud: wxCloud } });
  const config = require(path.join(ROOT, 'config.js'));
  Object.assign(config, { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const lastCall = (api) => env.wx.__calls.filter((c) => c.api === api).slice(-1)[0];

  const app = env.launch();
  await tick();
  eq(wxCloud.inited, 'test-env', '启动时初始化云环境');

  // 未注册：计算页点保存 → 记下输入 → 去注册
  let p = env.openPage('pages/fuel/index', {});
  p.onPick({ currentTarget: { dataset: { field: 'sport', index: 1 } } });
  // 没加入的人：能改输入、看到带几支，时间表和排法说明的位置是加入提示
  let fuelHtml = env.renderHtml();
  ok(!p.data.member && p.data.plan.total > 0 && fuelHtml.includes('这场带'), '没加入也能算出带几支');
  ok(fuelHtml.includes('加入会员，看每一支什么时候吃') && !fuelHtml.includes('class="fuel-cells') && !fuelHtml.includes('为什么这样排'), '没加入时不显示时间表和排法说明，显示加入提示');
  p.onJoin();
  eq(lastCall('switchTab').args.url, '/pages/me/index', '提示上的按钮去加入页');
  p.onSave();
  await tick();
  eq(lastCall('switchTab').args.url, '/pages/me/index', '未注册保存跳到注册');

  // 注册页：没勾协议时是普通按钮，勾了以后是手机号按钮
  p = env.openPage('pages/me/index', {});
  ok(p.data.cloudMode && !p.data.registered, '云开发模式的注册页');
  let html = env.renderHtml();
  ok(!html.includes('<wx-button'), '未勾选协议时没有手机号按钮');
  p.onRegister();
  eq(lastCall('showToast').args.title, '请先阅读并同意用户协议和隐私政策', '未勾选就点注册：提示先勾选');
  ok(!p.data.registered, '未勾选不注册');
  p.onAgree({});
  html = env.renderHtml();
  ok(html.includes('<wx-button'), '勾选后是手机号按钮');
  p.onPhone({ detail: { errMsg: 'getPhoneNumber:fail user deny' } });
  await tick();
  ok(!p.data.registered, '用户拒绝授权时不注册');
  p.onPhone({ detail: { code: 'code-a' } });
  await tick();
  ok(p.data.registered, '注册成功切到会员状态');
  eq(p.data.profile.phone, '138****1234', '显示打码手机号');
  eq(p.data.profile.points, '500', '显示积分');
  ok(/^会员编号 \d{6}$/.test(p.data.profile.memberNo), '显示会员编号');
  eq(p.data.profile.nickname, 'SPORTSIX 会员', '没填昵称时的显示');
  ok(!JSON.stringify(p.data.profile).includes('['), '会员信息里没有方括号占位');

  // 转发：会员页有个人信息，注册以后把「转发」收起来
  eq(p.onShareAppMessage(), { path: '/pages/me/index' }, '注册页转发出去的是注册页');
  ok(lastCall('hideShareMenu'), '注册以后会员页收起转发');

  // 改昵称：等微信的昵称检测结果，通过才保存
  p.onNameEdit();
  ok(p.data.nameEditing, '点名字打开改昵称的弹层');
  p.onNameReview({ detail: { pass: false, timeout: false } });
  p.onNameSubmit({ detail: { value: { nickname: '不合适的昵称' } } });
  await tick();
  eq(p.data.profile.nickname, 'SPORTSIX 会员', '没通过检测的昵称不保存');
  ok(p.data.nameEditing, '没通过时弹层留着，可以换一个');
  p.onNameInput();
  p.onNameSubmit({ detail: { value: { nickname: ' 跑者小王 ' } } });
  p.onNameReview({ detail: { pass: true, timeout: false } });
  await tick();
  eq(p.data.profile.nickname, '跑者小王', '通过检测后保存并显示新昵称');
  ok(!p.data.nameEditing, '保存后关闭弹层');
  eq(cloud.col('members').find((d) => d._id === cloud.state.openid).nickname, '跑者小王', '昵称存到云端');
  eq(cloud.col('plans')[0].input.sport, 'trail', '注册后把待保存的计划存到云端');
  eq(lastCall('switchTab').args.url, '/pages/fuel/index', '回到计算页');
  ok(app.globalData.fuelRestore, '计算页按保存的输入还原');

  // 补给计算：加减到头时说一句为什么，不能点了没反应；点时间可以直接选几小时几分
  {
    const f = env.openPage('pages/fuel/index', {});
    fuelHtml = env.renderHtml();
    ok(f.data.member && fuelHtml.includes('class="fuel-cells') && fuelHtml.includes('为什么这样排') && !fuelHtml.includes('加入会员，看每一支什么时候吃'), '加入以后时间表和排法说明都有，没有加入提示');
    const toast = () => (lastCall('showToast') || { args: {} }).args.title;
    const step = (field, delta) => f.onStep({ currentTarget: { dataset: { field: field, delta: delta } } });
    f.onTimePick({ detail: { value: [47, 2] } });
    eq([f.data.input.minutes, f.data.durationLabel, f.data.timeValue], [47 * 60 + 30, '47:30', [47, 2]], '在选择器里选 47 小时 30 分');
    step('minutes', 60);
    eq([f.data.input.minutes, toast()], [2880, '最长算到 48 小时，更长的赛事请分段算'], '加 1 小时跨过了上限：停在 48 小时并提示');
    step('minutes', 15);
    eq([f.data.input.minutes, toast()], [2880, '最长算到 48 小时，更长的赛事请分段算'], '已经在上限再加：提示');
    ok(f.data.plan.total > 20 && f.data.plan.reasons.some((x) => x.includes('每小时 1 支')), '48 小时算得出来，说明里讲了 10 小时以后减量');
    f.onTimePick({ detail: { value: [48, 3] } });
    eq([f.data.input.minutes, f.data.timeValue, toast()], [2880, [48, 0], '最长算到 48 小时，更长的赛事请分段算'], '选择器里选到 48 小时 45 分：夹回 48 小时并提示');
    f.onTimePick({ detail: { value: [0, 1] } });
    eq([f.data.input.minutes, toast()], [30, '最短算 30 分钟'], '选择器里选 15 分钟：夹到 30 分钟并提示');
    step('minutes', -15);
    eq([f.data.input.minutes, toast()], [30, '最短算 30 分钟'], '已经最短再减：提示');
    for (let i = 0; i < 20; i++) step('kg', 5);
    eq([f.data.input.kg, toast()], [110, '体重最大填 110 公斤'], '体重加到头：提示');
    for (let i = 0; i < 20; i++) step('kg', -5);
    eq([f.data.input.kg, toast()], [40, '体重最小填 40 公斤'], '体重减到头：提示');
  }

  // 活动列表：来自云端
  p = env.openPage('pages/events/index', {});
  await tick();
  eq(p.data.upcoming.map((e) => e.id), ['trial', 'race'], '活动来自云数据库');
  const race = p.data.upcoming[1];
  ok(race.style === 'poster' && race.title === '春季路跑' && race.meta.includes('上海'), '赛事卡片的数据');
  ok(!p.data.upcoming.map((e) => [e.title, e.meta, e.signupOpens, e.tag].join('|')).join('|').includes('['), '真实活动不带方括号占位');
  p.onRemind({ currentTarget: { dataset: { id: 'race' } } });
  await tick();
  ok(p.data.upcoming[1].reminded, '设提醒成功');
  eq(lastCall('requestSubscribeMessage').args.tmplIds, ['tmpl'], '调起订阅授权');
  eq(cloud.col('reminders')[0]._id, 'user-a_race', '提醒登记到云端');

  // 订阅新活动通知：点一次授权一次，订阅着的时候不再弹授权
  eq([p.data.news.title, p.data.news.action, p.data.newsOn], ['有新活动通知我', '通知我', false], '活动页有订阅新活动通知的一行，还没订阅');
  const asked = () => env.wx.__calls.filter((c) => c.api === 'requestSubscribeMessage').length;
  const askedBefore = asked();
  p.onNews();
  await tick();
  eq([p.data.newsOn, asked() - askedBefore], [true, 1], '点了以后调起订阅授权，按钮变成已订阅');
  eq(cloud.col('news_subs').map((s) => [s._id, s.templateId, s.sent]), [['user-a', 'tmpl', false]], '订阅登记到云端');
  p.onNews();
  await tick();
  eq(asked() - askedBefore, 1, '已订阅时再点不会重复弹授权');

  // 活动详情：报名
  p = env.openPage('pages/event-detail/index', { id: 'race' });
  await tick();
  ok(p.data.reminded && !p.data.signed, '详情页的提醒和报名状态');
  const texts = p.data.headFields.concat(p.data.rowFields).map((f) => f.v).concat([p.data.detail.memberBanner.body, p.data.detail.about.body]);
  ok(texts.length === 8 && !texts.join('|').includes('['), '详情页不带方括号占位');
  p.onSignup();
  await tick();
  eq([p.data.signed, lastCall('showToast').args.title], [false, '报名未开放'], '没开放时页面直接说明当前状态');
  cloud.state.now += DAY + HOUR;
  // 点报名会先弹确认（不用积分的也弹）。预览环境的 showModal 不会点「确定」，这里换成会点的
  const plainConfirm = env.wx.showModal;
  env.wx.showModal = (o) => { env.wx.__calls.push({ api: 'showModal', args: o }); o.success({ confirm: true }); };
  await cloud.run(() => p.onSignup()); // 页面状态与云端使用同一测试时钟
  await tick();
  env.wx.showModal = plainConfirm;
  ok(p.data.signed, '报名成功');
  eq(lastCall('showModal').args.title, '确认报名', '报名前确认了一次');
  eq(lastCall('showToast').args.title, '报名成功', '报名成功有提示');

  // 我的：活动里先显示已报名
  p = env.openPage('pages/me/index', {});
  await tick(); // 个人活动通过独立历史接口读取，不再依赖公开列表缓存
  eq(p.data.myEvents.map((e) => [e.id, e.state]), [['race', 'signed']], '我的活动：同一场只显示已报名');
  ok(p.data.plan.saved, '我的补给计划');

  // 注册后保存计划失败：提示，待保存的输入留着，不跳回计算页
  {
    const c2 = createCloud();
    seed(c2);
    const api2 = c2.load('api');
    let failSave = true;
    const wxc = {
      init() {},
      callFunction(o) {
        if (o.data.action === 'savePlan' && failSave) return Promise.reject({ errMsg: 'cloud.callFunction:fail timeout' });
        return c2.run(() => api2.main(o.data)).then((result) => ({ result: result }));
      }
    };
    const e3 = createEnv({ wx: { cloud: wxc } });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
    e3.launch();
    await tick();
    const last3 = (name) => e3.wx.__calls.filter((c) => c.api === name).slice(-1)[0];
    let q = e3.openPage('pages/fuel/index', {});
    q.onPick({ currentTarget: { dataset: { field: 'sport', index: 2 } } });
    q.onSave();
    await tick();
    q = e3.openPage('pages/me/index', {});
    q.onAgree({});
    q.onPhone({ detail: { code: 'code-a' } });
    await tick();
    ok(q.data.registered, '保存失败不影响注册');
    ok(last3('showToast').args.title.includes('保存失败'), '保存失败有提示');
    eq(last3('switchTab').args.url, '/pages/me/index', '保存失败不跳回计算页');
    eq(e3.wx.__storage.sx_pending_plan.sport, 'bike', '待保存的输入还在');
    ok(!q.data.plan.saved, '我的补给计划还是未保存');
    // 关掉重进：计算页把那份输入摆回来，再点保存
    q = e3.openPage('pages/fuel/index', {});
    eq(q.data.input.sport, 'bike', '计算页恢复没存上的输入');
    failSave = false;
    q.onSave();
    await tick();
    eq(c2.col('plans')[0].input.sport, 'bike', '重试保存成功');
    ok(!e3.wx.__storage.sx_pending_plan, '存上以后清掉待保存的输入');
  }

  // 启动同步很慢，期间用户完成了注册：迟到的旧快照不能把注册状态冲掉
  {
    const c4 = createCloud();
    seed(c4);
    const api4 = c4.load('api');
    let slow = 80;
    const wxc = {
      init() {},
      callFunction(o) {
        // bootstrap 先取到云端结果，再拖一会儿才返回
        const res = c4.run(() => api4.main(o.data)).then((result) => ({ result: result }));
        if (o.data.action !== 'bootstrap') return res;
        const delay = slow;
        slow = 0;
        return res.then((r) => new Promise((resolve) => setTimeout(() => resolve(r), delay)));
      }
    };
    const e4 = createEnv({ wx: { cloud: wxc } });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
    e4.launch();
    const q = e4.openPage('pages/me/index', {});
    q.onAgree({});
    q.onPhone({ detail: { code: 'code-a' } });
    await tick();
    ok(q.data.registered, '同步返回前注册成功');
    await new Promise((r) => setTimeout(r, 150));
    ok(q.data.registered && !!e4.wx.__storage.sx_member, '迟到的旧快照没有覆盖注册状态');
  }

  // 云端一场活动都没有：第一次等返回时显示占位块，之后回到这一页直接显示「敬请期待」，不再闪占位块
  {
    const c5 = createCloud();
    const api5 = c5.load('api');
    const wxc = { init() {}, callFunction(o) { return c5.run(() => api5.main(o.data)).then((result) => ({ result: result })); } };
    const e5 = createEnv({ wx: { cloud: wxc } });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
    e5.launch();
    const q = e5.openPage('pages/events/index', {});
    ok(q.data.loading && !q.data.hasUpcoming, '第一次取活动、还没返回：显示占位块');
    await tick();
    ok(!q.data.loading && !q.data.hasUpcoming, '云端没有活动：显示「敬请期待」');
    eq(q.data.empty.title, '敬请期待', '空状态的文案');
    q.onShow();
    ok(!q.data.loading, '再回到这一页：不再显示占位块');
    await tick();
    c5.state.data.events = [{ _id: 'new', type: '赛事', title: '新活动', status: 'published', date: new Date(c5.state.now + 5 * DAY) }];
    q.onShow();
    ok(!q.data.loading && !q.data.hasUpcoming, '后台新增了活动、还没取回来：先显示上次的结果');
    await tick();
    eq(q.data.upcoming.map((e) => e.id), ['new'], '取回来以后显示新活动');

    // 新活动通知：用户拒绝授权时有提示；收到一条通知之后，按钮回到没订阅的样子
    const accept = e5.wx.requestSubscribeMessage;
    e5.wx.requestSubscribeMessage = (o) => { const res = {}; o.tmplIds.forEach((id) => { res[id] = 'reject'; }); o.success(res); };
    q.onNews();
    await tick();
    eq([q.data.newsOn, e5.wx.__calls.filter((c) => c.api === 'showToast').slice(-1)[0].args.title], [false, '没订阅上，请在右上角设置里打开订阅消息'], '拒绝授权：没订阅上并提示');
    e5.wx.requestSubscribeMessage = accept;
    q.onNews();
    await tick();
    ok(q.data.newsOn, '同意授权：订阅上了');
    c5.col('news_subs')[0].sent = true; // 定时任务给他发过一条了
    await require(path.join(ROOT, 'utils/store.js')).sync();
    ok(!q.data.newsOn, '收到通知以后同步回来，按钮回到「通知我」');
  }

  // 换设备（本机没有缓存）：启动时从云端同步回来
  const env2 = createEnv({ wx: { cloud: wxCloud } });
  Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
  env2.launch();
  p = env2.openPage('pages/me/index', {});
  ok(!p.data.registered, '同步完成前按本机缓存显示');
  await tick();
  ok(p.data.registered && p.data.plan.saved, '同步完成后页面自动刷新成会员状态');

  // ---------- 运营后台 ----------
  const fresh = () => {
    const e = createEnv({ wx: { cloud: wxCloud } });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
    return e;
  };
  const me = cloud.col('members').find((d) => d._id === cloud.state.openid);
  const callsOf = (e, api) => e.wx.__calls.filter((c) => c.api === api);

  // 普通会员：菜单里没有「运营后台」，硬进后台页面会被请出去
  let e3 = fresh();
  e3.launch();
  await tick();
  p = e3.openPage('pages/me/index', {});
  ok(!p.data.menu.some((m) => m.text === '运营后台'), '普通会员看不到运营后台的入口');
  p = e3.openPage('pages/admin/index', {});
  await tick();
  eq(callsOf(e3, 'switchTab').slice(-1)[0].args.url, '/pages/me/index', '普通会员进后台页面被送回「我的」');
  eq(p.data.events, [], '普通会员拿不到后台的活动列表');

  // 管理员：有入口；公告保存后，别的用户打开小程序弹一次，同一条不弹第二次
  me.admin = true;
  e3 = fresh();
  e3.launch();
  await tick();
  p = e3.openPage('pages/me/index', {});
  ok(p.data.menu.some((m) => m.text === '运营后台'), '管理员看到运营后台的入口');
  e3.tap('onMenu', { key: 'shield' });
  eq(callsOf(e3, 'navigateTo').slice(-1)[0].args.url, '/pages/admin/index', '点入口进后台');

  // 「春季路跑」只有 1 个名额、前面已经报满了：名额满了的不能通知，这里放宽名额来测通知
  const raceEv = cloud.col('events').find((x) => x._id === 'race');
  raceEv.quota = 10;
  p = e3.openPage('pages/admin/index', {});
  await tick();
  ok(p.data.events.length >= 4 && !p.data.loading, '后台列出全部活动');
  const draftRow = p.data.events.find((x) => x.id === 'draft');
  eq([draftRow.state, draftRow.stateText], ['draft', '未上架'], '草稿显示未上架');
  e3.tap('onStatus', { id: 'draft', status: 'published' });
  await tick();
  eq(p.data.events.find((x) => x.id === 'draft').state, 'published', '点上架后列表更新');
  eq(cloud.col('events').find((x) => x._id === 'draft').status, 'published', '上架写到云端');

  // 新活动通知：上架着、还没开始的活动才有按钮；确认后登记，列表上换成进度
  const rowOf = (id) => p.data.events.find((x) => x.id === id);
  eq([rowOf('race').canNotify, rowOf('old').canNotify, p.data.subscribersText], [true, false, '1 人订阅了新活动通知'], '只有上架着、还没开始的活动能通知');
  e3.tap('onNotify', { id: 'race' });
  await tick();
  const ask = callsOf(e3, 'showModal').slice(-1)[0].args;
  ok(ask.content.includes('1 人') && ask.content.includes('只能通知一次'), '确认框里写清楚发给多少人、只能通知一次');
  ok(cloud.col('events').find((x) => x._id === 'race').notifyStatus === undefined, '没点确定就不登记');
  const plainModal = e3.wx.showModal;
  e3.wx.showModal = (o) => { e3.wx.__calls.push({ api: 'showModal', args: o }); o.success({ confirm: true }); };
  e3.tap('onNotify', { id: 'race' });
  await tick();
  e3.wx.showModal = plainModal;
  eq([callsOf(e3, 'showToast').slice(-1)[0].args.title, rowOf('race').canNotify, rowOf('race').notifyText], ['已安排，几分钟内发出', false, '通知发送中'], '确认后登记，按钮换成「通知发送中」');
  eq(cloud.col('events').find((x) => x._id === 'race').notifyStatus, 'pending', '通知登记到云端');
  cloud.col('events').find((x) => x._id === 'race').notifyStatus = 'done';
  cloud.col('events').find((x) => x._id === 'race').notifySent = 1;
  await p.loadEvents();
  eq(rowOf('race').notifyText, '已通知 1 人', '发完以后显示通知了多少人');

  // 往期的赞助赛事：列出来、加一场、改、删，活动页跟着变
  e3.tap('onTab', { key: 'past' });
  await tick();
  eq([p.data.past.length, p.data.past[0].name, /^https?:.*2026-hangang-running-festival\.jpg$/.test(p.data.past[0].src)], [4, '韩国汉江跑步节', true], '后台列出往期赛事，包里原有的照片换成了地址');
  p.onPastCreate();
  p.onPastInput({ currentTarget: { dataset: { field: 'name' } }, detail: { value: '首尔马拉松' } });
  p.onPastInput({ currentTarget: { dataset: { field: 'year' } }, detail: { value: '2027' } });
  p.onPastSave();
  eq(callsOf(e3, 'showToast').slice(-1)[0].args.title, '请选择照片', '没选照片不能保存');
  e3.wx.chooseMedia = (o) => o.success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/a.jpg' }] });
  e3.wx.cloud.uploadFile = (o) => Promise.resolve({ fileID: 'cloud://test-env/' + o.cloudPath });
  p.onPastImage();
  await tick();
  ok(/^cloud:\/\/test-env\/events\//.test(p.data.pastForm.image) && !p.data.uploading, '照片传到云存储');
  p.onPastSave();
  await tick();
  eq([p.data.pastForm, p.data.past.length, p.data.past[0].name, callsOf(e3, 'showToast').slice(-1)[0].args.title], [null, 5, '首尔马拉松', '已保存'], '保存后回到列表，新的一场排在最前');
  e3.tap('onPastEdit', { id: p.data.past[0].id });
  p.onPastInput({ currentTarget: { dataset: { field: 'nameEn' } }, detail: { value: 'Seoul Marathon' } });
  p.onPastSave();
  await tick();
  eq([p.data.past.length, p.data.past[0].nameEn], [5, 'Seoul Marathon'], '编辑后列表更新');
  // 读取列表的请求还没回来时保存了一场：晚回来的那份旧列表不能把刚保存的盖掉
  {
    const real = e3.wx.cloud.callFunction;
    let held = null;
    e3.wx.cloud.callFunction = (o) => {
      const res = real(o);
      if (o.data.action !== 'adminPastEvents' || held) return res;
      // 这次读取的结果先扣住，等保存完了再放出去
      return res.then((v) => new Promise((resolve) => { held = () => resolve(v); }));
    };
    p.loadPast();
    await tick();
    e3.tap('onPastEdit', { id: p.data.past[0].id });
    p.onPastInput({ currentTarget: { dataset: { field: 'nameEn' } }, detail: { value: 'Seoul Marathon 2027' } });
    p.onPastSave();
    await tick();
    held();
    await tick();
    e3.wx.cloud.callFunction = real;
    eq(p.data.past[0].nameEn, 'Seoul Marathon 2027', '晚回来的旧列表没有盖掉刚保存的内容');
  }
  const plain2 = e3.wx.showModal;
  e3.wx.showModal = (o) => { e3.wx.__calls.push({ api: 'showModal', args: o }); o.success({ confirm: true }); };
  e3.tap('onPastDelete', { id: p.data.past[4].id });
  await tick();
  e3.wx.showModal = plain2;
  ok(callsOf(e3, 'showModal').slice(-1)[0].args.content.includes('韩国自由跑') && p.data.past.length === 4, '删除前确认，删掉后列表更新');
  {
    const q = e3.openPage('pages/events/index', {});
    await tick();
    eq(q.data.past.map((x) => x.name), ['首尔马拉松', '韩国汉江跑步节', '乌兰巴托马拉松', '蔚州九峰越野赛'], '活动页的往期用的是云端的列表');
    ok(/^cloud:\/\//.test(q.data.past[0].image) && /^https?:/.test(q.data.past[1].image), '新加的照片是云存储的文件，原有的是资源地址');
    p = e3.openPage('pages/admin/index', {});
    await tick();
  }

  e3.tap('onTab', { key: 'notice' });
  await tick();
  p.onNoticeInput({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '停机维护' } });
  p.onNoticeInput({ currentTarget: { dataset: { field: 'content' } }, detail: { value: '今晚 23 点到 24 点暂停报名。' } });
  p.onNoticeToggle();
  p.onNoticeSave();
  await tick();
  eq(callsOf(e3, 'showToast').slice(-1)[0].args.title, '公告已保存', '保存公告');

  // 积分：找到会员，确认后加积分
  e3.tap('onTab', { key: 'points' });
  cloud.col('members').push({ _id: 'user-z', openid: 'user-z', phone: '13700001111', nickname: '老李', memberNo: '100777', numbered: true, points: 500, welcomeBonus: true, createdAt: new Date(cloud.state.now) });
  const other = cloud.col('members').find((d) => d._id === 'user-z');
  const beforePoints = other.points;
  p.onQueryInput({ detail: { value: other.memberNo } });
  p.onFind();
  await tick();
  eq(p.data.member.memberNo, other.memberNo, '按会员编号找到会员');
  p.onPointsInput({ currentTarget: { dataset: { field: 'amount' } }, detail: { value: '150' } });
  p.onAdjust();
  eq(callsOf(e3, 'showToast').slice(-1)[0].args.title, '请填写原因', '没写原因不能提交');
  p.onPointsInput({ currentTarget: { dataset: { field: 'reason' } }, detail: { value: '线下活动签到' } });
  // 预览环境的 showModal 不会点「确定」，这里换成会点的
  e3.wx.showModal = (o) => { e3.wx.__calls.push({ api: 'showModal', args: o }); o.success({ confirm: true }); };
  p.onAdjust();
  await tick();
  ok(callsOf(e3, 'showModal').slice(-1)[0].args.content.indexOf('加 150 积分') > 0, '确认框里写清楚加多少');
  eq(other.points, beforePoints + 150, '积分加到云端');
  eq(p.data.member.points, String(beforePoints + 150), '页面上的积分跟着更新');

  // 电脑端：取一个登录码，显示成 1234 5678 9012
  p = e3.openPage('pages/admin/index', {});
  e3.tap('onTab', { key: 'web' });
  p.onWebCode();
  await tick();
  ok(/^\d{4} \d{4} \d{4}$/.test(p.data.webCode), '取到登录码，四位一组好认');
  ok(cloud.col('admin_web').some((d) => d.kind === 'code' && d.used === false && d.openid === cloud.state.openid), '登录码记在这位管理员名下');

  // 新建活动：必填项没填有提示；填好保存后写到云端
  p = e3.openPage('pages/admin-event/index', {});
  p.onSave();
  eq(callsOf(e3, 'showToast').slice(-1)[0].args.title, '请填写名称', '没填名称不能保存');
  p.onInput({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '杭州越野赛' } });
  p.onSave();
  eq(callsOf(e3, 'showToast').slice(-1)[0].args.title, '请选择活动时间', '没选时间不能保存');
  p.onTime({ currentTarget: { dataset: { field: 'date', part: 'date' } }, detail: { value: '2027-03-20' } });
  p.onTime({ currentTarget: { dataset: { field: 'date', part: 'time' } }, detail: { value: '07:30' } });
  p.onTime({ currentTarget: { dataset: { field: 'signupEnd', part: 'date' } }, detail: { value: '2027-03-10' } });
  p.onInput({ currentTarget: { dataset: { field: 'quota' } }, detail: { value: '300' } });
  p.onPublishToggle();
  p.onSave();
  await tick();
  const made = cloud.col('events').find((x) => x.title === '杭州越野赛');
  ok(made && made.status === 'published' && made.quota === 300, '新建的活动写到云端');
  eq([made.date.getHours(), made.date.getMinutes(), made.signupEnd.getHours(), made.signupEnd.getMinutes()], [7, 30, 23, 59], '活动时间按选的存；报名结束只选了日期，按当天最后一分钟');

  // 编辑：表单里是这场活动现在的内容
  p = e3.openPage('pages/admin-event/index', { id: made._id });
  await tick();
  eq([p.data.form.title, p.data.form.quota, p.data.form.published, p.data.times.date.date, p.data.times.date.time], ['杭州越野赛', '300', true, '2027-03-20', '07:30'], '编辑时填好原来的内容');

  // 换一位用户打开小程序（新开一个运行环境要放在最后：它会换掉全局的 wx）
  const e4 = fresh();
  e4.launch();
  await tick();
  let modal = callsOf(e4, 'showModal').slice(-1)[0];
  eq([modal.args.title, modal.args.content, modal.args.showCancel], ['停机维护', '今晚 23 点到 24 点暂停报名。', false], '打开小程序时弹出公告');
  const seenBefore = callsOf(e4, 'showModal').length;
  e4.app.showNotice();
  eq(callsOf(e4, 'showModal').length, seenBefore, '同一条公告不弹第二次');

  // 小程序一直没关：回到前台时隔够 5 分钟会再同步，新发的公告这时弹出来
  me.admin = true;
  cloud.state.now += 60 * 1000; // 替身的时钟不会自己走，往后拨一分钟，这次保存才是新的一版
  await cloud.run(() => api.main({ action: 'adminSaveNotice', notice: { title: '新公告', content: '回到前台时看到的', enabled: true } }));
  const shownBefore = callsOf(e4, 'showModal').length;
  e4.app.onShow();
  await tick();
  eq(callsOf(e4, 'showModal').length, shownBefore, '刚同步过，回到前台不重复取');
  e4.app.lastSync = Date.now() - 6 * 60 * 1000;
  e4.app.onShow();
  await tick();
  eq(callsOf(e4, 'showModal').slice(-1)[0].args.title, '新公告', '隔了一阵回到前台，新公告弹出来');
  me.admin = false;
}

/** 字体：资源在云存储时走「下载到本机 → Data URL」，不依赖跨域许可；任何一步失败都退回 https 地址 */
/** 小程序页面：用积分报名、报名须知、被取消后的消息、后台的名单页、发公告、加到往期、首页的赛事 */
async function signupClientTests() {
  const path = require('path');
  const { createEnv, ROOT } = require('./preview/runtime.js');
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678' };
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  await as('user-a', 'register', { code: 'code-a' });
  await as('user-b', 'register', { code: 'code-b' });
  const admin = cloud.col('members').find((m) => m._id === 'user-a');
  const userB = cloud.col('members').find((m) => m._id === 'user-b');
  admin.admin = true;
  await as('user-a', 'adminSaveEvent', { event: { type: '赛事', title: '欢乐爬', status: 'published', date: cloud.state.now + 9 * DAY, city: '上海', venue: '上海中心', cost: 300, contact: '客服电话 021-0000', cover: 'cloud://x/climb.jpg' } });
  const climb = cloud.col('events').find((e) => e.title === '欢乐爬')._id;

  const wxc = { init() {}, callFunction(o) { return cloud.run(() => api.main(o.data)).then((result) => ({ result: result })); }, uploadFile: (o) => Promise.resolve({ fileID: 'cloud://test-env/' + o.cloudPath }) };
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const start = (openid) => {
    cloud.state.openid = openid;
    const env = createEnv({ wx: { cloud: wxc } });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', subscribeTemplateId: 'tmpl', sampleEvents: false });
    // 预览环境的 showModal 不会点「确定」，这里换成会点的，并记下弹过什么
    env.wx.showModal = (o) => { env.wx.__calls.push({ api: 'showModal', args: o }); if (o.success) o.success({ confirm: true }); };
    env.launch();
    return env;
  };
  const calls = (env, name) => env.wx.__calls.filter((c) => c.api === name);
  const lastToast = (env) => (calls(env, 'showToast').slice(-1)[0] || { args: {} }).args.title;

  // 会员 B：活动详情里有报名须知；积分够，确认后报名，积分扣掉
  let env = start('user-b');
  await tick();
  let p = env.openPage('pages/event-detail/index', { id: climb });
  await tick();
  eq([p.data.note.lines, p.data.note.contact], [['报名需要 300 积分', '报名后不能自行取消，需要调整请联系我们'], '客服电话 021-0000'], '活动详情里有报名须知：要多少积分、不能自行取消、联系方式');
  p.onSignup();
  await tick();
  eq([calls(env, 'requestSubscribeMessage').length, calls(env, 'showModal').slice(-1)[0].args.content, p.data.signed, lastToast(env)],
    [1, '报名将使用 300 积分。报名后不能自行取消，需要调整请联系我们。', true, '报名成功'], '报名：先请订阅，再确认用多少积分，然后报上');
  eq([userB.points, cloud.col('signups').find((s) => s.openid === 'user-b').templateId], [200, 'tmpl'], '积分扣了，订阅的模板记在报名上');
  p = env.openPage('pages/me/index', {});
  ok(String(p.data.points || (p.data.member || {}).points || JSON.stringify(p.data)).includes('200'), '「我的」页上的积分跟着变');

  // 积分不够的活动：点了直接说要多少，不弹订阅和确认
  await as('user-a', 'adminSaveEvent', { event: { type: '赛事', title: '贵的活动', status: 'published', date: cloud.state.now + 8 * DAY, cost: 900 } });
  const pricey = cloud.col('events').find((e) => e.title === '贵的活动')._id;
  p = env.openPage('pages/event-detail/index', { id: pricey });
  await tick();
  const asked = calls(env, 'requestSubscribeMessage').length;
  p.onSignup();
  await tick();
  eq([p.data.signed, lastToast(env), calls(env, 'requestSubscribeMessage').length - asked], [false, '积分不够，这场需要 900 积分', 0], '积分不够：提示这场要多少，不弹订阅');
  // 本机记着的积分是旧的（运营刚给加了积分）：先和云端对一下，够了就能报
  userB.points = 1000;
  p.onSignup();
  await tick(); await tick();
  eq([p.data.signed, userB.points], [true, 100], '运营加了积分之后，不用重开小程序就能报');
  // 后面的用例接着用原来的数
  userB.points = 200;
  cloud.col('signups').splice(cloud.col('signups').findIndex((x) => x.eventId === pricey), 1);
  // 联网对不上的时候：照本机的数说不够，按钮还能再点
  await as('user-a', 'adminSaveEvent', { event: { type: '赛事', title: '更贵的活动', status: 'published', date: cloud.state.now + 8 * DAY, cost: 5000 } });
  p = env.openPage('pages/event-detail/index', { id: cloud.col('events').find((e) => e.title === '更贵的活动')._id });
  await tick();
  cloud.state.getError = () => true;
  p.onSignup();
  await tick(); await tick();
  cloud.state.getError = null;
  eq([p.data.signed, lastToast(env), !!p.signing], [false, '积分不够，这场需要 5000 积分', false], '对不上云端时照本机的数提示，之后还能再点');

  // 不用积分、也没填联系方式的活动：没有报名须知，但点报名也要确认一次（防止误点占名额）。点「取消」就不报
  p = env.openPage('pages/event-detail/index', { id: 'trial' });
  await tick();
  const confirming = env.wx.showModal;
  env.wx.showModal = (o) => { env.wx.__calls.push({ api: 'showModal', args: o }); o.success({ confirm: false }); };
  p.onSignup();
  await tick();
  env.wx.showModal = confirming;
  eq([p.data.note, p.data.signed, calls(env, 'showModal').slice(-1)[0].args.content, !!cloud.col('signups').find((s) => s.openid === 'user-b' && s.eventId === 'trial')],
    [null, false, '报名后不能自行取消，需要调整请联系我们。', false], '不用积分的活动：也先确认，点了取消就不报');
  const modals = calls(env, 'showModal').length;
  p.onSignup();
  await tick();
  eq([p.data.signed, calls(env, 'showModal').length - modals], [true, 1], '不用积分的活动：确认后报上');

  // 管理员：名单页能看到他，取消他的报名
  env = start('user-a');
  await tick();
  p = env.openPage('pages/admin/index', {});
  await tick();
  const rowOf = (id) => p.data.events.find((x) => x.id === id);
  eq([rowOf(climb).canAnnounce, rowOf(climb).canPast, rowOf('old').canPast, rowOf('old').canAnnounce], [true, false, true, false], '上架着的活动能发公告，办完的赛事能加到往期');
  env.tap('onSignups', { id: climb });
  eq(calls(env, 'navigateTo').slice(-1)[0].args.url, '/pages/admin-signups/index?id=' + climb, '点「名单」进报名名单页');
  // 发公告：确认后直接存成公告
  env.tap('onAnnounce', { id: climb });
  await tick();
  const n = cloud.col('settings').find((d) => d._id === 'notice');
  eq([n.enabled, n.title, n.content.startsWith('「欢乐爬」上线了，') && n.content.endsWith('，上海 上海中心。到活动页查看和报名。'), lastToast(env), n.eventId], [true, '新活动', true, '公告已发出', climb], '一键把活动发成公告，公告跟着这场活动');
  eq([p.data.notice.follow, p.data.notice.followText], [true, '这条公告跟着「欢乐爬」，活动结束、取消或下架后自动不再弹。关掉这项就一直弹。'], '公告页上显示跟着哪场活动');
  // 加到往期：切到往期，名称、年份、头图带进表单
  env.tap('onToPast', { id: 'old' });
  await tick();
  eq([p.data.tab, p.data.pastForm.name, p.data.pastForm.year, p.data.pastForm.home, lastToast(env)], ['past', '过期', String(new Date(cloud.state.now - 10 * DAY).getFullYear()), true, '这场活动没有头图，请在下面选一张照片'], '加到往期：表单预填，没有头图时提示选一张');
  p.onPastHome();
  eq(p.data.pastForm.home, false, '可以关掉「放在首页」');

  let q = env.openPage('pages/admin-signups/index', { id: climb });
  await tick();
  eq([q.data.title, q.data.countText, q.data.list.map((s) => [s.memberNo, s.phone, s.costText])], ['欢乐爬', '1 人报名', [['100002', '13900005678', '用了 300 积分']]], '名单页：活动名、人数、每个人的编号、手机号、用的积分');
  q.onCopy();
  ok(calls(env, 'setClipboardData').slice(-1)[0].args.data.includes('100002\t13900005678'), '复制名单');
  env.tap('onCancel', { no: '100002' });
  await tick();
  eq([calls(env, 'showModal').slice(-1)[0].args.content.includes('100002'), q.data.list.length, q.data.countText, userB.points, lastToast(env)], [true, 0, '0 人报名', 500, '已取消'], '取消报名：确认里写清是谁，名单更新，积分退回');
  eq(cloud.state.sent.slice(-1)[0].touser, 'user-b', '他同意过订阅：发了一条微信通知');

  // 取消整场活动
  await as('user-b', 'signup', { eventId: climb });
  q = env.openPage('pages/admin-signups/index', { id: climb });
  await tick();
  q.onCancelEvent();
  await tick();
  eq([q.data.cancelled, q.data.list.length, cloud.col('events').find((e) => e._id === climb).status, userB.points, lastToast(env)], [true, 0, 'draft', 500, '活动已取消'], '取消整场活动：下架、名单清空、积分退回');

  // 会员 B 再打开小程序：两条消息逐条弹出来，看过以后不再弹
  env = start('user-b');
  await tick();
  await tick();
  eq(calls(env, 'showModal').map((m) => m.args.title), ['报名已取消', '活动取消'], '被取消的人下次打开小程序：消息逐条弹出来。从这场活动发的公告，活动取消后不再弹');
  ok(cloud.col('inbox').filter((m) => m.openid === 'user-b').every((m) => m.read === true), '看过的标成已读');
  env = start('user-b');
  await tick();
  await tick();
  ok(!calls(env, 'showModal').some((m) => m.args.title === '报名已取消' || m.args.title === '活动取消'), '再打开不会重复弹这两条消息');

  // 首页的赛事那一排：只放设了「放在首页」的往期赛事，而且会从云端取最新的
  await as('user-a', 'adminSavePast', { id: 'seed-2', item: { year: '2026', name: '乌兰巴托马拉松', nameEn: 'Ulaanbaatar Marathon', image: 'assets/photos/endorsement/2026-ulaanbaatar-marathon.jpg', home: false } });
  await as('user-a', 'adminSavePast', { item: { year: '2027', name: '首尔马拉松', nameEn: '', image: 'cloud://x/seoul.jpg' } });
  p = env.openPage('pages/home/index', {});
  await tick();
  eq(p.data.raceCards.map((x) => x.name), ['首尔马拉松', '韩国汉江跑步节', '蔚州九峰越野赛', '韩国自由跑'], '首页只放设了放在首页的赛事，新加的也在');
}

/** 购买渠道的入口：点了跳到店铺小程序里对应的商品 */
function shopTests() {
  const path = require('path');
  const root = path.resolve(__dirname, '../miniprogram');
  const file = path.join(root, 'components/shop-entry/index.js');
  const shopFile = path.join(root, 'content/shop.js');
  const jumps = [];
  const toasts = [];
  let result = null; // 下一次跳转的结果：null 是成功，否则是 fail 回调收到的 errMsg
  const realWx = global.wx;
  const realComponent = global.Component;
  global.wx = {
    vibrateShort() {},
    showToast: (o) => toasts.push(o.title),
    navigateToMiniProgram: (o) => { jumps.push(o.shortLink); if (result) o.fail({ errMsg: result }); }
  };
  /** 按给定的链接配置加载组件，返回一个能调方法的实例 */
  const make = (links, props) => {
    [file, shopFile].forEach((f) => { delete require.cache[f]; });
    const shop = require(shopFile);
    const saved = Object.assign({}, shop.links);
    Object.assign(shop.links, links);
    let def = null;
    global.Component = (d) => { def = d; };
    require(file);
    Object.assign(shop.links, saved);
    const inst = Object.assign({ data: Object.assign({}, def.data, { product: '', dark: false, bare: false }, props) }, def.methods);
    inst.setData = (d) => Object.assign(inst.data, d);
    if (props && props.product) def.observers.product.call(inst, props.product);
    return inst;
  };
  try {
    const both = { 'energy-gel': '#小程序://店铺/商品/basic', 'energy-gel-pro': '#小程序://店铺/商品/pro' };

    // 产品详情页：直接跳这一款
    let c = make(both, { product: 'energy-gel-pro' });
    c.open();
    eq([jumps.slice(-1)[0], c.data.choosing, c.data.available], ['#小程序://店铺/商品/pro', false, true], '产品页的入口直接跳到这款的商品页');

    // 首页、「我的」：两款都有链接时先让用户选
    c = make(both, {});
    const before = jumps.length;
    c.open();
    eq([c.data.choosing, jumps.length - before, c.data.options.map((o) => o.name)], [true, 0, ['能量胶BASIC', '能量胶PRO']], '没指定产品、两款都有链接：弹出来选一款');
    c.onChoose({ currentTarget: { dataset: { id: 'energy-gel' } } });
    eq([c.data.choosing, jumps.slice(-1)[0]], [false, '#小程序://店铺/商品/basic'], '选了以后跳到那一款');

    // 两款用的是同一条链接（店铺里一个商品页能选两款）：不用选，直接跳
    c = make({ 'energy-gel': '#小程序://店铺/商品/all', 'energy-gel-pro': '#小程序://店铺/商品/all' }, {});
    c.open();
    eq([c.data.choosing, jumps.slice(-1)[0]], [false, '#小程序://店铺/商品/all'], '两款是同一条链接：直接跳，不弹出来选');

    // 只填了一款的链接：不用选，直接跳；没填的那款在它的产品页上不显示入口
    c = make({ 'energy-gel': '', 'energy-gel-pro': '#小程序://店铺/商品/pro' }, {});
    c.open();
    eq([c.data.choosing, jumps.slice(-1)[0]], [false, '#小程序://店铺/商品/pro'], '只有一款有链接：直接跳');
    c = make({ 'energy-gel': '', 'energy-gel-pro': '#小程序://店铺/商品/pro' }, { product: 'energy-gel' });
    const n = jumps.length;
    c.open();
    eq([c.data.available, jumps.length], [false, n], '这款没填链接：入口不显示，也不会跳');

    // 用户在微信的确认框里点了取消：不提示；别的原因没打开：提示一句
    c = make(both, { product: 'energy-gel' });
    result = 'navigateToMiniProgram:fail cancel';
    c.open();
    eq(toasts.length, 0, '用户取消跳转：不提示');
    result = 'navigateToMiniProgram:fail invalid shortLink';
    c.open();
    eq(toasts, ['没打开，请稍后再试'], '没打开：提示一句');

    // 线上的配置：填了的链接都是「#小程序://」开头
    delete require.cache[shopFile];
    // 页面上给用户看的字里不出现店铺的名字（店铺是别的渠道，只带路不宣传）
    const copy = require(shopFile);
    ok(!/海纳|优惠/.test(JSON.stringify([copy.card, copy.menu, copy.sheet, copy.failed])), '入口的文案里不写店铺的名字，也不提优惠');
    const live = copy.links;
    // 链接按产品目录（products.json 的 lineup）里的 id 填
    const ids = require(path.join(__dirname, '../reference/content/products.json')).lineup.reduce((all, st) => all.concat(st.products.map((p) => p.id)), []);
    ok(Object.keys(live).every((k) => ids.includes(k) && (live[k] === '' || live[k].indexOf('#小程序://') === 0)), '配置里的链接格式对');
  } finally {
    global.wx = realWx;
    global.Component = realComponent;
    [file, shopFile].forEach((f) => { delete require.cache[f]; });
  }
}

async function fontTests() {
  const path = require('path');
  const { createEnv, ROOT } = require('./preview/runtime.js');
  const CDN = 'https://636c-test-env-1500000000.tcb.qcloud.la';
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const FONT_FILES = ['barlow-condensed-latin-700-italic.woff2', 'barlow-condensed-latin-800-italic.woff2', 'barlow-condensed-latin-700-normal.woff2'];

  function launch(opts) {
    const files = opts.files;                 // 本机文件：路径 → base64
    const downloads = [];
    const attempts = [];                      // dataUrlFails 时：每次 loadFontFace 的 source
    const loaded = [];                        // dataUrlFails 时：加载成功的
    const wxExtra = {
      env: { USER_DATA_PATH: 'wxfile://usr' },
      getFileSystemManager: () => ({
        readFile(o) { if (o.filePath in files) o.success({ data: files[o.filePath] }); else o.fail({ errMsg: 'no such file' }); },
        copyFile(o) { files[o.destPath] = files[o.srcPath]; },
        unlink(o) { delete files[o.filePath]; }
      }),
      cloud: {
        init() {},
        callFunction: () => Promise.resolve({ result: { ok: true, data: { member: null, plan: null, reminders: [], signups: [] } } }),
        downloadFile(o) {
          downloads.push(o.fileID);
          if (opts.downloadFails) return Promise.reject({ errMsg: 'downloadFile:fail' });
          const tmp = 'wxfile://tmp/' + downloads.length;
          files[tmp] = 'QkFTRTY0';
          return Promise.resolve({ tempFilePath: tmp });
        }
      }
    };
    if (opts.dataUrlFails) {
      // 模拟「Data URL 的字体内容是坏的」：这种 source 一律加载失败
      wxExtra.loadFontFace = (o) => {
        attempts.push(o.source);
        if (o.source.indexOf('data:') >= 0) { o.fail({ status: 'error' }); return; }
        loaded.push(o);
      };
    }
    const env = createEnv({ wx: wxExtra, assetBase: opts.assetBase || CDN });
    Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', sampleEvents: false });
    env.launch();
    return { env: env, downloads: downloads, attempts: attempts, loaded: loaded };
  }

  const files = {};
  let r = launch({ files: files });
  await tick();
  eq(r.env.wx.__fonts.length, 3, '三个字重都交给 loadFontFace');
  ok(r.env.wx.__fonts.every((f) => f.source === 'url("data:font/woff2;base64,QkFTRTY0")' && f.global && f.family === 'Barlow Condensed'), '云存储的字体以 Data URL 加载');
  eq(r.downloads[0], 'cloud://test-env.636c-test-env-1500000000/assets/fonts/barlow-condensed-latin-700-italic.woff2', '云文件 ID 由环境 ID 和资源域名拼出');
  eq(r.env.wx.__fonts.map((f) => f.desc.style + f.desc.weight).sort(), ['italic700', 'italic800', 'normal700'], '字重和样式');

  r = launch({ files: files });
  await tick();
  ok(r.downloads.length === 0 && r.env.wx.__fonts.length === 3, '第二次启动读本机缓存，不再下载');

  r = launch({ files: {}, downloadFails: true });
  await tick();
  ok(r.env.wx.__fonts.length === 3 && r.env.wx.__fonts.every((f) => f.source.startsWith('url("' + CDN + '/assets/fonts/')), '下载失败时退回 https 地址');

  // 本机缓存的内容坏了：Data URL 加载失败后删掉缓存，改用 https 地址再试一次
  const broken = {};
  FONT_FILES.forEach((name) => { broken['wxfile://usr/sx-' + name] = 'QlJPS0VO'; });
  r = launch({ files: broken, dataUrlFails: true });
  await tick();
  eq(r.attempts.filter((s) => s.indexOf('data:') >= 0).length, 3, '先试本机缓存的 Data URL');
  ok(r.loaded.length === 3 && r.loaded.every((f) => f.source.startsWith('url("' + CDN + '/assets/fonts/')), 'Data URL 加载失败后改用 https 地址');
  eq(Object.keys(broken).filter((k) => k.indexOf('wxfile://usr/') === 0).length, 0, '坏掉的缓存被删掉，下次启动重新下载');

  r = launch({ files: {}, assetBase: 'http://127.0.0.1:8787' });
  await tick();
  ok(r.downloads.length === 0 && r.env.wx.__fonts.every((f) => f.source.startsWith('url("http://127.0.0.1:8787/assets/fonts/')), '资源不在云存储时直接用地址加载');
}

/** 用户撤回授权、注销微信：后台贴 OpenID，清手机号、清昵称、全删 */
async function privacyTests() {
  const cloud = createCloud();
  seed(cloud);
  // 真实的 OpenID 是 28 位字母数字，后台只认这种样子的
  const A = 'oAdmin0000000000000000000AAA';
  const B = 'oUserB0000000000000000000BBB';
  const C = 'oUserC0000000000000000000CCC';
  const D = 'oUserD0000000000000000000DDD'; // 没加入会员，只点过「提醒我」
  const NOBODY = 'oNobody000000000000000000XYZ';
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const admin = (action, data) => as(A, action, data);
  // 每次处理隔一秒，处理记录才分得出先后
  const revoke = (data) => { cloud.state.now += 1000; return admin('adminRevokeAuth', data); };
  const member = (id) => cloud.col('members').find((m) => m._id === id);
  const mine = (name, id) => (cloud.state.absent[name] ? [] : cloud.col(name).filter((d) => d.openid === id));

  for (const action of ['adminRevokeAuth', 'adminPrivacyLog']) eq((await admin(action, {})).code, 'forbidden', '没加入的人不能用 ' + action);
  await as(A, 'register', { code: 'code-a' });
  await as(B, 'register', { code: 'code-b' });
  await as(C, 'register', { code: 'code-c' });
  await as(B, 'setNickname', { nickname: '老李' });
  await as(C, 'setNickname', { nickname: '小陈' });
  for (const action of ['adminRevokeAuth', 'adminPrivacyLog']) eq((await as(B, action, { scope: 'phone', openids: [C] })).code, 'forbidden', '普通会员不能用 ' + action);
  member(A).admin = true;

  // B 和 C 在小程序里留下各种记录
  await as(B, 'signup', { eventId: 'trial' });
  await as(C, 'signup', { eventId: 'trial' });
  eq(cloud.col('events').find((e) => e._id === 'trial').signupCount, 2, '两人报了试用装');
  await as(B, 'remind', { eventId: 'race', templateId: 'tmpl' });
  await as(D, 'remind', { eventId: 'race', templateId: 'tmpl' });
  await as(B, 'subscribeNews', { templateId: 'tmpl', batchId: 'batch-b-0001' });
  await as(B, 'savePlan', { input: { sport: 'road', scene: 'race', start: 'am', minutes: 240, kg: 65, caffeineSensitive: false, hot: false, firstTime: false }, result: { total: 9, gelCount: 4, proCount: 5 } });
  delete cloud.state.absent.inbox;
  cloud.col('inbox').push({ _id: 'msg-b', openid: B, title: '报名已取消', content: '……', read: false, createdAt: new Date(cloud.state.now) });
  const wheel = await admin('adminSaveInteraction', { interaction: { kind: 'wheel', title: '大转盘', audience: 'all', tries: 1, prizes: [{ id: 'p1', name: '毛巾', total: 10, chance: 100 }] } });
  const ix = wheel.data.interaction.id;
  await admin('adminSetInteractionStatus', { id: ix, status: 'on' });
  const drawn = await as(B, 'draw', { id: ix });
  ok(drawn.data.result.win && cloud.col('draw_codes').length === 1, 'B 抽中了，领奖码占了一条');
  const cDraw = await as(C, 'draw', { id: ix });
  ok(cDraw.data.result.win, 'C 也抽中了');
  // B 也当过管理员：给 C 调过积分、取过电脑端的登录码、改过公告和互动、核销过 C 的奖、发过新活动通知
  member(B).admin = true;
  await as(B, 'adminAdjustPoints', { memberNo: member(C).memberNo, delta: 50, reason: '现场补发', operationId: 'op-b-000001' });
  await as(B, 'adminWebCode');
  await as(B, 'adminSaveNotice', { notice: { title: '公告', content: '周末闭馆', enabled: true } });
  await as(B, 'adminSetInteractionStatus', { id: ix, status: 'on' });
  await as(B, 'adminRedeem', { id: ix + '_' + C + '_1' });
  eq((await as(B, 'adminNotifyEvent', { id: 'race' })).ok, true, 'B 发过新活动通知');
  eq((await as(B, 'adminSendInbox', { memberNos: [member(C).memberNo], title: '领奖通知', content: '请到服务台领奖', operationId: 'op-b-inbox-01' })).data.sent, 1, 'B 给 C 发过站内消息');
  const bGift = (await as(B, 'adminSaveGift', { gift: { title: '换购券', note: '下单时填兑换码', codeMode: 'shared', sharedCode: 'SX2026' } })).data.gift.id;
  eq((await as(B, 'adminIssueGift', { id: bGift, memberNos: [member(C).memberNo, member(B).memberNo], operationId: 'op-b-gift-01' })).data.granted, 2, 'B 建过礼品，发给了 C 和自己');
  member(B).admin = false;
  ok(cloud.col('admin_web').some((d) => d.openid === B), 'B 取过登录码');
  const traces = ['settings', 'interactions', 'events', 'draws', 'inbox_sends', 'gifts'].filter((name) => JSON.stringify(cloud.col(name)).includes(B));
  eq(traces, ['settings', 'interactions', 'events', 'draws', 'inbox_sends', 'gifts'], '公告、互动、活动、别人的抽奖记录、站内消息的发送记录、礼品上都记着 B 操作过');
  ok(JSON.stringify(cloud.col('gift_grants').filter((d) => d.openid === C)).includes(B), '发给 C 的礼品上记着是 B 发的');

  // 输入检查
  eq((await revoke({ scope: 'avatar', openids: [C] })).code, 'bad_scope', '只认三种');
  eq((await revoke({ scope: 'phone', openids: [] })).code, 'missing_openids', '要有 OpenID');
  eq((await revoke({ scope: 'phone', openids: [C, '8'] })).code, 'bad_openid', '有一个不像 OpenID 就整批不处理');
  eq((await revoke({ scope: 'phone', openids: [C, '张三丰的手机号码一二三四五六七八'] })).code, 'bad_openid', '中文不是 OpenID');
  ok(member(C).phone, '整批不处理时谁都没改');
  const many = (n) => Array.from({ length: n }, (v, i) => 'oMany' + String(i).padStart(23, '0'));
  eq((await revoke({ scope: 'phone', openids: many(201) })).code, 'too_many', '一次最多 200 个');
  eq((await revoke({ scope: 'cancel', openids: many(11) })).code, 'too_many', '注销一次最多 10 个');
  eq((await revoke({ scope: 'cancel', openids: [B, A] })).code, 'self', '管理员不能在这里删自己');
  ok(member(B), '删自己被拦下时别人也没删');

  // 检查：只数，不改，也不记
  let r = await revoke({ scope: 'phone', openids: [C, NOBODY], check: true });
  eq(r.data, { scope: 'phone', check: true, total: 2, found: 1, missing: [] }, '检查：两个里有一个是会员');
  ok(member(C).phone === '13700002222' && cloud.state.absent.privacy_log, '检查不改数据，也不记处理记录');

  // 撤回手机号：只删手机号，会员、编号、积分、报名都在
  const before = Object.assign({}, member(C));
  r = await revoke({ scope: 'phone', openids: [C, C, NOBODY] });
  eq(r.data, { scope: 'phone', check: false, total: 2, found: 1, missing: [] }, '重复的只算一个');
  ok(!('phone' in member(C)) && !('countryCode' in member(C)), '手机号和区号删掉了');
  eq([member(C).memberNo, member(C).points, member(C).nickname], [before.memberNo, before.points, before.nickname], '会员编号、积分、昵称不动');
  r = await as(C, 'bootstrap');
  eq([r.data.member.phoneMasked, r.data.signups], ['', ['trial']], '会员页不再显示手机号，报名还在');
  eq((await admin('adminFindMember', { query: '13700002222' })).code, 'not_found', '后台按手机号找不到了');
  r = await admin('adminSignups', { id: 'trial' });
  eq(r.data.signups.find((s) => s.memberNo === before.memberNo).phone, '', '报名名单上不再有他的手机号');
  eq((await revoke({ scope: 'phone', openids: [C] })).data.found, 1, '再处理一次也不出错');

  // 撤回昵称
  r = await revoke({ scope: 'nickname', openids: [C] });
  eq([r.data.found, member(C).nickname], [1, ''], '昵称清空');
  ok(member(B).nickname === '老李', '别人的昵称不动');

  // 注销：先检查，再全删
  r = await revoke({ scope: 'cancel', openids: [B, D, NOBODY], check: true });
  eq([r.data.total, r.data.found], [3, 1], '检查：三个里一个是会员');
  ok(member(B) && mine('signups', B).length === 1, '检查不删');
  r = await revoke({ scope: 'cancel', openids: [B, D, NOBODY] });
  eq([r.data.total, r.data.found], [3, 2], '有记录被删的是 B 和只点过提醒的 D');
  ok(!member(B), '会员记录删了');
  for (const name of ['signups', 'reminders', 'news_subs', 'subscription_batches', 'plans', 'inbox', 'point_logs', 'admin_web', 'draws', 'draw_users', 'gift_grants']) {
    eq(mine(name, B).length, 0, '注销后 ' + name + ' 里没有他的记录');
  }
  ok(mine('gift_grants', C).length === 1 && !('by' in mine('gift_grants', C)[0]) && !('updatedBy' in cloud.col('gifts')[0]), '发给 C 的礼品还在，只是不再记着是 B 发的');
  eq(mine('reminders', D).length, 0, '没加入会员的人点过的提醒也删了');
  ok(cloud.col('draw_codes').length === 1 && !cloud.col('draw_codes').some((d) => d.drawId.includes(B)), '他的领奖码删了，别人的还在');
  eq(cloud.col('events').find((e) => e._id === 'trial').signupCount, 1, '报名人数减一，名额让出来');
  const cLog = cloud.col('point_logs').find((d) => d.openid === C && d.delta === 50);
  ok(cLog && !('by' in cLog), 'B 给 C 调积分的那条还在，只是不再记着是 B 操作的');
  ok(member(C) && mine('signups', C).length === 1, '别人的会员和报名不动');
  ok(!JSON.stringify(cloud.state.data).includes(B), '注销后整个数据库里找不到他的 OpenID');
  const cDrawDoc = cloud.col('draws').find((d) => d.openid === C);
  ok(cDrawDoc.redeemed === true && !('redeemedBy' in cDrawDoc), '他核销过的别人的奖还是已核销，只是不再记着是他核销的');
  ok(cloud.col('settings').find((d) => d._id === 'notice').content === '周末闭馆' && cloud.col('events').find((e) => e._id === 'race').notifyStatus, '他改过的公告、发过的通知都还在');
  ok(cloud.col('inbox_sends').length === 1 && !('by' in cloud.col('inbox_sends')[0]) && mine('inbox', C).some((m) => m.title === '领奖通知'),
    '他发的站内消息还在 C 那里，发送记录只是不再记着是他发的');
  eq((await revoke({ scope: 'cancel', openids: [B] })).data.found, 0, '已经删完的再处理一次不出错');

  // 处理记录：新的在前，不记是哪些人
  r = await admin('adminPrivacyLog');
  eq(r.data.list.map((d) => [d.scope, d.total, d.found]), [['cancel', 1, 0], ['cancel', 3, 2], ['nickname', 1, 1], ['phone', 1, 1], ['phone', 2, 1]], '处理记录');
  ok(!JSON.stringify(cloud.col('privacy_log')).match(/oUser|oNobody/), '处理记录里没有 OpenID');

  // 记录特别多的人：一次删不完时不报「处理完了」，会员先留着，再处理一次接着删
  const E = 'oUserE0000000000000000000EEE';
  cloud.col('members').push({ _id: E, openid: E, memberNo: '900001', points: 0, createdAt: new Date(cloud.state.now) });
  for (let i = 0; i < 2001; i++) cloud.col('draws').push({ _id: ix + '_' + E + '_' + i, interactionId: ix, openid: E, n: i, win: false });
  eq((await revoke({ scope: 'cancel', openids: [E] })).code, 'erase_incomplete', '一次没删完要说');
  ok(member(E) && mine('draws', E).length === 1, '没删完时会员还在，剩下的下次接着删');
  eq((await revoke({ scope: 'cancel', openids: [E] })).data.found, 1, '再处理一次删完');
  ok(!member(E) && !mine('draws', E).length, '全删了');

  // 找客服要求注销的会员：运营只知道会员编号，按编号找到人再全删
  const noC = member(C).memberNo;
  const nos = (n) => Array.from({ length: n }, (v, i) => String(800001 + i));
  eq((await revoke({ scope: 'cancel', memberNos: [noC, '12'] })).code, 'bad_member_no', '有一个不像会员编号就整批不处理');
  eq((await revoke({ scope: 'cancel', memberNos: nos(11) })).code, 'too_many', '按编号注销一次也最多 10 个');
  eq((await revoke({ scope: 'cancel', openids: many(6), memberNos: nos(5) })).code, 'too_many', 'OpenID 和编号加起来最多 10 个');
  eq((await revoke({ scope: 'cancel', memberNos: [member(A).memberNo] })).code, 'self', '按编号也不能删自己');
  ok(member(C), '被拦下时谁都没删');
  r = await revoke({ scope: 'cancel', memberNos: [noC, noC, '999999'], check: true });
  eq([r.data.total, r.data.found, r.data.missing], [2, 1, ['999999']], '检查：去掉重复，说清哪个编号没找到');
  ok(member(C) && mine('signups', C).length === 1, '检查不删');
  r = await revoke({ scope: 'cancel', memberNos: [noC, '999999'] });
  eq([r.data.total, r.data.found, r.data.missing], [2, 1, ['999999']], '按会员编号注销');
  ok(!member(C) && !JSON.stringify(cloud.state.data).includes(C), '他在小程序里的东西全删了');
  eq(cloud.col('events').find((e) => e._id === 'trial').signupCount, 0, '他的报名名额也让出来了');
  r = await admin('adminPrivacyLog');
  eq([r.data.list[0].scope, r.data.list[0].total, r.data.list[0].found, r.data.list[0].source], ['cancel', 2, 1, 'admin'], '按编号处理的也记一条');
  ok(!JSON.stringify(cloud.col('privacy_log')).includes(noC), '处理记录里不记会员编号');
}

/** 收微信的消息推送（wxpush）：验签、解密，撤回手机号、昵称、注销自动处理 */
async function pushTests() {
  const crypto = require('crypto');
  const fs = require('fs');
  const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '../cloudfunctions', f), 'utf8');
  eq(read('api/privacy.js'), read('wxpush/privacy.js'), 'api 和 wxpush 里删数据的文件一致');

  const cloud = createCloud();
  seed(cloud);
  const APPID = JSON.parse(fs.readFileSync(path.join(__dirname, '../project.config.json'), 'utf8')).appid;
  const TOKEN = 'sportsixPushToken2026';
  const AES = crypto.randomBytes(32).toString('base64').replace(/=+$/, '');
  const B = 'oUserB0000000000000000000BBB';
  const C = 'oUserC0000000000000000000CCC';
  cloud.state.phones = { 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const push = cloud.load('wxpush');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const member = (id) => cloud.col('members').find((m) => m._id === id);
  const logs = () => (cloud.state.absent.privacy_log ? [] : cloud.col('privacy_log'));
  // HTTP 网关来的调用没有微信身份
  const hit = async (event) => {
    const who = cloud.state.openid;
    cloud.state.openid = '';
    try { return await cloud.run(() => push.main(event)); } finally { cloud.state.openid = who; }
  };
  const sign = (parts) => crypto.createHash('sha1').update(parts.map(String).sort().join('')).digest('hex');
  // 按微信文档的做法加密，和云函数里的解密是各写各的
  function encrypt(text, appid) {
    const key = Buffer.from(AES + '=', 'base64');
    const msg = Buffer.from(text);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(msg.length);
    let plain = Buffer.concat([crypto.randomBytes(16), len, msg, Buffer.from(appid)]);
    const pad = 32 - (plain.length % 32);
    plain = Buffer.concat([plain, Buffer.alloc(pad, pad)]);
    const c = crypto.createCipheriv('aes-256-cbc', key, key.subarray(0, 16));
    c.setAutoPadding(false);
    return Buffer.concat([c.update(plain), c.final()]).toString('base64');
  }
  /** 安全模式的一条推送。o 里可以改 appid、签名、格式 */
  function pushEvent(msg, o) {
    o = o || {};
    const timestamp = String(Math.floor(cloud.state.now / 1000));
    const nonce = 'n' + Math.random().toString(36).slice(2, 10);
    const text = o.xml ? '<xml>' + Object.keys(msg).map((k) => '<' + k + '><![CDATA[' + msg[k] + ']]></' + k + '>').join('') + '</xml>' : JSON.stringify(msg);
    const Encrypt = encrypt(text, o.appid || APPID);
    const body = o.xml ? '<xml><ToUserName><![CDATA[gh_test]]></ToUserName><Encrypt><![CDATA[' + Encrypt + ']]></Encrypt></xml>' : JSON.stringify({ ToUserName: 'gh_test', Encrypt: o.tamper ? Encrypt.slice(0, -4) + 'AAAA' : Encrypt });
    return {
      httpMethod: 'POST', path: '/wxpush', headers: {},
      queryStringParameters: { signature: sign([TOKEN, timestamp, nonce]), timestamp: timestamp, nonce: nonce, openid: msg.OpenID, encrypt_type: 'aes', msg_signature: o.badSign ? 'x'.repeat(40) : sign([TOKEN, timestamp, nonce, Encrypt]) },
      body: o.base64 ? Buffer.from(body).toString('base64') : body, isBase64Encoded: !!o.base64
    };
  }
  const event = (name, openid, extra) => Object.assign({ ToUserName: 'gh_test', FromUserName: 'o_platform', CreateTime: Math.floor(cloud.state.now / 1000), MsgType: 'event', Event: name, OpenID: openid, AppID: APPID }, extra || {});

  await as(B, 'register', { code: 'code-b' });
  await as(C, 'register', { code: 'code-c' });
  await as(B, 'setNickname', { nickname: '老李' });
  await as(C, 'setNickname', { nickname: '小陈' });
  await as(B, 'signup', { eventId: 'trial' });
  await as(B, 'remind', { eventId: 'race', templateId: 'tmpl' });

  // 没配密钥：不处理
  delete process.env.WX_PUSH_TOKEN;
  delete process.env.WX_PUSH_AES_KEY;
  eq((await hit({ httpMethod: 'GET', queryStringParameters: {} })).statusCode, 500, '没配 Token 和 EncodingAESKey 时什么都不做');
  process.env.WX_PUSH_TOKEN = TOKEN;
  process.env.WX_PUSH_AES_KEY = AES;
  try {
    // 保存配置时的验证
    const ts = '1764489600';
    let r = await hit({ httpMethod: 'GET', queryStringParameters: { signature: sign([TOKEN, ts, 'abc']), timestamp: ts, nonce: 'abc', echostr: 'echo-123' } });
    eq([r.statusCode, r.body], [200, 'echo-123'], '验证地址：签名对就原样返回 echostr');
    r = await hit({ httpMethod: 'GET', queryStringParameters: { signature: sign(['wrong', ts, 'abc']), timestamp: ts, nonce: 'abc', echostr: 'echo-123' } });
    eq([r.statusCode, r.body], [403, ''], '签名不对不返回 echostr');

    // 伪造的推送一律不处理
    const fake = event('user_authorization_cancellation', B);
    const plainTs = String(Math.floor(cloud.state.now / 1000));
    r = await hit({ httpMethod: 'POST', queryStringParameters: { signature: sign([TOKEN, plainTs, 'p']), timestamp: plainTs, nonce: 'p' }, body: JSON.stringify(fake) });
    eq(r.statusCode, 403, '明文模式的推送不收（内容没有签名保护）');
    eq((await hit(pushEvent(fake, { badSign: true }))).statusCode, 403, 'msg_signature 不对不收');
    eq((await hit(pushEvent(fake, { tamper: true }))).statusCode, 403, '密文被改过不收');
    eq((await hit(pushEvent(fake, { appid: 'wx0000000000000000' }))).statusCode, 403, '别的小程序的推送不收');
    eq((await hit({ httpMethod: 'PUT', queryStringParameters: {} })).statusCode, 405, '只认 GET 和 POST');
    ok(member(B) && cloud.col('signups').some((s) => s.openid === B) && !logs().length, '伪造的推送什么都没删');

    // 撤回手机号
    r = await hit(pushEvent(event('user_authorization_revoke', C, { RevokeInfo: '8' })));
    eq([r.statusCode, r.body], [200, 'success'], '处理完回 success');
    ok(!('phone' in member(C)) && member(C).nickname === '小陈' && member(C).memberNo, '撤回手机号只删手机号');
    eq(logs().map((d) => [d.scope, d.total, d.found, d.source]), [['phone', 1, 1, 'push']], '记一条自动处理的记录');
    // 撤回位置：小程序没存，不用处理
    r = await hit(pushEvent(event('user_authorization_revoke', B, { RevokeInfo: '13' })));
    eq([r.body, logs().length, member(B).phone], ['success', 1, '13900005678'], '撤回别的项不动数据，也不记');
    // 撤回昵称（XML、Base64 也认得）
    r = await hit(pushEvent(event('user_authorization_revoke', C, { RevokeInfo: '19' }), { xml: true, base64: true }));
    eq([r.body, member(C).nickname], ['success', ''], '撤回昵称键盘选的微信昵称：昵称清空');
    // 平台清理了资料
    await hit(pushEvent(event('user_info_modified', B)));
    eq(member(B).nickname, '', '平台清理了资料：昵称清空');
    // 插件的授权不处理
    await hit(pushEvent(event('user_authorization_cancellation', B, { PluginID: 'wxplugin00000000', OpenPID: 'pid' })));
    ok(member(B), '插件里的授权撤回和我们的数据无关');

    // 注销：数据库一时出错时不回 success，微信会再推；再推一次就删干净
    cloud.state.getError = (name) => name === 'signups';
    r = await hit(pushEvent(event('user_authorization_cancellation', B)));
    eq([r.statusCode, r.body], [500, ''], '没处理成不回 success');
    cloud.state.getError = null;
    ok(member(B), '没处理成时会员还在，下次接着删');
    r = await hit(pushEvent(event('user_authorization_cancellation', B)));
    eq(r.body, 'success', '再推一次处理成了');
    ok(!member(B) && !cloud.col('signups').some((s) => s.openid === B) && !cloud.col('reminders').some((s) => s.openid === B), '注销的人全删了');
    eq(cloud.col('events').find((e) => e._id === 'trial').signupCount, 0, '报名人数减一');
    r = await hit(pushEvent(event('user_authorization_cancellation', B)));
    eq([r.body, logs()[logs().length - 1].found], ['success', 0], '同一条再推一次也不出错');
    // 不是事件的推送（客服消息等）回 success，不处理
    eq((await hit(pushEvent({ ToUserName: 'gh_test', MsgType: 'text', Content: '你好', OpenID: C }))).body, 'success', '别的推送照常回 success');

    // 后台的处理记录里分得出是自动处理的
    cloud.col('members').find((m) => m._id === C).admin = true;
    r = await as(C, 'adminPrivacyLog');
    ok(r.data.list.length === logs().length && r.data.list.every((d) => d.source === 'push'), '后台看得到自动处理的记录');
  } finally {
    delete process.env.WX_PUSH_TOKEN;
    delete process.env.WX_PUSH_AES_KEY;
  }
}

/** 运营按会员编号发站内消息：只有管理员能发，同一次发送重试不会让人收到两条，对方打开小程序时弹出来 */
async function inboxTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222' };
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const A = 'user-a';
  const B = 'user-b';
  // 后面要按 OpenID 注销他，用一个像样的 OpenID
  const C = 'oInboxUserC0000000000000000';
  const admin = (action, data) => as(A, action, data);
  const msg = { title: '中奖通知', content: '恭喜你在周末路跑抽中能量胶PRO 一盒。\n请在 12 月 10 日前到门店领取。' };
  const send = (nos, op, extra) => admin('adminSendInbox', Object.assign({ memberNos: nos, operationId: op }, msg, extra));
  const inboxOf = (id) => (cloud.state.absent.inbox ? [] : cloud.col('inbox').filter((m) => m.openid === id));

  for (const action of ['adminSendInbox', 'adminInboxSends']) eq((await admin(action, {})).code, 'forbidden', '没加入的人不能用 ' + action);
  await as(A, 'register', { code: 'code-a' });
  await as(B, 'register', { code: 'code-b' });
  await as(C, 'register', { code: 'code-c' });
  const no = (id) => cloud.col('members').find((m) => m._id === id).memberNo;
  eq([no(A), no(B), no(C)], ['100001', '100002', '100003'], '三位会员的编号');
  for (const action of ['adminSendInbox', 'adminInboxSends']) {
    eq((await as(B, action, Object.assign({ memberNos: ['100003'], operationId: 'inbox-op-b' }, msg))).code, 'forbidden', '普通会员不能用 ' + action);
  }
  cloud.col('members').find((m) => m._id === A).admin = true;

  // 输入检查
  eq((await send(['100002'], 'inbox-op-0001', { title: '' })).code, 'missing_message', '要有标题');
  eq((await send(['100002'], 'inbox-op-0001', { content: '  ' })).code, 'missing_message', '要有内容');
  eq((await send([], 'inbox-op-0001')).code, 'missing_recipients', '要有会员编号或手机号');
  eq((await send(['100002', '13900005678'], 'inbox-op-0001')).code, 'bad_member_no', '手机号不是会员编号，整批不发');
  eq((await send(Array.from({ length: 201 }, (v, i) => String(100001 + i)), 'inbox-op-0001')).code, 'too_many', '一次最多 200 个');
  eq((await send(['100002'], 'bad op')).code, 'bad_input', '操作编号格式不对');
  ok(cloud.state.absent.inbox && cloud.state.absent.inbox_sends, '没发成的什么都没写');

  // 检查：只数，不写
  let r = await admin('adminSendInbox', { memberNos: ['100002', ' 100003 ', 100002, '199999'], check: true });
  eq(r.data, { total: 3, found: 2, missing: ['199999'], missingPhones: [] }, '检查：还没写消息也能查，重复的只算一个，数字也认，没找到的列出来');
  ok(cloud.state.absent.inbox && cloud.state.absent.inbox_sends, '检查不写消息，也不记发送记录');

  // 一个都不是会员：不发，也不留发送记录
  r = await send(['199999'], 'inbox-op-none');
  eq(r.data, { total: 1, found: 0, missing: ['199999'], missingPhones: [], sent: 0, already: 0 }, '没有会员可发');
  ok(cloud.state.absent.inbox_sends, '没发给任何人时不记发送记录');

  // 发送
  r = await send(['100002', '100003', '199999'], 'inbox-op-0001');
  eq(r.data, { total: 3, found: 2, missing: ['199999'], missingPhones: [], sent: 2, already: 0 }, '两位会员收到，没找到的列出来');
  eq([inboxOf(B).length, inboxOf(C).length, inboxOf(A).length], [1, 1, 0], '每人一条，没选的人没有');
  r = await as(B, 'bootstrap');
  eq(r.data.inbox.map((m) => [m.title, m.content]), [[msg.title, msg.content]], '他下次打开小程序时弹出来，换行保留');

  // 重试：同一个编号再交一遍，不会多一条
  r = await send(['100002', '100003', '199999'], 'inbox-op-0001');
  eq([r.data.sent, r.data.already, cloud.col('inbox').length], [0, 2, 2], '同一次发送重试，谁都不会收到第二条');
  await as(B, 'readInbox', { ids: [inboxOf(B)[0]._id] });
  await send(['100002'], 'inbox-op-0001');
  eq([inboxOf(B)[0].read, (await as(B, 'bootstrap')).data.inbox], [true, []], '看过的再交一遍也还是看过的，不会再弹');
  eq((await send(['100002'], 'inbox-op-0001', { content: '改了内容' })).code, 'operation_conflict', '同一个编号换了内容不认');
  eq(inboxOf(B)[0].content, msg.content, '内容没被改掉');

  // 同一次发送后来补上一个人
  r = await send(['100001', '100002'], 'inbox-op-0001');
  eq([r.data.sent, r.data.already, inboxOf(A).length], [1, 1, 1], '补上的人收到，已经发过的不重复');

  // 两批同时交（页面分批时请求可能重叠）：发送记录只有一条，每人一条消息
  cloud.state.now += 1000;
  await Promise.all([send(['100002'], 'inbox-op-0002'), send(['100003'], 'inbox-op-0002')]);
  eq([cloud.col('inbox_sends').length, inboxOf(B).length, inboxOf(C).length], [2, 2, 2], '第二次发送：一条发送记录，每人多一条');

  // 发送记录：新的在前，发给了几人、几人看过；不记发给了谁
  await as(C, 'readInbox', { ids: inboxOf(C).map((m) => m._id) });
  r = await admin('adminInboxSends');
  eq(r.data.list.map((d) => [d.title, d.total, d.read]), [[msg.title, 2, 1], [msg.title, 3, 2]], '每次发送一行：发给几人、几人看过');
  ok(![B, C].some((id) => JSON.stringify(cloud.col('inbox_sends')).includes(id)), '发送记录上不记收件人');

  // 收件人注销了：他的消息跟着删，发送记录里的人数跟着少
  eq((await admin('adminRevokeAuth', { scope: 'cancel', openids: [C] })).data.found, 1, 'C 注销了');
  r = await admin('adminInboxSends');
  eq(r.data.list.map((d) => d.total), [1, 2], '注销的人的消息删了，人数跟着少');

  // 电脑端后台（没有微信身份，带登录凭证）能用这两个接口
  const code = (await admin('adminWebCode')).data.code;
  const token = (await as('', 'webLogin', { code: code })).data.token;
  r = await as('', 'adminSendInbox', Object.assign({ webToken: token, memberNos: ['100002'], operationId: 'inbox-op-web1' }, msg));
  eq([r.data.sent, cloud.col('inbox_sends').find((d) => d.operationId === 'inbox-op-web1').by], [1, A], '网页上发的记在这位管理员名下');
  eq((await as('', 'adminInboxSends', { webToken: token })).data.list.length, 3, '网页上能看发送记录');
  eq((await as('', 'adminSendInbox', Object.assign({ memberNos: ['100002'], operationId: 'inbox-op-web2' }, msg))).code, 'web_expired', '没登录调不了');

  // 按手机号发：中奖名单常常只有手机号，在云端对上会员
  const byPhone = (data, op) => admin('adminSendInbox', Object.assign({ operationId: op }, msg, data));
  eq((await byPhone({ phones: ['1390000567'] }, 'inbox-op-ph01')).code, 'bad_phone', '手机号位数不对，整批不发');
  eq((await byPhone({ phones: ['13900005678', '张三'] }, 'inbox-op-ph01')).code, 'bad_phone', '有一个不像手机号就整批不发');
  eq((await byPhone({ memberNos: ['100002'], phones: Array.from({ length: 200 }, (v, i) => String(13000000000 + i)) }, 'inbox-op-ph01')).code, 'too_many', '编号和手机号加起来一次最多 200 个');
  r = await admin('adminSendInbox', { phones: ['+86 139-0000-5678', '13900005678', '8613600000000'], memberNos: ['100002'], check: true });
  eq(r.data, { total: 3, found: 1, missing: [], missingPhones: ['13600000000'] }, '检查：去掉 +86 和短横，重复的只算一个；编号和手机号是同一个人只算一位；对不上的手机号列出来');
  // 同一个手机号有两个会员账号（同一个人用两个微信号加入）：都收到
  cloud.col('members').push({ _id: 'user-b2', openid: 'user-b2', phone: '13900005678', countryCode: '86', memberNo: '100009', points: 500, createdAt: new Date(cloud.state.now) });
  const had = [inboxOf(B).length, inboxOf('user-b2').length];
  cloud.state.now += 1000;
  r = await byPhone({ memberNos: ['100002'], phones: ['13900005678', '13600000000'] }, 'inbox-op-ph02');
  eq([r.data.total, r.data.found, r.data.sent, r.data.already, r.data.missing, r.data.missingPhones], [3, 2, 2, 0, [], ['13600000000']], '对上两个账号，各留一条');
  eq([inboxOf(B).length - had[0], inboxOf('user-b2').length - had[1]], [1, 1], '编号和手机号都指向 B，他也只多一条');
  r = await byPhone({ phones: ['13900005678'] }, 'inbox-op-ph02');
  eq([r.data.sent, r.data.already], [0, 2], '按手机号重试也不会多一条');
  // 撤回了手机号的会员按手机号对不上，要用会员编号
  delete cloud.col('members').find((m) => m._id === A).phone;
  r = await admin('adminSendInbox', { phones: ['13800001234'], memberNos: ['100001'], check: true });
  eq([r.data.found, r.data.missingPhones], [1, ['13800001234']], '没有手机号的会员按编号还能对上');
}

/** 礼品：运营建礼品、加兑换码、发给指定的会员；会员在「我的礼品」里领，每人分到不同的码，重试和同时领都不会多占码 */
async function giftTests() {
  const cloud = createCloud();
  seed(cloud);
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678', 'code-c': '13700002222', 'code-d': '13600003333' };
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const A = 'user-a';
  const B = 'user-b';
  const C = 'user-c';
  const D = 'user-d';
  const admin = (action, data) => as(A, action, data);
  const ADMIN_ACTIONS = ['adminGifts', 'adminSaveGift', 'adminAddGiftCodes', 'adminIssueGift', 'adminGiftGrants'];
  const pro = { title: '能量胶PRO 换购券', note: '在店铺下单时把兑换码发给客服，换购能量胶PRO 一支。', codeMode: 'unique' };

  for (const action of ADMIN_ACTIONS) eq((await admin(action, {})).code, 'forbidden', '没加入的人不能用 ' + action);
  for (const [id, code] of [[A, 'code-a'], [B, 'code-b'], [C, 'code-c'], [D, 'code-d']]) await as(id, 'register', { code: code });
  for (const action of ADMIN_ACTIONS) eq((await as(B, action, { gift: pro })).code, 'forbidden', '普通会员不能用 ' + action);
  cloud.col('members').find((m) => m._id === A).admin = true;
  eq([(await as(B, 'gifts')).data.gifts, (await as(B, 'bootstrap')).data.gifts], [[], 0], '还没有礼品时列表是空的');

  // 建礼品：检查
  const save = (gift, extra) => admin('adminSaveGift', Object.assign({ gift: Object.assign({}, pro, gift) }, extra));
  eq((await save({ title: ' ' })).code, 'missing_title', '要有名称');
  eq((await save({ note: '' })).code, 'missing_note', '要写怎么用');
  eq((await save({ codeMode: 'x' })).code, 'bad_code_mode', '码的方式只有两种');
  eq((await save({ codeMode: 'shared', sharedCode: '' })).code, 'missing_shared_code', '所有人同一个码时要填码');
  eq((await save({ codeMode: 'shared', sharedCode: 'SX 2026' })).code, 'bad_gift_code', '码中间不能有空格');
  eq((await save({ endAt: 'abc' })).code, 'bad_end', '截止时间要是时间');
  let r = await save({});
  const gid = r.data.gift.id;
  eq([r.data.gift.title, r.data.gift.codeMode, r.data.gift.granted, r.data.gift.codes, r.data.gift.version], [pro.title, 'unique', 0, 0, 1], '建好了');

  // 加兑换码
  const addCodes = (codes, id) => admin('adminAddGiftCodes', { id: id || gid, codes: codes });
  eq((await addCodes([])).code, 'missing_codes', '要有码');
  eq((await addCodes(['A1', 'A 2'])).code, 'bad_gift_code', '有一个码不对整批不加');
  eq((await addCodes(Array.from({ length: 501 }, (v, i) => 'X' + i))).code, 'too_many', '一次最多 500 个');
  ok(cloud.state.absent.gift_codes, '没加成的什么都没写');
  r = await addCodes(['A1', 'A2', 'A2', ' A3 ']);
  eq([r.data.added, r.data.existed, r.data.gift.codes, r.data.gift.codesFree], [3, 0, 3, 3], '加了三个，重复的只算一个');
  r = await addCodes(['A3', 'A4']);
  eq([r.data.added, r.data.existed, r.data.gift.codes], [1, 1, 4], '已经加过的码不再加');

  // 发给会员
  const issue = (data, op) => admin('adminIssueGift', Object.assign({ id: gid, operationId: op }, data));
  const message = { title: '你有一份礼品', content: '能量胶PRO 换购券已经放进「我的礼品」，打开小程序领取。' };
  eq((await issue({})).code, 'missing_recipients', '要有收件人');
  eq((await issue({ memberNos: ['100002'], message: { title: '', content: 'x' } }, 'gift-op-0001')).code, 'missing_message', '要发消息就要写标题和内容');
  r = await issue({ memberNos: ['100002', '199999'], phones: ['13700002222', '13900005678'], check: true });
  eq(r.data, { total: 4, found: 2, missing: ['199999'], missingPhones: [], already: 0 }, '检查：编号和手机号都认，同一个人只算一位');
  ok(cloud.state.absent.gift_grants, '检查不发');
  r = await issue({ memberNos: ['100002', '199999'], phones: ['13700002222'], message: message }, 'gift-op-0001');
  eq([r.data.found, r.data.granted, r.data.already, r.data.notified, r.data.missing], [2, 2, 0, 2, ['199999']], 'B 和 C 各一份，都留了消息');
  r = await issue({ memberNos: ['100002', '100003'], message: message }, 'gift-op-0001');
  eq([r.data.granted, r.data.already, r.data.notified], [2, 0, 2], '同一个编号重试：还算这一次发的');
  eq([cloud.col('gift_grants').length, cloud.col('inbox').filter((m) => m.openid === B).length], [2, 1], '重试不会多一份，消息也不会多一条');
  r = await issue({ memberNos: ['100002'], message: message }, 'gift-op-0002');
  eq([r.data.granted, r.data.already, r.data.notified], [0, 1, 0], '另一次发给已经有这份的人：不再发，也不再留消息');
  eq((await issue({ memberNos: ['100002'] }, 'gift-op-0002')).data.already, 1, '不带消息也行');
  r = await as(B, 'bootstrap');
  eq([r.data.gifts, r.data.inbox.map((m) => [m.title, m.link])], [1, [['你有一份礼品', 'gifts']]], '他打开小程序：有一份待领，消息上带着「去看看」');

  // 会员领取
  r = await as(B, 'gifts');
  eq(r.data.gifts.map((g) => [g.title, g.note, g.claimed, g.code, g.expired]), [[pro.title, pro.note, false, '', false]], '我的礼品：没领的不带码');
  eq((await as(A, 'claimGift', { id: gid })).code, 'not_found', '没发给他的领不了');
  eq((await as(B, 'claimGift', { id: 'nope' })).code, 'not_found', '没有这份礼品');
  r = await as(B, 'claimGift', { id: gid });
  const codeB = r.data.gift.code;
  ok(['A1', 'A2', 'A3', 'A4'].includes(codeB) && r.data.gift.claimed, 'B 领到一个码');
  eq((await as(B, 'claimGift', { id: gid })).data.gift.code, codeB, '再点一次还是同一个码');
  eq([(await as(B, 'gifts')).data.gifts[0].code, (await as(B, 'bootstrap')).data.gifts], [codeB, 0], '列表里有码了，待领变成 0');
  // C 的两个请求同时到：只占一个码
  const both = await Promise.all([as(C, 'claimGift', { id: gid }), as(C, 'claimGift', { id: gid })]);
  const codeC = both[0].data.gift.code;
  ok(codeC && both[1].data.gift.code === codeC && codeC !== codeB, '同时点两次：拿到同一个码，和 B 的不一样');
  r = await admin('adminGifts');
  eq([r.data.gifts[0].granted, r.data.gifts[0].claimed, r.data.gifts[0].codes, r.data.gifts[0].codesFree], [2, 2, 4, 2], '后台：发了 2 人，领了 2 人，码还剩 2 个');

  // 码不够：领完了，补上码以后能领
  const one = (await save({ title: '小礼品' })).data.gift.id;
  await addCodes(['ONLY1'], one);
  await admin('adminIssueGift', { id: one, memberNos: ['100002', '100003', '100004'], operationId: 'gift-op-0003' });
  const race = await Promise.all([as(B, 'claimGift', { id: one }), as(C, 'claimGift', { id: one })]);
  eq(race.map((x) => x.ok ? x.data.gift.code : x.code).sort(), ['ONLY1', 'no_codes'], '只剩一个码时两人同时领：一人领到，另一人提示领完了');
  await addCodes(['ONLY2'], one);
  const late = race[0].ok ? C : B;
  eq((await as(late, 'claimGift', { id: one })).data.gift.code, 'ONLY2', '补上码以后能领');
  // 占了码还没写进记录就中断：下次接着用那个码，不再占一个
  await addCodes(['ONLY3', 'ONLY4'], one);
  const dGrant = cloud.col('gift_grants').find((g) => g._id === one + '_' + D);
  const holder = require('crypto').createHash('sha256').update('grant:' + dGrant._id + ':' + dGrant.key).digest('hex').slice(0, 32);
  cloud.col('gift_codes').find((c) => c.code === 'ONLY4').takenBy = holder;
  eq((await as(D, 'claimGift', { id: one })).data.gift.code, 'ONLY4', '中断后再领，用的是上次占的码');
  eq(cloud.col('gift_codes').filter((c) => c.giftId === one && c.takenBy === '').map((c) => c.code), ['ONLY3'], '没有多占');

  // 所有人同一个码；领过的人保留领到时的码
  const shared = (await save({ title: '通用券', codeMode: 'shared', sharedCode: 'SPORTSIX2026' })).data.gift;
  eq((await addCodes(['X1'], shared.id)).code, 'shared_code', '同一个码的礼品不用加码');
  await admin('adminIssueGift', { id: shared.id, memberNos: ['100002', '100003'], operationId: 'gift-op-0004' });
  eq((await as(B, 'claimGift', { id: shared.id })).data.gift.code, 'SPORTSIX2026', '领到大家同一个码');
  r = await save({ title: '通用券', codeMode: 'shared', sharedCode: 'NEW2026' }, { id: shared.id, version: 1 });
  eq(r.data.gift.version, 2, '改了码');
  eq((await save({ title: '通用券', codeMode: 'shared', sharedCode: 'X' }, { id: shared.id, version: 1 })).code, 'conflict', '拿旧版本改：冲突');
  eq([(await as(B, 'claimGift', { id: shared.id })).data.gift.code, (await as(C, 'claimGift', { id: shared.id })).data.gift.code], ['SPORTSIX2026', 'NEW2026'], '领过的人还是原来的码，后领的拿新码');
  eq((await save({ codeMode: 'shared', sharedCode: 'Y' }, { id: gid, version: 1 })).code, 'mode_locked', '有人领了以后不能改码的方式');

  // 过了领取截止时间：领不了，不再算待领，也不能再发
  const old = (await save({ title: '过期券', codeMode: 'shared', sharedCode: 'OLD', endAt: cloud.state.now + 1000 })).data.gift.id;
  await admin('adminIssueGift', { id: old, memberNos: ['100002'], operationId: 'gift-op-0005' });
  eq((await as(B, 'bootstrap')).data.gifts, 1, '截止前算待领');
  cloud.state.now += 2000;
  eq((await as(B, 'claimGift', { id: old })).code, 'ended', '过了截止时间领不了');
  ok((await as(B, 'gifts')).data.gifts.find((g) => g.id === old).expired, '列表里标着过期');
  eq((await as(B, 'bootstrap')).data.gifts, 0, '过期的不算待领');
  eq((await admin('adminIssueGift', { id: old, memberNos: ['100003'], operationId: 'gift-op-0006' })).code, 'ended', '过期的礼品不能再发');

  // 名单
  r = await admin('adminGiftGrants', { id: gid });
  eq(r.data.grants.map((x) => [x.memberNo, x.claimed, x.code]).sort(), [['100002', true, codeB], ['100003', true, codeC]], '名单：谁领了、领到哪个码');
  ok(r.data.grants.every((x) => /\*/.test(x.phoneMasked)), '名单上的手机号打码');
  ok(!JSON.stringify(cloud.col('gift_codes')).includes(B), '码上不直接记 openid');

  // 电脑端后台能用
  const code = (await admin('adminWebCode')).data.code;
  const token = (await as('', 'webLogin', { code: code })).data.token;
  r = await as('', 'adminIssueGift', { webToken: token, id: gid, memberNos: ['100001'], operationId: 'gift-op-web1' });
  eq(r.data.granted, 1, '网页上能发礼品');
  eq((await as('', 'adminGifts', { webToken: token })).data.gifts.length, 4, '网页上能看礼品列表');
  eq((await as('', 'claimGift', { webToken: token, id: gid })).code, 'no_openid', '网页不能替会员领礼品');
}

/**
 * 礼品的几种边角情况（Codex 第一轮提的四处）：还没加码时领取提示领完了；过期没领的再多也挤不掉新的待领份数；
 * 加码和改码的方式同时到只有一个成；同一个人同时领只占一个码，锁没放时等不到提示稍后再试、过期了下一个请求接手
 */
async function giftEdgeTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const A = 'user-a';
  const B = 'user-b';
  await as(A, 'register', { code: 'code-a' });
  await as(B, 'register', { code: 'code-b' });
  cloud.col('members').find((m) => m._id === A).admin = true;
  const admin = (action, data) => as(A, action, data);
  const save = (gift, extra) => admin('adminSaveGift', Object.assign({ gift: Object.assign({ title: '换购券', note: '下单时填兑换码', codeMode: 'unique' }, gift) }, extra));
  const give = (id, op) => admin('adminIssueGift', { id: id, memberNos: ['100002'], operationId: op });
  const grantOf = (id) => cloud.col('gift_grants').find((g) => g.giftId === id);

  // 还没加过码（码的集合都还没建）就领：提示领完了，不是网络异常；没领成把锁放了
  const empty = (await save({})).data.gift.id;
  await give(empty, 'edge-op-0001');
  ok(cloud.state.absent.gift_codes, '还一个码都没加过');
  eq((await as(B, 'claimGift', { id: empty })).code, 'no_codes', '还没加码时领：提示领完了');
  eq(grantOf(empty).claimLock, '', '没领成，锁放了');

  // 过期没领的再多，也挤不掉新发的：待领份数和「我的礼品」对得上
  const old = (await save({ title: '旧券', codeMode: 'shared', sharedCode: 'OLD', endAt: cloud.state.now + 1000 })).data.gift.id;
  for (let i = 0; i < 25; i++) {
    cloud.col('gift_grants').push({ _id: old + '_old' + i, giftId: old, openid: B, claimed: false, code: '', claimLock: '', createdAt: new Date(cloud.state.now - (i + 1) * 1000) });
  }
  cloud.state.now += 2000;
  const fresh = (await save({ title: '新券', codeMode: 'shared', sharedCode: 'NEW' })).data.gift.id;
  await give(fresh, 'edge-op-0002');
  const list = (await as(B, 'gifts')).data.gifts;
  eq([(await as(B, 'bootstrap')).data.gifts, list.filter((g) => !g.claimed && !g.expired).length, list.length], [2, 2, 27], '25 份过期的不挤掉新发的，待领 2 份，两边一样');

  // 加码和改码的方式同时到：要么改成了同一个码、码没加进去，要么码加进去了、方式没改
  const race = (await save({ title: '竞速券' })).data.gift;
  const [modeRes, addRes] = await Promise.all([
    save({ title: '竞速券', codeMode: 'shared', sharedCode: 'SAME' }, { id: race.id, version: race.version }),
    admin('adminAddGiftCodes', { id: race.id, codes: ['R1', 'R2'] })
  ]);
  const raced = cloud.col('gifts').find((g) => g._id === race.id);
  const codesIn = cloud.state.absent.gift_codes ? 0 : cloud.col('gift_codes').filter((c) => c.giftId === race.id).length;
  ok((modeRes.ok && addRes.code === 'shared_code' && raced.codeMode === 'shared' && codesIn === 0) ||
    (addRes.ok && modeRes.code === 'mode_locked' && raced.codeMode === 'unique' && codesIn === 2), '加码和改方式只有一个成');
  // 先读到礼品、再有人加了码、再拿读到的版本去改方式：改不了
  const late = (await save({ title: '晚到券' })).data.gift;
  await admin('adminAddGiftCodes', { id: late.id, codes: ['L1'] });
  eq((await save({ title: '晚到券', codeMode: 'shared', sharedCode: 'X' }, { id: late.id, version: late.version })).code, 'mode_locked', '加了码以后改不了方式（加码不改版本号，靠 locked 拦住）');
  eq((await save({ title: '晚到券改名' }, { id: late.id, version: late.version })).data.gift.title, '晚到券改名', '不改方式只改名照样能存');
  // 「所有人同一个码」的有人领了以后，没加过码也不能改成每人一个
  const sh = (await save({ title: '共用券', codeMode: 'shared', sharedCode: 'S0' })).data.gift;
  await give(sh.id, 'edge-op-0003');
  await as(B, 'claimGift', { id: sh.id });
  eq((await save({ title: '共用券' }, { id: sh.id, version: sh.version })).code, 'mode_locked', '有人领了共用码以后不能改成每人一个');
  // 还没加码、没人领的可以随便改方式
  const free = (await save({ title: '随便改' })).data.gift;
  eq((await save({ title: '随便改', codeMode: 'shared', sharedCode: 'Y' }, { id: free.id, version: free.version })).data.gift.codeMode, 'shared', '没锁住的可以改方式');

  // 同一个人同时领三次：只有一个请求去占码，三个都拿到同一个码
  const dup = (await save({ title: '并发券' })).data.gift.id;
  await admin('adminAddGiftCodes', { id: dup, codes: ['D1', 'D2', 'D3'] });
  await give(dup, 'edge-op-0004');
  const three = await Promise.all([as(B, 'claimGift', { id: dup }), as(B, 'claimGift', { id: dup }), as(B, 'claimGift', { id: dup })]);
  ok(three.every((r) => r.ok && r.data.gift.code === three[0].data.gift.code), '三个请求拿到同一个码');
  eq(cloud.col('gift_codes').filter((c) => c.giftId === dup && c.takenBy).length, 1, '只占了一个码，没有多占');
  // 万一同一个记号下多占了一个码（领到一半中断留下的）：领过的再点一次，多占的放回去，领到的那个不动
  const mark = cloud.col('gift_codes').find((c) => c.giftId === dup && c.takenBy).takenBy;
  cloud.col('gift_codes').find((c) => c.giftId === dup && !c.takenBy).takenBy = mark;
  eq((await as(B, 'claimGift', { id: dup })).data.gift.code, three[0].data.gift.code, '再点一次还是原来的码');
  eq(cloud.col('gift_codes').filter((c) => c.giftId === dup && c.takenBy).map((c) => c.code), [three[0].data.gift.code], '多占的码放回去了');

  // 注销后用同一个微信重新加入，又被发了同一份：领到没用过的码，不会拿到注销前领过的那个
  cloud.state.phones['code-e'] = '13500005555';
  const E = 'oGiftEdgeUser00000000000000';
  const noE = () => cloud.col('members').find((m) => m._id === E).memberNo;
  await as(E, 'register', { code: 'code-e' });
  const again = (await save({ title: '重来券' })).data.gift.id;
  await admin('adminAddGiftCodes', { id: again, codes: ['E1', 'E2'] });
  await admin('adminIssueGift', { id: again, memberNos: [noE()], operationId: 'edge-op-0006' });
  const before = (await as(E, 'claimGift', { id: again })).data.gift.code;
  eq((await admin('adminRevokeAuth', { scope: 'cancel', openids: [E] })).data.found, 1, '他注销了，发放记录删了');
  await as(E, 'register', { code: 'code-e' });
  await admin('adminIssueGift', { id: again, memberNos: [noE()], operationId: 'edge-op-0007' });
  const after = (await as(E, 'claimGift', { id: again })).data.gift.code;
  ok(after && after !== before, '重新加入后领到的是另一个码');
  ok(!JSON.stringify(cloud.col('gift_codes')).includes(E), '码上不记 openid');

  // 一批 50 个手机号对上的会员账号超过 100 个（有人用好几个微信号加入）：一个不落
  for (let i = 0; i < 101; i++) {
    const id = 'oManyPhone' + String(i).padStart(18, '0');
    cloud.col('members').push({ _id: id, openid: id, phone: String(13300000000 + (i % 50)), countryCode: '86', memberNo: String(300000 + i), points: 0, createdAt: new Date(cloud.state.now) });
  }
  const wide = await admin('adminSendInbox', { phones: Array.from({ length: 50 }, (v, i) => String(13300000000 + i)), check: true });
  eq([wide.data.found, wide.data.missingPhones], [101, []], '50 个手机号对上 101 个账号，都算上');

  // 锁没放（请求中断了）：没过期时等一会儿还没领好，提示稍后再试；过期了，下一个请求接手领到
  const stuck = (await save({ title: '中断券' })).data.gift.id;
  await admin('adminAddGiftCodes', { id: stuck, codes: ['K1'] });
  await give(stuck, 'edge-op-0005');
  Object.assign(grantOf(stuck), { claimLock: 'other-request', claimLockAt: new Date(cloud.state.now) });
  eq((await as(B, 'claimGift', { id: stuck })).code, 'busy', '别的请求正在领、等不到：提示稍后再试');
  Object.assign(grantOf(stuck), { claimLockAt: new Date(cloud.state.now - 60 * 1000) });
  eq((await as(B, 'claimGift', { id: stuck })).data.gift.code, 'K1', '锁过期了：接手领到');
  eq(grantOf(stuck).claimLock, '', '领完把锁放了');
}

/** 后台「文字和图片」：谁能改、改什么、怎么检查、两个人同时改、重试、给小程序的样子 */
async function contentTests() {
  const cloud = createCloud();
  seed(cloud);
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    const who = cloud.state.openid;
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = who; }
  };
  const A = 'user-a';
  const B = 'user-b';
  const admin = (action, data) => as(A, action, data);
  const ACTIONS = ['adminContent', 'adminSaveText', 'adminSaveImage'];
  const HEAD = 'home.hero.headline.0';
  const COST = 'events.detail.signupNote.cost';
  const PACK = 'assets/product/energy-gel-grape-v2.png';
  const png = (tag) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('mock png ' + tag)]).toString('base64');
  const doc = () => cloud.col('settings').find((d) => d._id === 'content');

  for (const action of ACTIONS) eq((await admin(action, {})).code, 'forbidden', '没加入的人不能用 ' + action);
  await as(A, 'register', { code: 'code-a' });
  await as(B, 'register', { code: 'code-b' });
  for (const action of ACTIONS) eq((await as(B, action, { key: HEAD, text: '偷改' })).code, 'forbidden', '普通会员不能用 ' + action);
  cloud.col('members').find((m) => m._id === A).admin = true;

  // 能改哪些
  let r = await admin('adminContent');
  const catalog = r.data.catalog;
  const head = catalog.texts.find((t) => t.key === HEAD);
  eq(head && head.where, '首页 · 首屏', '首屏主句能改，标着在哪');
  ok(!catalog.texts.some((t) => /^(admin|legal)\./.test(t.key)), '后台自己的字和协议正文不在里面');
  ok(!catalog.texts.some((t) => /\.(confirm|_note|source|id|key|icon|to)$/.test(t.key)), '说明和给代码认的值不在里面');
  ok(!catalog.texts.some((t) => /^events\.(types|upcoming|past)\b|^shop\.links\b/.test(t.key)), '活动类型、示例卡片、往期赛事、店铺链接不在里面');
  ok(!catalog.texts.some((t) => /^\[[^\]]+\]$/.test(t.text)), '只有一个方括号的是接数据的位置，不在里面');
  eq(catalog.texts.find((t) => t.key === COST).vars, ['[积分]'], '句子里的方括号记在 vars');
  ok(!catalog.texts.some((t) => /^(events\.detail\.signupNote|messages\.(inbox|update))\./.test(t.key) && t.confirm), '确认框、弹窗按钮上的字（键名也叫 confirm）不当成待品牌方确认');
  ok(/控价/.test(catalog.texts.find((t) => t.key === 'shop.card.body').confirm || ''), '待品牌方确认的说明跟着这一层下面的每一句');
  const pack = catalog.images.find((i) => i.path === PACK);
  ok(pack && pack.type === 'png' && pack.w > 0 && pack.where.length > 1, '产品图能换，带原图尺寸和用在哪几处');
  ok(!catalog.images.some((i) => /graphics|logo|icons/.test(i.path)), '图表、字标、图标不能换');
  eq(r.data.overrides, { version: 0, texts: [], images: [] }, '还没改过');

  // 改字：检查
  eq((await admin('adminSaveText', { key: 'home.nope', text: 'x' })).code, 'not_found', '没有这句');
  eq((await admin('adminSaveText', { key: HEAD, text: '  ' })).code, 'missing_text', '不能改成空的');
  eq((await admin('adminSaveText', { key: HEAD, text: '字'.repeat(501) })).code, 'too_long', '太长');
  eq((await admin('adminSaveText', { key: COST, text: '报名需要积分' })).code, 'bad_vars', '方括号少了');
  eq((await admin('adminSaveText', { key: COST, text: '报名需要 [积分] 积分，[名额]' })).code, 'bad_vars', '方括号多了');
  eq((await admin('adminSaveText', { key: COST, text: '报名要花 [积分] 积分' })).ok, true, '方括号留着就能改');

  // 改字：存上，小程序拿到
  r = await admin('adminSaveText', { key: HEAD, text: ' 平稳供能 \r\n', prev: null });
  eq(r.data.overrides.texts.find((t) => t.key === HEAD).text, '平稳供能', '去掉首尾空白');
  eq([doc().version, doc().updatedBy], [2, A], '每存一次 version 加一，记下是谁改的');
  eq((await admin('adminSaveText', { key: 'home.hero.tag', text: '韩国\n原装', prev: null })).data.overrides.texts.find((t) => t.key === 'home.hero.tag').text, '韩国原装', '原文是一行的，换行去掉');
  await admin('adminSaveText', { key: 'home.hero.tag', text: null, prev: '韩国原装' });
  r = await as(B, 'bootstrap');
  eq(r.data.content.texts.find((t) => t.key === HEAD), { key: HEAD, text: '平稳供能', base: head.text }, '小程序拿到改的字和原文');

  // 两个人同时改：后存的看到的是旧的，不盖掉
  eq((await admin('adminSaveText', { key: HEAD, text: '另一个人改的', prev: null })).code, 'conflict', '页面上看到的不是现在的：conflict');
  eq((await admin('adminSaveText', { key: HEAD, text: '平稳供能', prev: null })).ok, true, '已经是这句了：重试算成功');
  eq((await admin('adminSaveText', { key: HEAD, text: '再改一次', prev: '平稳供能' })).ok, true, '带对了 prev 就能改');
  const before = doc().version;
  await Promise.all([
    admin('adminSaveText', { key: 'home.hero.tag', text: '原装进口', prev: null }),
    admin('adminSaveText', { key: 'home.hero.brandLine', text: '韩国大象集团的运动营养品牌', prev: null })
  ]);
  eq([doc().texts.map((t) => t.key).filter((k) => /^home\.hero\.(tag|brandLine)$/.test(k)).sort(), doc().version], [['home.hero.brandLine', 'home.hero.tag'], before + 2], '同时改两句：都存上');

  // 恢复原文：传 null，或者改回和原文一样
  eq((await admin('adminSaveText', { key: HEAD, text: null, prev: '再改一次' })).ok, true, '恢复原文');
  ok(!doc().texts.some((t) => t.key === HEAD), '恢复后这条没了');
  eq((await admin('adminSaveText', { key: HEAD, text: null, prev: null })).ok, true, '已经是原文：重试算成功');
  await admin('adminSaveText', { key: 'home.hero.tag', text: head ? catalog.texts.find((t) => t.key === 'home.hero.tag').text : '', prev: '原装进口' });
  ok(!doc().texts.some((t) => t.key === 'home.hero.tag'), '改回和原文一样就是恢复原文');

  // 原文后来改了：后台标出来，小程序自己判断（云端照给）
  doc().texts.find((t) => t.key === 'home.hero.brandLine').base = '以前的原文';
  r = await admin('adminContent');
  eq(r.data.overrides.texts.find((t) => t.key === 'home.hero.brandLine').stale, true, '原文改过的标成不生效');
  ok((await as(B, 'bootstrap')).data.content.texts.some((t) => t.key === 'home.hero.brandLine'), '小程序照样拿到，打包的原文对不上就不用');
  eq((await admin('adminSaveText', { key: 'home.hero.brandLine', text: null, prev: '韩国大象集团的运动营养品牌' })).ok, true, '不生效的可以删掉');
  doc().texts.push({ key: 'home.gone', text: '没有这句了', base: 'x', at: 1 });
  eq((await admin('adminContent')).data.overrides.texts.find((t) => t.key === 'home.gone').stale, true, '这句已经没有了：也标成不生效');
  eq((await admin('adminSaveText', { key: 'home.gone', text: null, prev: '没有这句了' })).ok, true, '已经没有的那句也能删掉');

  // 换图
  eq((await admin('adminSaveImage', { path: 'assets/graphics/hero-arc.svg', data: png('a') })).code, 'not_found', '不在能换的图里');
  eq((await admin('adminSaveImage', { path: PACK, data: Buffer.from('not an image').toString('base64') })).code, 'bad_file', '不是图片');
  eq((await admin('adminSaveImage', { path: PACK, data: Buffer.from('RIFF0000WEBPVP8 ').toString('base64') })).code, 'bad_file', 'WebP 不收：安卓上要另外打开才显示');
  eq((await admin('adminSaveImage', { path: PACK, data: '' })).code, 'missing_file', '空的');
  eq((await admin('adminSaveImage', { path: PACK, data: Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64') })).code, 'file_too_large', '太大');
  r = await admin('adminSaveImage', { path: PACK, data: png('a'), prev: null });
  const file = r.data.overrides.images.find((i) => i.path === PACK).file;
  ok(/^assets\/custom\/[0-9a-f]{24}\.png$/.test(file) && cloud.state.files['cloud://mock-env/' + file], '新图传到 assets/custom/，按内容取名');
  eq((await as(B, 'bootstrap')).data.content.images, [{ path: PACK, file: file }], '小程序拿到换过的图');
  eq((await admin('adminSaveImage', { path: PACK, data: png('b'), prev: null })).code, 'conflict', '别人刚换过：conflict');
  eq((await admin('adminSaveImage', { path: PACK, data: png('a'), prev: null })).ok, true, '已经是这张：重试算成功');
  eq((await admin('adminSaveImage', { path: PACK, data: null, prev: file })).ok, true, '恢复原图');
  eq([doc().images, !!cloud.state.files['cloud://mock-env/' + file]], [[], true], '恢复后这条没了，传上去的图留着（开着的小程序可能还在用）');

  // 电脑端后台能用这三个接口
  const index = require('fs').readFileSync(require('path').join(__dirname, '../cloudfunctions/api/index.js'), 'utf8');
  const list = /const WEB_ACTIONS = \[([\s\S]*?)\];/.exec(index)[1];
  ok(ACTIONS.every((a) => list.indexOf("'" + a + "'") >= 0), '三个接口都在 WEB_ACTIONS 里');

  // 数据库一时读不到：bootstrap 照常，只是不带 content（小程序先用上次存下的）
  cloud.state.afterGet = async (name, cond) => { if (name === 'settings' && cond._id === 'content') throw new Error('database timeout'); };
  r = await as(B, 'bootstrap');
  cloud.state.afterGet = null;
  ok(r.ok && r.data.content === undefined && r.data.member, '读不到改动时 bootstrap 照常，不给 content（小程序不会把改动清掉）');
}

(async () => {
  for (const run of [fontTests, shopTests, signupClientTests, functionTests, adminTests, contentTests, formTests, interactTests, webTests, privacyTests, pushTests, inboxTests, giftTests, giftEdgeTests,
    signupFailureTests, remindTests, newsTests, pastTests, signupRecoveryTests, memberBoardTests,
    paidSignupTests, clientTests]) {
    currentStage = run.name;
    await run();
  }
  completed = true;
  clearTimeout(watchdog);
  console.log('云开发测试通过：' + n + ' 项');
  process.exit(0);
})().catch((e) => { console.log(e); process.exit(1); });
