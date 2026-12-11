#!/usr/bin/env node
/**
 * 电脑端后台（web-admin/index.html）的测试：用真的浏览器打开网页，把微信的 Web SDK 换成一个替身，
 * 替身把调用转给内存里的云函数（tools/cloud-mock.js），调用时不带微信身份，和真实的网页一样。
 *
 *   node tools/test-web-admin.js            跑测试
 *   node tools/test-web-admin.js --shots    顺便把几个界面截图存到 out/web-*.png
 *
 * 需要 Playwright（npm test 不跑这个，免得没装浏览器的机器上失败）。它不能代替真实环境：
 * 未登录访问的开关、云函数的安全规则、Web SDK 本身都要在真的云环境里验证。
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { createCloud } = require('./cloud-mock.js');

const SHOTS = process.argv.includes('--shots');
const HTML = path.resolve(__dirname, '../web-admin/index.html');
const DAY = 24 * 3600 * 1000;
let n = 0;
const ok = (v, msg) => { assert.ok(v, msg); n += 1; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n += 1; };

// 换掉 Web SDK 的脚本：new cloud.Cloud(...).callFunction 把参数 POST 给本机的 /__call
const SDK_STUB = `window.cloud = { Cloud: function (o) {
  window.__cloudOptions = o;
  this.init = function () { return Promise.resolve(); };
  this.callFunction = function (p) {
    return fetch('/__call', { method: 'POST', body: JSON.stringify(p) }).then(function (r) { return r.json(); }).then(function (result) { return { result: result }; });
  };
} };`;

/**
 * 测试用的 .xlsx：一个最小的 zip，只放读会员编号要用的几个文件。files 是 [文件名, 内容, 存法]，存法 8 是 deflate，0 是不压缩。
 */
function makeXlsx(files) {
  const zlib = require('zlib');
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, text, method] of files) {
    const raw = Buffer.from(text, 'utf8');
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(method, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nameBuf.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
    local.push(h, nameBuf, data);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat(local.concat([dir, end]));
}

(async () => {
  const cloud = createCloud();
  const now = cloud.state.now;
  cloud.state.data.events = [
    { _id: 'race', type: '赛事', title: '上海半程马拉松', status: 'published', date: new Date(now + 20 * DAY), city: '上海', venue: '徐汇滨江', quota: 200, signupCount: 36, signupStart: new Date(now + DAY), signupEnd: new Date(now + 10 * DAY) },
    { _id: 'trial', type: '试用装', title: '能量胶PRO 试用装申领', status: 'draft', date: new Date(now + 30 * DAY), signupCount: 0 },
    { _id: 'old', type: '抽奖', title: '周年抽奖', status: 'published', date: new Date(now - 40 * DAY), signupCount: 120 },
    { _id: 'done', type: '赛事', title: '去年的路跑', status: 'published', date: new Date(now - 300 * DAY), signupCount: 0 }
  ];
  cloud.state.phones = { 'code-a': '13800001234', 'code-b': '13900005678' };
  const api = cloud.load('api');
  const as = async (openid, action, data) => {
    cloud.state.openid = openid;
    try { return await cloud.run(() => api.main(Object.assign({ action: action }, data))); } finally { cloud.state.openid = ''; }
  };
  // 两位会员：user-a 是管理员，user-b 是普通会员
  await as('user-a', 'register', { code: 'code-a' });
  await as('user-b', 'register', { code: 'code-b' });
  await as('user-a', 'setNickname', { nickname: '运营小唐' });
  await as('user-b', 'setNickname', { nickname: '老李' });
  cloud.col('members').find((m) => m._id === 'user-a').admin = true;
  const memberB = cloud.col('members').find((m) => m._id === 'user-b');

  let slowUpload = 0;
  let slowSave = 0;
  const slow = {};   // 接口名 → 拖慢多少毫秒
  const broken = {}; // 接口名 → true 时这个接口调不通（像断网）
  const lostResponse = {}; // 写入已经成功，再让客户端收到网络错误
  const requests = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url.startsWith('/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(HTML));
      return;
    }
    if (req.url === '/__call' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', async () => {
        const p = JSON.parse(body);
        // 网页来的调用没有微信身份
        cloud.state.openid = '';
        // 测试里要看「图还在传」的状态时，把传图的响应拖慢
        if (p.data && p.data.action === 'adminUploadCover' && slowUpload) await new Promise((r) => setTimeout(r, slowUpload));
        if (p.data && p.data.action === 'adminSaveEvent' && slowSave) await new Promise((r) => setTimeout(r, slowSave));
        const act = p.data && p.data.action;
        requests.push(p.data);
        if (slow[act]) await new Promise((r) => setTimeout(r, slow[act]));
        if (broken[act]) { res.writeHead(500); res.end('broken'); return; }
        const result = p.name === 'api' ? await cloud.run(() => api.main(p.data)) : { ok: false, code: 'unknown_function' };
        if (lostResponse[act]) { lostResponse[act] -= 1; res.writeHead(500); res.end('response lost'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      });
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  const { launchChromium } = require('./browser.js');
  const browser = await launchChromium();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/sdk/**/cloud.js', (route) => route.fulfill({ contentType: 'text/javascript', body: SDK_STUB }));
    // 临时文件地址在测试里没有真文件：给一张 1×1 的图
    await page.route('https://files.test/**', (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }));
    const shot = async (name) => { if (SHOTS) { fs.mkdirSync('out', { recursive: true }); await page.screenshot({ path: 'out/web-' + name + '.png' }); } };
    // 等提示条出现指定的字（上一条提示可能还没消失，所以按内容等）
    const expectToast = async (text, msg) => {
      await page.waitForFunction((want) => { const el = document.getElementById('toast'); return !el.hidden && el.textContent === want; }, text, { timeout: 5000 })
        .catch(() => { throw new Error(msg + '：没等到提示「' + text + '」'); });
      n += 1;
    };

    // ----- 登录 -----
    await page.goto(base + '/');
    await page.waitForSelector('#view-login:not([hidden])');
    ok(await page.isHidden('#view-app'), '没登录时只看到登录页');
    await shot('login');
    await page.fill('#login-code', '1234');
    await page.click('#login-submit');
    eq(await page.textContent('#login-error'), '登录码是 12 位数字', '位数不对当场提示');
    await page.fill('#login-code', '000000000000');
    eq(await page.inputValue('#login-code'), '0000 0000 0000', '输入时四位一组');
    await page.click('#login-submit');
    await page.waitForFunction(() => document.getElementById('login-error').textContent.length > 0);
    eq(await page.textContent('#login-error'), '登录码不对，或者已经过期', '登录码不对');

    const code = (await as('user-a', 'adminWebCode')).data.code;
    await page.fill('#login-code', code);
    await page.click('#login-submit');
    await page.waitForSelector('#view-app:not([hidden])');
    eq(await page.evaluate(() => window.__cloudOptions), { identityless: true, resourceAppid: 'wx224e462fe4941de6', resourceEnv: 'cloud1-d1g1u97accc6092f6' }, '以未登录模式连小程序的云环境');
    eq(await page.textContent('#who'), '运营小唐', '显示登录的是谁');

    // ----- 活动列表 -----
    await page.waitForSelector('#ev-rows tr');
    eq(await page.locator('#ev-rows tr').count(), 4, '列出全部活动');
    const rowTexts = await page.locator('#ev-rows tr').allTextContents();
    ok(rowTexts.some((t) => t.includes('上海半程马拉松') && t.includes('36 / 200') && t.includes('已上架')), '已上架的活动带报名人数');
    ok(rowTexts.some((t) => t.includes('周年抽奖') && t.includes('已结束')), '过期的活动标成已结束');
    await shot('events');
    await page.selectOption('#ev-filter', 'draft');
    eq(await page.locator('#ev-rows tr').count(), 1, '按状态筛选');
    await page.selectOption('#ev-filter', '');
    await page.fill('#ev-search', '抽奖');
    eq(await page.locator('#ev-rows tr').count(), 1, '按名称找');
    await page.fill('#ev-search', '');

    // ----- 新建活动，带头图 -----
    await page.click('#ev-new');
    await page.waitForSelector('#drawer:not([hidden])');
    await page.click('#drawer-save');
    await expectToast('请填写名称', '没填名称不能保存');
    await page.fill('#f-title', '杭州越野赛');
    await page.click('#drawer-save');
    await expectToast('请选择活动时间', '没选时间不能保存');
    await page.fill('#f-date', '2027-03-20T07:30');
    await page.fill('#f-city', '杭州');
    await page.fill('#f-quota', '300');
    await page.fill('#f-signupStart', '2027-03-01T10:00');
    await page.fill('#f-signupEnd', '2027-03-10T23:59');
    await page.fill('#f-intro', '第一段\n第二段');
    ok(await page.isHidden('#f-drawAt-field'), '赛事不显示开奖时间');
    // 一张 400×300 的 PNG：浏览器里先压成 JPEG 再传
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300;
      const g = c.getContext('2d'); g.fillStyle = '#061A70'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#C2E541'; g.fillRect(40, 40, 120, 80);
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.setInputFiles('#f-cover-file', { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => document.getElementById('f-cover-pick').textContent === '换一张');
    const uploaded = Object.keys(cloud.state.files);
    eq(uploaded.length, 1, '头图传到云存储');
    ok(/^cloud:\/\/mock-env\/events\/.+\.jpg$/.test(uploaded[0]) && cloud.state.files[uploaded[0]].slice(0, 3).toString('hex') === 'ffd8ff', '传上去的是压过的 JPEG');
    await page.check('#f-published', { force: true });
    await shot('form');
    await page.click('#drawer-save');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    const made = cloud.col('events').find((e) => e.title === '杭州越野赛');
    ok(made && made.status === 'published' && made.quota === 300 && made.city === '杭州' && made.cover === uploaded[0] && made.intro === '第一段\n第二段', '新建的活动写到云端');
    eq([made.date.getTime(), made.signupEnd.getTime()], [new Date('2027-03-20T07:30').getTime(), new Date('2027-03-10T23:59').getTime()], '时间按填的存');
    await page.waitForFunction(() => document.querySelectorAll('#ev-rows tr').length === 5);

    // ----- 编辑、下架 -----
    await page.locator('#ev-rows tr', { hasText: '杭州越野赛' }).getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.waitForSelector('#drawer-save:enabled');
    eq([await page.inputValue('#f-title'), await page.inputValue('#f-date'), await page.inputValue('#f-quota'), await page.isChecked('#f-published')], ['杭州越野赛', '2027-03-20T07:30', '300', true], '编辑时填好原来的内容');
    await page.fill('#f-title', '杭州西湖越野赛');
    await page.click('#drawer-save');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    eq(cloud.col('events').find((e) => e._id === made._id).title, '杭州西湖越野赛', '改名写到云端');
    await page.locator('#ev-rows tr', { hasText: '杭州西湖越野赛' }).getByText('下架').click();
    await expectToast('已下架', '下架');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#ev-rows tr')).some((r) => r.textContent.includes('杭州西湖越野赛') && r.textContent.includes('未上架')));
    eq(cloud.col('events').find((e) => e._id === made._id).status, 'draft', '下架写到云端');

    // ----- 头图还在传的时候：不能保存；关掉表单再开别的活动，这张图不会安到别的活动上 -----
    slowUpload = 500;
    const filesBefore = Object.keys(cloud.state.files).length;
    await page.locator('#ev-rows tr', { hasText: '上海半程马拉松' }).getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.waitForSelector('#drawer-save:enabled');
    await page.setInputFiles('#f-cover-file', { name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => document.getElementById('f-cover-pick').textContent === '正在上传');
    ok(await page.isDisabled('#drawer-save'), '头图还在传的时候不能保存');
    page.once('dialog', (d) => d.accept());
    await page.click('#drawer-close');
    await page.locator('#ev-rows tr', { hasText: '周年抽奖' }).getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.waitForSelector('#drawer-save:enabled');
    ok(await page.isEnabled('#drawer-save'), '换了一个活动，保存按钮可用');
    await page.waitForFunction((n) => true, null);
    await new Promise((r) => setTimeout(r, 900));
    eq(Object.keys(cloud.state.files).length, filesBefore + 1, '那张图确实传完了');
    eq(await page.textContent('#f-cover-pick'), '选择图片', '上一个活动传的图没有安到这个活动上');
    await page.click('#drawer-save');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    eq(cloud.col('events').find((e) => e._id === 'old').cover || '', '', '保存后这个活动还是没有头图');
    eq(cloud.col('events').find((e) => e._id === 'race').cover || '', '', '没保存的那个活动头图也没变');
    slowUpload = 0;

    // ----- 保存还没回来时关掉表单、开了别的活动：回来以后不能把正在填的表单关掉 -----
    slowSave = 500;
    await page.locator('#ev-rows tr', { hasText: '上海半程马拉松' }).getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.waitForSelector('#drawer-save:enabled');
    await page.fill('#f-venue', '西岸');
    await page.click('#drawer-save');
    page.once('dialog', (d) => d.accept());
    await page.click('#drawer-close');
    await page.locator('#ev-rows tr', { hasText: '周年抽奖' }).getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.fill('#f-title', '周年抽奖（改到一半）');
    for (let i = 0; i < 40 && cloud.col('events').find((e) => e._id === 'race').venue !== '西岸'; i += 1) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 400)); // 等网页收到结果、处理完
    eq(cloud.col('events').find((e) => e._id === 'race').venue, '西岸', '前一个活动的修改写到云端');
    ok(await page.isVisible('#drawer'), '正在填的表单没有被关掉');
    eq([await page.inputValue('#f-title'), await page.isEnabled('#drawer-save')], ['周年抽奖（改到一半）', true], '填到一半的内容还在，保存按钮可用');
    page.once('dialog', (d) => d.accept());
    await page.click('#drawer-close');
    slowSave = 0;

    // ----- 新活动通知：没人订阅时点了有提示；有人订阅时确认后登记，按钮换成进度 -----
    const raceRow = () => page.locator('#ev-rows tr', { hasText: '上海半程马拉松' });
    eq(await page.textContent('#ev-subs'), '0 人订阅了新活动通知', '活动页上写着有多少人订阅');
    eq(await page.locator('#ev-rows tr', { hasText: '周年抽奖' }).getByText('通知', { exact: true }).count(), 0, '已经结束的活动没有通知按钮');
    await raceRow().getByText('通知', { exact: true }).click();
    await expectToast('还没有人订阅新活动通知', '没人订阅时点通知有提示');
    cloud.state.openid = 'user-b';
    await cloud.run(() => api.main({ action: 'subscribeNews', templateId: 'tmpl' }));
    cloud.state.openid = '';
    await page.click('[data-tab="events"]');
    await page.waitForFunction(() => document.getElementById('ev-subs').textContent.indexOf('1 人') === 0);
    let confirmText = '';
    page.once('dialog', (d) => { confirmText = d.message(); d.accept(); });
    await raceRow().getByText('通知', { exact: true }).click();
    await expectToast('已安排，几分钟内发出', '登记通知');
    ok(confirmText.includes('1 人') && confirmText.includes('只能通知一次'), '确认框里写清楚发给多少人、只能通知一次');
    await page.waitForFunction(() => Array.prototype.some.call(document.querySelectorAll('#ev-rows tr'), (tr) => tr.textContent.includes('上海半程马拉松') && tr.textContent.includes('通知发送中')));
    eq(await raceRow().getByText('通知', { exact: true }).count(), 0, '通知过的活动不再有通知按钮');
    eq(cloud.col('events').find((e) => e._id === 'race').notifyStatus, 'pending', '云端登记上了');

    // ----- 报名名单：看名单、导出、取消某个人、取消整场；活动表单里设积分和联系方式 -----
    await page.click('[data-tab="events"]');
    await raceRow().getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.fill('#f-cost', '300');
    await page.fill('#f-contact', '客服电话 021-0000');
    await page.click('#drawer-save');
    await expectToast('已保存', '活动设上报名积分和联系方式');
    const raceDoc = cloud.col('events').find((e) => e._id === 'race');
    eq([raceDoc.cost, raceDoc.contact], [300, '客服电话 021-0000'], '积分和联系方式写到云端');
    raceDoc.signupStart = new Date(cloud.state.now - DAY);
    cloud.state.openid = 'user-b';
    ok((await cloud.run(() => api.main({ action: 'signup', eventId: 'race' }))).ok, '会员用积分报名');
    cloud.state.openid = '';
    eq(memberB.points, 200, '报名扣了 300 积分');
    await page.click('[data-tab="events"]');
    await raceRow().getByText('名单').click();
    await page.waitForFunction(() => document.querySelectorAll('#roster-rows tr').length === 1);
    eq([await page.textContent('#roster-title'), await page.textContent('#roster-count'), (await page.textContent('#roster-rows')).includes(memberB.phone)], ['上海半程马拉松', '1 人报名', true], '名单里有活动名、人数和完整手机号');
    const download = page.waitForEvent('download');
    await page.click('#roster-export');
    const file = await download;
    const csv = fs.readFileSync(await file.path(), 'utf8');
    ok(csv.includes('"老李"') && csv.includes(memberB.phone) && csv.includes('"300"'), '导出的表格里有昵称、手机号、积分');
    page.once('dialog', (d) => d.accept());
    await page.locator('#roster-rows tr').getByText('取消报名').click();
    await expectToast('已取消', '取消某个人的报名');
    await page.waitForFunction(() => document.querySelectorAll('#roster-rows tr').length === 0 && document.getElementById('roster-count').textContent === '0 人报名');
    eq([memberB.points, cloud.col('inbox').filter((m) => m.openid === 'user-b').length], [500, 1], '积分退回，给他留了一条消息');
    cloud.state.openid = 'user-b';
    await cloud.run(() => api.main({ action: 'signup', eventId: 'race' }));
    cloud.state.openid = '';
    await page.click('#roster-close');
    await raceRow().getByText('名单').click();
    await page.waitForFunction(() => document.querySelectorAll('#roster-rows tr').length === 1);
    page.once('dialog', (d) => d.accept());
    await page.click('#roster-cancel-event');
    await expectToast('活动已取消', '取消整场活动');
    await page.waitForFunction(() => document.querySelectorAll('#roster-rows tr').length === 0);
    await page.click('#roster-close');
    await page.waitForFunction(() => Array.prototype.some.call(document.querySelectorAll('#ev-rows tr'), (tr) => tr.textContent.includes('上海半程马拉松') && tr.textContent.includes('已取消')));
    eq([raceDoc.status, raceDoc.cancelled, memberB.points], ['draft', true, 500], '活动下架并标成取消，积分退回');

    // ----- 报名表：用现成的模块拼一张，检查和云端一样，存上，再打开还在 -----
    const westLake = () => page.locator('#ev-rows tr', { hasText: '杭州西湖越野赛' });
    const ffLabels = () => page.locator('#ff-list .ff__label').evaluateAll((n) => n.map((x) => x.value));
    const ffIds = () => page.locator('#ff-list .ff').evaluateAll((n) => n.map((x) => x.getAttribute('data-id')));
    await westLake().getByText('编辑').click();
    await page.waitForSelector('#drawer:not([hidden])');
    await page.waitForSelector('#drawer-save:enabled');
    ok(await page.isVisible('#ff-empty'), '没有报名表时写着用户点报名直接报上');
    eq(await page.locator('#ff-presets button').allTextContents(), ['姓名', '手机号', '性别', '出生日期', '证件号码', '服装尺码', '紧急联系人', '紧急联系电话', '单选题', '多选题', '填空', '多行填空'], '「添加一项」里有 12 个现成的模块');
    await page.click('#ff-presets [data-preset="name"]');
    await page.click('#ff-presets [data-preset="gender"]');
    await page.click('#ff-presets [data-preset="idno"]');
    ok(await page.isVisible('#ff-sensitive') && await page.isHidden('#ff-empty'), '加了证件号码有敏感信息的提示');
    await page.click('#ff-presets [data-preset="multi"]');
    const ffRows = page.locator('#ff-list .ff');
    eq(await ffRows.count(), 4, '加了四项');
    eq(await page.locator('#ff-list .ff__required').evaluateAll((n) => n.map((x) => x.checked)), [true, true, true, true], '新加的项默认必填，和小程序后台一样');
    ok(await page.evaluate(() => document.activeElement.classList.contains('ff__label') && document.activeElement.value === ''), '多选题没有现成的标题，加上后直接填标题');
    eq([await ffRows.nth(1).locator('.ff__label').inputValue(), await ffRows.nth(1).locator('.ff__kind').textContent(), await ffRows.nth(1).locator('.ff__options').inputValue()], ['性别', '单选', '男\n女'], '性别是单选，带好了选项');
    await page.click('#drawer-save');
    await expectToast('报名表的每一项都要写标题', '多选题没写标题不能保存');
    await ffRows.nth(3).locator('.ff__label').fill('参加项目');
    await ffRows.nth(3).locator('.ff__options').fill('跑步');
    await page.click('#drawer-save');
    await expectToast('单选和多选至少要有两个选项', '只有一个选项不能保存');
    await ffRows.nth(3).locator('.ff__options').fill('跑步\n骑行\n跑步\n\n游泳');
    await ffRows.nth(1).locator('.ff__required').uncheck();
    await ffRows.nth(3).locator('.ff__hint').fill('  可以选多个  ');
    await ffRows.nth(3).getByText('上移').click(); // 参加项目挪到证件号码前面
    await ffRows.nth(3).getByText('删除').click(); // 删掉证件号码
    ok(await page.isHidden('#ff-sensitive'), '删掉证件号码后提示也没了');
    eq(await ffLabels(), ['姓名', '性别', '参加项目'], '上移、删除后的顺序');
    await shot('signup-form');
    await page.click('#drawer-save');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    const savedForm = cloud.col('events').find((e) => e._id === made._id).form;
    eq(savedForm.map((f) => [f.kind, f.label, f.required, f.options]), [['text', '姓名', true, undefined], ['single', '性别', false, ['男', '女']], ['multi', '参加项目', true, ['跑步', '骑行', '游泳']]], '报名表存到云端，重复的和空的选项去掉');
    ok(savedForm.every((f) => /^[a-zA-Z0-9_-]{1,24}$/.test(f.id)) && new Set(savedForm.map((f) => f.id)).size === 3, '每一项有自己的 id');
    eq(savedForm.map((f) => f.hint), [undefined, undefined, '可以选多个'], '填写说明存到云端，没写的不带');
    eq(requests.filter((d) => d.action === 'adminSaveEvent').slice(-1)[0].event.form.length, 3, '保存时带着报名表');
    await westLake().getByText('编辑').click();
    await page.waitForSelector('#drawer-save:enabled');
    eq([await ffLabels(), await ffIds()], [['姓名', '性别', '参加项目'], savedForm.map((f) => f.id)], '再打开时报名表还在，id 不变');
    eq(await ffRows.nth(2).locator('.ff__options').inputValue(), '跑步\n骑行\n游泳', '选项一行一个');
    eq(await ffRows.nth(2).locator('.ff__hint').inputValue(), '可以选多个', '填写说明也带回来了');
    eq(await page.locator('#ff-list .ff__required').evaluateAll((n) => n.map((x) => x.checked)), [true, false, true], '必填也带回来了');
    // 只改了填写说明没存：关的时候也要问
    await ffRows.nth(0).locator('.ff__hint').fill('和证件上的一致');
    let hintAsk = '';
    page.once('dialog', (d) => { hintAsk = d.message(); d.dismiss(); });
    await page.click('#drawer-close');
    ok(hintAsk.includes('没有保存') && await page.isVisible('#drawer'), '只改了填写说明没存，关的时候也要问');
    // 改了报名表没存：关的时候要问
    await ffRows.nth(1).getByText('删除').click();
    let unsavedAsk = '';
    page.once('dialog', (d) => { unsavedAsk = d.message(); d.dismiss(); });
    await page.click('#drawer-close');
    ok(unsavedAsk.includes('没有保存') && await page.isVisible('#drawer'), '删了一项没存，关的时候要问，选不关就留着');
    page.once('dialog', (d) => d.accept());
    await page.click('#drawer-close');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    eq(cloud.col('events').find((e) => e._id === made._id).form.length, 3, '没存的修改不会写到云端');
    // 新建活动沿用这张报名表：每一项换新的 id；新建的草稿里也带着报名表
    await page.click('#ev-new');
    await page.waitForSelector('#drawer:not([hidden])');
    ok((await page.locator('#ff-copy option').allTextContents()).includes('杭州西湖越野赛（3 项）'), '「沿用」里列出有报名表的活动');
    await page.selectOption('#ff-copy', made._id);
    await expectToast('已沿用「杭州西湖越野赛」的报名表', '沿用别的活动的报名表');
    const copiedIds = await ffIds();
    eq(await ffLabels(), ['姓名', '性别', '参加项目'], '三项都带过来了');
    ok(copiedIds.every((id) => /^[a-zA-Z0-9_-]{1,24}$/.test(id) && !savedForm.some((f) => f.id === id)), '带过来的每一项换了新的 id');
    await page.fill('#f-title', '有报名表的草稿');
    await page.click('#drawer-close');
    await page.waitForSelector('#drawer', { state: 'hidden' });
    await page.reload();
    await page.waitForSelector('#ev-rows tr');
    await page.click('#ev-new');
    await page.waitForSelector('#drawer:not([hidden])');
    eq([await page.inputValue('#f-title'), await ffLabels(), await ffIds(), await ffRows.nth(1).locator('.ff__options').inputValue(), await ffRows.nth(2).locator('.ff__hint').inputValue()],
      ['有报名表的草稿', ['姓名', '性别', '参加项目'], copiedIds, '男\n女', '可以选多个'], '刷新后新建的草稿里报名表还在，id 和填写说明都在');
    await page.click('#drawer-draft-clear');
    eq([await ffRows.count(), await page.isVisible('#ff-empty')], [0, true], '清空重填后报名表也清掉了');
    await page.click('#drawer-close');
    await page.waitForSelector('#drawer', { state: 'hidden' });

    // ----- 报名名单里有报名表的回答，导出的表格里也有（删掉的项也导出） -----
    const fid = (label) => savedForm.find((f) => f.label === label).id;
    cloud.col('signups').push(
      { _id: 'user-b_' + made._id, openid: 'user-b', eventId: made._id, cost: 0, createdAt: new Date(now - 2 * 3600 * 1000), answeredAt: new Date(now - 2 * 3600 * 1000),
        answers: [{ id: fid('姓名'), label: '姓名', value: '李四' }, { id: fid('性别'), label: '性别', value: '男' }, { id: fid('参加项目'), label: '参加项目', value: ['跑步', '游泳'] }, { id: 'gone', label: '鞋码', value: '42' }] },
      { _id: 'user-a_' + made._id, openid: 'user-a', eventId: made._id, cost: 0, createdAt: new Date(now - 3600 * 1000), answers: [{ id: fid('性别'), label: '性别', value: '女' }] }
    );
    await westLake().getByText('名单').click();
    await page.waitForFunction(() => document.querySelectorAll('#roster-rows tr').length === 2);
    eq(await page.locator('#roster-head th').allTextContents(), ['会员', '手机号', '报名时间', '积分', '姓名', '性别', '参加项目', '操作'], '表头多出报名表的每一项');
    const leeRow = await page.locator('#roster-rows tr', { hasText: '老李' }).textContent();
    ok(leeRow.includes('李四') && leeRow.includes('跑步、游泳') && !leeRow.includes('报名表还没填齐'), '回答显示在名单里，多选用顿号连起来；填齐的人没有标记');
    const tangRow = page.locator('#roster-rows tr', { hasText: '运营小唐' });
    eq([(await tangRow.textContent()).includes('报名表还没填齐'), await tangRow.locator('.cell-answer').allTextContents()], [true, ['—', '女', '—']], '必填项没填的人有标记，没填的写「—」');
    ok(await page.locator('#roster').evaluate((n) => n.classList.contains('drawer--wide')), '有报名表时名单放宽');
    await shot('roster-form');
    const download2 = page.waitForEvent('download');
    await page.click('#roster-export');
    const csv2 = fs.readFileSync(await (await download2).path(), 'utf8');
    const csvLines = (csv2.charCodeAt(0) === 0xfeff ? csv2.slice(1) : csv2).split('\r\n');
    eq(csvLines[0], '"昵称","会员编号","手机号","报名时间","用的积分","姓名","性别","参加项目","鞋码（已删掉的项）"', '导出的表头带着报名表的各项，删掉的项排在后面');
    ok(csvLines.some((l) => l.startsWith('"老李"') && l.endsWith('"李四","男","跑步、游泳","42"')), '导出的表格里有回答');
    ok(csvLines.some((l) => l.startsWith('"运营小唐"') && l.endsWith('"—","女","—","—"')), '没填的写「—」');
    await page.click('#roster-close');

    // ----- 现场互动：新建大转盘、打开、改（撞上别人的修改）、中奖名单、核销和撤回、小程序码、删除 -----
    await page.click('[data-tab="interact"]');
    await page.waitForFunction(() => document.getElementById('ix-empty-text').textContent === '还没有互动');
    ok(await page.isVisible('#ix-empty'), '没有互动时写着还没有');
    await page.click('#ix-new');
    await page.waitForSelector('#ix-drawer:not([hidden])');
    const pz = (i) => page.locator('#ix-prizes .pz').nth(i);
    eq([await page.textContent('#ix-drawer-title'), await page.textContent('#ix-kind-seg .seg__btn--on'), await page.textContent('#ix-aud-seg .seg__btn--on'), await page.inputValue('#x-tries'), await page.locator('#ix-prizes .pz').count()],
      ['新建互动', '大转盘', '会员', '1', 1], '新建默认是大转盘、只给会员、每人一次，先有一行奖品');
    await page.click('#ix-save');
    await expectToast('请填写名称', '没写名称不能保存');
    await page.fill('#x-title', '幸运大转盘');
    await pz(0).locator('.pz__name').fill('运动毛巾');
    await pz(0).locator('.pz__total').fill('10');
    await pz(0).locator('.pz__chance').fill('30');
    await page.click('#ix-add-prize');
    await pz(1).locator('.pz__name').fill('能量胶PRO 一支');
    await pz(1).locator('.pz__total').fill('100');
    await pz(1).locator('.pz__chance').fill('80');
    eq(await page.textContent('#ix-chance-sum'), '加起来 110%，谢谢参与 0%', '机会加起来实时算');
    await page.click('#ix-save');
    await expectToast('中奖机会填 0 到 100，最多两位小数，加起来不超过 100', '机会加起来超过 100 不能保存');
    await pz(1).locator('.pz__chance').fill('70');
    eq(await page.textContent('#ix-chance-sum'), '加起来 100%，转盘上只放奖品。抽中已发完的奖品时改发能量胶PRO 一支，它也发完了才算谢谢参与', '正好 100% 时说发完的改发机会最大的那个');
    await pz(1).locator('.pz__name').fill('能量胶PRO 一盒');
    ok((await page.textContent('#ix-chance-sum')).includes('改发能量胶PRO 一盒'), '改了名称跟着变');
    await pz(1).locator('.pz__name').fill('能量胶PRO 一支');
    await pz(1).locator('.pz__chance').fill('20.5');
    eq(await page.textContent('#ix-chance-sum'), '加起来 50.5%，谢谢参与 49.5%', '剩下的是谢谢参与');
    await page.click('#ix-aud-seg [data-aud="signed"]');
    await page.click('#ix-save');
    await expectToast('只给报名的人参与时，要选关联活动；关联的活动要存在', '只给报名的人参与时要选活动');
    await page.selectOption('#x-event', made._id);
    await page.fill('#x-tries', '2');
    await page.fill('#x-note', '领奖到 1 号帐篷');
    await page.locator('#x-tries').scrollIntoViewIfNeeded();
    await shot('interact-form');
    await page.click('#ix-save');
    await page.waitForSelector('#ix-drawer', { state: 'hidden' });
    const wheelId = cloud.col('interactions').find((x) => x.title === '幸运大转盘')._id;
    const ixDoc = () => cloud.col('interactions').find((x) => x._id === wheelId);
    ok(ixDoc().kind === 'wheel' && ixDoc().status === 'off' && ixDoc().audience === 'signed' && ixDoc().eventId === made._id && ixDoc().tries === 2 && ixDoc().note === '领奖到 1 号帐篷', '新建的互动写到云端，是关着的');
    eq(ixDoc().prizes.map((p) => [p.name, p.total, p.chance]), [['运动毛巾', 10, 30], ['能量胶PRO 一支', 100, 20.5]], '奖品、数量、机会按填的存');
    ok(ixDoc().prizes.every((p) => /^[a-zA-Z0-9_-]{1,24}$/.test(p.id)), '奖品有自己的 id');
    const ixRow = () => page.locator('#ix-rows tr', { hasText: '幸运大转盘' });
    await ixRow().waitFor();
    const ixText = await ixRow().textContent();
    ok(ixText.includes('大转盘') && ixText.includes('已关') && ixText.includes('杭州西湖越野赛') && ixText.includes('抽了 0 次，中奖 0 人，已领 0 人'), '列表上有类型、状态、关联活动和抽奖情况');
    await ixRow().getByText('打开', { exact: true }).click();
    await expectToast('已打开，小程序里有入口了', '打开互动');
    await page.waitForFunction(() => document.getElementById('ix-rows').textContent.includes('进行中'));
    eq([ixDoc().status, requests.filter((d) => d.action === 'adminSetInteractionStatus').slice(-1)[0].version], ['on', 1], '云端打开了，带着读到时的版本');
    await shot('interact');

    // 编辑时另一位管理员改了它：填的内容留着，重新读取后再存
    ixDoc().prizes[0].won = 1; // 毛巾已经有人抽中了一条
    await ixRow().getByText('编辑').click();
    await page.waitForSelector('#ix-save:enabled');
    eq([await page.inputValue('#x-title'), await page.inputValue('#x-event'), await page.textContent('#ix-aud-seg .seg__btn--on'), await page.locator('#ix-prizes .pz__won').allTextContents()],
      ['幸运大转盘', made._id, '报了关联活动的会员', ['已抽中 1', '已抽中 0']], '编辑时填好原来的内容，奖品带着已抽中的个数');
    await pz(0).getByText('删除').click();
    await expectToast('奖品数量不能比已经抽中的少', '已经有人抽中的奖品不能删');
    eq(await page.locator('#ix-prizes .pz').count(), 2, '奖品还在');
    await pz(0).locator('.pz__total').fill('0');
    await page.click('#ix-save');
    await expectToast('奖品数量不能比已经抽中的少', '数量不能改得比已经抽中的少');
    await pz(0).locator('.pz__total').fill('10');
    await page.fill('#x-title', '幸运大转盘 二期');
    Object.assign(ixDoc(), { title: '别人改的名字', version: ixDoc().version + 1 });
    await page.click('#ix-save');
    await page.waitForFunction(() => !document.getElementById('ix-hint').hidden && document.getElementById('ix-hint').textContent.includes('其他管理员'));
    eq([await page.inputValue('#x-title'), await page.isDisabled('#ix-save'), await page.isVisible('#ix-reread')], ['幸运大转盘 二期', true, true], '撞上别人的修改：填的内容留着，先不让存，可以重新读取');
    page.once('dialog', (d) => d.dismiss());
    await page.keyboard.press('Escape');
    ok(await page.isVisible('#ix-drawer'), '按 Esc 时问要不要放弃，选不放弃就留着');
    await page.click('#ix-mask', { position: { x: 10, y: 100 } });
    ok(await page.isVisible('#ix-drawer') && await page.inputValue('#x-title') === '幸运大转盘 二期', '点表单外面的空白处不关');
    page.once('dialog', (d) => d.accept());
    await page.click('#ix-reread');
    await page.waitForSelector('#ix-save:enabled');
    eq(await page.inputValue('#x-title'), '别人改的名字', '重新读取后是最新的内容');
    await page.fill('#x-title', '幸运大转盘');
    await page.click('#ix-save');
    await page.waitForSelector('#ix-drawer', { state: 'hidden' });
    eq([ixDoc().title, requests.filter((d) => d.action === 'adminSaveInteraction').slice(-1)[0].version, ixDoc().version], ['幸运大转盘', 3, 4], '重新读取后带着新的版本存上');
    eq(ixDoc().status, 'on', '改内容不改开关');

    // 中奖名单：两个人中了（一个不是会员），一次没中
    const prizes = ixDoc().prizes;
    cloud.col('draws').push(
      { _id: wheelId + '_user-b_1', interactionId: wheelId, openid: 'user-b', n: 1, win: true, prizeId: prizes[0].id, prizeName: '运动毛巾', code: '123456', redeemed: false, createdAt: new Date(now - 600000) },
      { _id: wheelId + '_guest_1', interactionId: wheelId, openid: 'guest', n: 1, win: true, prizeId: prizes[1].id, prizeName: '能量胶PRO 一支', code: '654321', redeemed: false, createdAt: new Date(now - 300000) },
      { _id: wheelId + '_guest_2', interactionId: wheelId, openid: 'guest', n: 2, win: false, prizeId: '', prizeName: '', code: '', redeemed: false, createdAt: new Date(now - 200000) }
    );
    await page.click('[data-tab="interact"]');
    await page.waitForFunction(() => document.getElementById('ix-rows').textContent.includes('抽了 3 次，中奖 2 人，已领 0 人'));
    ok(true, '列表上的抽奖情况跟着变');
    await ixRow().getByText('中奖名单').click();
    await page.waitForFunction(() => document.querySelectorAll('#draws-rows tr').length === 2);
    eq([await page.textContent('#draws-title'), await page.textContent('#draws-count')], ['幸运大转盘', '抽了 3 次，中奖 2 人，已领 0 人'], '名单上面写着抽了几次、中了几个、领了几个');
    const winRow = (c) => page.locator('#draws-rows tr[data-code="' + c + '"]');
    ok((await winRow('123456').textContent()).includes('老李') && (await winRow('123456').textContent()).includes(memberB.phone), '会员带着昵称和手机号');
    ok((await winRow('654321').textContent()).includes('不是会员'), '不是会员的人只有领奖码');
    await page.fill('#draws-search', '6543');
    eq(await page.locator('#draws-rows tr').count(), 1, '按领奖码找');
    await page.fill('#draws-search', '999');
    eq([await page.locator('#draws-rows tr').count(), await page.textContent('#draws-empty')], [0, '没有这个领奖码'], '找不到时说没有这个领奖码');
    await page.fill('#draws-search', '');
    let redeemAsk = '';
    page.once('dialog', (d) => { redeemAsk = d.message(); d.accept(); });
    await winRow('123456').getByText('核销').click();
    await expectToast('已核销', '核销领奖码');
    ok(redeemAsk.includes('123456 · 运动毛巾'), '确认框里写着领奖码和奖品');
    await page.waitForFunction(() => document.getElementById('draws-count').textContent.includes('已领 1 人'));
    ok((await winRow('123456').textContent()).includes('已领取'), '这一行变成已领取');
    eq(cloud.col('draws').find((d) => d.code === '123456').redeemed, true, '云端核销了');
    // 另一位工作人员刚核销过这个码
    cloud.col('draws').find((d) => d.code === '654321').redeemed = true;
    page.once('dialog', (d) => d.accept());
    await winRow('654321').getByText('核销').click();
    await expectToast('这个领奖码已经核销过', '重复核销有提示');
    await page.waitForFunction(() => document.getElementById('draws-count').textContent.includes('已领 2 人'));
    ok((await winRow('654321').textContent()).includes('已领取'), '页面上也改成已领取');
    let undoAsk = '';
    page.once('dialog', (d) => { undoAsk = d.message(); d.accept(); });
    await winRow('123456').getByText('撤回').click();
    await expectToast('已改回待领取', '撤回核销');
    ok(undoAsk.includes('把 123456 改回待领取'), '撤回前问一句');
    eq(cloud.col('draws').find((d) => d.code === '123456').redeemed, false, '云端改回待领取');
    // 中奖的人超过名单上限：说明没列全，输入完整的领奖码到云端查
    for (let i = 0; i < 2000; i++) {
      cloud.col('draws').push({ _id: wheelId + '_bulk' + i + '_1', interactionId: wheelId, openid: 'bulk' + i, n: 1, win: true, prizeId: prizes[0].id, prizeName: '运动毛巾',
        code: String(300000 + i), redeemed: false, createdAt: new Date(now - 100000 + i) });
    }
    await page.click('#draws-close');
    await ixRow().getByText('中奖名单').click();
    await page.waitForFunction(() => document.getElementById('draws-count').textContent.includes('只列出先中奖的 2000 人'));
    ok(!(await page.locator('#draws-rows tr[data-code="301999"]').count()), '最后中奖的人不在名单里');
    await page.fill('#draws-search', '301999');
    await page.waitForFunction(() => document.querySelectorAll('#draws-rows tr[data-code="301999"]').length === 1);
    ok(true, '输入完整的领奖码，到云端查到名单外的人');
    await page.fill('#draws-search', '');
    await shot('draws');
    const download3 = page.waitForEvent('download');
    await page.click('#draws-export');
    const csv3 = fs.readFileSync(await (await download3).path(), 'utf8');
    ok(csv3.includes('"中奖时间","奖品","领奖码","昵称","会员编号","手机号","领奖状态","领取时间"') && csv3.includes('"123456"') && csv3.includes('"老李"') && csv3.includes('"不是会员"'), '导出中奖名单');
    await page.click('#draws-close');
    await page.waitForFunction(() => document.getElementById('ix-rows').textContent.includes('抽了 3 次，中奖 2 人，已领 1 人'));
    ok(true, '关掉名单后列表上的已领人数是新的');

    // 小程序码：生成正式版的，显示出来可以下载；生成失败时说清楚
    await ixRow().getByText('小程序码').click();
    await page.waitForSelector('#code-img:not([hidden])');
    const codeSrc = await page.getAttribute('#code-img', 'src');
    ok(codeSrc.includes('interact/' + wheelId + '-release.png'), '显示生成的小程序码');
    eq([cloud.state.codes.slice(-1)[0].scene, cloud.state.codes.slice(-1)[0].envVersion], [wheelId, 'release'], '码里是互动的 id，打开正式版');
    eq(await page.getAttribute('#code-download', 'href'), codeSrc, '可以下载这张图');
    await shot('code');
    await page.click('#code-close');
    cloud.state.codeError = 41030;
    await ixRow().getByText('小程序码').click();
    await page.waitForFunction(() => document.getElementById('code-status').textContent.indexOf('小程序码没生成出来') === 0);
    ok(await page.isHidden('#code-download') && await page.isHidden('#code-img'), '没生成出来时说清楚，不给下载');
    cloud.state.codeError = null;
    await page.keyboard.press('Escape');
    ok(await page.isHidden('#code-modal'), 'Esc 关掉小程序码');

    // 网页互动：地址要 https；没有中奖名单。新建的填了一半关掉要问
    await page.click('#ix-new');
    await page.click('#ix-kind-seg [data-kind="web"]');
    ok(await page.isHidden('#ix-wheel') && await page.isVisible('#ix-web'), '换成网页后只填网页地址');
    await page.fill('#x-title', '现场答题');
    let newAsk = '';
    page.once('dialog', (d) => { newAsk = d.message(); d.dismiss(); });
    await page.click('#ix-close');
    ok(newAsk.includes('没有保存') && await page.isVisible('#ix-drawer'), '新建的互动填了一半关掉也要问');
    await page.fill('#x-url', 'http://h5.example.com/quiz');
    await page.click('#ix-save');
    await expectToast('网页地址要以 https:// 开头', '网页地址要 https');
    await page.fill('#x-url', 'https://h5.example.com/quiz');
    await page.click('#ix-save');
    await page.waitForSelector('#ix-drawer', { state: 'hidden' });
    await page.locator('#ix-rows tr', { hasText: '现场答题' }).waitFor();
    eq(await page.locator('#ix-rows tr', { hasText: '现场答题' }).getByText('中奖名单').count(), 0, '网页互动没有中奖名单');
    eq(cloud.col('interactions').find((x) => x.title === '现场答题').url, 'https://h5.example.com/quiz', '网页地址存上');

    // 删除：还有中了奖没领的不让删（删了中奖的人找不到领奖码），说清楚可以先关掉
    page.once('dialog', (d) => d.accept());
    await ixRow().getByText('删除').click();
    await expectToast('还有人中了奖没领取，删掉后他们就找不到领奖码了。可以先关掉这个互动', '有没领的奖时不让删');
    ok(ixDoc().deleted !== true, '没删');
    // 都领了以后：问一句，列表里没了，抽奖记录还在
    cloud.col('draws').filter((d) => d.interactionId === wheelId && d.win).forEach((d) => { d.redeemed = true; });
    let delAsk = '';
    page.once('dialog', (d) => { delAsk = d.message(); d.accept(); });
    await ixRow().getByText('删除').click();
    await expectToast('已删除', '删除互动');
    ok(delAsk.includes('删掉「幸运大转盘」'), '删除前问一句');
    await page.waitForFunction(() => !document.getElementById('ix-rows').textContent.includes('幸运大转盘'));
    eq([ixDoc().deleted, cloud.col('draws').some((d) => d.interactionId === wheelId)], [true, true], '云端标成删除了，抽奖记录还在');
    await page.click('[data-tab="events"]');
    await page.waitForSelector('#ev-rows tr');

    // ----- 发公告：上架着的活动一键发成公告 -----
    await page.locator('#ev-rows tr', { hasText: '能量胶PRO 试用装申领' }).getByText('上架', { exact: true }).click();
    await expectToast('已上架，小程序里能看到了', '上架一场活动');
    let announceText = '';
    page.once('dialog', (d) => { announceText = d.message(); d.accept(); });
    await page.locator('#ev-rows tr', { hasText: '能量胶PRO 试用装申领' }).getByText('发公告').click();
    await expectToast('公告已发出', '发公告');
    const sent = cloud.col('settings').find((d) => d._id === 'notice');
    ok(announceText.includes('能量胶PRO 试用装申领') && sent.enabled && sent.title === '新活动' && sent.content.startsWith('「能量胶PRO 试用装申领」上线了'), '公告的内容是这场活动，已经打开');
    eq(sent.eventId, 'trial', '公告跟着这场活动，活动结束后不再弹');
    // 公告页上看得到跟着哪场活动；关掉「活动结束后不再弹」再保存，就改成一直弹
    await page.click('[data-tab="notice"]');
    await page.waitForFunction(() => !document.getElementById('notice-save').disabled);
    ok(await page.isVisible('#notice-follow-row') && await page.isChecked('#notice-follow'), '从活动发的公告：「活动结束后不再弹」开着');
    eq(await page.textContent('#notice-follow-hint'), '这条公告跟着「能量胶PRO 试用装申领」，活动结束、取消或下架后自动不再弹。关掉这项就一直弹。', '说清楚跟着哪场活动');
    await page.uncheck('#notice-follow', { force: true });
    await page.click('#notice-save');
    await page.waitForFunction(() => document.getElementById('notice-follow-row').hidden);
    eq(cloud.col('settings').find((d) => d._id === 'notice').eventId, '', '关掉再保存：公告改成一直弹');
    await page.click('[data-tab="events"]');
    await page.waitForSelector('#ev-rows tr');

    // ----- 加到往期：办完的赛事把名称和年份带进往期的表单 -----
    eq(await page.locator('#ev-rows tr', { hasText: '周年抽奖' }).getByText('加到往期').count(), 0, '抽奖没有「加到往期」');
    await page.locator('#ev-rows tr', { hasText: '去年的路跑' }).getByText('加到往期').click();
    await page.waitForSelector('#past-form:not([hidden])');
    eq([await page.inputValue('#p-name'), await page.inputValue('#p-year'), await page.isChecked('#p-home'), await page.textContent('#past-form-title')],
      ['去年的路跑', String(new Date(now - 300 * DAY).getFullYear()), true, '添加赛事'], '往期的表单预填了名称和年份，默认放在首页');
    await page.click('#past-cancel');

    // ----- 往期的赞助赛事：列出来、加一场、改、删 -----
    await page.click('[data-tab="past"]');
    await page.waitForFunction(() => document.querySelectorAll('#past-rows tr').length === 4);
    eq(await page.locator('#past-rows tr').first().locator('.cell-title__name').textContent(), '韩国汉江跑步节', '列出包里原有的几场');
    ok((await page.locator('#past-rows tr').first().locator('.thumb').evaluate((n) => n.style.backgroundImage)).includes('/assets/photos/endorsement/2026-hangang-running-festival.jpg'), '原有的照片拼上资源前缀显示');
    await page.click('#past-new');
    await page.uncheck('#p-home', { force: true });
    await page.fill('#p-year', '27');
    await page.fill('#p-name', '首尔马拉松');
    await page.click('#past-save');
    await expectToast('年份填四位数字', '年份不对有提示');
    await page.fill('#p-year', '2027');
    await page.click('#past-save');
    await expectToast('请选择照片', '没选照片有提示');
    await page.setInputFiles('#p-file', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForFunction(() => document.getElementById('p-pick').textContent === '换一张');
    await page.click('#past-save');
    await expectToast('已保存', '加一场往期赛事');
    await page.waitForFunction(() => document.querySelectorAll('#past-rows tr').length === 5 && document.getElementById('past-form').hidden);
    const added = cloud.col('past_events').find((x) => x.name === '首尔马拉松');
    ok(added && added.year === '2027' && /^cloud:\/\//.test(added.image), '写到云端，照片是云存储的文件');
    eq([added.home, (await page.locator('#past-rows tr').first().textContent()).includes('不放')], [false, true], '关掉了「放在首页」，列表上写着不放');
    eq(await page.locator('#past-rows tr').first().locator('.cell-title__name').textContent(), '首尔马拉松', '年份新的排最前');
    await page.locator('#past-rows tr', { hasText: '首尔马拉松' }).getByText('编辑').click();
    await page.fill('#p-nameEn', 'Seoul Marathon');
    await page.click('#past-save');
    await page.waitForFunction(() => document.getElementById('past-rows').textContent.includes('Seoul Marathon'));
    eq(cloud.col('past_events').filter((x) => x.name).length, 5, '编辑不多出一条');
    await shot('past');
    // 保存还没回来时切走又切回来：中间那次读取先回来（读到的是旧的），保存完以后列表要是新的
    slow.adminSavePast = 600;
    await page.locator('#past-rows tr', { hasText: '首尔马拉松' }).getByText('编辑').click();
    await page.fill('#p-nameEn', 'Seoul Marathon 2027');
    await page.click('#past-save');
    await page.click('[data-tab="events"]');
    await page.click('[data-tab="past"]');
    await expectToast('已保存', '慢的那次保存完成');
    await page.waitForFunction(() => document.getElementById('past-rows').textContent.includes('Seoul Marathon 2027'));
    ok(true, '保存期间切走又切回来，保存完以后列表是新的');
    slow.adminSavePast = 0;
    page.once('dialog', (d) => d.accept());
    await page.locator('#past-rows tr', { hasText: '韩国自由跑' }).getByText('删除').click();
    await expectToast('已删除', '删掉一场');
    await page.waitForFunction(() => document.querySelectorAll('#past-rows tr').length === 4);
    ok(cloud.col('past_events').find((x) => x.name === '韩国自由跑').deleted === true, '云端也标成删除了');
    await page.click('[data-tab="events"]');

    // ----- 公告：现在的公告没读到之前不能改也不能存，不然会拿空表单把线上的公告清掉 -----
    await as('user-a', 'adminSaveNotice', { notice: { title: '原来的公告', content: '原来的内容', enabled: true } });
    const noticeState = () => page.evaluate(() => [document.getElementById('notice-save').disabled, document.getElementById('notice-title').disabled,
      document.getElementById('notice-hint').hidden ? '' : document.getElementById('notice-hint').textContent]);
    broken.adminNotice = true;
    await page.click('[data-tab="notice"]');
    await page.waitForSelector('#tab-notice:not([hidden])');
    await page.waitForFunction(() => document.getElementById('notice-hint').textContent.indexOf('没读到') === 0);
    eq(await noticeState(), [true, true, '没读到现在的公告，点左边的「公告」再读一次'], '公告没读到：不能改、不能存，并说明怎么办');
    await page.evaluate(() => document.getElementById('notice-form').requestSubmit());
    await new Promise((r) => setTimeout(r, 200));
    eq((await as('user-a', 'adminNotice')).data.notice.title, '原来的公告', '没读到时硬提交也不会把线上的公告清掉');
    broken.adminNotice = false;
    slow.adminNotice = 500;
    await page.click('[data-tab="notice"]');
    eq(await noticeState(), [true, true, '正在读取现在的公告'], '公告还在读：不能改、不能存');
    await page.waitForFunction(() => document.getElementById('notice-title').value === '原来的公告');
    eq(await noticeState(), [false, false, ''], '读到以后表单填上现在的公告，可以改可以存');
    slow.adminNotice = 0;
    await page.fill('#notice-title', '停机维护');
    await page.fill('#notice-content', '今晚 23 点到 24 点暂停报名。');
    eq([await page.textContent('#pv-title'), await page.textContent('#pv-content')], ['停机维护', '今晚 23 点到 24 点暂停报名。'], '右边实时预览');
    await page.check('#notice-enabled', { force: true });
    await shot('notice');
    await page.click('#notice-save');
    await expectToast('公告已保存', '保存公告');
    eq((await as('user-b', 'bootstrap')).data.notice.title, '停机维护', '小程序用户能拿到这条公告');

    // ----- 积分 -----
    await page.click('[data-tab="points"]');
    await page.fill('#find-query', '19900000000');
    await page.click('#find-submit');
    await expectToast('没有找到', '查无此人');
    await page.fill('#find-query', memberB.phone);
    await page.click('#find-submit');
    await page.waitForSelector('#adjust-form:not([hidden])');
    eq([await page.textContent('#m-name'), await page.textContent('#m-points'), await page.textContent('#m-phone')], ['老李', '500', '139****5678'], '按手机号找到会员，手机号打码');
    await page.fill('#adj-amount', '150');
    await page.click('#adj-submit');
    await expectToast('请填写原因', '没写原因不能提交');
    await page.fill('#adj-reason', '线下活动签到');
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.accept(); });
    await page.click('#adj-submit');
    await page.waitForFunction(() => document.getElementById('m-points').textContent === '650');
    ok(asked.includes('老李') && asked.includes('加 150 积分'), '确认框里写清楚给谁加多少');
    eq(memberB.points, 650, '积分加到云端');
    const log = cloud.col('point_logs').filter((l) => l.openid === 'user-b').slice(-1)[0];
    eq([log.delta, log.reason, log.by], [150, '线下活动签到', 'user-a'], '记一条积分记录，带操作的管理员');
    await shot('points');

    // ----- 调整还没回来时又查了另一位会员：结果回来后不能盖掉正在填的内容 -----
    slow.adminAdjustPoints = 600;
    await page.fill('#adj-amount', '10');
    await page.fill('#adj-reason', '补签到');
    page.once('dialog', (d) => d.accept());
    await page.click('#adj-submit');
    await page.fill('#find-query', '13800001234');
    await page.click('#find-submit');
    await page.waitForFunction(() => document.getElementById('m-name').textContent === '运营小唐');
    await page.fill('#adj-amount', '77');
    await page.fill('#adj-reason', '填到一半');
    await expectToast('已给 老李（' + memberB.memberNo + '） 调整', '提示里写清楚刚才那笔是给谁的');
    eq(memberB.points, 660, '前一位会员的积分调整到了云端');
    eq([await page.textContent('#m-name'), await page.inputValue('#adj-amount'), await page.inputValue('#adj-reason')], ['运营小唐', '77', '填到一半'], '页面上还是后来查的会员，填到一半的内容还在');
    ok(await page.isEnabled('#adj-submit'), '调整按钮恢复可用');
    slow.adminAdjustPoints = 0;

    // ----- 写入成功但响应丢失：重试复用operationId，余额和流水都只变化一次 -----
    await page.fill('#adj-amount', '10');
    await page.fill('#adj-reason', '响应丢失重试验证');
    const pointBeforeRetry = cloud.col('members').find((m) => m._id === 'user-a').points;
    const logsBeforeRetry = cloud.col('point_logs').filter((l) => l.openid === 'user-a').length;
    lostResponse.adminAdjustPoints = 1;
    page.once('dialog', (d) => d.accept());
    await page.click('#adj-submit');
    await expectToast('网络异常，请稍后再试', '响应丢失时提示重试');
    eq(cloud.col('members').find((m) => m._id === 'user-a').points, pointBeforeRetry + 10, '丢响应之前服务端确实已经执行');
    const firstRetry = requests.filter((d) => d.action === 'adminAdjustPoints').slice(-1)[0];
    page.once('dialog', (d) => d.accept());
    await page.click('#adj-submit');
    await expectToast('已调整', '同一笔调整重试可以恢复结果');
    const secondRetry = requests.filter((d) => d.action === 'adminAdjustPoints').slice(-1)[0];
    ok(firstRetry.operationId && firstRetry.operationId === secondRetry.operationId, '丢响应后的重试带同一个operationId');
    eq(cloud.col('members').find((m) => m._id === 'user-a').points, pointBeforeRetry + 10, '重试不会再次加积分');
    eq(cloud.col('point_logs').filter((l) => l.openid === 'user-a').length, logsBeforeRetry + 1, '重试不会再次记流水');

    // ----- 刷新页面还在登录状态；凭证过期后回到登录页 -----
    // 上一个断言留下了未提交的积分草稿，刷新前明确清掉。
    await page.fill('#adj-amount', '');
    await page.fill('#adj-reason', '');
    await page.reload();
    await page.waitForSelector('#view-app:not([hidden])');
    ok(true, '刷新页面不用重新登录');
    cloud.col('admin_web').filter((d) => d.kind === 'session').forEach((d) => { d.expiresAt = 0; });
    await page.click('[data-tab="notice"]');
    await page.waitForSelector('#view-login:not([hidden])');
    eq(await page.textContent('#login-error'), '登录过期了，请重新登录', '凭证过期后回到登录页');
    eq(await page.evaluate(() => localStorage.getItem('sx_admin_token')), null, '过期的凭证从浏览器里清掉');

    // ----- 重新登录后，公告是重新取的，不是上一次登录时看到的那份 -----
    cloud.col('settings').find((d) => d._id === 'notice').title = '别的管理员改过的标题';
    const code2 = (await as('user-a', 'adminWebCode')).data.code;
    await page.fill('#login-code', code2);
    await page.click('#login-submit');
    await page.waitForSelector('#view-app:not([hidden])');
    await page.click('[data-tab="notice"]');
    await page.waitForFunction(() => document.getElementById('notice-title').value === '别的管理员改过的标题');
    ok(true, '重新登录后公告重新取，不会拿旧内容盖掉别人的修改');
    await page.click('[data-tab="points"]');
    ok(await page.isHidden('#adjust-form'), '重新登录后上一次查到的会员不留在页面上');

    // ----- 上一次登录期间发出的请求，重新登录以后才回来：不能动现在的页面，也不能把人踢出去 -----
    slow.adminFindMember = 900;
    await page.fill('#find-query', memberB.phone);
    await page.click('#find-submit');
    await page.click('#logout');
    await page.waitForSelector('#view-login:not([hidden])');
    await page.fill('#login-code', (await as('user-a', 'adminWebCode')).data.code);
    await page.click('#login-submit');
    await page.waitForSelector('#view-app:not([hidden])');
    await page.click('[data-tab="points"]');
    await new Promise((r) => setTimeout(r, 1300));
    ok(await page.isVisible('#view-app'), '旧请求带着作废的凭证回来，不会把刚登录的人踢出去');
    ok(await page.isHidden('#adjust-form'), '旧请求查到的会员不会出现在新登录的页面上');
    ok(await page.isEnabled('#find-submit'), '查找按钮可用');
    slow.adminFindMember = 0;

    // ----- 会员看板 -----
    for (let i = 0; i < 35; i++) {
      cloud.col('members').push({ _id: 'extra-' + i, openid: 'extra-' + i, phone: '1360000' + (1000 + i), memberNo: String(300000 + i), points: 10, createdAt: new Date(now - (i % 20) * 24 * 3600 * 1000 - 3600 * 1000) });
    }
    const totalMembers = cloud.col('members').length;
    await page.click('[data-tab="members"]');
    await page.waitForFunction(() => document.querySelectorAll('#mb-rows tr').length === 30);
    eq(await page.textContent('#mb-stats .stat:first-child .stat__num'), String(totalMembers), '看板上的会员总数');
    eq(await page.locator('#mb-chart .chart__col').count(), 30, '图上 30 天一天一根');
    ok(await page.isVisible('#mb-more'), '名单没完时有「再看」');
    ok(!(await page.textContent('#mb-rows')).includes(memberB.phone), '名单里的手机号是打码的');
    // 刷新途中点「再看」：不能拿旧页码接到新名单后面
    slow.adminMembers = 500;
    await page.click('#mb-refresh');
    ok(await page.isDisabled('#mb-more'), '刷新期间「再看」点不了');
    await page.waitForFunction(() => !document.getElementById('mb-more').disabled);
    slow.adminMembers = 0;
    eq(await page.locator('#mb-rows tr').count(), 30, '刷新完还是第一页');
    await page.click('#mb-more');
    await page.waitForFunction((n) => document.querySelectorAll('#mb-rows tr').length === n, totalMembers);
    ok(await page.isHidden('#mb-more'), '读完了就没有「再看」');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    // 正在查另一位会员时从名单点「调积分」：以点的这一位为准，先前那次的结果回来了也不用
    await page.click('[data-tab="points"]');
    slow.adminFindMember = 600;
    await page.fill('#find-query', '100001');
    await page.click('#find-submit');
    slow.adminFindMember = 0;
    await page.click('[data-tab="members"]');
    await page.waitForFunction((n) => document.querySelectorAll('#mb-rows tr').length >= 30);
    await page.click('#mb-rows button[data-no="' + memberB.memberNo + '"]');
    await page.waitForSelector('#adjust-form:not([hidden])');
    await new Promise((r) => setTimeout(r, 900));
    ok((await page.textContent('#m-no')).includes(memberB.memberNo) && (await page.inputValue('#find-query')) === memberB.memberNo, '先前那次查找的结果不会盖掉刚点的这位会员');
    await page.click('[data-tab="members"]');
    await page.waitForFunction(() => !document.getElementById('mb-more').disabled);
    await page.click('#mb-rows button[data-no="' + memberB.memberNo + '"]');
    await page.waitForSelector('#adjust-form:not([hidden])');
    ok((await page.textContent('#m-no')).includes(memberB.memberNo), '点「调积分」带着这位会员去积分那一栏');
    broken.adminMemberStats = true;
    await page.click('[data-tab="members"]');
    await expectToast('网络异常，请稍后再试', '看板读不出来有提示');
    broken.adminMemberStats = false;

    // ----- 撤回授权 -----
    const P1 = 'oPrivacy1000000000000000AAAA';
    const P2 = 'oPrivacy2000000000000000BBBB';
    const NOBODY = 'oNobody00000000000000000ZZZZ';
    cloud.col('members').push({ _id: P1, openid: P1, phone: '13600009999', countryCode: '86', nickname: '小王', memberNo: '400001', points: 10, createdAt: new Date(now) });
    cloud.col('members').push({ _id: P2, openid: P2, phone: '13600008888', nickname: '小赵', memberNo: '400002', points: 20, createdAt: new Date(now) });
    cloud.col('reminders').push({ _id: P2 + '_race', openid: P2, eventId: 'race', templateId: 't', sent: false, status: 'waiting', createdAt: new Date(now) });
    await page.click('[data-tab="privacy"]');
    await page.waitForSelector('#pv-empty:not([hidden])');
    ok(true, '还没处理过时处理记录是空的');
    // 附件里整行复制进来：AppID 和撤回项的数字不算 OpenID
    await page.fill('#pv-ids', 'AppID\tOpenID\t撤回的授权\nwx1234567890abcdef\t' + P1 + '\t8\nwx1234567890abcdef\t' + NOBODY + '\t8\n' + P1);
    eq(await page.textContent('#pv-count'), '认出 2 个 OpenID', '挑出 OpenID，去掉重复，AppID 和数字不算');
    await page.click('#pv-check');
    await page.waitForFunction(() => document.getElementById('pv-result').textContent.indexOf('位是会员') >= 0);
    eq(await page.textContent('#pv-result'), '2 个里有 1 位是会员。不是会员的不用处理。', '检查的结果');
    eq(cloud.col('members').find((m) => m._id === P1).phone, '13600009999', '检查不改数据');
    let ask = '';
    page.once('dialog', (d) => { ask = d.message(); d.dismiss(); });
    await page.click('#pv-run');
    eq(ask, '删掉这 2 个人的手机号？', '处理前要确认');
    ok(cloud.col('members').find((m) => m._id === P1).phone, '点了取消就不处理');
    page.once('dialog', (d) => d.accept());
    await page.click('#pv-run');
    await expectToast('已处理', '处理完有提示');
    eq(await page.textContent('#pv-result'), '处理完了，2 个里有 1 位会员的手机号已删掉。', '处理的结果');
    ok(!('phone' in cloud.col('members').find((m) => m._id === P1)), '手机号删掉了');
    eq(await page.inputValue('#pv-ids'), '', '处理完清空输入框');
    await page.waitForFunction(() => document.querySelectorAll('#pv-rows tr').length === 1);
    eq(await page.$$eval('#pv-rows tr td', (tds) => tds.slice(1).map((td) => td.textContent)), ['手动', '手机号', '2', '1'], '处理记录多了一条，标着是手动处理的');
    // 注销：全删
    await page.click('#pv-scope [data-scope="cancel"]');
    ok((await page.textContent('#pv-scope-hint')).includes('删了找不回来'), '选注销时说清楚会全删');
    await page.fill('#pv-ids', P2);
    slow.adminRevokeAuth = 600;
    page.once('dialog', (d) => { ask = d.message(); d.accept(); });
    await page.click('#pv-run');
    ok(await page.isDisabled('#pv-ids'), '处理中输入框改不了，中途贴进来的不会被悄悄清掉');
    // 上一次的「已处理」提示可能还没消失，按这一次的结果等
    await page.waitForFunction(() => document.getElementById('pv-result').textContent.indexOf('已全部删除') >= 0);
    await expectToast('已处理', '注销处理完有提示');
    slow.adminRevokeAuth = 0;
    ok(await page.isEnabled('#pv-ids'), '处理完输入框又能用了');
    eq(ask, '把这 1 个人在小程序里的东西全部删除？删了找不回来。', '注销前的确认说清楚');
    ok(!cloud.col('members').some((m) => m._id === P2) && !cloud.col('reminders').some((d) => d.openid === P2), '会员记录和提醒都删了');
    await page.waitForFunction(() => document.querySelectorAll('#pv-rows tr').length === 2);
    // 找客服要求注销的会员：运营只知道会员编号，填在「会员编号」里
    const P3 = 'oPrivacy3000000000000000CCCC';
    cloud.col('members').push({ _id: P3, openid: P3, phone: '13600007777', nickname: '小孙', memberNo: '400003', points: 0, createdAt: new Date(now) });
    ok(await page.isVisible('#pv-nos'), '注销微信有「会员编号」一栏');
    await page.fill('#pv-nos', '400003\n12a');
    eq(await page.textContent('#pv-nos-count'), '认出 1 个会员编号，1 个不像会员编号：12a', '不像会员编号的标出来');
    await page.click('#pv-run');
    await expectToast('有一个不像会员编号，会员编号是 6 位数字', '有一个不像会员编号就整批不处理');
    ok(cloud.col('members').some((m) => m._id === P3), '没有删');
    await page.fill('#pv-nos', '400003\n499999\n400003');
    eq(await page.textContent('#pv-nos-count'), '认出 2 个会员编号', '去掉重复');
    await page.click('#pv-check');
    await page.waitForFunction(() => document.getElementById('pv-result').textContent.indexOf('没找到会员') >= 0);
    eq(await page.textContent('#pv-result'), '2 个里有 1 位是会员。没加入会员的人也可能点过「提醒我」，处理时一起删。这 1 个会员编号没找到会员：499999。', '检查：说清哪个编号没找到');
    page.once('dialog', (d) => { ask = d.message(); d.accept(); });
    await page.click('#pv-run');
    await page.waitForFunction(() => document.getElementById('pv-result').textContent.indexOf('已全部删除') >= 0);
    eq([ask, await page.textContent('#pv-result')], ['把这 2 个人在小程序里的东西全部删除？删了找不回来。', '处理完了，2 个里有 1 个人的记录已全部删除。这 1 个会员编号没找到会员：499999。'], '按会员编号注销');
    ok(!cloud.col('members').some((m) => m._id === P3), '这位会员的记录删了');
    eq(await page.inputValue('#pv-nos'), '', '处理完清空会员编号');
    await page.waitForFunction(() => document.querySelectorAll('#pv-rows tr').length === 3);
    await page.click('#pv-scope [data-scope="phone"]');
    ok(await page.isHidden('#pv-nos-field'), '撤回手机号、昵称没有会员编号一栏');
    // 中途断网：说清楚处理到哪了，再点一次就行
    await page.click('#pv-scope [data-scope="phone"]');
    await page.fill('#pv-ids', NOBODY);
    broken.adminRevokeAuth = true;
    page.once('dialog', (d) => d.accept());
    await page.click('#pv-run');
    await expectToast('网络异常，请稍后再试', '处理失败有提示');
    eq(await page.inputValue('#pv-ids'), NOBODY, '没处理成时贴进来的内容还在');
    ok(await page.isEnabled('#pv-run'), '失败后可以再点');
    broken.adminRevokeAuth = false;
    await page.fill('#pv-ids', '');

    // ----- 站内消息：按会员编号发，可以从表格导入；同一条重发、断网重试都不会让人收到两条 -----
    const mailOf = (id, text) => cloud.col('inbox').filter((m) => m.openid === id && m.content === text);
    const prize = '恭喜你抽中能量胶PRO 一盒。\n请在 12 月 10 日前到门店领取。';
    const resultHas = (text) => page.waitForFunction((t) => document.getElementById('ib-result').textContent.indexOf(t) >= 0, text);
    const noteHas = (text) => page.waitForFunction((t) => document.getElementById('ib-file-note').textContent.indexOf(t) >= 0, text);
    await page.click('[data-tab="inbox"]');
    await page.waitForSelector('#ib-empty:not([hidden])');
    ok(true, '还没发过时发送记录是空的');
    await page.fill('#ib-title', '中奖通知');
    await page.fill('#ib-content', prize);
    eq([await page.textContent('#ib-pv-title'), await page.textContent('#ib-pv-content')], ['中奖通知', prize], '右边实时预览，换行保留');
    // 手填：去掉重复，手机号单独说出来
    await page.fill('#ib-nos', '100002\n13900005678\n100002，999999\n1390000567');
    eq(await page.textContent('#ib-count'), '认出 2 个会员编号、1 个手机号，1 个认不出来，不会发：1390000567', '会员编号和手机号都认，去掉重复，位数不对的单独说');
    await page.click('#ib-check');
    await resultHas('位会员');
    eq(await page.textContent('#ib-result'), '2 个会员编号和 1 个手机号里对上 1 位会员。没找到的会员编号 1 个：999999。', '检查的结果：编号和手机号是同一个人只算一位');
    ok(!cloud.col('inbox').some((m) => m.title === '中奖通知'), '检查不发');

    // 导入 CSV：中文 Windows 上 Excel 存的是 GBK
    const gbkCsv = Buffer.concat([Buffer.from('No,'), Buffer.from('D0D5C3FB', 'hex'), Buffer.from(','), Buffer.from('BBE1D4B1B1E0BAC5', 'hex'),
      Buffer.from('\r\n1,a,100001\r\n2,b,\r\n3,c,100002\r\n')]);
    await page.setInputFiles('#ib-file', { name: '名单.csv', mimeType: 'text/csv', buffer: gbkCsv });
    await noteHas('名单.csv');
    eq(await page.textContent('#ib-file-note'), '从「名单.csv」的「会员编号」列读到 2 个会员编号，其中 1 个上面已经有了', 'GBK 的 CSV 也认得出表头');
    eq(await page.textContent('#ib-count'), '认出 3 个会员编号、1 个手机号，1 个认不出来，不会发：1390000567', '导入的接在后面，重复的不再加');

    // 导入 .xlsx：表头是富文本，编号有数字、共享文字、行内文字三种存法；有「会员编号」列时别的列和别的表里的数字都不算
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const xlsx = makeXlsx([
      ['[Content_Types].xml', '<?xml version="1.0"?><Types/>', 0],
      ['xl/sharedStrings.xml', '<?xml version="1.0" encoding="UTF-8"?><sst ' + ns + '><si><t>中奖名单</t></si><si><t>序号</t></si><si><t>联系电话</t></si>' +
        '<si><r><t>会员</t></r><r><t>编号</t></r></si><si><t>13800001234</t></si><si><t>100001</t></si><si><t>—</t></si></sst>', 8],
      ['xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8"?><worksheet ' + ns + '><sheetData><row r="1"><c r="A1"><v>123456</v></c></row></sheetData></worksheet>', 8],
      ['xl/worksheets/sheet2.xml', '<?xml version="1.0" encoding="UTF-8"?><worksheet ' + ns + '><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c></row>' +
        '<row r="4"><c r="A4"><v>1</v></c><c r="B4"><v>13900005678</v></c><c r="D4"><v>100002</v></c></row>' +
        '<row r="5"><c r="A5"><v>2</v></c><c r="B5" t="s"><v>4</v></c><c r="D5" t="inlineStr"><is><t>400001</t></is></c></row>' +
        '<row r="6"><c r="A6"><v>3</v></c><c r="D6" t="s"><v>5</v></c></row>' +
        '<row r="7"><c r="A7"><v>4</v></c><c r="D7" t="s"><v>6</v></c></row>' +
        '</sheetData></worksheet>', 0]
    ]);
    await page.setInputFiles('#ib-file', { name: '中奖名单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx });
    await noteHas('中奖名单.xlsx');
    eq(await page.textContent('#ib-file-note'), '从「中奖名单.xlsx」的「联系电话」「会员编号」列读到 3 个会员编号和 2 个手机号，其中 3 个上面已经有了', 'Excel 表格按「联系电话」「会员编号」两列读');
    eq(await page.textContent('#ib-count'), '认出 4 个会员编号、2 个手机号，1 个认不出来，不会发：1390000567', '多了 400001 和 13800001234，第一张表里的 123456 不算');
    // 没有「会员编号」列：所有 6 位数字都算，并提醒核对
    await page.setInputFiles('#ib-file', { name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('100001 13900005678 100002\n') });
    await noteHas('list.txt');
    eq(await page.textContent('#ib-file-note'), '从「list.txt」读到 2 个会员编号和 1 个手机号，其中 3 个上面已经有了。表里没有「会员编号」或手机号这样的列，是把所有 6 位编号和 11 位手机号认出来的，发之前请核对', '没有表头时说清楚是怎么读的');
    ok((await page.getAttribute('#ib-file-note', 'class')).includes('hint--bad'), '这种情况用醒目的颜色');
    await page.setInputFiles('#ib-file', { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('d0cf11e0a1b11ae1', 'hex') });
    await noteHas('老版');
    ok(true, '老版 .xls 读不了，说清楚要另存');

    // 发送：没写标题不让发
    await page.fill('#ib-title', '');
    let dialogs = 0;
    const countDialog = () => { dialogs += 1; };
    page.on('dialog', countDialog);
    await page.click('#ib-send');
    await expectToast('请填写标题和内容', '没写标题有提示');
    page.off('dialog', countDialog);
    eq(dialogs, 0, '没写标题时不弹确认');
    await page.fill('#ib-title', '中奖通知');
    let sendAsk = '';
    page.once('dialog', (d) => { sendAsk = d.message(); d.accept(); });
    await page.click('#ib-send');
    await expectToast('已发送', '发完有提示');
    eq(sendAsk, '给这 4 个会员编号和 2 个手机号发站内消息？对上的会员下次打开小程序时会弹出来。\n另有 1 个认不出来的不会发。', '发之前要确认');
    eq(await page.textContent('#ib-result'), '发好了。4 个会员编号和 2 个手机号里对上 3 位会员，都会收到。没找到的会员编号 1 个：999999。这些没有发。', '发送的结果');
    eq(['user-a', 'user-b', P1].map((id) => mailOf(id, prize).length), [1, 1, 1], '三位会员各收到一条');
    await page.waitForFunction(() => document.querySelectorAll('#ib-rows tr').length === 1);
    eq(await page.$$eval('#ib-rows tr td', (tds) => tds.slice(1).map((td) => td.textContent)), ['中奖通知', prize, '3 人', '0 人'], '发送记录多了一条');
    await shot('inbox');
    ok((await as('user-b', 'bootstrap')).data.inbox.some((m) => m.title === '中奖通知' && m.content === prize), '会员下次打开小程序时弹出来');

    // 同一条再点一次发送：谁都不会收到第二条
    page.once('dialog', (d) => d.accept());
    await page.click('#ib-send');
    await resultHas('之前已经发过');
    eq(await page.textContent('#ib-result'), '发好了。4 个会员编号和 2 个手机号里对上 3 位会员，都会收到（其中 3 位之前已经发过这条，没有再发）。没找到的会员编号 1 个：999999。这些没有发。', '重发的结果说清楚');
    eq(mailOf('user-b', prize).length, 1, '还是只有一条');

    // 改了内容是另一条消息；写进去了但响应丢了，再点一次用的是同一个编号，不会收到两条
    const moved = '领奖地点改到二楼服务台。';
    cloud.state.now += 60 * 1000; // 隔一分钟再发，发送记录才分得出先后
    await page.fill('#ib-content', moved);
    lostResponse.adminSendInbox = 1;
    page.once('dialog', (d) => d.accept());
    await page.click('#ib-send');
    await expectToast('网络异常，请稍后再试', '响应丢了有提示');
    ok(await page.isEnabled('#ib-send'), '失败后可以再点');
    page.once('dialog', (d) => d.accept());
    await page.click('#ib-send');
    await resultHas('之前已经发过');
    eq(['user-a', 'user-b', P1].map((id) => mailOf(id, moved).length), [1, 1, 1], '断网重试后每人还是一条');
    await page.waitForFunction(() => document.querySelectorAll('#ib-rows tr').length === 2);
    eq(await page.$$eval('#ib-rows tr:first-child td', (tds) => tds.slice(2).map((td) => td.textContent)), [moved, '3 人', '0 人'], '新的一条排在前面');

    // 超过 200 个分批交
    const sendCalls = () => requests.filter((p) => p.action === 'adminSendInbox').length;
    const callsBefore = sendCalls();
    await page.fill('#ib-nos', Array.from({ length: 250 }, (v, i) => String(500001 + i)).join('\n'));
    await page.click('#ib-check');
    await resultHas('位会员');
    eq(sendCalls() - callsBefore, 2, '250 个分两批查');
    const big = await page.textContent('#ib-result');
    ok(big.startsWith('250 个会员编号里对上 0 位会员。没找到的会员编号 250 个：500001、') && big.endsWith(' 等 250 个。'), '没找到的太多时只列前 20 个');
    // 只有手机号的中奖名单：一格里两个电话、分段写的、带 +86 的都认
    await page.fill('#ib-nos', '');
    await page.setInputFiles('#ib-file', { name: '电话.csv', mimeType: 'text/csv', buffer: Buffer.from('姓名,联系电话,收货地址\n张,13900005678 / 181 0000 0000,上海市某路 100 号\n李,+86 138-0000-1234,\n') });
    await noteHas('电话.csv');
    eq(await page.textContent('#ib-file-note'), '从「电话.csv」的「联系电话」列读到 3 个手机号', '按「联系电话」那一列读，地址里的数字不算');
    eq(await page.inputValue('#ib-nos'), '13900005678\n18100000000\n13800001234', '手机号统一写成 11 位');
    await page.click('#ib-check');
    await resultHas('位会员');
    eq(await page.textContent('#ib-result'), '3 个手机号里对上 2 位会员。对不上会员的手机号 1 个：18100000000。', '对不上会员的手机号列出来');
    await page.fill('#ib-nos', '');

    // ----- 礼品：建礼品、加码、发给会员、会员领取、导出名单、改名 -----
    await page.click('[data-tab="gifts"]');
    await page.waitForSelector('#gf-empty:not([hidden])');
    await page.click('#gf-new');
    await page.fill('#gf-title', '能量胶PRO 换购券');
    await page.click('#gf-save');
    await expectToast('请写怎么用', '没写怎么用不让存');
    await page.fill('#gf-note', '在店铺下单时把兑换码发给客服，换购能量胶PRO 一支。');
    await page.click('#gf-save');
    await page.waitForFunction(() => document.querySelectorAll('#gf-rows tr').length === 1);
    ok(await page.isHidden('#gf-form'), '存完收起表单');
    eq(await page.$$eval('#gf-rows tr td', (tds) => tds.slice(1, 5).map((td) => td.textContent)), ['每人不同，共 0 个，剩 0 个', '不限', '0 人', '0 人'], '列表里多了一行');
    await page.click('#gf-rows [data-op="manage"]');
    await page.waitForSelector('#gf-manage:not([hidden])');
    ok(await page.isVisible('#gf-codes-panel'), '每人不同码的礼品可以加码');
    await page.fill('#gf-codes', 'PRO-001\nPRO-002\nPRO-002');
    eq(await page.textContent('#gf-codes-count'), '认出 2 个码', '去掉重复的码');
    await page.setInputFiles('#gf-codes-file', { name: '兑换码.csv', mimeType: 'text/csv', buffer: Buffer.from('序号,兑换码,备注\n1,PRO-003,第三个\n2,PRO-002,\n') });
    await page.waitForFunction(() => document.getElementById('gf-codes-result').textContent.indexOf('兑换码.csv') >= 0);
    eq(await page.textContent('#gf-codes-count'), '认出 3 个码', '表格按「兑换码」那一列读，上面已经有的不再加');
    await page.click('#gf-codes-add');
    await page.waitForFunction(() => document.getElementById('gf-codes-result').textContent.indexOf('加了') === 0);
    eq(await page.textContent('#gf-codes-result'), '加了 3 个码。', '加码的结果');
    await page.waitForFunction(() => document.querySelector('#gf-rows tr td + td').textContent.indexOf('共 3 个') >= 0);
    ok(true, '列表里的码数跟着更新');
    // 码原样保留：123.0 和 123 是两个码，开头的单引号、中间的逗号都是码的一部分
    await page.fill('#gf-codes', "123.0\n123\n'A1,B");
    eq(await page.textContent('#gf-codes-count'), '认出 3 个码', '码不像会员编号那样被整理');
    await page.click('#gf-codes-add');
    await page.waitForFunction(() => document.getElementById('gf-codes-result').textContent.indexOf('加了 3') === 0);
    eq(cloud.col('gift_codes').map((c) => c.code).filter((c) => !/^PRO/.test(c)).sort(), ["'A1,B", '123', '123.0'], '加进去的码和填的一模一样');
    await page.waitForFunction(() => document.querySelector('#gf-rows tr td + td').textContent.indexOf('共 6 个') >= 0);
    // 发给会员：检查再发，同时留站内消息
    await page.fill('#gf-to', '100002\n13800001234\n999999');
    eq(await page.textContent('#gf-to-count'), '认出 2 个会员编号、1 个手机号', '认会员编号和手机号');
    await page.click('#gf-check');
    await page.waitForFunction(() => document.getElementById('gf-result').textContent.indexOf('位会员') >= 0);
    eq(await page.textContent('#gf-result'), '2 个会员编号和 1 个手机号里对上 2 位会员。没找到的会员编号 1 个：999999。', '检查的结果');
    ok(!cloud.state.data.gift_grants || !cloud.col('gift_grants').length, '检查不发');
    let giftAsk = '';
    page.once('dialog', (d) => { giftAsk = d.message(); d.accept(); });
    await page.click('#gf-send');
    await page.waitForFunction(() => document.getElementById('gf-result').textContent.indexOf('发好了') === 0);
    eq(giftAsk, '把「能量胶PRO 换购券」发给这 2 个会员编号和 1 个手机号？\n同时给发到的人留一条站内消息。', '发之前确认');
    eq(await page.textContent('#gf-result'), '发好了。2 个会员编号和 1 个手机号里对上 2 位会员，这次发了 2 位，给 2 位留了站内消息。没找到的会员编号 1 个：999999。这些没有发。', '发放的结果');
    const giftId = cloud.col('gifts')[0]._id;
    const giftBoot = await as('user-b', 'bootstrap');
    eq([giftBoot.data.gifts, giftBoot.data.inbox.filter((m) => m.link === 'gifts').length], [1, 1], '会员打开小程序：一份待领，一条带「去看看」的消息');
    const claimedGift = (await as('user-b', 'claimGift', { id: giftId })).data.gift;
    ok(['PRO-001', 'PRO-002', 'PRO-003', '123.0', '123', "'A1,B"].includes(claimedGift.code), '会员领到一个码');
    // 换一条消息再发给同样的人：已经有的不再发
    await page.fill('#gf-msg-title', '礼品提醒');
    page.once('dialog', (d) => d.accept());
    await page.click('#gf-send');
    await page.waitForFunction(() => document.getElementById('gf-result').textContent.indexOf('之前已经有这份礼品') >= 0);
    eq(cloud.col('gift_grants').length, 2, '没有多发');
    await page.waitForFunction(() => document.querySelector('#gf-rows tr').textContent.indexOf('1 人') >= 0);
    eq(await page.$$eval('#gf-rows tr td', (tds) => tds.slice(1, 5).map((td) => td.textContent)), ['每人不同，共 6 个，剩 5 个', '不限', '2 人', '1 人'], '列表：发了 2 人，领了 1 人，码剩 5 个');
    // 导出名单
    const giftDownload = page.waitForEvent('download');
    await page.click('#gf-rows [data-op="export"]');
    const giftCsv = fs.readFileSync(await (await giftDownload).path(), 'utf8');
    ok(giftCsv.includes('会员编号') && giftCsv.includes('100002') && giftCsv.includes(claimedGift.code) && giftCsv.includes('已领') && giftCsv.includes('没领'), '导出的名单里有谁领了、领到哪个码');
    // 改名；有人领了以后不能改码的方式
    await page.click('#gf-rows [data-op="edit"]');
    ok(await page.isDisabled('#gf-mode [data-mode="shared"]'), '有人领了以后不能改码的方式');
    await page.fill('#gf-title', '能量胶PRO 换购券 12 月');
    await page.click('#gf-save');
    await page.waitForFunction(() => document.querySelector('#gf-rows tr .cell-title__name').textContent === '能量胶PRO 换购券 12 月');
    eq(await page.textContent('#gf-issue-name'), '能量胶PRO 换购券 12 月', '下面的发放面板跟着改名');
    // 所有人同一个码的礼品：不用加码（隔一分钟建，列表里排在前面）
    cloud.state.now += 60 * 1000;
    await page.click('#gf-new');
    await page.fill('#gf-title', '通用券');
    await page.fill('#gf-note', '下单时填写兑换码。');
    await page.click('#gf-mode [data-mode="shared"]');
    await page.click('#gf-save');
    await expectToast('请填大家共用的码', '没填共用的码不让存');
    await page.fill('#gf-shared', 'SPORTSIX2026');
    await page.click('#gf-save');
    await page.waitForFunction(() => document.querySelectorAll('#gf-rows tr').length === 2);
    await page.click('#gf-rows tr:first-child [data-op="manage"]');
    await page.waitForFunction(() => document.getElementById('gf-issue-name').textContent === '通用券');
    ok(await page.isHidden('#gf-codes-panel'), '同一个码的礼品没有加码那一块');
    await shot('gifts');

    // ----- 文字和图片：搜字、改字、方括号检查、两个人同时改、恢复原文、换图 -----
    // 原图从云存储读：测试里用仓库里的 assets/ 代替
    await page.route('https://636c-*/**', (route) => {
      const file = path.resolve(__dirname, '..', decodeURIComponent(new URL(route.request().url()).pathname.slice(1)));
      if (fs.existsSync(file)) route.fulfill({ body: fs.readFileSync(file) }); else route.fulfill({ status: 404, body: '' });
    });
    const HEAD = 'home.hero.headline.0';
    const contentDoc = () => (cloud.state.data.settings || []).find((d) => d._id === 'content');
    await page.click('[data-tab="content"]');
    await page.waitForSelector('#ct-rows tr');
    const rowIs = (key) => page.waitForFunction((k) => { const rows = document.querySelectorAll('#ct-rows tr'); return rows.length === 1 && rows[0].getAttribute('data-key') === k; }, key);
    await page.fill('#ct-q', '前往购买');
    await rowIs('shop.card.body');
    eq(await page.textContent('#ct-rows tr .ct-where'), '购买入口 · 首页卡片待品牌方确认', '标着待品牌方确认的，位置后面写着');
    await page.fill('#ct-q', '缓释供能');
    await rowIs(HEAD);
    eq(await page.textContent('#ct-rows tr .ct-where'), '首页 · 首屏', '搜到首屏主句，标着在哪');
    await page.click('#ct-rows tr [data-op="edit"]');
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'ct-edit'), '点「改」光标落在输入框里');
    await page.fill('#ct-edit', '平稳供能');
    await page.click('#ct-rows [data-op="save"]');
    await expectToast('保存好了，用户下次打开小程序就能看到', '改字');
    eq(contentDoc().texts.map((t) => [t.key, t.text]), [[HEAD, '平稳供能']], '云端存上了');
    eq((await as('user-b', 'bootstrap')).data.content.texts.map((t) => t.text), ['平稳供能'], '小程序打开时拿到');
    await page.fill('#ct-q', '平稳供能');
    await page.waitForFunction(() => document.querySelector('#ct-rows tr .chip--on'));
    ok((await page.textContent('#ct-rows tr .ct-text')).indexOf('原文：缓释供能') > 0, '改过的标「已改」，下面写着原文');
    // 方括号要原样留着
    const onlyRow = (key) => page.waitForFunction((k) => { const rows = document.querySelectorAll('#ct-rows tr'); return rows.length === 1 && rows[0].getAttribute('data-key') === k; }, key);
    await page.fill('#ct-q', '报名需要 [积分]');
    await onlyRow('events.detail.signupNote.cost');
    await page.click('#ct-rows tr [data-op="edit"]');
    await page.fill('#ct-edit', '报名需要积分');
    await page.click('#ct-rows [data-op="save"]');
    await page.waitForFunction(() => document.getElementById('ct-edit-error').textContent.length > 0);
    ok((await page.textContent('#ct-edit-error')).indexOf('方括号要原样留着：[积分]') === 0, '删了方括号当场提示');
    await page.click('#ct-rows [data-op="cancel"]');
    // 别人刚改过：不盖掉，重新读取
    await as('user-a', 'adminSaveText', { key: HEAD, text: '别人改的', prev: '平稳供能' });
    await page.fill('#ct-q', '缓释供能');
    await onlyRow(HEAD);
    await page.click('#ct-rows tr [data-op="edit"]');
    await page.fill('#ct-edit', '第三版');
    await page.press('#ct-edit', 'Enter');
    await expectToast('别人刚改过这一句，已经重新读取，请再看一下', '两个人同时改');
    await page.waitForFunction(() => document.querySelector('#ct-rows tr .ct-text').textContent.indexOf('别人改的') === 0);
    eq(contentDoc().texts[0].text, '别人改的', '没有盖掉别人改的');
    // 正在改这一句时，别人又改了它；这边恢复另一句，列表跟着刷新成最新的。保存这一句时还是要拿开始改时看到的去比
    const OTHER = 'home.hero.headline.1';
    await as('user-a', 'adminSaveText', { key: OTHER, text: '另一句改过', prev: null });
    await page.click('[data-tab="privacy"]');
    await page.click('[data-tab="content"]');
    await page.fill('#ct-q', '');
    await page.selectOption('#ct-filter', 'changed');
    await page.waitForFunction(() => document.querySelectorAll('#ct-rows tr').length === 2);
    await page.click('#ct-rows tr[data-key="' + HEAD + '"] [data-op="edit"]');
    await page.fill('#ct-edit', '我这边的版本');
    await as('user-a', 'adminSaveText', { key: HEAD, text: '第二个人又改了', prev: '别人改的' });
    page.once('dialog', (d) => d.accept());
    await page.click('#ct-rows tr[data-key="' + OTHER + '"] [data-op="reset"]');
    await expectToast('改回原文了', '改着一句时恢复另一句');
    ok(await page.$('#ct-edit'), '恢复另一句不打断正在改的这一句');
    await page.click('#ct-rows tr[data-key="' + HEAD + '"] [data-op="save"]');
    await expectToast('别人刚改过这一句，已经重新读取，请再看一下', '列表刷新过也按开始改时看到的比');
    eq(contentDoc().texts.map((t) => t.text), ['第二个人又改了'], '没有盖掉别人在这期间改的');
    await page.selectOption('#ct-filter', '');
    // 只看改过的
    await page.fill('#ct-q', '');
    await page.selectOption('#ct-filter', 'changed');
    await page.waitForFunction(() => document.querySelectorAll('#ct-rows tr').length === 1);
    ok(true, '「改过的」只列改过的那一句');
    await shot('content-texts');
    page.once('dialog', (d) => d.accept());
    await page.click('#ct-rows tr [data-op="reset"]');
    await expectToast('改回原文了', '恢复原文');
    eq(contentDoc().texts, [], '恢复后云端这条没了');
    await page.waitForSelector('#ct-empty:not([hidden])');
    await page.selectOption('#ct-filter', '');
    // 换图：产品图换一张同比例的 PNG，原样传上去
    await page.click('#ct-mode [data-mode="images"]');
    const GRAPE = 'assets/product/energy-gel-grape-v2.png';
    const card = '[data-path="' + GRAPE + '"]';
    await page.waitForSelector(card);
    const peach = fs.readFileSync(path.resolve(__dirname, '../assets/product/energy-gel-peach-v2.png'));
    let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(card + ' [data-op="pick"]')]);
    await chooser.setFiles({ name: 'pack.png', mimeType: 'image/png', buffer: peach });
    await page.waitForFunction((c) => document.querySelector(c).textContent.indexOf('还没保存') >= 0, card);
    eq(await page.$$eval(card + ' .hint--bad', (n) => n.length), 0, '同比例的 PNG 没有提醒');
    await page.click(card + ' [data-op="save"]');
    await expectToast('换好了，用户下次打开小程序就能看到', '换图');
    const swapped = contentDoc().images[0];
    ok(swapped.path === GRAPE && /^assets\/custom\/[0-9a-f]{24}\.png$/.test(swapped.file), '云端记下新图');
    ok(Buffer.compare(cloud.state.files['cloud://mock-env/' + swapped.file], peach) === 0, '没压过的图原样传上去');
    await page.waitForFunction((c) => document.querySelector(c).textContent.indexOf('现在用的这张') >= 0, card);
    // 比例不一样、不是透明底的照片：重新压成 PNG，并提醒
    [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(card + ' [data-op="pick"]')]);
    await chooser.setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(path.resolve(__dirname, '../assets/photos/web/trail-sunset.jpg')) });
    await page.waitForFunction((c) => document.querySelector(c).textContent.indexOf('还没保存') >= 0, card);
    const warns = await page.$$eval(card + ' .hint--bad', (n) => n.map((x) => x.textContent));
    ok(warns.some((w) => w.indexOf('比例和原图不一样') === 0) && warns.some((w) => w.indexOf('透明底') > 0), '比例不对、不是透明底：提醒');
    ok(await page.$eval(card + ' img[alt="换成这张"]', (im) => im.src.indexOf('data:image/png;base64,') === 0), '照片换到产品图上，存成 PNG');
    await shot('content-images');
    await page.click(card + ' [data-op="cancel"]');
    await page.waitForFunction((c) => document.querySelector(c).textContent.indexOf('还没保存') < 0, card);
    eq(contentDoc().images[0].file, swapped.file, '取消了就没换');
    page.once('dialog', (d) => d.accept());
    await page.click(card + ' [data-op="reset"]');
    await expectToast('换回原图了', '恢复原图');
    eq(contentDoc().images, [], '恢复后云端这条没了');
    await page.click('#ct-mode [data-mode="texts"]');

    // ----- 退出登录 -----
    await page.click('#logout');
    await page.waitForSelector('#view-login:not([hidden])');
    ok(cloud.col('admin_web').filter((d) => d.kind === 'session').every((d) => d.expiresAt === 0), '退出登录后凭证在云端作废');

    eq(errors, [], '页面没有脚本报错');
  } finally {
    await browser.close();
    server.close();
  }
  console.log('电脑端后台测试通过：' + n + ' 项');
})().catch((e) => { console.error(e); process.exit(1); });
