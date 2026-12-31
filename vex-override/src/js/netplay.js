// 局域网联机（房主跑物理，客机只发输入、收位姿）
// ---------------------------------------------------------------
// 传输：启动器（tools/serve.mjs）里的 /lan WebSocket。房间号 4 位，一个房主 + 一个客机。
//   房主：本地物理 Worker 照常跑，每个 tick 把「醒着且位姿有变化」的紧凑快照原样转发给客机；
//         客机的输入写进 P2 的输入区（input2），所以客机开的是物理世界里的 1 号车。
//   客机：不创建物理 Worker（PhysicsProxy 的 remote 模式），渲染完全按房主发来的快照插值；
//         自己的输入每 60 次 / 秒发给房主，计分 / 阶段 / 生成消失等事件由房主转发。
// 进入方式：主菜单「局域网联机」建房 / 输房间号，页面会带上 ?lan=host|join&room=XXXX 重新加载。
//
// 依赖：js/ui.js、js/i18n.js、js/physics.js
VEX.define("js/netplay.js", ["js/ui.js", "js/i18n.js", "js/physics.js"], function () {
'use strict';
const { el, tx, modal } = VEX.req("js/ui.js");
const { t, addStrings, onLangChange } = VEX.req("js/i18n.js");
const { SNAP } = VEX.req("js/physics.js");

const WS_PATH = '/lan';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // 去掉容易看错的 I / O / 0 / 1
const ROOM_LEN = 4;

addStrings({
  zh: {
    'menu.lan': '联机对战', 'menu.lanD': 'Online · 邀请码互联网联机 / 局域网',
    'lan.title': '联机对战', 'lan.section': '局域网（启动器）', 'lan.intro': '两台电脑连同一个 Wi-Fi，房主用启动器打开：一台「创建房间」，另一台打开房主给的链接或输入房间号。',
    'p2p.section': '互联网联机（邀请码）', 'p2p.sectionD': '不用服务器、不用同一个网络：房主生成邀请码发给对方，对方发回一个回应码，粘贴后直连。房主的电脑跑物理。',
    'p2p.host': '创建房间（生成邀请码）', 'p2p.join': '我有邀请码',
    'p2p.title': '互联网联机', 'p2p.introHost': '你是房主。把邀请码发给对方（微信 / QQ 都行），等对方发回回应码，粘贴到下面点「连接」。这个页面别关。',
    'p2p.introGuest': '把房主发来的邀请码粘贴到下面，生成回应码后发回给房主。房主粘贴后就连上了。',
    'p2p.step1Host': '① 把这个邀请码发给对方', 'p2p.step2Host': '② 粘贴对方发回的回应码',
    'p2p.step1Guest': '① 粘贴房主的邀请码', 'p2p.step2Guest': '② 把这个回应码发回给房主',
    'p2p.pasteAnswerPh': '回应码以 VEXA- 开头', 'p2p.pasteOfferPh': '邀请码以 VEXO- 开头',
    'p2p.copy': '复制', 'p2p.connect': '连接', 'p2p.makeAnswer': '生成回应码',
    'p2p.makingOffer': '正在生成邀请码（探测网络，最多 5 秒）…', 'p2p.sendOffer': '邀请码好了，复制发给对方。',
    'p2p.makingAnswer': '正在生成回应码…', 'p2p.sendAnswer': '回应码好了，复制发回给房主，等房主粘贴。',
    'p2p.waitOffer': '等你粘贴邀请码。', 'p2p.connecting': '正在打通连接…',
    'p2p.needAnswer': '先粘贴对方的回应码。', 'p2p.needOffer': '先粘贴房主的邀请码。',
    'p2p.err.bad': '这串码不完整或复制错了，整段重新复制一遍。', 'p2p.err.notOffer': '这是回应码，不是邀请码。要粘贴的是房主发来的 VEXO- 开头的码。',
    'p2p.err.notAnswer': '这是邀请码，不是回应码。要粘贴的是对方发回的 VEXA- 开头的码。',
    'p2p.err.failed': '打不通：两边的网络之间建不起直连（常见于手机热点、校园网 / 公司网）。换一边当房主，或换个网络再试。',
    'p2p.err.timeout': '连接超时：确认双方的码都是最新的一对；还不行就换个网络再试。',
    'p2p.err.rtc': '这个浏览器建不了 WebRTC 连接，换 Chrome / Edge 试试。',
    'p2p.hint': '每次建房的邀请码只能用一次。连上以后可以用电脑键盘或手柄，各自看自己那辆车的视角。',
    'lan.hostTab': '创建房间', 'lan.joinTab': '加入房间',
    'lan.alliance': '你（房主）的队伍', 'lan.create': '创建房间', 'lan.joinPh': '输入 4 位房间号', 'lan.join': '加入',
    'lan.needServer': '联机需要用启动器 / 本地服务器打开（双击 index.html 的 file:// 模式不能联机）。',
    'lan.needRoom': '请输入房间号。',
    'lan.lobbyTitle': '局域网联机', 'lan.room': '房间号', 'lan.link': '队友打开这个链接', 'lan.copy': '复制链接', 'lan.copied': '已复制',
    'lan.connecting': '正在连接服务器…', 'lan.waiting': '等待队友加入…', 'lan.joined': '队友已加入，正在开始…',
    'lan.guestWaiting': '已连上房主，等待开始…', 'lan.guestConnecting': '正在加入房间…', 'lan.waitHost': '正在等待房主…',
    'lan.youAre': '你是 {a}', 'lan.guestIs': '队友是 {a}',
    'lan.cancel': '取消并返回主菜单', 'lan.leave': '退出联机',
    'lan.err.roomTaken': '这个房间号已经被占用了，换一个。', 'lan.err.roomFull': '房间已满（最多两个人）。',
    'lan.err.badRoom': '房间号不对。', 'lan.err.connFail': '连接不上联机服务器，确认房主还开着模拟器、地址和房间号没输错。',
    'lan.err.noServer': '没有连上联机服务器。',
    'lan.peerLeft': '对方断开了连接。', 'lan.hostLeft': '房主断开了连接。',
    'lan.needServerShort': '需要用本地服务器打开才能联机。',
    'lan.hint': '提示：房主的电脑要开着启动器的黑色窗口，两台电脑连同一个 Wi-Fi。Windows 防火墙第一次可能会问，选「允许」。',
    'lan.startHint': '队友加入后自动开始：你开 0 号车，队友开 1 号车。计时模式、无自动阶段。',
    'lan.net.udp': 'UDP 直连', 'lan.net.tcp': 'WebSocket', 'lan.net.rtt': '延迟 {v}ms', 'lan.net.jit': '抖动 {v}ms', 'lan.net.loss': '丢包 {v}%', 'lan.net.buf': '缓冲 {v}ms',
    'lan.net.tcpTip': '没建起 UDP 直连（可能是路由器挡了组播），用的是 WebSocket：丢包时会卡一下',
    'lan.found': '局域网里的房间', 'lan.foundNone': '还没发现房间（房主要用启动器打开，和你连同一个 Wi-Fi）', 'lan.joinThis': '加入', 'lan.thisPc': '本机',
  },
  en: {
    'menu.lan': 'Online Versus', 'menu.lanD': 'Invite code over the internet / LAN',
    'lan.title': 'Online Versus', 'lan.section': 'LAN (launcher)', 'lan.intro': 'Two computers on the same Wi-Fi with the host using the launcher: one creates a room, the other opens the host\'s link or types the room code.',
    'p2p.section': 'Internet (invite code)', 'p2p.sectionD': 'No server and no shared network needed: the host sends an invite code, the other player sends back a reply code, then you connect directly. The host\'s computer runs the physics.',
    'p2p.host': 'Create room (invite code)', 'p2p.join': 'I have an invite code',
    'p2p.title': 'Internet Versus', 'p2p.introHost': 'You are the host. Send the invite code to the other player, wait for their reply code, paste it below and press Connect. Keep this page open.',
    'p2p.introGuest': 'Paste the host\'s invite code below, generate a reply code and send it back. You connect once the host pastes it.',
    'p2p.step1Host': '1. Send this invite code', 'p2p.step2Host': '2. Paste the reply code',
    'p2p.step1Guest': '1. Paste the host\'s invite code', 'p2p.step2Guest': '2. Send this reply code back',
    'p2p.pasteAnswerPh': 'Reply codes start with VEXA-', 'p2p.pasteOfferPh': 'Invite codes start with VEXO-',
    'p2p.copy': 'Copy', 'p2p.connect': 'Connect', 'p2p.makeAnswer': 'Make reply code',
    'p2p.makingOffer': 'Making the invite code (probing the network, up to 5 s)…', 'p2p.sendOffer': 'Invite code ready. Copy it and send it.',
    'p2p.makingAnswer': 'Making the reply code…', 'p2p.sendAnswer': 'Reply code ready. Send it to the host and wait.',
    'p2p.waitOffer': 'Paste the invite code.', 'p2p.connecting': 'Connecting…',
    'p2p.needAnswer': 'Paste the reply code first.', 'p2p.needOffer': 'Paste the invite code first.',
    'p2p.err.bad': 'This code is incomplete or garbled. Copy the whole thing again.', 'p2p.err.notOffer': 'That is a reply code. Paste the host\'s VEXO- code.',
    'p2p.err.notAnswer': 'That is an invite code. Paste the VEXA- code the other player sent back.',
    'p2p.err.failed': 'Could not connect: the two networks cannot reach each other directly (common on phone hotspots and school / office networks). Swap host roles or try another network.',
    'p2p.err.timeout': 'Timed out. Make sure both codes are the latest pair, or try another network.',
    'p2p.err.rtc': 'This browser cannot create a WebRTC connection. Try Chrome or Edge.',
    'p2p.hint': 'Each invite code works once. After connecting, use keyboard or gamepad; each player sees their own robot.',
    'lan.hostTab': 'Create room', 'lan.joinTab': 'Join room',
    'lan.alliance': 'Your (host) alliance', 'lan.create': 'Create room', 'lan.joinPh': '4-digit room code', 'lan.join': 'Join',
    'lan.needServer': 'LAN play needs the launcher / local server (the file:// double-click mode cannot connect).',
    'lan.needRoom': 'Enter a room code.',
    'lan.lobbyTitle': 'LAN Versus', 'lan.room': 'Room code', 'lan.link': 'Your teammate opens this link', 'lan.copy': 'Copy link', 'lan.copied': 'Copied',
    'lan.connecting': 'Connecting to server…', 'lan.waiting': 'Waiting for your teammate…', 'lan.joined': 'Teammate joined, starting…',
    'lan.guestWaiting': 'Connected, waiting for the host to start…', 'lan.guestConnecting': 'Joining the room…', 'lan.waitHost': 'Waiting for the host…',
    'lan.youAre': 'You are {a}', 'lan.guestIs': 'Teammate is {a}',
    'lan.cancel': 'Cancel and back to menu', 'lan.leave': 'Leave LAN',
    'lan.err.roomTaken': 'That room code is already taken. Pick another.', 'lan.err.roomFull': 'The room is full (two players max).',
    'lan.err.badRoom': 'Wrong room code.', 'lan.err.connFail': 'Cannot reach the LAN server. Make sure the host still has the launcher open and the address / room code are correct.',
    'lan.err.noServer': 'Not connected to the LAN server.',
    'lan.peerLeft': 'Your opponent disconnected.', 'lan.hostLeft': 'The host disconnected.',
    'lan.needServerShort': 'Open the simulator through the local server to play on LAN.',
    'lan.hint': 'Tip: the host\'s launcher window must stay open, and both computers must be on the same Wi-Fi. Windows Firewall may ask the first time — choose Allow.',
    'lan.startHint': 'Starts automatically when your teammate joins: you drive robot 0, they drive robot 1. Timed match, no autonomous.',
    'lan.net.udp': 'UDP direct', 'lan.net.tcp': 'WebSocket', 'lan.net.rtt': 'ping {v}ms', 'lan.net.jit': 'jitter {v}ms', 'lan.net.loss': 'loss {v}%', 'lan.net.buf': 'buffer {v}ms',
    'lan.net.tcpTip': 'No UDP direct link (the router may block multicast); using WebSocket, so packet loss causes short hitches',
    'lan.found': 'Rooms on this network', 'lan.foundNone': 'No rooms found yet (the host must use the launcher and be on the same Wi-Fi)', 'lan.joinThis': 'Join', 'lan.thisPc': 'this PC',
  },
});

// ---------- 房间号 / 链接 ----------
function newRoomCode() {
  const a = new Uint8Array(ROOM_LEN);
  if (self.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
  else for (let i = 0; i < ROOM_LEN; i++) a[i] = (Math.random() * 256) | 0;
  let s = '';
  for (let i = 0; i < ROOM_LEN; i++) s += ROOM_ALPHABET[a[i] % ROOM_ALPHABET.length];
  return s;
}

function cleanRoom(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

/** ?lan=host|join&room=XXXX&alliance=red|blue */
function lanParams(search = location.search) {
  const q = new URLSearchParams(search);
  const lan = q.get('lan');
  if (lan !== 'host' && lan !== 'join') return null;
  const a = q.get('alliance');
  // server：联机服务器（房主电脑）的 host:port —— 启动器里点「加入」时，页面用自己电脑上的（加载快），只把联机连到房主那台
  const sv = String(q.get('server') || '').trim();
  const server = /^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(sv) ? sv : null;
  // home：退出联机后回到哪（启动器页面）；只接受同源的相对路径或 http(s) 地址
  const hm = String(q.get('home') || '');
  const home = /^(\/|https?:\/\/)/.test(hm) ? hm : null;
  return { role: lan, room: cleanRoom(q.get('room')), alliance: a === 'blue' ? 'blue' : a === 'red' ? 'red' : null, server, home, p2p: q.get('p2p') === '1' };
}

function lanLink(room, base) {
  const root = (base || location.origin + location.pathname).replace(/[?#].*$/, '');
  return root + '?lan=join&room=' + encodeURIComponent(room);
}

/** 房间链接优先用服务器报的局域网地址（127.0.0.1 队友打不开）；拿不到就退回当前 origin。 */
async function lanInfo() {
  try {
    const res = await fetch('/lan-info', { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    if (res.ok) return await res.json();
  } catch (e) { /* file:// 或不是本项目服务器 */ }
  return null;
}

// ---------- 传输层（低延迟）----------
// WebSocket 走的是 TCP：Wi-Fi 上丢一个包，后面所有包都要等它重传（队头阻塞），画面会整段卡住 100–300ms。
// 所以位姿快照和输入改走 WebRTC DataChannel 的「不排序、不重传」模式（底层是 UDP）：丢了就丢了，下一个包立刻接上。
//   - 信令（offer / answer / ICE）借现有的 /lan WebSocket 转发；局域网里不需要 STUN（iceServers 为空，只用本机地址）。
//   - 连不上（比如路由器挡了组播导致 .local 地址解析不了）就自动退回 WebSocket，功能不变，只是丢包时会卡一下。
// 快照不能简单丢：Worker 只发「这一帧有变化」的刚体，丢一个包，那一帧动完停下的刚体就永远停在旧位置。
//   → 房主维护每个刚体的最新位姿和「最后一次变化的时间」，每个包都带上【最近 150ms 内动过的所有刚体】
//     + 轮流补发几个静止刚体（约 0.1 秒把全场刷一遍），丢包后下一个包就能补齐。
//   → 头部空位里写「这一局的编号」和「包序号」：旧的一局 / 乱序到达的旧包直接丢掉。
// 输入：每帧发绝对状态（左右轮、升降…… + 按下次数计数），本来就不怕丢；带序号，房主丢掉乱序的旧包。
const H_EPOCH = SNAP.HEADER - 4;            // 快照头部第 60 位：这一局的编号（房主每次开局 +1）
const H_SEQ = SNAP.HEADER - 3;              // 第 61 位：包序号
const H_INPUT_ACK = SNAP.HEADER - 2;        // 第 62 位：房主已经应用的客机输入序号（客机本地预测用）
const REDUNDANT_S = 0.15;                   // 每个包重复带上最近 150ms 内动过的刚体
const REFRESH_PER_PACKET = 8;               // 每个包再轮流补发几个静止的刚体
const MAX_BODIES_PER_PACKET = 120;
const DC_MAX_BUFFERED = 64 * 1024;          // DataChannel 积压超过这么多就先不发（别让包在发送队列里排队变旧）
const INPUT_FIELDS_NET = ['left', 'right', 'lift', 'armL', 'armR', 'clawToggleCount', 'clawOpenCount', 'clawCloseCount', 'clawSoftCount',
  'loadMode', 'loadModeSeq', 'uprightCount', 'uprightElsCount', 'continueCount', 'driveMode'];
const RTC_TIMEOUT_MS = 10000;

/**
 * 房主端的快照打包器。add(f, n)：Worker 的每个快照；build(redundant)：生成要发的包（Float32Array）。
 * redundant = false（WebSocket，可靠传输）时只带这一帧有变化的刚体，和原来一样省流量。
 */
function createSnapPacker(maxBodies) {
  const pose = new Float32Array(maxBodies * 7);
  const lastDirty = new Float64Array(maxBodies).fill(-1e9);
  const known = new Uint8Array(maxBodies);
  const knownList = [];
  const header = new Float32Array(SNAP.HEADER);
  const fresh = [];                         // 这一帧有变化的 id
  const pick = new Uint8Array(maxBodies);
  const list = [];
  let rr = 0, seq = 0, epoch = 0, simNow = 0, ack = 0;
  return {
    reset(ep) {
      lastDirty.fill(-1e9); known.fill(0); knownList.length = 0; rr = 0; epoch = ep; fresh.length = 0; ack = 0;
    },
    setAck(a) { ack = a | 0; },
    forget(ids) {
      for (const id of ids) {
        if (id < 0 || id >= maxBodies || !known[id]) continue;
        known[id] = 0; lastDirty[id] = -1e9;
        const k = knownList.indexOf(id);
        if (k >= 0) knownList.splice(k, 1);
      }
    },
    add(f, n) {
      header.set(f.subarray(0, SNAP.HEADER));
      simNow = f[SNAP.SIM_HI] + f[SNAP.SIM_LO];
      let o = SNAP.HEADER;
      for (let i = 0; i < n; i++, o += SNAP.STRIDE) {
        const id = f[o] | 0;
        if (id < 0 || id >= maxBodies) continue;
        pose.set(f.subarray(o + 1, o + 8), id * 7);
        lastDirty[id] = simNow;
        if (!known[id]) { known[id] = 1; knownList.push(id); }
        fresh.push(id);
      }
    },
    build(redundant) {
      list.length = 0;
      if (!redundant) { for (const id of fresh) if (!pick[id]) { pick[id] = 1; list.push(id); } }
      else {
        for (const id of knownList) if (simNow - lastDirty[id] <= REDUNDANT_S && !pick[id]) { pick[id] = 1; list.push(id); }
        // 轮流补发静止的刚体（中途丢过包 / 开局那个全量包丢了也能在 0.1 秒左右补齐）
        const N = knownList.length;
        for (let k = 0, added = 0; k < N && added < REFRESH_PER_PACKET; k++) {
          rr = (rr + 1) % N;
          const id = knownList[rr];
          if (!pick[id]) { pick[id] = 1; list.push(id); added++; }
        }
      }
      fresh.length = 0;
      const cnt = Math.min(list.length, MAX_BODIES_PER_PACKET);
      const out = new Float32Array(SNAP.HEADER + cnt * SNAP.STRIDE);
      out.set(header);
      out[SNAP.COUNT] = cnt;
      out[H_EPOCH] = epoch;
      out[H_SEQ] = ++seq;
      out[H_INPUT_ACK] = ack;
      let o = SNAP.HEADER;
      for (let i = 0; i < list.length; i++) {
        const id = list[i];
        pick[id] = 0;
        if (i >= cnt) continue;
        out[o] = id;
        out.set(pose.subarray(id * 7, id * 7 + 7), o + 1);
        o += SNAP.STRIDE;
      }
      return out;
    },
    get knownCount() { return knownList.length; },
  };
}

/** 客机输入 → 二进制包：[序号, 13 个字段] */
function encodeInput(s, seq) {
  const a = new Float32Array(1 + INPUT_FIELDS_NET.length);
  a[0] = seq;
  for (let i = 0; i < INPUT_FIELDS_NET.length; i++) a[i + 1] = +s[INPUT_FIELDS_NET[i]] || 0;
  return a;
}
function decodeInput(a) {
  const s = {};
  for (let i = 0; i < INPUT_FIELDS_NET.length; i++) s[INPUT_FIELDS_NET[i]] = a[i + 1];
  return s;
}

// ---------- 客户端 ----------
/**
 * 一个房间里的连接。opts：
 *   role 'host' | 'guest'、room、server（可选：联机服务器 host:port，默认就是当前页面的服务器）、maxBodies
 *   onStatus(kind, vars)     —— 'open' | 'joined' | 'closed' | 'error'
 *   onPeer(event)            —— 'joined' | 'left'
 *   onStart({setup, ready, score})  —— 客机收到房主开赛
 *   onSnapshot(Float32Array)        —— 客机收到位姿（已经过滤掉旧一局 / 乱序的包）
 *   onEvent(msg)                    —— 客机收到房主转发的 Worker 事件
 *   onInput(state)                  —— 房主收到客机输入
 *   onControl(msg)                  —— 房主收到客机控制消息
 *   onNetStats(stats)               —— 连接质量（约每秒一次）：{ transport: 'udp'|'tcp', rtt, jitter, loss }
 */
function createLanClient(opts) {
  const c = {
    role: opts.role, room: cleanRoom(opts.room),
    ws: null, started: false, peerPresent: false, closed: false, manual: false,
    onStatus: opts.onStatus || (() => {}),
    onPeer: opts.onPeer || (() => {}),
    onStart: opts.onStart || (() => {}),
    onSnapshot: opts.onSnapshot || (() => {}),
    onEvent: opts.onEvent || (() => {}),
    onInput: opts.onInput || (() => {}),
    onControl: opts.onControl || (() => {}),
    onNetStats: opts.onNetStats || (() => {}),
    _inT: 0,
    lastAck: 0,                       // 客机：房主在最新快照里确认已应用的输入序号
  };
  const packer = c.role === 'host' ? createSnapPacker(opts.maxBodies || 256) : null;
  let epoch = 0;                    // 房主：这一局的编号；客机：当前接受的编号
  let lastSeq = 0, recv = 0, lost = 0;
  let inSeq = 0, lastInSeq = 0;
  // 房主：输入序号的两步确认 —— 收到包只记 pending，写进物理缓冲后的下一个快照才回执 applied，
  // 否则客机会以为「主机已经用上了」而少重放一拍。
  let pendingAck = 0, appliedAck = 0;
  // 客机：最近发过的输入（本地预测重放未确认的输入用）；lastAck 来自房主快照头部
  const inputLog = [];
  c.inputLog = inputLog;            // 主线程（js/prediction.js）读的是同一个数组
  // 连接质量
  let rtt = null, jitter = 0;
  let pc = null, dc = null, rtcTimer = 0, rtcTried = false, pendingCands = [];
  const fast = () => dc && dc.readyState === 'open';

  c.connect = () => {
    if (opts.link) { connectLink(opts.link); return; }
    if (location.protocol === 'file:' && !opts.server) { c.onStatus('error', { key: 'lan.needServer' }); return; }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try { ws = new WebSocket(proto + '//' + (opts.server || location.host) + WS_PATH); } catch (e) { c.onStatus('error', { key: 'lan.err.connFail' }); return; }
    c.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      c.onStatus('open');
      ws.send(JSON.stringify({ t: 'join', role: c.role, room: c.room, alliance: opts.alliance || null }));
    };
    ws.onmessage = (e) => onMessage(e.data, false);
    ws.onerror = () => c.onStatus('error', { key: 'lan.err.connFail' });
    ws.onclose = () => {
      c.closed = true; c.started = false; c.peerPresent = false;
      closeRtc();
      if (!c.manual) c.onStatus('closed');
    };
  };

  // 互联网联机：邀请码握手已经建好 WebRTC 连接（createP2PLink），可靠通道顶替 WebSocket，不可靠通道就是 UDP 快道
  function connectLink(link) {
    const ws = relSocket(link);
    c.ws = ws;
    bindDc(link.fast);
    ws.onmessage = (e) => onMessage(e.data, false);
    ws.onclose = () => {
      if (c.closed) return;
      c.closed = true; c.started = false; c.peerPresent = false;
      closeRtc(); link.close();
      if (!c.manual) c.onStatus('closed');
    };
    c.onStatus('open');
    onMessage(JSON.stringify({ t: 'joined', role: c.role, room: c.room, peer: true }), false);
  }

  // ---------- WebRTC（UDP）----------
  function closeRtc() {
    clearTimeout(rtcTimer);
    if (dc) { try { dc.close(); } catch (e) { /* 忽略 */ } }
    if (pc) { try { pc.close(); } catch (e) { /* 忽略 */ } }
    dc = null; pc = null; pendingCands = [];
  }
  function newPc() {
    closeRtc();
    if (typeof RTCPeerConnection === 'undefined') return null;
    pc = new RTCPeerConnection({ iceServers: [] });
    pc.onicecandidate = (e) => { if (e.candidate) sendRaw({ t: 'rtc', cand: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.onconnectionstatechange = () => {
      if (pc && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) { dc = null; }
    };
    rtcTimer = setTimeout(() => { if (!fast()) console.info('[lan] UDP 直连 10 秒还没建起来，先用 WebSocket'); }, RTC_TIMEOUT_MS);
    return pc;
  }
  function bindDc(ch) {
    dc = ch;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { clearTimeout(rtcTimer); console.info('[lan] UDP 直连已建立'); };
    dc.onclose = () => { if (dc === ch) dc = null; };
    dc.onmessage = (e) => onMessage(e.data, true);
  }
  /** 房主：对方进房后发起 UDP 直连 */
  async function startRtc() {
    if (c.role !== 'host' || opts.link || !newPc()) return;
    rtcTried = true;
    try {
      bindDc(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendRaw({ t: 'rtc', sdp: pc.localDescription });
    } catch (e) { console.warn('[lan] WebRTC 失败', e); closeRtc(); }
  }
  async function onRtc(d) {
    try {
      if (d.sdp) {
        if (d.sdp.type === 'offer') {
          if (!newPc()) return;
          pc.ondatachannel = (e) => bindDc(e.channel);
          await pc.setRemoteDescription(d.sdp);
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          sendRaw({ t: 'rtc', sdp: pc.localDescription });
        } else if (pc) await pc.setRemoteDescription(d.sdp);
        for (const cd of pendingCands.splice(0)) { try { await pc.addIceCandidate(cd); } catch (e) { /* 忽略 */ } }
      } else if (d.cand && pc) {
        if (!pc.remoteDescription) pendingCands.push(d.cand);
        else { try { await pc.addIceCandidate(d.cand); } catch (e) { /* 忽略 */ } }
      }
    } catch (e) { console.warn('[lan] WebRTC 信令失败', e); }
  }

  // ---------- 收消息 ----------
  function onMessage(data, viaDc) {
    if (typeof data !== 'string') {
      // 测试用：window.__lanSim = { loss: 0.05, jitterMs: 30 } 在客机这边模拟丢包 / 抖动（正常使用时没有这个对象）
      const sim = self.__lanSim;
      if (sim && c.role === 'guest') {
        if (sim.loss && Math.random() < sim.loss && (viaDc || sim.lossTcp)) return;
        if (sim.jitterMs) { const d = data; setTimeout(() => onSnapPacket(new Float32Array(d)), Math.random() * sim.jitterMs); return; }
      }
      if (c.role === 'guest') onSnapPacket(new Float32Array(data));
      else if (data.byteLength >= 4 * (1 + INPUT_FIELDS_NET.length)) onInputPacket(new Float32Array(data));
      return;
    }
    if (viaDc) { onDcText(data); return; }
    let d;
    try { d = JSON.parse(data); } catch (e) { return; }
    if (d.t === 'joined') {
      c.peerPresent = !!d.peer;
      c.onStatus('joined', { peer: c.peerPresent });
      if (d.peer) { c.onPeer('joined'); startRtc(); }
    } else if (d.t === 'peer') {
      c.peerPresent = d.event === 'joined';
      if (d.event === 'left') { c.started = false; closeRtc(); rtt = null; }
      else startRtc();
      c.onPeer(d.event);
    } else if (d.t === 'error') {
      c.onStatus('error', { key: 'lan.err.' + (d.code || 'noServer') });
    } else if (d.t === 'rtc') {
      onRtc(d);
    } else if (d.t === 'start' && c.role === 'guest') {
      c.started = true;
      epoch = d.epoch || 0; lastSeq = 0;
      c.onStart(d);
    } else if (d.t === 'ev' && c.role === 'guest') {
      if (c.started) c.onEvent(d.msg);
    } else if (d.t === 'input' && c.role === 'host') {
      c.onInput(d.s || {});                // 旧版客机（JSON 输入）
    } else if (d.t === 'control' && c.role === 'host') {
      c.onControl(d.msg || {});
    } else if (d.t === 'ping') {
      sendRaw({ t: 'pong', ts: d.ts });
    } else if (d.t === 'pong') {
      onPong(d.ts);
    }
  }
  function onDcText(s) {
    if (s.charCodeAt(0) === 80 /* P */) { if (fast()) dc.send('Q' + s.slice(1)); }
    else if (s.charCodeAt(0) === 81 /* Q */) onPong(+s.slice(1));
  }
  function onSnapPacket(f) {
    if (!c.started || f.length < SNAP.HEADER) return;
    if ((f[H_EPOCH] | 0) !== epoch) return;            // 上一局的包
    const seq = f[H_SEQ];
    if (seq <= lastSeq) return;                        // 乱序到达的旧包
    if (lastSeq && seq > lastSeq + 1) lost += seq - lastSeq - 1;
    recv++;
    lastSeq = seq;
    c.lastAck = f[H_INPUT_ACK] | 0;
    c.onSnapshot(f);
  }
  function onInputPacket(a) {
    const seq = a[0];
    if (seq <= lastInSeq && lastInSeq - seq < 1e5) return;   // 乱序的旧输入（客机重开页面时序号会从头来，差得很远就接受）
    lastInSeq = seq;
    pendingAck = seq;
    c.onInput(decodeInput(a));
  }
  function onPong(ts) {
    const r = performance.now() - ts;
    if (!(r >= 0 && r < 10000)) return;
    if (rtt != null) jitter += (Math.abs(r - rtt) - jitter) * 0.2;
    rtt = rtt == null ? r : rtt + (r - rtt) * 0.3;
  }

  const sendRaw = (obj) => {
    if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(obj));
  };
  // 每秒测一次往返延迟 + 报一次连接质量
  const statTimer = setInterval(() => {
    if (!c.ws || c.ws.readyState !== 1 || !c.peerPresent) return;
    const ts = performance.now();
    if (fast()) dc.send('P' + ts); else sendRaw({ t: 'ping', ts });
    const total = recv + lost;
    c.onNetStats({ transport: fast() ? 'udp' : 'tcp', rtt, jitter, loss: total ? lost / total : 0 });
    recv = 0; lost = 0;
  }, 1000);

  /** 房主开赛 / 重开：发 setup（客机据此建外观）+ ready（刚体表）+ 当前比分；位姿从新的一局编号开始 */
  c.sendStart = (setup, ready, score) => {
    epoch++;
    if (packer) packer.reset(epoch);
    sendRaw({ t: 'start', setup, ready, score: score || null, epoch });
    c.started = true;
  };
  /** 房主：转发一个 Worker 事件 */
  c.sendEvent = (msg) => {
    if (msg && msg.type === 'despawned' && packer) packer.forget(msg.ids || []);
    if (c.started) sendRaw({ t: 'ev', msg });
  };
  /** 房主：Worker 的每个快照都喂进来；有 UDP 直连就发带冗余的包，否则走 WebSocket 只发变化的 */
  c.sendSnapshot = (f, n) => {
    if (!c.started || !packer) return;
    packer.add(f, n);
    // 这个快照是 Worker 用「上一个写回缓冲的输入」算出来的；发出去之后，主线程才会把当前输入写回缓冲，
    // 所以回执用 appliedAck，下一帧再把它推进到 pendingAck（见上面 input 的两步确认）。
    packer.setAck(appliedAck);
    if (fast()) {
      if (dc.bufferedAmount <= DC_MAX_BUFFERED) {
        try { dc.send(packer.build(true)); } catch (e) { /* 通道刚断 */ }
      }
    } else if (c.ws && c.ws.readyState === 1) {
      if (c.ws.bufferedAmount <= 1024 * 1024) c.ws.send(packer.build(false));   // 网太慢，先攒着（下一个包会带上）
    }
    appliedAck = pendingAck;
  };
  /** 客机：发输入（绝对状态，丢了下一帧就补上） */
  let lastIn = null;
  c.sendInput = (s, force) => {
    const now = performance.now();
    // 输入变了立刻发（按键 / 推杆的那一刻就走，不等下一帧）；没变的话按 60 次 / 秒发一份当心跳（丢了也能补上）
    let changed = !lastIn;
    if (lastIn) for (let i = 0; i < INPUT_FIELDS_NET.length; i++) if ((+s[INPUT_FIELDS_NET[i]] || 0) !== lastIn[i + 1]) { changed = true; break; }
    if (!force && !(changed && now - c._inT >= 2) && now - c._inT < 1000 / 60 - 1) return;
    const pkt = encodeInput(s, ++inSeq);
    lastIn = pkt;
    // 记进本地预测的输入历史（只留最近 2 秒 / 240 条）
    const st = {};
    for (let i = 0; i < INPUT_FIELDS_NET.length; i++) st[INPUT_FIELDS_NET[i]] = pkt[i + 1];
    inputLog.push({ seq: inSeq, t: now, s: st });
    if (inputLog.length > 240) inputLog.splice(0, inputLog.length - 240);
    if (fast() && dc.bufferedAmount < DC_MAX_BUFFERED) { try { dc.send(pkt); c._inT = now; return; } catch (e) { /* 退回 WebSocket */ } }
    if (!c.ws || c.ws.readyState !== 1) return;
    c._inT = now;
    c.ws.send(pkt);
  };
  /** 客机：控制消息（暂停 / 重新开始 / 车回起点） */
  c.sendControl = (msg) => sendRaw({ t: 'control', msg });
  c.sendRestart = () => sendRaw({ t: 'control', msg: { type: 'restart' } });
  c.close = () => {
    c.manual = true;
    c.started = false;
    clearInterval(statTimer);
    closeRtc();
    if (opts.link) opts.link.close();
    if (c.ws) { try { c.ws.close(); } catch (e) { /* 忽略 */ } }
    c.ws = null;
  };
  Object.defineProperty(c, 'transport', { get: () => (fast() ? 'udp' : 'tcp') });
  return c;
}

/** 客机输入 → 房主的 P2 输入状态（字段名和 Input.state 一致；非法值归零 / 夹到 -1..1） */
function applyInput(dst, s) {
  const clamp = (v) => { v = +v; return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; };
  const cnt = (v) => { v = Math.floor(+v); return Number.isFinite(v) && v >= 0 ? v : 0; };
  dst.left = clamp(s.left); dst.right = clamp(s.right);
  { const m = Math.floor(+s.driveMode); dst.driveMode = Number.isFinite(m) && m >= 0 && m <= 36 ? m : -1; }
  dst.lift = clamp(s.lift); dst.armL = clamp(s.armL); dst.armR = clamp(s.armR);
  dst.clawToggleCount = cnt(s.clawToggleCount);
  dst.clawOpenCount = cnt(s.clawOpenCount); dst.clawCloseCount = cnt(s.clawCloseCount);
  dst.clawSoftCount = cnt(s.clawSoftCount);
  dst.loadMode = Math.max(0, Math.min(3, cnt(s.loadMode)));
  dst.loadModeSeq = cnt(s.loadModeSeq);
  dst.uprightCount = cnt(s.uprightCount); dst.uprightElsCount = cnt(s.uprightElsCount);
  dst.continueCount = cnt(s.continueCount);
}


// ---------- 互联网联机：邀请码握手（不需要任何服务器）----------
// 房主生成「邀请码」（WebRTC offer + 本机所有候选地址，压缩成一串文字），用微信等发给对方；
// 对方粘贴后生成「回应码」（answer）发回来，房主粘贴后两边直连。之后和局域网联机走同一套协议：
// 可靠通道 rel 顶替 WebSocket（开赛 / 事件 / 控制），不可靠通道 fast 发位姿和输入。
// STUN 只用来问出自己的公网地址，不经手任何比赛数据。两边都是对称型 NAT（部分手机热点 / 公司网）时打不通。
const P2P_ICE = [
  { urls: ['stun:stun.miwifi.com:3478', 'stun:stun.chat.bilibili.com:3478'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];
const P2P_GATHER_MS = 5000;
const P2P_PREFIX = { offer: 'VEXO-', answer: 'VEXA-' };

function b64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipeBytes(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
// SDP 里和数据通道无关的行删掉，码短一点
function slimSdp(sdp) {
  return sdp.split(/\r?\n/).filter((l) => l && !/^a=(extmap|rtcp-fb|ssrc|msid)/.test(l)).join('\r\n') + '\r\n';
}
async function encodeSignal(type, sdp) {
  const raw = new TextEncoder().encode(slimSdp(sdp));
  let body, z = 'z';
  try { body = await pipeBytes(raw, new CompressionStream('deflate-raw')); } catch (e) { body = raw; z = 'p'; }
  return P2P_PREFIX[type] + z + b64url(body);
}
async function decodeSignal(text) {
  const s = String(text || '').replace(/\s+/g, '');
  const type = s.startsWith(P2P_PREFIX.offer) ? 'offer' : s.startsWith(P2P_PREFIX.answer) ? 'answer' : null;
  if (!type) return null;
  try {
    const z = s.charAt(5), bytes = unb64url(s.slice(6));
    const raw = z === 'z' ? await pipeBytes(bytes, new DecompressionStream('deflate-raw')) : bytes;
    const sdp = new TextDecoder().decode(raw);
    return /^v=0/.test(sdp) ? { type, sdp } : null;
  } catch (e) { return null; }
}

/**
 * 一条 P2P 连接（还没连上时就能拿到通道对象）：
 *   房主：makeOffer() → 邀请码；acceptAnswer(码)
 *   客机：acceptOffer(码) → 回应码
 *   ready：可靠通道打开时 resolve；onClose：连接断了
 */
function createP2PLink() {
  const pc = new RTCPeerConnection({ iceServers: P2P_ICE });
  // 两边各自建同 id 的通道（negotiated），不用等 ondatachannel
  const rel = pc.createDataChannel('rel', { negotiated: true, id: 0, ordered: true });
  const fast = pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  rel.binaryType = 'arraybuffer'; fast.binaryType = 'arraybuffer';
  const link = { pc, rel, fast, closed: false, onClose: null, onState: null };
  link.ready = new Promise((res) => { if (rel.readyState === 'open') res(); else rel.addEventListener('open', () => res(), { once: true }); });
  const lost = () => { if (link.closed) return; link.closed = true; if (link.onClose) link.onClose(); };
  rel.addEventListener('close', lost);
  pc.addEventListener('connectionstatechange', () => {
    if (link.onState) link.onState(pc.connectionState);
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') lost();
  });
  function gathered() {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((res) => {
      const done = () => { clearTimeout(tm); pc.removeEventListener('icegatheringstatechange', on); res(); };
      const on = () => { if (pc.iceGatheringState === 'complete') done(); };
      const tm = setTimeout(done, P2P_GATHER_MS);
      pc.addEventListener('icegatheringstatechange', on);
    });
  }
  link.makeOffer = async () => {
    await pc.setLocalDescription(await pc.createOffer());
    await gathered();
    return encodeSignal('offer', pc.localDescription.sdp);
  };
  link.acceptOffer = async (code) => {
    const d = await decodeSignal(code);
    if (!d || d.type !== 'offer') throw new Error(d ? 'p2p.err.notOffer' : 'p2p.err.bad');
    await pc.setRemoteDescription(d);
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered();
    return encodeSignal('answer', pc.localDescription.sdp);
  };
  link.acceptAnswer = async (code) => {
    const d = await decodeSignal(code);
    if (!d || d.type !== 'answer') throw new Error(d ? 'p2p.err.notAnswer' : 'p2p.err.bad');
    await pc.setRemoteDescription(d);
  };
  link.close = () => {
    try { rel.close(); } catch (e) { /* 忽略 */ }
    try { fast.close(); } catch (e) { /* 忽略 */ }
    try { pc.close(); } catch (e) { /* 忽略 */ }
    lost();
  };
  return link;
}

/** 可靠通道包装成 WebSocket 的样子（createLanClient 只用到这几个成员） */
function relSocket(link) {
  const ch = link.rel;
  const w = {
    get readyState() { return ch.readyState === 'open' ? 1 : ch.readyState === 'connecting' ? 0 : 3; },
    get bufferedAmount() { return ch.bufferedAmount; },
    send(d) { if (ch.readyState === 'open') ch.send(d); },
    close() { link.close(); },
    onmessage: null, onclose: null,
  };
  ch.addEventListener('message', (e) => { if (w.onmessage) w.onmessage(e); });
  link.onClose = () => { if (w.onclose) w.onclose(); };
  return w;
}

/**
 * 邀请码交换面板。ctx：{ role: 'host'|'guest', link, onCancel, onOpen }
 */
function createP2PPanel(uiRoot, ctx) {
  const m = modal(uiRoot, 'p2p.title', { wide: true });
  const host = ctx.role === 'host';
  const link = ctx.link;
  const status = el('div', 'lan-status');
  const setStatus = (key, err) => { status.className = 'lan-status' + (err ? ' error' : ''); status.textContent = t(key); };
  const mine = el('textarea', 'p2p-code', { readonly: 'readonly', rows: '4', spellcheck: 'false' });
  const theirs = el('textarea', 'p2p-code', { rows: '4', spellcheck: 'false', placeholder: t(host ? 'p2p.pasteAnswerPh' : 'p2p.pasteOfferPh') });
  const copy = el('button', 'primary', { onclick: async () => {
    if (!mine.value) return;
    try { await navigator.clipboard.writeText(mine.value); } catch (e) { mine.select(); try { document.execCommand('copy'); } catch (e2) { /* 忽略 */ } }
    copy.textContent = t('lan.copied');
    setTimeout(() => { copy.textContent = t('p2p.copy'); }, 1400);
  } }, [tx('p2p.copy')]);
  copy.disabled = true;
  let busy = false, openTimer = 0;
  const go = el('button', 'primary', { onclick: async () => {
    if (busy) return;
    const code = theirs.value.trim();
    if (!code) { setStatus(host ? 'p2p.needAnswer' : 'p2p.needOffer', true); return; }
    busy = true; go.disabled = true;
    try {
      if (host) {
        await link.acceptAnswer(code);
        setStatus('p2p.connecting');
      } else {
        setStatus('p2p.makingAnswer');
        mine.value = await link.acceptOffer(code);
        copy.disabled = false;
        stepMine.classList.remove('dim');
        setStatus('p2p.sendAnswer');
      }
      clearTimeout(openTimer);
      openTimer = setTimeout(() => { if (!link.closed && link.rel.readyState !== 'open') setStatus('p2p.err.timeout', true); }, host ? 20000 : 120000);
    } catch (e) {
      busy = false; go.disabled = false;
      setStatus(e && /^p2p\./.test(e.message) ? e.message : 'p2p.err.bad', true);
    }
  } }, [tx(host ? 'p2p.connect' : 'p2p.makeAnswer')]);
  const cancel = el('button', null, { onclick: () => { m.close(); ctx.onCancel(); } }, [tx('lan.cancel')]);

  const stepMine = el('div', 'p2p-step' + (host ? '' : ' dim'), null, [
    el('div', 'p2p-step-title', null, [tx(host ? 'p2p.step1Host' : 'p2p.step2Guest')]),
    mine, el('div', 'row end', null, [copy]),
  ]);
  const stepTheirs = el('div', 'p2p-step', null, [
    el('div', 'p2p-step-title', null, [tx(host ? 'p2p.step2Host' : 'p2p.step1Guest')]),
    theirs, el('div', 'row end', null, [go]),
  ]);
  m.body.append(
    el('div', 'muted', null, [tx(host ? 'p2p.introHost' : 'p2p.introGuest')]),
    host ? stepMine : stepTheirs,
    host ? stepTheirs : stepMine,
    status,
    el('div', 'muted small', null, [tx('p2p.hint')]),
    el('div', 'row end', null, [cancel]),
  );
  link.onState = (st) => { if (st === 'connecting') setStatus('p2p.connecting'); else if (st === 'failed') setStatus('p2p.err.failed', true); };
  link.ready.then(() => { clearTimeout(openTimer); m.close(); ctx.onOpen(); });
  return {
    modal: m,
    open() {
      m.open();
      if (host) {
        setStatus('p2p.makingOffer');
        link.makeOffer().then((code) => { mine.value = code; copy.disabled = false; setStatus('p2p.sendOffer'); })
          .catch((e) => { console.error('[p2p]', e); setStatus('p2p.err.rtc', true); });
      } else setStatus('p2p.waitOffer');
    },
    close() { m.close(); },
  };
}

// ---------- 主菜单里的联机设置 ----------
function createLanSetup(uiRoot, ctx) {
  const m = modal(uiRoot, 'lan.title', { wide: true });
  let alliance = ctx.alliance === 'blue' ? 'blue' : 'red';
  const serverOk = location.protocol !== 'file:';

  const seg = el('div', 'seg alliance');
  const redBtn = el('button', null, { 'data-value': 'red', onclick: () => { alliance = 'red'; sync(); } }, [tx('setup.red')]);
  const blueBtn = el('button', null, { 'data-value': 'blue', onclick: () => { alliance = 'blue'; sync(); } }, [tx('setup.blue')]);
  seg.append(redBtn, blueBtn);
  const segRow = el('div', 'row', null, [el('span', 'lbl', null, [tx('lan.alliance')]), seg]);
  const sync = () => {
    redBtn.classList.toggle('active', alliance === 'red');
    blueBtn.classList.toggle('active', alliance === 'blue');
  };
  sync();

  const create = el('button', 'primary big', { onclick: () => {
    m.close();
    ctx.onHost(newRoomCode(), alliance);
  } }, [tx('lan.create')]);

  const roomInput = el('input', 'lan-room-input', { type: 'text', placeholder: t('lan.joinPh'), maxlength: String(ROOM_LEN), autocapitalize: 'characters', spellcheck: 'false' });
  const join = el('button', 'big', { onclick: () => {
    const room = cleanRoom(roomInput.value);
    if (!room) { err.textContent = t('lan.needRoom'); return; }
    m.close();
    ctx.onJoin(room);
  } }, [tx('lan.join')]);
  roomInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join.click(); });
  const err = el('div', 'muted small lan-err', { text: serverOk ? '' : t('lan.needServer') });

  // 局域网里自动发现的房间（启动器服务器之间 UDP 广播，见 tools/serve.mjs）
  const foundBox = el('div', 'lan-found');
  const renderFound = (list) => {
    foundBox.innerHTML = '';
    foundBox.append(el('div', 'eyebrow', null, [tx('lan.found')]));
    if (!list || !list.length) { foundBox.append(el('div', 'muted small', null, [tx('lan.foundNone')])); return; }
    for (const r of list) {
      const b = el('button', 'primary', { onclick: () => {
        m.close();
        ctx.onJoin(r.room, r.self ? null : r.ip + ':' + r.port);
      } }, [tx('lan.joinThis')]);
      b.disabled = !!r.full;
      foundBox.append(el('div', 'lan-found-row ' + (r.alliance || ''), null, [
        el('b', 'lan-found-code', { text: r.room }),
        el('span', 'lan-found-name', { text: r.name + (r.self ? ' · ' + t('lan.thisPc') : '') + ' · ' + r.ip }),
        b,
      ]));
    }
  };
  let foundTimer = 0;
  const pollFound = async () => { if (!m.isOpen) return; const d = await lanRooms(); renderFound(d && d.rooms); };
  m.onClose = () => clearInterval(foundTimer);

  const p2pOk = typeof RTCPeerConnection !== 'undefined';
  const p2pBox = el('div', 'p2p-box', null, [
    el('div', 'eyebrow', null, [tx('p2p.section')]),
    el('div', 'muted small', null, [tx('p2p.sectionD')]),
    el('div', 'row', null, [
      el('button', 'primary big', { onclick: () => { m.close(); ctx.onP2P('host', alliance); } }, [tx('p2p.host')]),
      el('button', 'big', { onclick: () => { m.close(); ctx.onP2P('join'); } }, [tx('p2p.join')]),
    ]),
  ]);
  m.body.append(
    segRow,
    p2pOk ? p2pBox : null,
    el('div', 'eyebrow lan-sec', null, [tx('lan.section')]),
    el('div', 'muted small', null, [tx('lan.intro')]),
    create,
    serverOk ? foundBox : null,
    el('div', 'row lan-join-row', null, [roomInput, join]),
    err,
    el('div', 'muted small', null, [tx('lan.hint')]),
  );
  onLangChange(() => {
    roomInput.placeholder = t('lan.joinPh');
    if (!serverOk) err.textContent = t('lan.needServer');
  });
  return {
    modal: m,
    open() {
      sync(); m.open();
      if (serverOk) { renderFound(null); pollFound(); clearInterval(foundTimer); foundTimer = setInterval(pollFound, 1500); }
    },
  };
}

// ---------- 等待 / 状态面板 ----------
/**
 * 建房后 / 加入后的等待面板。ctx：{ role, room, onCancel }
 * 返回 { open, close, setStatus(kind, vars), setLink(url) }
 */
function createLanLobby(uiRoot, ctx) {
  const m = modal(uiRoot, 'lan.lobbyTitle', { wide: false });
  const status = el('div', 'lan-status');
  const roomV = el('b', 'lan-room-code', { text: ctx.room });
  const linkBox = el('div', 'lan-link hidden');
  const linkLabel = el('div', 'muted small', null, [tx('lan.link')]);
  const linkRow = el('div', 'lan-link-row');
  const linkInput = el('input', 'lan-link-input', { type: 'text', readonly: 'readonly' });
  const copyBtn = el('button', null, { onclick: async () => {
    try { await navigator.clipboard.writeText(linkInput.value); } catch (e) { linkInput.select(); document.execCommand && document.execCommand('copy'); }
    copyBtn.textContent = t('lan.copied');
    setTimeout(() => { copyBtn.textContent = t('lan.copy'); }, 1200);
  } }, [tx('lan.copy')]);
  linkRow.append(linkInput, copyBtn);
  linkBox.append(linkLabel, linkRow);
  const hint = el('div', 'muted small');
  const cancel = el('button', null, { onclick: () => { m.close(); ctx.onCancel(); } }, [tx(ctx.role === 'host' ? 'lan.cancel' : 'lan.leave')]);

  m.body.append(
    ctx.p2p ? null : el('div', 'lan-lobby-top', null, [el('div', 'lan-room-label', { text: t('lan.room') }), roomV]),
    status,
    ctx.role === 'host' && !ctx.p2p ? linkBox : null,
    hint,
    el('div', 'row end', null, [cancel]),
  );
  if (ctx.role === 'host') hint.textContent = t('lan.startHint');
  if (ctx.role === 'host' && !ctx.p2p) {
    lanInfo().then((info) => {
      const base = info && info.lan ? `http://${info.lan}:${info.port || location.port}/` : location.origin + location.pathname;
      linkInput.value = lanLink(ctx.room, base);
      linkBox.classList.remove('hidden');
    });
  }
  onLangChange(() => {
    hint.textContent = ctx.role === 'host' ? t('lan.startHint') : hint.textContent;
    if (ctx.role === 'host') copyBtn.textContent = t('lan.copy');
  });
  return {
    modal: m,
    open() { m.open(); },
    close() { m.close(); },
    setStatus(kind, vars) {
      if (kind === 'error') { status.className = 'lan-status error'; status.textContent = vars && vars.key ? t(vars.key, vars) : t('lan.err.noServer'); return; }
      status.className = 'lan-status';
      if (kind === 'waiting') status.textContent = t(ctx.role === 'host' ? 'lan.waiting' : 'lan.waitHost');
      else if (kind === 'joined') status.textContent = t(ctx.role === 'host' ? 'lan.joined' : 'lan.guestWaiting');
      else if (kind === 'connecting') status.textContent = t(ctx.role === 'host' ? 'lan.connecting' : 'lan.guestConnecting');
      else if (kind === 'waitHost') status.textContent = t('lan.waitHost');
    },
    setLink(url) { linkInput.value = url; linkBox.classList.remove('hidden'); },
  };
}

// ---------- 比赛里的连接质量小标签 ----------
function createNetTag(uiRoot) {
  const root = el('div', 'lan-net hidden');
  const dot = el('span', 'lan-net-dot');
  const text = el('span');
  root.append(dot, text);
  uiRoot.appendChild(root);
  return {
    set(st, buffer) {
      if (!st) { root.classList.add('hidden'); return; }
      const parts = [t(st.transport === 'udp' ? 'lan.net.udp' : 'lan.net.tcp')];
      if (st.rtt != null) parts.push(t('lan.net.rtt', { v: Math.round(st.rtt) }), t('lan.net.jit', { v: Math.round(st.jitter) }));
      if (st.loss > 0) parts.push(t('lan.net.loss', { v: (st.loss * 100).toFixed(1) }));
      if (buffer) parts.push(t('lan.net.buf', { v: Math.round(buffer * 1000) }));
      text.textContent = parts.join(' · ');
      const bad = st.rtt > 80 || st.loss > 0.05, mid = st.rtt > 30 || st.loss > 0.01 || st.transport !== 'udp';
      root.className = 'lan-net' + (bad ? ' bad' : mid ? ' mid' : '');
      root.title = st.transport === 'udp' ? '' : t('lan.net.tcpTip');
    },
  };
}

/** 局域网里的房间（启动器服务器用 UDP 广播互相发现，见 tools/serve.mjs → /lan-rooms） */
async function lanRooms() {
  try {
    const res = await fetch('/lan-rooms', { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    if (res.ok) return await res.json();
  } catch (e) { /* 没有发现功能的服务器 / file:// */ }
  return null;
}

return { createNetTag, lanRooms, lanParams, newRoomCode, lanLink, lanInfo, createLanClient, createP2PLink, createP2PPanel, encodeSignal, decodeSignal, applyInput, createLanSetup, createLanLobby, cleanRoom,
  createSnapPacker, encodeInput, decodeInput, H_EPOCH, H_SEQ, H_INPUT_ACK };
});
