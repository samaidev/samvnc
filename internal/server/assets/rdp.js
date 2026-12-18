// SamVNC RDP page: computer list + browser RDP client (ironrdp-wasm).
//
// Rendering path: ironrdp-wasm draws dirty regions into the hidden
// #rdpCanvas (2D putImageData). Every animation frame the canvas is uploaded
// as a WebGL texture and drawn on #glCanvas by the GPU, so scaling/sizing is
// GPU-composited. When WebGL is unavailable the 2D canvas is shown directly.
//
// Adaptive resolution: the initial desktop size is derived from the stage
// size; window/fullscreen changes debounce into session.resize(w, h) which
// asks the RDP server to resize the remote desktop (MS-RDPEDISP). If the
// server cannot resize, the picture is letterboxed by CSS at the sharpest
// possible scale.
//
// i18n: Chinese/English. Initial language follows the tray settings
// (GET /api/rdp/config -> settings.json "language": auto/en/zh); the button
// in the header switches the language and remembers the choice in
// localStorage.

const $ = (id) => document.getElementById(id);

const QS = new URLSearchParams(location.search);
const TOKEN = QS.get('token') || '';
const DEBUG = QS.get('debug') === '1';
const BASE = (() => {
  const p = location.pathname;
  const i = p.lastIndexOf('/rdp');
  return i >= 0 ? p.slice(0, i + 1) : '/';
})();

// ---------------------------------------------------------------- i18n
const I18N = {
  zh: {
    'app.title': 'SamVNC · RDP 远程桌面',
    'lang.title': '切换语言',
    'home.btn': 'SamVNC 主页',
    'add.btn': '添加电脑',
    'side.title': '计算机列表',
    'empty.hint': '还没有电脑。<br />点击右上角 <b>＋</b> 添加。',
    'welcome.title': 'RDP 远程桌面',
    'welcome.p1': '在左侧列表点击一台电脑即可直接连接。',
    'welcome.p2': '每台电脑右侧的 <b>☰</b> 可以连接、编辑或删除。',
    'status.connecting': '连接中…',
    'status.auto': '自适应',
    'quality.title': '画面',
    'quality.smooth': '流畅',
    'quality.normal': '正常',
    'quality.sharp': '清晰',
    'bar.back': '← 返回',
    'bar.kb': '⌨ 键盘',
    'bar.fn': 'Fn 功能键',
    'bar.fs': '全屏',
    'bar.disconnect': '断开',
    'overlay.retry': '重试',
    'overlay.back': '返回列表',
    'modal.add': '添加电脑',
    'modal.edit': '编辑电脑',
    'modal.close': '关闭',
    'field.name': '名称（可选）',
    'field.name.ph': '例如：办公室电脑',
    'field.host': '地址（IP 或域名）',
    'field.host.ph': '192.168.0.10 或 pc.example.com',
    'field.port': '端口',
    'field.user': '用户名',
    'field.pass': '密码',
    'savepass': '保存密码',
    'share.title': '共享内容',
    'share.clipboard': '共享剪贴板',
    'share.audio': '声音',
    'share.camera': '摄像头',
    'share.printer': '打印机',
    'share.usb': 'U盘设备',
    'btn.cancel': '取消',
    'btn.save': '保存',
    'menu.connect': '连接',
    'menu.edit': '编辑',
    'menu.delete': '删除',
    'fn.close': '收起',
    'confirm.delete': '删除“{name}”？',
    'alert.saveFail': '保存失败：',
    'alert.delFail': '删除失败：',
    'alert.hostInvalid': '地址格式不正确：请填写 IP（例如 192.168.0.221）或域名（例如 pc.example.com）。',
    'conn.connecting': '连接中…',
    'conn.connecting.to': '正在连接 {addr}…',
    'conn.failed': '连接失败',
    'conn.disconnected': '连接已断开',
    'conn.ended': '会话已结束',
    'conn.peerEnded': '对方断开了连接（{reason}）',
    'conn.sessionErr': '会话出错：',
    'err.unknown': '未知错误',
    'err.kind.0': '连接失败',
    'err.kind.1': '密码错误',
    'err.kind.2': '登录失败（用户名或密码错误，或该账号不允许远程登录）',
    'err.kind.3': '访问被拒绝',
    'err.kind.4': '无法连接目标电脑',
    'err.kind.5': '无法连接代理',
    'err.kind.6': '协议协商失败',
    'err.kind.other': '连接失败（错误类型 {kind}）',
    'err.code.1001': '：无法连接到目标电脑（请检查地址是否正确、端口是否开放、目标是否开机）',
    'err.code.1002': '：目标端口有响应，但不是可用的 RDP 服务',
    'err.code.1003': '：TLS 握手失败（目标可能未开启加密远程桌面）',
    'err.wsa.10061': '：目标拒绝连接，请检查地址、端口和远程桌面是否开启',
    'err.wsa.10060': '：连接超时',
    'err.wsa.1005x': '：无法到达目标主机',
    'err.wsa.10013': '：目标拒绝访问',
    'err.401': '：访问令牌无效，请从托盘重新打开 RDP 页面',
    'err.tls': '：TLS 握手失败（{code}）',
    'err.code.generic': '：无法连接目标电脑，请检查地址和端口',
    'err.cred': '。请检查用户名和密码。',
  },
  en: {
    'app.title': 'SamVNC · RDP Remote Desktop',
    'lang.title': 'Switch language',
    'home.btn': 'SamVNC home',
    'add.btn': 'Add computer',
    'side.title': 'Computers',
    'empty.hint': 'No computers yet.<br />Click <b>＋</b> at the top right to add one.',
    'welcome.title': 'RDP Remote Desktop',
    'welcome.p1': 'Click a computer in the list on the left to connect directly.',
    'welcome.p2': 'The <b>☰</b> button on each computer opens connect, edit and delete.',
    'status.connecting': 'Connecting…',
    'status.auto': 'Auto-fit',
    'quality.title': 'Picture',
    'quality.smooth': 'Smooth',
    'quality.normal': 'Normal',
    'quality.sharp': 'Sharp',
    'bar.back': '← Back',
    'bar.kb': '⌨ Keyboard',
    'bar.fn': 'Fn Keys',
    'bar.fs': 'Fullscreen',
    'bar.disconnect': 'Disconnect',
    'overlay.retry': 'Retry',
    'overlay.back': 'Back to list',
    'modal.add': 'Add Computer',
    'modal.edit': 'Edit Computer',
    'modal.close': 'Close',
    'field.name': 'Name (optional)',
    'field.name.ph': 'e.g. Office PC',
    'field.host': 'Address (IP or hostname)',
    'field.host.ph': '192.168.0.10 or pc.example.com',
    'field.port': 'Port',
    'field.user': 'Username',
    'field.pass': 'Password',
    'savepass': 'Save password',
    'share.title': 'Share with the remote PC',
    'share.clipboard': 'Clipboard',
    'share.audio': 'Audio',
    'share.camera': 'Camera',
    'share.printer': 'Printers',
    'share.usb': 'USB drives',
    'btn.cancel': 'Cancel',
    'btn.save': 'Save',
    'menu.connect': 'Connect',
    'menu.edit': 'Edit',
    'menu.delete': 'Delete',
    'fn.close': 'Close',
    'confirm.delete': 'Delete "{name}"?',
    'alert.saveFail': 'Save failed: ',
    'alert.delFail': 'Delete failed: ',
    'alert.hostInvalid': 'Invalid address: enter an IP (e.g. 192.168.0.221) or a hostname (e.g. pc.example.com).',
    'conn.connecting': 'Connecting…',
    'conn.connecting.to': 'Connecting to {addr}…',
    'conn.failed': 'Connection failed',
    'conn.disconnected': 'Disconnected',
    'conn.ended': 'Session ended',
    'conn.peerEnded': 'The remote side closed the session ({reason})',
    'conn.sessionErr': 'Session error: ',
    'err.unknown': 'Unknown error',
    'err.kind.0': 'Connection failed',
    'err.kind.1': 'Wrong password',
    'err.kind.2': 'Logon failed (wrong username/password, or the account is not allowed to log in remotely)',
    'err.kind.3': 'Access denied',
    'err.kind.4': 'Cannot reach the target computer',
    'err.kind.5': 'Cannot connect to the proxy',
    'err.kind.6': 'Protocol negotiation failed',
    'err.kind.other': 'Connection failed (error kind {kind})',
    'err.code.1001': ': cannot reach the target computer (check the address, the port and that the PC is on)',
    'err.code.1002': ': the port answered but is not an RDP service',
    'err.code.1003': ': TLS handshake failed (the target may not allow encrypted RDP)',
    'err.wsa.10061': ': connection refused, check the address, the port and that Remote Desktop is enabled',
    'err.wsa.10060': ': connection timed out',
    'err.wsa.1005x': ': cannot reach the target host',
    'err.wsa.10013': ': access denied by the target',
    'err.401': ': invalid access token, reopen the RDP page from the tray',
    'err.tls': ': TLS handshake failed ({code})',
    'err.code.generic': ': cannot reach the target computer, check the address and port',
    'err.cred': '. Check the username and password.',
  },
};
let lang = 'zh';

function t(key, vars) {
  const table = I18N[lang] || I18N.en;
  let s = table[key] || I18N.en[key] || key;
  if (vars) {
    for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(String(vars[k]));
  }
  return s;
}

function resolveLangFromPref(pref) {
  if (pref === 'zh' || pref === 'en') return pref;
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function applyI18n() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPh);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const s = t(el.dataset.i18nTitle);
    el.title = s;
    el.setAttribute('aria-label', s);
  });
  document.querySelectorAll('.lang-btn').forEach((el) => {
    el.textContent = lang === 'zh' ? 'EN' : '中文';
    el.title = t('lang.title');
  });
  updateQualityUI();
}

async function initLanguage() {
  let saved = null;
  try { saved = localStorage.getItem('samvnc.rdp.lang'); } catch (_) { /* ignore */ }
  if (saved === 'zh' || saved === 'en') {
    lang = saved;
    applyI18n();
    return;
  }
  // Follow the existing language system: the tray settings "language" value.
  let pref = '';
  try {
    const headers = TOKEN ? { 'X-SamVNC-Token': TOKEN } : {};
    const res = await fetch(BASE + 'api/rdp/config', { headers });
    if (res.ok) {
      const d = await res.json();
      pref = (d && d.language) || '';
    }
  } catch (_) { /* fall back to browser language */ }
  lang = resolveLangFromPref(pref);
  applyI18n();
}

function toggleLanguage() {
  lang = lang === 'zh' ? 'en' : 'zh';
  try { localStorage.setItem('samvnc.rdp.lang', lang); } catch (_) { /* ignore */ }
  applyI18n();
  renderList();
  if (currentPC && !$('sessionView').classList.contains('hidden')) {
    $('sessionTitle').textContent = currentPC.name || currentPC.host;
    if (active) updateStatusLabel();
  }
  if (!$('modal').classList.contains('hidden')) {
    $('modalTitle').textContent = editingId ? t('modal.edit') : t('modal.add');
  }
}

// ---------------------------------------------------------------- state
let computers = [];
let menuTargetId = null;
let editingId = null;
let currentPC = null;
let session = null;
let currentMod = null;
let connecting = false;
let wasmInited = false;
let active = false;
let rafId = 0;
let resizeTimer = 0;
let pendingResize = null;
let lastW = 0;
let lastH = 0;
let lastCanvasW = 0;
let lastCanvasH = 0;
let sizePoll = 0;
const stickyMods = new Set();

// Picture quality: changes the remote desktop resolution relative to the
// stage size (MS-RDPEDISP resize). Smooth = 0.75x (less bandwidth, faster),
// Normal = 1x, Sharp = 1.5x (more pixels, crisper text). Default: normal.
const QUALITY_SCALE = { smooth: 0.75, normal: 1, sharp: 1.5 };
let quality = 'normal';
try {
  const savedQ = localStorage.getItem('samvnc.rdp.quality');
  if (savedQ && QUALITY_SCALE[savedQ]) quality = savedQ;
} catch (_) { /* ignore */ }

function updateQualityUI() {
  document.querySelectorAll('#qualityGroup .seg-btn').forEach((b) => {
    const on = b.dataset.quality === quality;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function setQuality(q) {
  if (!QUALITY_SCALE[q] || q === quality) return;
  quality = q;
  try { localStorage.setItem('samvnc.rdp.quality', quality); } catch (_) { /* ignore */ }
  updateQualityUI();
  if (active) applyAutoSize(true);
}

const glState = { tried: false, ready: false, gl: null, tex: null, prog: null };

// ---------------------------------------------------------------- API
async function api(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  if (TOKEN) headers['X-SamVNC-Token'] = TOKEN;
  if (opts.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path.replace(/^\//, ''), Object.assign({}, opts, { headers }));
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { /* not json */ }
  if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
  return data;
}

// normalizeHost fixes common input slips (Chinese/full-width punctuation,
// spaces, stray commas used instead of dots) before using an address.
function normalizeHost(s) {
  return String(s || '')
    .trim()
    .replace(/[，,。｡．]/g, '.')
    .replace(/\s+/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

// ---------------------------------------------------------------- list
async function loadComputers() {
  try {
    const r = await api('api/rdp/computers');
    computers = (r && r.computers) || [];
  } catch (e) {
    computers = [];
    console.error('load computers:', e);
  }
  renderList();
}

function renderList() {
  const ul = $('computerList');
  ul.innerHTML = '';
  $('emptyHint').classList.toggle('hidden', computers.length > 0);
  for (const pc of computers) {
    const li = document.createElement('li');
    li.className = 'pc-item';
    li.dataset.id = pc.id;

    const icon = document.createElement('span');
    icon.className = 'pc-icon';
    icon.textContent = '🖥';

    const info = document.createElement('div');
    info.className = 'pc-info';
    const name = document.createElement('div');
    name.className = 'pc-name';
    name.textContent = pc.name || pc.host;
    const sub = document.createElement('div');
    sub.className = 'pc-sub';
    sub.textContent = (pc.host || '') + ':' + (pc.port || 3389) + (pc.username ? ' · ' + pc.username : '');
    info.appendChild(name);
    info.appendChild(sub);

    const menuBtn = document.createElement('button');
    menuBtn.className = 'pc-menu-btn';
    menuBtn.title = t('menu.connect') + ' / ' + t('menu.edit') + ' / ' + t('menu.delete');
    menuBtn.setAttribute('aria-label', menuBtn.title);
    menuBtn.textContent = '☰';

    li.appendChild(icon);
    li.appendChild(info);
    li.appendChild(menuBtn);

    li.addEventListener('click', (e) => {
      if (e.target.closest('.pc-menu-btn')) {
        e.stopPropagation();
        openItemMenu(pc.id, menuBtn);
      } else {
        connectComputer(pc);
      }
    });
    ul.appendChild(li);
  }
}

function openItemMenu(id, anchor) {
  menuTargetId = id;
  const m = $('itemMenu');
  m.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth || 130;
  const mh = m.offsetHeight || 120;
  let left = Math.min(r.right - mw, window.innerWidth - mw - 8);
  let top = r.bottom + 4;
  if (top + mh > window.innerHeight - 8) top = r.top - mh - 4;
  m.style.left = Math.max(8, left) + 'px';
  m.style.top = Math.max(8, top) + 'px';
}

function hideItemMenu() {
  $('itemMenu').classList.add('hidden');
  menuTargetId = null;
}

// ---------------------------------------------------------------- modal
function openModal(pc) {
  editingId = pc ? pc.id : null;
  $('modalTitle').textContent = pc ? t('modal.edit') : t('modal.add');
  $('fId').value = pc ? (pc.id || '') : '';
  $('fName').value = pc ? (pc.name || '') : '';
  $('fHost').value = pc ? (pc.host || '') : '';
  $('fPort').value = pc ? (pc.port || 3389) : 3389;
  $('fUser').value = pc ? (pc.username || '') : '';
  $('fPass').value = pc ? (pc.password || '') : '';
  $('fSavePass').checked = pc ? pc.save_password !== false : true;
  const o = (pc && pc.options) || null;
  $('fClipboard').checked = o ? o.clipboard !== false : true;
  $('fAudio').checked = o ? o.audio !== false : true;
  $('fCamera').checked = o ? o.camera !== false : true;
  $('fPrinter').checked = o ? o.printer !== false : true;
  $('fUSB').checked = o ? o.usb !== false : true;
  $('modal').classList.remove('hidden');
  setTimeout(() => $('fHost').focus(), 40);
}

function closeModal() {
  $('modal').classList.add('hidden');
}

async function submitModal(e) {
  e.preventDefault();
  const host = normalizeHost($('fHost').value);
  if (!host) { $('fHost').focus(); return; }
  if (!/^[A-Za-z0-9._:\-\[\]\u00a1-\uffff]+$/.test(host)) {
    alert(t('alert.hostInvalid'));
    $('fHost').focus();
    return;
  }
  $('fHost').value = host;
  let port = parseInt($('fPort').value, 10);
  if (!Number.isFinite(port) || port < 1 || port > 65535) port = 3389;
  const body = {
    id: editingId || '',
    name: $('fName').value.trim(),
    host,
    port,
    username: $('fUser').value.trim(),
    password: $('fPass').value,
    save_password: $('fSavePass').checked,
    options: {
      clipboard: $('fClipboard').checked,
      audio: $('fAudio').checked,
      camera: $('fCamera').checked,
      printer: $('fPrinter').checked,
      usb: $('fUSB').checked,
    },
  };
  try {
    await api('api/rdp/computers', { method: 'POST', body: JSON.stringify(body) });
    closeModal();
    await loadComputers();
  } catch (err) {
    alert(t('alert.saveFail') + err.message);
  }
}

async function deleteComputer(pc) {
  if (!confirm(t('confirm.delete', { name: pc.name || pc.host }))) return;
  try {
    await api('api/rdp/computers?id=' + encodeURIComponent(pc.id), { method: 'DELETE' });
    await loadComputers();
  } catch (err) {
    alert(t('alert.delFail') + err.message);
  }
}

// ---------------------------------------------------------------- wasm
async function getWasm() {
  if (!currentMod) {
    currentMod = await import(BASE + 'rdp_client.js');
  }
  if (!wasmInited) {
    await currentMod.default();
    try { currentMod.setup(DEBUG ? 'debug' : 'error'); } catch (_) { /* older build */ }
    wasmInited = true;
  }
  return currentMod;
}

// ---------------------------------------------------------------- overlay
function showOverlay(title, msg, spinner, showRetry) {
  $('overlayTitle').textContent = title;
  $('overlayMsg').textContent = msg || '';
  $('overlaySpinner').classList.toggle('hidden', !spinner);
  $('overlayRetry').classList.toggle('hidden', !showRetry);
  $('overlay').classList.remove('hidden');
}

function hideOverlay() {
  $('overlay').classList.add('hidden');
}

function formatError(err) {
  if (!err) return t('err.unknown');
  try {
    if (typeof err.kind === 'function') {
      const kind = err.kind();
      const known = { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 };
      let msg = known[kind] ? t('err.kind.' + kind) : t('err.kind.other', { kind });
      try {
        const d = err.rdcleanpathDetails && err.rdcleanpathDetails();
        if (d) {
          if (d.errorCode === 1001) msg += t('err.code.1001');
          else if (d.errorCode === 1002) msg += t('err.code.1002');
          else if (d.errorCode === 1003) msg += t('err.code.1003');
          else if (d.wsaErrorCode === 10061) msg += t('err.wsa.10061');
          else if (d.wsaErrorCode === 10060) msg += t('err.wsa.10060');
          else if (d.wsaErrorCode === 10051 || d.wsaErrorCode === 10065) msg += t('err.wsa.1005x');
          else if (d.wsaErrorCode === 10013) msg += t('err.wsa.10013');
          else if (d.httpStatusCode === 401) msg += t('err.401');
          else if (d.tlsAlertCode) msg += t('err.tls', { code: d.tlsAlertCode });
          else msg += t('err.code.generic');
        }
      } catch (_) { /* ignore detail errors */ }
      if (kind === 1 || kind === 2) msg += t('err.cred');
      return msg;
    }
  } catch (_) { /* fall through */ }
  return err.message || String(err);
}

// ---------------------------------------------------------------- size + render
function fitSize() {
  const st = $('stage');
  const k = QUALITY_SCALE[quality] || 1;
  let w = Math.max(640, Math.floor(st.clientWidth || 1280));
  let h = Math.max(480, Math.floor(st.clientHeight || 720));
  w = Math.round(w * k);
  h = Math.round(h * k);
  w = Math.max(480, Math.min(w, 3840));
  h = Math.max(360, Math.min(h, 2160));
  w -= w % 2;
  h -= h % 2;
  return { w, h };
}

function fitCanvasToStage() {
  if (!glState.ready) return; // 2D fallback is handled by CSS
  const src = $('rdpCanvas');
  const out = $('glCanvas');
  const stage = $('stage');
  const sw = src.width || 1280;
  const sh = src.height || 720;
  const cw = stage.clientWidth;
  const ch = stage.clientHeight;
  if (cw < 2 || ch < 2) return;
  const scale = Math.min(cw / sw, ch / sh);
  out.style.width = Math.max(1, Math.floor(sw * scale)) + 'px';
  out.style.height = Math.max(1, Math.floor(sh * scale)) + 'px';
  out.style.flex = '0 0 auto';
}

function initGL() {
  if (glState.tried) return glState.ready;
  glState.tried = true;
  const canvas = $('glCanvas');
  let gl = null;
  try {
    gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: true,
      failIfMajorPerformanceCaveat: false,
    });
  } catch (_) {
    gl = null;
  }
  if (!gl) {
    $('stage').classList.add('fallback-2d');
    return false;
  }

  const vsSrc = 'attribute vec2 a_pos; attribute vec2 a_tex; varying vec2 v_tex;' +
    'void main(){ v_tex = a_tex; gl_Position = vec4(a_pos, 0.0, 1.0); }';
  const fsSrc = 'precision mediump float; varying vec2 v_tex; uniform sampler2D u_tex;' +
    'void main(){ gl_FragColor = texture2D(u_tex, v_tex); }';

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
    }
    return s;
  }

  try {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('program link failed');
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 0, 1,
      1, -1, 1, 1,
      -1, 1, 0, 0,
      1, 1, 1, 0,
    ]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    const aTex = gl.getAttribLocation(prog, 'a_tex');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 16, 8);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // The quad's texcoords are already Y-down (v=0 is the canvas top row),
    // so the texture must NOT be flipped on upload.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    glState.gl = gl;
    glState.tex = tex;
    glState.prog = prog;
    glState.ready = true;
    return true;
  } catch (e) {
    console.warn('WebGL init failed, using 2D canvas:', e);
    $('stage').classList.add('fallback-2d');
    glState.ready = false;
    return false;
  }
}

function startRenderLoop() {
  cancelAnimationFrame(rafId);
  const step = () => {
    if (!active) return;
    rafId = requestAnimationFrame(step);
    const src = $('rdpCanvas');
    if (src.width < 2 || src.height < 2) return;
    if (!glState.ready) {
      fitCanvasToStage();
      return;
    }
    const gl = glState.gl;
    const out = $('glCanvas');
    if (out.width !== src.width || out.height !== src.height) {
      out.width = src.width;
      out.height = src.height;
      fitCanvasToStage();
    }
    if (src.width !== lastCanvasW || src.height !== lastCanvasH) {
      lastCanvasW = src.width;
      lastCanvasH = src.height;
      fitCanvasToStage();
      updateStatusLabel();
    }
    gl.viewport(0, 0, out.width, out.height);
    gl.bindTexture(gl.TEXTURE_2D, glState.tex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } catch (_) { /* canvas not ready yet */ }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  rafId = requestAnimationFrame(step);
}

function updateStatusLabel() {
  if (!active) return;
  const src = $('rdpCanvas');
  if (src.width >= 2 && src.height >= 2) {
    $('sessionStatus').textContent = src.width + '×' + src.height + ' · ' + t('status.auto');
  }
}

function applyAutoSize(force) {
  if (!session || !active) return;
  const { w, h } = fitSize();
  if (!force && w === lastW && h === lastH) return;
  if (w === lastW && h === lastH) return;
  lastW = w;
  lastH = h;
  requestResize(w, h);
}

// session.resize() can be refused right after connect: the server may not have
// opened the Display Control channel yet ("Display Control Virtual Channel is
// not available"). Keep retrying briefly until the canvas size changes.
// Note: session.desktopSize() can stay stale after a resize, so the rendered
// #rdpCanvas size is the source of truth here.
function canvasDesktopSize() {
  const c = $('rdpCanvas');
  return { width: c.width || 0, height: c.height || 0 };
}

function requestResize(w, h) {
  if (!session) return;
  const cur = canvasDesktopSize();
  if (cur.width >= 2 && Math.abs(cur.width - w) <= 2 && Math.abs(cur.height - h) <= 2) {
    pendingResize = null;
    return;
  }
  pendingResize = {
    w, h,
    baseW: cur.width,
    baseH: cur.height,
    tries: 0,
    lastAt: Date.now(),
    until: Date.now() + 8000,
  };
  retryResize();
}

function retryResize() {
  const p = pendingResize;
  if (!p || !session) return;
  p.tries++;
  p.lastAt = Date.now();
  try { session.resize(p.w, p.h); } catch (e) { console.warn('resize:', e); }
}

// ---------------------------------------------------------------- scancodes
const SCANCODES = {
  'Escape': 0x01, 'Digit1': 0x02, 'Digit2': 0x03, 'Digit3': 0x04,
  'Digit4': 0x05, 'Digit5': 0x06, 'Digit6': 0x07, 'Digit7': 0x08,
  'Digit8': 0x09, 'Digit9': 0x0A, 'Digit0': 0x0B, 'Minus': 0x0C,
  'Equal': 0x0D, 'Backspace': 0x0E, 'Tab': 0x0F,
  'KeyQ': 0x10, 'KeyW': 0x11, 'KeyE': 0x12, 'KeyR': 0x13,
  'KeyT': 0x14, 'KeyY': 0x15, 'KeyU': 0x16, 'KeyI': 0x17,
  'KeyO': 0x18, 'KeyP': 0x19, 'BracketLeft': 0x1A, 'BracketRight': 0x1B,
  'Enter': 0x1C, 'ControlLeft': 0x1D,
  'KeyA': 0x1E, 'KeyS': 0x1F, 'KeyD': 0x20, 'KeyF': 0x21,
  'KeyG': 0x22, 'KeyH': 0x23, 'KeyJ': 0x24, 'KeyK': 0x25,
  'KeyL': 0x26, 'Semicolon': 0x27, 'Quote': 0x28, 'Backquote': 0x29,
  'ShiftLeft': 0x2A, 'Backslash': 0x2B,
  'KeyZ': 0x2C, 'KeyX': 0x2D, 'KeyC': 0x2E, 'KeyV': 0x2F,
  'KeyB': 0x30, 'KeyN': 0x31, 'KeyM': 0x32, 'Comma': 0x33,
  'Period': 0x34, 'Slash': 0x35, 'ShiftRight': 0x36,
  'NumpadMultiply': 0x37, 'AltLeft': 0x38, 'Space': 0x39,
  'CapsLock': 0x3A,
  'F1': 0x3B, 'F2': 0x3C, 'F3': 0x3D, 'F4': 0x3E,
  'F5': 0x3F, 'F6': 0x40, 'F7': 0x41, 'F8': 0x42,
  'F9': 0x43, 'F10': 0x44,
  'NumLock': 0x45, 'ScrollLock': 0x46,
  'Numpad7': 0x47, 'Numpad8': 0x48, 'Numpad9': 0x49,
  'NumpadSubtract': 0x4A, 'Numpad4': 0x4B, 'Numpad5': 0x4C,
  'Numpad6': 0x4D, 'NumpadAdd': 0x4E, 'Numpad1': 0x4F,
  'Numpad2': 0x50, 'Numpad3': 0x51, 'Numpad0': 0x52,
  'NumpadDecimal': 0x53,
  'F11': 0x57, 'F12': 0x58,
  'NumpadEnter': 0xE01C, 'ControlRight': 0xE01D,
  'NumpadDivide': 0xE035, 'PrintScreen': 0xE037,
  'AltRight': 0xE038, 'Home': 0xE047, 'ArrowUp': 0xE048,
  'PageUp': 0xE049, 'ArrowLeft': 0xE04B, 'ArrowRight': 0xE04D,
  'End': 0xE04F, 'ArrowDown': 0xE050, 'PageDown': 0xE051,
  'Insert': 0xE052, 'Delete': 0xE053,
  'MetaLeft': 0xE05B, 'MetaRight': 0xE05C, 'ContextMenu': 0xE05D,
  'Pause': 0xE11D45,
};

// ---------------------------------------------------------------- input
let inputBound = false;
let touchId = null;

function sendEvents(events) {
  if (!session || !currentMod) return;
  try {
    const tx = new currentMod.InputTransaction();
    for (const ev of events) tx.addEvent(ev);
    session.applyInputs(tx);
  } catch (_) { /* session closing */ }
}

function sendKeyPress(code) {
  const sc = SCANCODES[code];
  if (sc === undefined || !currentMod) return;
  sendEvents([
    currentMod.DeviceEvent.keyPressed(sc),
    currentMod.DeviceEvent.keyReleased(sc),
  ]);
}

function remoteCoords(clientX, clientY) {
  const target = glState.ready ? $('glCanvas') : $('rdpCanvas');
  const rect = target.getBoundingClientRect();
  const src = $('rdpCanvas');
  if (rect.width < 1 || rect.height < 1 || src.width < 1 || src.height < 1) return null;
  let x = Math.round((clientX - rect.left) / rect.width * src.width);
  let y = Math.round((clientY - rect.top) / rect.height * src.height);
  x = Math.max(0, Math.min(src.width - 1, x));
  y = Math.max(0, Math.min(src.height - 1, y));
  return { x, y };
}

function isOverlayTarget(e) {
  const tg = e.target;
  return !!(tg && tg.closest && tg.closest('#fnPanel, #overlay, #kbInput'));
}

function bindInput() {
  if (inputBound) return;
  inputBound = true;
  const stage = $('stage');

  // ---- mouse ----
  stage.addEventListener('mousemove', (e) => {
    if (!session || !active || isOverlayTarget(e)) return;
    const p = remoteCoords(e.clientX, e.clientY);
    if (!p || !currentMod) return;
    sendEvents([currentMod.DeviceEvent.mouseMove(p.x, p.y)]);
  });

  stage.addEventListener('mousedown', (e) => {
    if (!session || !active || isOverlayTarget(e)) return;
    if (document.activeElement === $('kbInput')) $('kbInput').blur();
    e.preventDefault();
    const p = remoteCoords(e.clientX, e.clientY);
    if (!p || !currentMod) return;
    sendEvents([
      currentMod.DeviceEvent.mouseMove(p.x, p.y),
      currentMod.DeviceEvent.mouseButtonPressed(e.button),
    ]);
  });

  stage.addEventListener('mouseup', (e) => {
    if (!session || !active || isOverlayTarget(e)) return;
    e.preventDefault();
    if (!currentMod) return;
    sendEvents([currentMod.DeviceEvent.mouseButtonReleased(e.button)]);
  });

  stage.addEventListener('contextmenu', (e) => {
    if (e.target && e.target.closest && e.target.closest('#fnPanel, #overlay')) return;
    e.preventDefault();
  });

  stage.addEventListener('wheel', (e) => {
    if (!session || !active || !currentMod || isOverlayTarget(e)) return;
    e.preventDefault();
    const evs = [];
    if (e.deltaY !== 0) {
      evs.push(currentMod.DeviceEvent.wheelRotations(true, e.deltaY > 0 ? -1 : 1, 1));
    }
    if (e.deltaX !== 0) {
      evs.push(currentMod.DeviceEvent.wheelRotations(false, e.deltaX > 0 ? -1 : 1, 1));
    }
    if (evs.length) sendEvents(evs);
  }, { passive: false });

  // ---- touch (tap / drag as left button) ----
  stage.addEventListener('touchstart', (e) => {
    if (!session || !active || !currentMod || isOverlayTarget(e)) return;
    if (document.activeElement === $('kbInput')) $('kbInput').blur();
    const tp = e.changedTouches[0];
    if (!tp) return;
    const p = remoteCoords(tp.clientX, tp.clientY);
    if (!p) return;
    touchId = tp.identifier;
    sendEvents([
      currentMod.DeviceEvent.mouseMove(p.x, p.y),
      currentMod.DeviceEvent.mouseButtonPressed(0),
    ]);
    e.preventDefault();
  }, { passive: false });

  stage.addEventListener('touchmove', (e) => {
    if (!session || !active || !currentMod || touchId === null) return;
    for (const tp of e.changedTouches) {
      if (tp.identifier !== touchId) continue;
      const p = remoteCoords(tp.clientX, tp.clientY);
      if (p) sendEvents([currentMod.DeviceEvent.mouseMove(p.x, p.y)]);
    }
    e.preventDefault();
  }, { passive: false });

  const endTouch = (e) => {
    if (touchId === null) return;
    for (const tp of e.changedTouches) {
      if (tp.identifier !== touchId) continue;
      if (session && currentMod) sendEvents([currentMod.DeviceEvent.mouseButtonReleased(0)]);
      touchId = null;
    }
  };
  stage.addEventListener('touchend', endTouch, { passive: false });
  stage.addEventListener('touchcancel', endTouch, { passive: false });

  // ---- physical keyboard ----
  window.addEventListener('keydown', (e) => {
    if (!session || !active) return;
    if (e.target === $('kbInput')) return; // handled below
    if (e.target && e.target.closest && e.target.closest('#modal')) return;
    const sc = SCANCODES[e.code];
    if (sc === undefined) return;
    e.preventDefault();
    if (currentMod) sendEvents([currentMod.DeviceEvent.keyPressed(sc)]);
  });

  window.addEventListener('keyup', (e) => {
    if (!session || !active) return;
    if (e.target === $('kbInput')) return;
    const sc = SCANCODES[e.code];
    if (sc === undefined) return;
    e.preventDefault();
    if (currentMod) sendEvents([currentMod.DeviceEvent.keyReleased(sc)]);
  });

  // ---- on-screen keyboard textarea ----
  const kb = $('kbInput');
  kb.addEventListener('input', () => {
    const text = kb.value;
    kb.value = '';
    if (!session || !currentMod) return;
    for (const ch of text) {
      if (ch === '\n' || ch === '\r') sendKeyPress('Enter');
      else if (ch === '\b') sendKeyPress('Backspace');
      else {
        sendEvents([
          currentMod.DeviceEvent.unicodePressed(ch),
          currentMod.DeviceEvent.unicodeReleased(ch),
        ]);
      }
    }
  });

  kb.addEventListener('keydown', (e) => {
    if (!session || !currentMod) return;
    if (e.isComposing || e.keyCode === 229) return; // let the IME commit
    const special = {
      Backspace: 'Backspace', Enter: 'Enter', Tab: 'Tab', Escape: 'Escape',
      Delete: 'Delete', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
      ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    };
    const code = special[e.key];
    if (!code) return;
    e.preventDefault();
    sendKeyPress(code);
  });

  kb.addEventListener('blur', () => $('kbToggle').classList.remove('active'));

  // ---- function key panel ----
  $('fnPanel').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    e.preventDefault();
    btn.blur();
    if (btn.classList.contains('fn-close')) {
      $('fnPanel').classList.add('hidden');
      $('fnToggle').classList.remove('active');
      return;
    }
    if (btn.classList.contains('fn-mod')) {
      toggleMod(btn.dataset.code || '');
      return;
    }
    if (btn.dataset.code) sendKeyPress(btn.dataset.code);
  });
}

function toggleMod(code) {
  const sc = SCANCODES[code];
  if (sc === undefined || !currentMod || !session) return;
  if (stickyMods.has(code)) {
    stickyMods.delete(code);
    sendEvents([currentMod.DeviceEvent.keyReleased(sc)]);
  } else {
    stickyMods.add(code);
    sendEvents([currentMod.DeviceEvent.keyPressed(sc)]);
  }
  document.querySelectorAll('#fnPanel .fn-mod').forEach((b) => {
    b.classList.toggle('active', stickyMods.has(b.dataset.code || ''));
  });
}

function releaseStickyMods(sendRelease) {
  if (sendRelease && session && currentMod && stickyMods.size) {
    const evs = [];
    for (const code of stickyMods) {
      const sc = SCANCODES[code];
      if (sc !== undefined) evs.push(currentMod.DeviceEvent.keyReleased(sc));
    }
    if (evs.length) sendEvents(evs);
  }
  stickyMods.clear();
  document.querySelectorAll('#fnPanel .fn-mod').forEach((b) => b.classList.remove('active'));
}

// ---------------------------------------------------------------- clipboard
function setupClipboard(builder, mod) {
  let ready = false;

  builder.remoteClipboardChangedCallback((data) => {
    ready = true;
    try {
      if (!data || data.isEmpty()) return;
      const items = data.items ? data.items() : [];
      for (const item of items) {
        const mime = item.mimeType ? item.mimeType() : '';
        if (mime.indexOf('text/plain') === 0) {
          let value = item.value ? item.value() : null;
          if (value instanceof Uint8Array) value = new TextDecoder().decode(value);
          else if (value instanceof ArrayBuffer) value = new TextDecoder().decode(new Uint8Array(value));
          if (typeof value === 'string' && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(value).catch(() => {});
          }
          break;
        }
      }
    } catch (_) { /* ignore clipboard errors */ }
  });

  builder.forceClipboardUpdateCallback(async () => {
    if (ready) return;
    ready = true;
    let payload = '';
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        payload = await navigator.clipboard.readText();
      }
    } catch (_) { /* permission denied — send empty clipboard */ }
    try {
      const data = new mod.ClipboardData();
      if (payload) data.addText('text/plain', payload);
      if (session) await session.onClipboardPaste(data);
    } catch (_) { /* ignore */ }
  });
}

// ---------------------------------------------------------------- session
function cleanupSessionState() {
  active = false;
  cancelAnimationFrame(rafId);
  clearInterval(sizePoll);
  clearTimeout(resizeTimer);
  sizePoll = 0;
  releaseStickyMods(false);
  pendingResize = null;
  $('fnPanel').classList.add('hidden');
  $('fnToggle').classList.remove('active');
  $('kbToggle').classList.remove('active');
  try { $('kbInput').blur(); } catch (_) { /* ignore */ }
  $('kbInput').value = '';
  touchId = null;
}

async function disconnect() {
  const s = session;
  releaseStickyMods(true);
  session = null;
  connecting = false;
  cleanupSessionState();
  if (s) { try { s.shutdown(); } catch (_) { /* ignore */ } }
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch (_) { /* ignore */ }
  $('sessionView').classList.add('hidden');
  $('overlay').classList.add('hidden');
  $('listView').classList.remove('hidden');
}

function handleEnded(msg) {
  session = null;
  connecting = false;
  cleanupSessionState();
  showOverlay(t('conn.disconnected'), msg, false, true);
}

async function connectComputer(pc) {
  if (connecting) return;
  if (session) await disconnect();
  connecting = true;
  currentPC = pc;
  hideItemMenu();
  closeModal();
  $('listView').classList.add('hidden');
  $('sessionView').classList.remove('hidden');
  $('sessionTitle').textContent = pc.name || pc.host;
  $('sessionStatus').textContent = t('conn.connecting');
  $('overlayRetry').classList.add('hidden');
  showOverlay(t('conn.connecting'), t('conn.connecting.to', { addr: normalizeHost(pc.host) + ':' + (pc.port || 3389) }), true, false);

  try {
    const mod = await getWasm();
    if (!connecting) return; // user left while loading

    bindInput();
    initGL();

    const size = fitSize();
    const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let proxyURL = `${wsProto}//${location.host}${BASE}rdp/ws`;
    if (TOKEN) proxyURL += '?token=' + encodeURIComponent(TOKEN);

    const host = normalizeHost(pc.host);
    const builder = new mod.SessionBuilder();
    builder.username(pc.username || '');
    builder.password(pc.password || '');
    builder.destination(`${host}:${pc.port || 3389}`);
    builder.proxyAddress(proxyURL);
    builder.authToken(TOKEN || 'none');
    builder.desktopSize(new mod.DesktopSize(size.w, size.h));
    builder.renderCanvas($('rdpCanvas'));
    builder.extension(new mod.Extension('enable_credssp', true));
    // MS-RDPEDISP: lets session.resize() change the remote desktop size to
    // match the browser stage (adaptive resolution).
    builder.extension(new mod.Extension('display_control', true));
    builder.setCursorStyleCallbackContext($('glCanvas'));
    builder.setCursorStyleCallback(function (style) {
      $('glCanvas').style.cursor = style || 'default';
    });
    if (pc.options && pc.options.clipboard) setupClipboard(builder, mod);

    const s = await builder.connect();
    if (!connecting) { try { s.shutdown(); } catch (_) { /* ignore */ } return; }

    session = s;
    lastW = size.w;
    lastH = size.h;

    const ds = s.desktopSize();
    lastCanvasW = ds.width;
    lastCanvasH = ds.height;
    $('sessionStatus').textContent = `${ds.width}×${ds.height} · ${t('status.auto')}`;

    hideOverlay();
    connecting = false;
    active = true;
    startRenderLoop();
    fitCanvasToStage();

    // Retry a pending resize while the Display Control channel opens.
    // (The render loop watches #rdpCanvas for the actual desktop size;
    // session.desktopSize() can stay stale after a resize.)
    sizePoll = setInterval(() => {
      if (!session) return;
      try {
        if (pendingResize) {
          const p = pendingResize;
          const cur = canvasDesktopSize();
          const hitTarget = cur.width >= 2 && Math.abs(cur.width - p.w) <= 2 && Math.abs(cur.height - p.h) <= 2;
          const moved = cur.width >= 2 && (cur.width !== p.baseW || cur.height !== p.baseH);
          if (hitTarget || moved || Date.now() > p.until || p.tries >= 12) {
            pendingResize = null;
          } else if (Date.now() - p.lastAt >= 800) {
            retryResize();
          }
        }
      } catch (_) { /* ignore */ }
    }, 500);

    s.run().then((info) => {
      if (session === s) {
        const reason = info && typeof info.reason === 'function' ? info.reason() : '';
        handleEnded(reason ? t('conn.peerEnded', { reason }) : t('conn.ended'));
      }
    }).catch((err) => {
      if (session === s) handleEnded(t('conn.sessionErr') + formatError(err));
    });
  } catch (err) {
    connecting = false;
    session = null;
    cleanupSessionState();
    if (DEBUG && err) {
      try {
        console.error('rdp connect error:', err.message, 'kind=', typeof err.kind === 'function' ? err.kind() : '?',
          typeof err.backtrace === 'function' ? err.backtrace() : '');
      } catch (_) { /* ignore */ }
    }
    showOverlay(t('conn.failed'), formatError(err), false, true);
  }
}

// ---------------------------------------------------------------- UI wiring
function bindUI() {
  $('addBtn').addEventListener('click', () => openModal(null));
  $('modalClose').addEventListener('click', closeModal);
  $('modalCancel').addEventListener('click', closeModal);
  $('modal').addEventListener('click', (e) => {
    if (e.target === $('modal')) closeModal();
  });
  $('pcForm').addEventListener('submit', submitModal);

  $('itemMenu').addEventListener('click', (e) => {
    const btn = e.target.closest('.menu-item');
    if (!btn) return;
    const pc = computers.find((c) => c.id === menuTargetId);
    const action = btn.dataset.action;
    hideItemMenu();
    if (!pc) return;
    if (action === 'connect') connectComputer(pc);
    else if (action === 'edit') openModal(pc);
    else if (action === 'delete') deleteComputer(pc);
  });

  document.addEventListener('click', (e) => {
    const langBtn = e.target.closest && e.target.closest('.lang-btn');
    if (langBtn) {
      toggleLanguage();
      return;
    }
    if (e.target.closest && (e.target.closest('#itemMenu') || e.target.closest('.pc-menu-btn'))) return;
    hideItemMenu();
  });
  window.addEventListener('resize', hideItemMenu);

  $('backBtn').addEventListener('click', disconnect);
  $('disconnectBtn').addEventListener('click', disconnect);
  $('overlayBack').addEventListener('click', disconnect);
  $('overlayRetry').addEventListener('click', () => {
    if (currentPC) connectComputer(currentPC);
  });

  $('homeBtn').addEventListener('click', () => {
    location.href = BASE + (TOKEN ? '?token=' + encodeURIComponent(TOKEN) : '');
  });

  $('qualityGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (btn && btn.dataset.quality) setQuality(btn.dataset.quality);
  });

  // On-screen keyboard button: focuses the hidden textarea so the mobile
  // keyboard pops up; text arrives through the Unicode input channel.
  $('kbToggle').addEventListener('click', () => {
    const kb = $('kbInput');
    if (document.activeElement === kb) {
      kb.blur();
      return;
    }
    $('fnPanel').classList.add('hidden');
    $('fnToggle').classList.remove('active');
    $('kbToggle').classList.add('active');
    kb.value = '';
    try { kb.focus({ preventScroll: true }); } catch (_) { kb.focus(); }
  });

  $('fnToggle').addEventListener('click', () => {
    const panel = $('fnPanel');
    const show = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !show);
    $('fnToggle').classList.toggle('active', show);
    if (show) {
      try { $('kbInput').blur(); } catch (_) { /* ignore */ }
    }
  });

  $('fsToggle').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await $('sessionView').requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) { /* ignore */ }
  });

  // Adaptive resolution: re-fit and ask the remote desktop to resize.
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      fitCanvasToStage();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => applyAutoSize(false), 300);
    });
    ro.observe($('stage'));
  }
  window.addEventListener('resize', () => {
    fitCanvasToStage();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => applyAutoSize(false), 300);
  });

  // Esc closes the modal / item menu or leaves fullscreen.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('modal').classList.contains('hidden')) { closeModal(); return; }
      if (!$('itemMenu').classList.contains('hidden')) { hideItemMenu(); return; }
    }
  });
}

bindUI();
applyI18n();
loadComputers();
initLanguage().then(() => renderList());
