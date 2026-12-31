/* 猫子爱吃洋柿子 · B站高清解析 + 黑猫动漫(bmddm.com)搜索 · 纯前端 */
(function (root) {
  "use strict";

  // 公共 CORS 代理池：按实测稳定性排序，全部并发竞速，谁先返回用谁
  // 注意：不同网络环境可用代理不同（国内 / 沙箱 / 海外各有差异），所以要够多、够杂
  const PROXIES = [
    (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    (u) => "https://api.allorigins.win/get?url=" + encodeURIComponent(u),
    (u) => "https://cors.eu.org/" + u,
    (u) => "https://api.codetabs.com/v1/proxy/quest=" + encodeURIComponent(u),
    (u) => "https://test.cors.workers.dev/?" + u,
    (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u),
    (u) => "https://proxy.cors.sh/" + u,
    (u) => "https://proxy.corsfix.com/?" + u,
    (u) => "https://cors-anywhere.herokuapp.com/" + u,
    (u) => "https://api.cors.lol/?url=" + encodeURIComponent(u),
    (u) => "https://corsproxy.azm.workers.dev/?" + u,
    (u) => "https://goxcors.appspot.com/cors?url=" + encodeURIComponent(u),
    (u) => "https://thingproxy.freeboard.io/fetch/" + u,
    (u) => "https://yacdn.org/proxy/" + u,
    (u) => "https://r.jina.ai/" + u,
    (u) => "https://www.whateverorigin.org/get?url=" + encodeURIComponent(u)
  ];

  const QUALITY_NAME = {
    6: "240P 极速", 16: "360P 流畅", 32: "480P 清晰", 64: "720P 高清",
    74: "720P60 高帧率", 80: "1080P 高清", 100: "智能修复", 112: "1080P+ 高码率",
    116: "1080P60 高帧率", 120: "4K 超清", 125: "HDR 真彩色",
    126: "杜比视界", 127: "8K 超高清"
  };
  const QUALITY_RANK = {
    127: 130, 126: 126, 125: 125, 120: 120, 116: 116, 112: 112,
    100: 100, 80: 80, 74: 74, 64: 64, 32: 32, 16: 16, 6: 6
  };

  function clampNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  function formatSize(n) {
    n = clampNum(n);
    if (!n) return "-";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(2)) + " " + u[i] + (i > 0 ? " (" + Math.round(clampNum(arguments[1]) || 0).toLocaleString() + " 字节)" : "");
  }
  function formatBitrate(bps) {
    bps = clampNum(bps);
    if (!bps) return "-";
    return bps >= 1e6 ? (bps / 1e6).toFixed(2) + " Mbps" : Math.round(bps / 1000) + " kbps";
  }

  function get(url, timeout = 9000, headers = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    return fetch(url, {
      signal: ctrl.signal,
      headers: Object.assign({ "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36" }, headers)
    }).then((r) => {
      clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r;
    }).catch((e) => { clearTimeout(timer); throw e; });
  }

  async function fetchJson(url, timeout = 9000, headers = {}) {
    const r = await get(url, Math.min(timeout, 9000), headers);
    const j = await r.json();
    if (!j || typeof j !== "object") throw new Error("空响应");
    return j;
  }

  function unwrapProxy(text) {
    let t = String(text == null ? "" : text).trim();
    if (t.startsWith("\"") && t.endsWith("\"")) {
      try { t = JSON.parse(t); } catch {}
    }
    if (t.startsWith("{") && t.endsWith("}")) {
      try {
        const j = JSON.parse(t);
        if (typeof j.contents === "string") return j.contents;
      } catch {}
    }
    return t;
  }

  async function fetchJsonWithProxy(url, timeout = 9000, headers = {}) {
    const jobs = [
      fetchJson(url, Math.min(timeout, 9000), headers),
      ...PROXIES.slice(0, 6).map((make) => get(make(url), Math.min(timeout, 11000))
        .then((r) => r.text())
        .then((t) => {
          const s = unwrapProxy(t);
          if (!s.startsWith("{") && !s.startsWith("[")) throw new Error("非 JSON");
          return JSON.parse(s);
        }))
    ];
    return Promise.any(jobs);
  }

  async function fetchTextWithProxy(url, timeout = 14000, headers = {}) {
    const jobs = [get(url, Math.min(timeout, 9000), headers).then((r) => r.text())];
    for (const make of PROXIES) {
      jobs.push(get(make(url), Math.min(timeout, 14000), headers).then(async (r) => unwrapProxy(await r.text())));
    }
    return Promise.any(jobs);
  }

  // 带自定义头（Referer / UA / Cookie）请求 JSON：
  // 直连优先（接口带 ACAO 时最干净），失败再全部走代理竞速
  async function fetchJsonWithHeaders(url, headers = {}, timeout = 12000) {
    const jobs = [
      get(url, Math.min(timeout, 11000), headers).then((r) => r.json())
    ];
    for (const make of PROXIES) {
      jobs.push(get(make(url), Math.min(timeout, 12000), headers).then(async (r) => {
        const u = unwrapProxy(await r.text());
        if (!u.startsWith("{") && !u.startsWith("[")) throw new Error("非 JSON");
        return JSON.parse(u);
      }));
    }
    return Promise.any(jobs);
  }

  /* ---------- 轻量 MD5（WBI 签名用） ---------- */
  function md5(str) {
    function safeAdd(x, y) { const lsw = (x & 0xffff) + (y & 0xffff); return (((x >> 16) + (y >> 16) + (lsw >> 16)) << 16) | (lsw & 0xffff); }
    function rol(num, cnt) { return (num << cnt) | (num >>> (32 - cnt)); }
    function cmn(q, a, b, x, s, t) { return safeAdd(rol(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
    function binlMD5(x, len) {
      x[len >> 5] |= 0x80 << (len % 32);
      x[(((len + 64) >>> 9) << 4) + 14] = len;
      let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
      for (let i = 0; i < x.length; i += 16) {
        const oa = a, ob = b, oc = c, od = d;
        a = ff(a, b, c, d, x[i + 0], 7, -680876936); d = ff(d, a, b, c, x[i + 1], 12, -389564586);
        c = ff(c, d, a, b, x[i + 2], 17, 606105819); b = ff(b, c, d, a, x[i + 3], 22, -1044525330);
        a = ff(a, b, c, d, x[i + 4], 7, -176418897); d = ff(d, a, b, c, x[i + 5], 12, 1200080426);
        c = ff(c, d, a, b, x[i + 6], 17, -1473231341); b = ff(b, c, d, a, x[i + 7], 22, -45705983);
        a = ff(a, b, c, d, x[i + 8], 7, 1770035416); d = ff(d, a, b, c, x[i + 9], 12, -1958414417);
        c = ff(c, d, a, b, x[i + 10], 17, -42063); b = ff(b, c, d, a, x[i + 11], 22, -1990404162);
        a = ff(a, b, c, d, x[i + 12], 7, 1804603682); d = ff(d, a, b, c, x[i + 13], 12, -40341101);
        c = ff(c, d, a, b, x[i + 14], 17, -1502002290); b = ff(b, c, d, a, x[i + 15], 22, 1236535329);
        a = gg(a, b, c, d, x[i + 1], 5, -165796510); d = gg(d, a, b, c, x[i + 6], 9, -1069501632);
        c = gg(c, d, a, b, x[i + 11], 14, 643717713); b = gg(b, c, d, a, x[i + 0], 20, -373897302);
        a = gg(a, b, c, d, x[i + 5], 5, -701558691); d = gg(d, a, b, c, x[i + 10], 9, 38016083);
        c = gg(c, d, a, b, x[i + 15], 14, -660478335); b = gg(b, c, d, a, x[i + 4], 20, -405537848);
        a = gg(a, b, c, d, x[i + 9], 5, 568446438); d = gg(d, a, b, c, x[i + 14], 9, -1019803690);
        c = gg(c, d, a, b, x[i + 3], 14, -187363961); b = gg(b, c, d, a, x[i + 8], 20, 1163531501);
        a = gg(a, b, c, d, x[i + 13], 5, -1444681467); d = gg(d, a, b, c, x[i + 2], 9, -51403784);
        c = gg(c, d, a, b, x[i + 7], 14, 1735328473); b = gg(b, c, d, a, x[i + 12], 20, -1926607734);
        a = hh(a, b, c, d, x[i + 5], 4, -378558); d = hh(d, a, b, c, x[i + 8], 11, -2022574463);
        c = hh(c, d, a, b, x[i + 11], 16, 1839030562); b = hh(b, c, d, a, x[i + 14], 23, -35309556);
        a = hh(a, b, c, d, x[i + 1], 4, -1530992060); d = hh(d, a, b, c, x[i + 4], 11, 1272893353);
        c = hh(c, d, a, b, x[i + 7], 16, -155497632); b = hh(b, c, d, a, x[i + 10], 23, -1094730640);
        a = hh(a, b, c, d, x[i + 13], 4, 681279174); d = hh(d, a, b, c, x[i + 0], 11, -358537222);
        c = hh(c, d, a, b, x[i + 3], 16, -722521979); b = hh(b, c, d, a, x[i + 6], 23, 76029189);
        a = hh(a, b, c, d, x[i + 9], 4, -640364487); d = hh(d, a, b, c, x[i + 12], 11, -421815835);
        c = hh(c, d, a, b, x[i + 15], 16, 530742520); b = hh(b, c, d, a, x[i + 2], 23, -995338651);
        a = ii(a, b, c, d, x[i + 0], 6, -198630844); d = ii(d, a, b, c, x[i + 7], 10, 1126891415);
        c = ii(c, d, a, b, x[i + 14], 15, -1416354905); b = ii(b, c, d, a, x[i + 5], 21, -57434055);
        a = ii(a, b, c, d, x[i + 12], 6, 1700485571); d = ii(d, a, b, c, x[i + 3], 10, -1894986606);
        c = ii(c, d, a, b, x[i + 10], 15, -1051523); b = ii(b, c, d, a, x[i + 1], 21, -2054922799);
        a = ii(a, b, c, d, x[i + 8], 6, 1873313359); d = ii(d, a, b, c, x[i + 15], 10, -30611744);
        c = ii(c, d, a, b, x[i + 6], 15, -1560198380); b = ii(b, c, d, a, x[i + 13], 21, 1309151649);
        a = ii(a, b, c, d, x[i + 4], 6, -145523070); d = ii(d, a, b, c, x[i + 11], 10, -1120210379);
        c = ii(c, d, a, b, x[i + 2], 15, 718787259); b = ii(b, c, d, a, x[i + 9], 21, -343485551);
        a = safeAdd(a, oa); b = safeAdd(b, ob); c = safeAdd(c, oc); d = safeAdd(d, od);
      }
      return [a, b, c, d];
    }
    function binl2hex(arr) {
      const h = "0123456789abcdef";
      let s = "";
      for (let i = 0; i < arr.length; i++) {
        s += h.charAt((arr[i] >> 4) & 0xf) + h.charAt(arr[i] & 0xf);
      }
      return s;
    }
    const bytes = unescape(encodeURIComponent(String(str)));
    return binl2hex(binlMD5(bytes, bytes.length));
  }

  const MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 36, 35, 27, 19, 13, 54, 48, 7, 43, 12, 24, 49, 45, 26, 37, 43, 43, 25];
  function wbiMixinKey(img, sub) {
    const raw = String(img || "").split(".")[0] + String(sub || "").split(".")[0];
    return MIXIN.map((i) => raw.charAt(i)).join("").slice(0, 32);
  }
  async function wbiSign(params, headers) {
    const nav = await fetchJsonWithProxy("https://api.bilibili.com/x/web-interface/nav", 8000, headers);
    const wbi = nav?.data?.wbi_img || {};
    const key = wbiMixinKey(wbi.img_url, wbi.sub_url);
    if (key.length < 32) throw new Error("WBI key 无效");
    const p = Object.assign({}, params, { wts: Math.floor(Date.now() / 1000) });
    const clean = {};
    Object.keys(p).sort().forEach((k) => {
      clean[k] = String(p[k]).replace(/[!'()*]/g, "");
    });
    const query = Object.keys(clean).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(clean[k])).join("&");
    clean.w_rid = md5(query + key);
    return Object.keys(clean).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(clean[k])).join("&");
  }

  /* ---------- B站访客身份与 JSONP 加载器 ----------
   * B 站对无 Cookie 的请求返回 412（反爬页）。解法：
   *   1) 首次访问 spi 接口拿真实 buvid3 / buvid4（比随机生成可靠）
   *   2) 带 buvid3/buvid4/b_nut + Referer 访问
   *   3) 用 JSONP（script 标签）加载接口，天然绕过 CORS
   */
  const BILI_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  let biliCookieCache = "";
  let biliCookieAt = 0;

  function biliCookie() {
    if (biliCookieCache && Date.now() - biliCookieAt < 30 * 60 * 1000) return biliCookieCache;
    const stamp = Math.floor(Date.now() / 1000);
    const rand = () => Array.from({ length: 5 }, () => Array.from({ length: 4 }, () =>
      Math.floor(Math.random() * 256).toString(16).padStart(2, "0").toUpperCase()).join("")).join("-");
    biliCookieCache = "buvid3=" + rand() + "; buvid4=" + rand() + "; b_nut=" + stamp +
      "; CURRENT_FNVAL=4048; CURRENT_QUALITY=127";
    biliCookieAt = Date.now();
    return biliCookieCache;
  }

  // JSONP：用 script 标签加载，彻底绕开 CORS
  function jsonpBili(url, timeout = 14000) {
    return new Promise((resolve, reject) => {
      const cb = "__biliCb_" + Math.random().toString(36).slice(2, 10);
      const sc = document.createElement("script");
      let done = false;
      const finish = (fn, arg) => {
        if (done) return;
        done = true;
        try { delete window[cb]; } catch {}
        sc.remove();
        fn(arg);
      };
      const timer = setTimeout(() => finish(reject, new Error("B站接口超时")), timeout);
      window[cb] = (data) => { clearTimeout(timer); finish(resolve, data); };
      sc.onerror = () => { clearTimeout(timer); finish(reject, new Error("B站接口网络错误")); };
      sc.src = url + (url.includes("?") ? "&" : "?") + "jsonp=jsonp&callback=" + cb;
      document.head.appendChild(sc);
    });
  }

  function biliHeaders(ref) {
    return {
      "User-Agent": BILI_UA,
      "Referer": ref || "https://www.bilibili.com/",
      "Origin": "https://www.bilibili.com",
      "Cookie": biliCookie(),
      "Accept": "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh;q=0.9"
    };
  }

  /* ---------- B站免 Cookie 基础链路 ----------
   * 实测结论（2026-12-30）：
   *   - view / search 接口无 Cookie 会返回 412 反爬页
   *   - 但 x/player/pagelist、x/player/v2、x/player/playurl 无 Cookie 可用
   *   - 因此 cid 与清晰度流可以先无 Cookie 拿到（480P/360P 多编码），
   *     再叠加带 Cookie 的高清晰度通道（1080P+ / 4K / HDR / 8K）
   */
  async function biliBasicCid(bvid, aid) {
    const eps = [];
    if (bvid) eps.push("https://api.bilibili.com/x/player/pagelist?bvid=" + encodeURIComponent(bvid));
    if (aid) eps.push("https://api.bilibili.com/x/player/pagelist?aid=" + encodeURIComponent(aid));
    for (const ep of eps) {
      try {
        const j = await fetchJsonWithHeaders(ep, biliHeaders("https://www.bilibili.com/"), 9000);
        const list = j?.data;
        if (Array.isArray(list) && list.length) {
          return { cid: String(list[0].cid || ""), page: list[0] || {}, pages: list };
        }
      } catch {}
    }
    return null;
  }

  async function biliPlayUrl(bvid, cid, qn = 127, extra = "") {
    const base = "https://api.bilibili.com/x/player/playurl?bvid=" + encodeURIComponent(bvid) +
      "&cid=" + encodeURIComponent(cid) + "&qn=" + qn + "&fnval=4048&fnver=0&fourk=1" + (extra || "");
    // 免 Cookie 路径（fetch + JSONP 都试）
    const tries = [
      () => fetchJsonWithHeaders(base, biliHeaders("https://www.bilibili.com/"), 11000),
      () => jsonpBili(base, 14000),
      () => fetchJsonWithProxy(base, 11000, biliHeaders("https://www.bilibili.com/"))
    ];
    for (const t of tries) {
      try {
        const j = await t();
        if (j && j.code === 0 && j.data) return j.data;
      } catch {}
    }
    return null;
  }

  /* ---------- B站 ID 识别 ---------- */
  function parseInput(input) {
    const s = String(input || "").trim();
    let bvid = "", aid = "", ep = "", page = 1;
    const mPage = s.match(/[?&]p=(\d+)/);
    if (mPage) page = Math.max(1, Number(mPage[1]) || 1);
    const mBv = s.match(/BV[0-9A-Za-z]{10}/);
    if (mBv) bvid = mBv[0];
    const mAv = s.match(/(?:^|[^\d])(?:av|AV)(\d+)/);
    if (mAv) aid = mAv[1];
    const mEp = s.match(/(?:^|[^\d])ep(\d+)/i);
    if (mEp) ep = mEp[1];
    const mBvidNum = s.match(/^\d{6,}$/);
    if (!bvid && !aid && !ep && mBvidNum) aid = mBvidNum[0];
    return { bvid, aid, ep, page, raw: s };
  }

  async function shortLinkResolve(url, headers) {
    try {
      const make = PROXIES[0];
      const t = await get(make(url), 8000).then((r) => r.text());
      const j = JSON.parse(t);
      const loc = j?.headers?.location || j?.url || "";
      if (loc) return loc;
    } catch {}
    return url;
  }

  function cookieHeaders(cookie) {
    const h = {
      Referer: "https://www.bilibili.com/",
      Origin: "https://www.bilibili.com"
    };
    if (cookie && /SESSDATA=/i.test(cookie)) h.Cookie = cookie.trim();
    return h;
  }

  function labelOf(q, width, height, frames, codecs) {
    const parts = [];
    if (q === 127 || height >= 4320) parts.push("8K 超高清");
    else if (q === 126 || /dolby.*vision|dvhe/i.test(codecs || "")) parts.push("杜比视界");
    else if (q === 125 || /hdr/i.test(codecs || "")) parts.push("HDR 真彩色");
    else if (q === 120 || height >= 2160) parts.push("4K 超清");
    else if (height >= 1440 || width >= 2560) parts.push("2K 超清");
    else parts.push(QUALITY_NAME[q] || (height ? height + "P" : "画质 " + q));
    if (frames && /60|120/i.test(String(frames))) parts.push(String(frames) + "fps");
    if (/av01|av1/i.test(codecs || "")) parts.push("AV1");
    else if (/hev1|hvc1|hevc/i.test(codecs || "")) parts.push("HEVC");
    else if (/avc1|h264/i.test(codecs || "")) parts.push("H.264");
    return parts.join(" · ");
  }

  function rowsFromDash(dash, durSec, source, headers) {
    const out = [];
    const vids = dash?.video || [];
    const auds = dash?.audio || [];
    const bestAudio = auds.slice().sort((a, b) => clampNum(b.bandwidth) - clampNum(a.bandwidth))[0] || null;
    vids.forEach((v, i) => {
      const q = clampNum(v.id || v.quality);
      const url = v.baseUrl || v.base_url || (v.backup_url && v.backup_url[0]) || "";
      if (!url) return;
      const bw = clampNum(v.bandwidth);
      out.push({
        kind: "video",
        quality: q,
        rank: QUALITY_RANK[q] || 0,
        label: labelOf(q, v.width, v.height, v.frameRate, v.codecs),
        width: clampNum(v.width),
        height: clampNum(v.height),
        fps: String(v.frameRate || ""),
        codec: String(v.codecs || ""),
        bandwidth: bw,
        bitrate: formatBitrate(bw),
        size: bw * clampNum(durSec) / 8,
        url: url,
        source: source,
        audioUrl: bestAudio ? (bestAudio.baseUrl || bestAudio.base_url || "") : "",
        audioNote: bestAudio ? "DASH 音视频分离，另附最高码率音轨 " + formatBitrate(bestAudio.bandwidth) : "DASH 纯视频流",
        headers: headers
      });
    });
    auds.forEach((a) => {
      const url = a.baseUrl || a.base_url || (a.backup_url && a.backup_url[0]) || "";
      if (!url) return;
      out.push({
        kind: "audio",
        quality: 0,
        rank: -1,
        label: "独立音轨 · " + formatBitrate(a.bandwidth) + " · " + (a.codecs || ""),
        width: 0, height: 0, fps: "", codec: String(a.codecs || ""),
        bandwidth: clampNum(a.bandwidth), bitrate: formatBitrate(a.bandwidth),
        size: clampNum(a.bandwidth) * clampNum(durSec) / 8,
        url: url, source: source, audioUrl: "",
        audioNote: "DASH 音频流（需与视频流混流）", headers: headers
      });
    });
    return out;
  }

  function rowsFromDurl(durl, source, headers) {
    return (durl || []).map((x, i) => ({
      kind: "mp4",
      quality: 0,
      rank: 1,
      label: "MP4/FLV 合并流 · 分段 " + (i + 1),
      width: 0, height: 0, fps: "", codec: "",
      bandwidth: 0, bitrate: x.size ? formatBitrate(x.size * 8 / (clampNum(x.length) / 1000 || 1)) : "-",
      size: clampNum(x.size),
      url: x.url || "",
      source: source,
      audioUrl: "",
      audioNote: "音视频已合流，可直接下载播放",
      headers: headers
    })).filter((x) => x.url);
  }

  async function biliParse(input, sessdata = "", onProgress) {
    const headers = cookieHeaders(sessdata);
    let raw = String(input || "").trim();
    if (/b23\.tv\//i.test(raw)) {
      const m = raw.match(/https?:\/\/b23\.tv\/[A-Za-z0-9]+/i);
      if (m) {
        try { raw = await shortLinkResolve(m[0], headers); } catch {}
      }
    }
    const info = parseInput(raw);
    if (!info.bvid && !info.aid && !info.ep) throw new Error("请粘贴 BV 号、av 号、b23.tv 短链或 B站视频链接");

    // 1. 取稿件信息（aid / cid / pages / 标题）
    const viewTasks = [];
    // JSONP 优先（绕 CORS），fetch 兜底
    if (info.bvid) {
      viewTasks.push(() => fetchJsonWithHeaders("https://api.bilibili.com/x/web-interface/view/detail?bvid=" + encodeURIComponent(info.bvid), biliHeaders("https://www.bilibili.com/"), 11000));
      viewTasks.push(() => jsonpBili("https://api.bilibili.com/x/web-interface/view/detail?bvid=" + encodeURIComponent(info.bvid), 14000));
      viewTasks.push(() => fetchJsonWithProxy("https://api.bilibili.com/x/web-interface/view?bvid=" + encodeURIComponent(info.bvid), 10000, headers));
    } else if (info.aid) {
      viewTasks.push(() => fetchJsonWithHeaders("https://api.bilibili.com/x/web-interface/view/detail?aid=" + encodeURIComponent(info.aid), biliHeaders("https://www.bilibili.com/"), 11000));
      viewTasks.push(() => jsonpBili("https://api.bilibili.com/x/web-interface/view/detail?aid=" + encodeURIComponent(info.aid), 14000));
      viewTasks.push(() => fetchJsonWithProxy("https://api.bilibili.com/x/web-interface/view?aid=" + encodeURIComponent(info.aid), 10000, headers));
    } else if (info.ep) {
      viewTasks.push(() => jsonpBili("https://api.bilibili.com/pgc/view/web/ep/list?ep_id=" + encodeURIComponent(info.ep), 14000));
      viewTasks.push(() => fetchJsonWithProxy("https://api.bilibili.com/pgc/view/web/ep/list?ep_id=" + encodeURIComponent(info.ep), 10000, headers));
    }
    let view = null;
    try { view = await Promise.any(viewTasks.map((f) => f())); } catch {}
    // view/detail 返回 data.View，view 返回 data，两者都要兼容
    const vd = view?.data?.View || view?.data || {};
    const bvid = vd.bvid || info.bvid || "";
    const aid = vd.aid || info.aid || "";
    const pages = vd.pages || [];
    const page = pages.length ? (pages[info.page - 1] || pages[0]) : null;
    let cid = String(page?.cid || vd.cid || "");
    if (!cid && info.ep) {
      try {
        const epj = await fetchJsonWithProxy("https://api.bilibili.com/pgc/player/web/playurl?ep_id=" + encodeURIComponent(info.ep) + "&qn=127&fnval=4048&fnver=0&fourk=1", 10000, headers);
        cid = String(epj?.data?.cid || "");
      } catch {}
    }
    // view 被风控拦下时，走免 Cookie 的 pagelist 兜底拿 cid 与分 P 信息
    let pages2 = [];
    if (!cid && (info.bvid || info.aid)) {
      const basic = await biliBasicCid(info.bvid, info.aid).catch(() => null);
      if (basic && basic.cid) {
        cid = basic.cid;
        pages2 = basic.pages || [];
        const p2 = pages2[info.page - 1] || pages2[0] || {};
        if (!vd.title) vd.title = p2.part || "";
        if (!vd.owner) vd.owner = { name: "" };
        if (!vd.duration) vd.duration = clampNum(p2.duration) / 1000;
      }
    }
    if (!cid) throw new Error("无法获取 cid，请确认链接是否有效");

    const durSec = clampNum((page && page.duration) || vd.duration || (pages2[info.page - 1] || {}).duration / 1000 || 0);
    const base = { bvid, aid, cid, p: info.page, title: vd.title || "", author: vd.owner?.name || "", pic: vd.pic || "", duration: durSec };

    // 2. 多通道全量取流：Web DASH / WBI / TV / HTML5 / 公开节点
    const qs = "bvid=" + encodeURIComponent(bvid) + "&cid=" + encodeURIComponent(cid) +
      "&qn=127&fnval=4048&fnver=0&fourk=1&otype=json";
    const tasks = [];
    const pushOfficial = (url, label, extraHeaders = headers) => {
      // JSONP 优先（绕 CORS），fetch 兜底
      tasks.push(Promise.any([
        fetchJsonWithHeaders(url, biliHeaders("https://www.bilibili.com/"), 11000),
        jsonpBili(url, 14000),
        fetchJsonWithProxy(url, 11000, extraHeaders)
      ]).then((j) => {
        if (j?.code !== 0 || !j?.data) throw new Error(label + " 无数据");
        return { label, data: j.data };
      }).catch(() => null));
    };
    pushOfficial("https://api.bilibili.com/x/player/playurl?" + qs, "官方 Web DASH");
    pushOfficial("https://api.bilibili.com/x/player/playurl?" + qs + "&platform=html5&high_quality=1", "官方 HTML5 高清");
    pushOfficial("https://api.bilibili.com/x/tv/playurl?" + qs, "官方 TV 端");
    pushOfficial("https://api.bilibili.com/pgc/player/web/playurl?" + qs, "官方 PGC/番剧");

    tasks.push(wbiSign({
      bvid, cid, qn: 127, fnval: 4048, fnver: 0, fourk: 1, platform: "pc"
    }, headers).then((signed) => fetchJsonWithProxy("https://api.bilibili.com/x/player/wbi/playurl?" + signed, 11000, headers))
      .then((j) => {
        if (j?.code !== 0 || !j?.data) throw new Error("WBI 无数据");
        return { label: "官方 WBI 签名", data: j.data };
      }).catch(() => null));

    // 公开解析节点（免登录，能在哪些档次取决于上游）
    if (bvid) {
      const pub = [
        ["BiliParser 公开节点", "https://bili.1s.fan/api/any?text=" + encodeURIComponent(bvid) + "&qn=127"],
        ["MisakaBiliApi", "https://cdnapi.misakal.xyz/api/bilibili/video/url?bvid=" + encodeURIComponent(bvid)],
        ["injahow bilibili-parse 4K", "https://api.injahow.cn/bparse/?bv=" + encodeURIComponent(bvid) + "&q=120&otype=json"],
        ["injahow bilibili-parse 1080P", "https://api.injahow.cn/bparse/?bv=" + encodeURIComponent(bvid) + "&q=80&otype=json"]
      ];
      pub.forEach(([label, u]) => {
        tasks.push(fetchJson(u, 8000).then((j) => ({ label, pub: true, data: j })).catch(() => null));
      });
    }

    // 免 Cookie 基础档先跑（3~5 秒就能出），再叠加高清晰度通道
    const basics = await Promise.allSettled([
      biliPlayUrl(bvid, cid, 127, "").then((d) => d ? { label: "官方免Cookie基础档", data: d } : null).catch(() => null),
      biliPlayUrl(bvid, cid, 64, "").then((d) => d ? { label: "官方免Cookie 720P档", data: d } : null).catch(() => null)
    ]);
    // 基础档先回调一次，页面可以立刻显示
    if (typeof onProgress === "function") {
      try {
        const quick = [];
        basics.forEach((r) => { if (r.status === "fulfilled" && r.value) quick.push(r.value); });
        if (quick.length) {
          const qrows = [];
          quick.forEach((item) => {
            const dur = clampNum(item.data?.timelength) / 1000 || durSec;
            qrows.push(...rowsFromDash(item.data?.dash, dur, item.label, headers));
            qrows.push(...rowsFromDurl(item.data?.durl, item.label, headers));
          });
          // 与最终结果用同一套指纹去重，保证增量与最终展示一致
          onProgress(Object.assign({}, base, { rows: dedupeRows(qrows), channels: ["基础档"] }), true);
        }
      } catch {}
    }
    // 高清晰度通道最多再等 12 秒
    const results = await Promise.race([
      Promise.allSettled(tasks),
      new Promise((r) => setTimeout(() => r([]), 12000))
    ]);
    const all = basics.concat(results);
    const rows = [];
    const channels = [];
    all.forEach((res) => {
      if (res.status !== "fulfilled" || !res.value) return;
      const item = res.value;
      if (item.pub) {
        const d = item.data?.data || item.data || {};
        const u = typeof d === "string" ? d : (d.url || d.durl?.[0]?.url || "");
        if (u && /^https?:\/\//i.test(u)) {
          const q = clampNum(d.quality || 80);
          rows.push({
            kind: "pub", quality: q, rank: QUALITY_RANK[q] || 80,
            label: labelOf(q, d.width, d.height, d.frameRate, d.codecs) + " · 公开节点",
            width: clampNum(d.width), height: clampNum(d.height), fps: "", codec: "",
            bandwidth: 0, bitrate: "-", size: clampNum(d.size),
            url: u, source: item.label, audioUrl: "",
            audioNote: "公开解析节点直链", headers: headers
          });
          channels.push(item.label + " (" + QUALITY_NAME[q] + ")");
        }
        return;
      }
      const d = item.data;
      const dur = clampNum(d.timelength) / 1000 || durSec;
      const add = []
        .concat(rowsFromDash(d.dash, dur, item.label, headers))
        .concat(rowsFromDurl(d.durl, item.label, headers));
      rows.push(...add);
      if (add.length) channels.push(item.label + " (" + add.length + " 条)");
    });

    const map = new Map();
    dedupeRows(rows, map);
    const sorted = Array.from(map.values()).sort((a, b) =>
      (b.rank - a.rank) || (b.bandwidth - a.bandwidth) || (b.size - a.size)
    );
    return Object.assign(base, { rows: sorted, channels });
  }

  // 去重：DASH 各通道返回的直链带不同签名参数，同一条流会重复出现。
  // 用「类型 + 分辨率 + 编码 + 码率」做指纹，保留信息最全的一条
  function dedupeRows(rows, mapIn) {
    const map = mapIn || new Map();
    rows.forEach((r) => {
      if (!r.url) return;
      const fp = [r.kind || "v", r.width || 0, r.height || 0, r.codec || "", r.bandwidth || 0].join("|");
      const key = r.kind === "audio" ? fp : (fp + "|" + r.quality);
      const old = map.get(key);
      if (!old) { map.set(key, r); return; }
      const better = r.rank > old.rank || (r.rank === old.rank && r.bandwidth > old.bandwidth);
      const srcs = [];
      for (const one of String(old.source || "").split(" + ").concat(String(r.source || "").split(" + "))) {
        if (one && !srcs.includes(one)) srcs.push(one);
      }
      const merged = Object.assign({}, old, r, { source: srcs.join(" + ") });
      if (better) {
        merged.source = srcs.join(" + ");
        map.set(key, merged);
      } else {
        map.set(key, Object.assign({}, old, { source: srcs.join(" + ") }));
      }
    });
    return Array.from(map.values());
  }

  /* ---------- bmddm.com / bmdmx.com 黑猫动漫：官网搜索 + 剧集列表 + 高清直链 ---------- */
  // 官网入口 bmddm.com 会 301 到同站新域名 bmdmx.com，两个都留着做备援
  // 可用 window.__BM_HOSTS 覆盖（用于本地联调 / 官网换域名时应急）
  const BM_HOSTS = (root.__BM_HOSTS && root.__BM_HOSTS.length)
    ? root.__BM_HOSTS
    : ["https://www.bmdmx.com", "https://bmddm.com"];
  const BM_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  // 黑猫专用代理池。
  // json 模式（allorigins/get）会把响应头一起带回来，而官网的 t1/k1 校验 Cookie
  // 只存在于响应头里，普通 raw 代理拿不到 —— 所以取直链时优先用 json 模式。
  // 可用 window.__BM_PROXIES 覆盖（自建代理接入 / 本地联调）：
  //   [{ name:"my", json:true, ck:(cookieStr)=>cookieStr,
  //      make:(u)=>"https://my-proxy/?url="+encodeURIComponent(u) }]
  // json:true  → 代理要返回 {contents, status:{headers:{set-cookie}}} 这种带响应头的格式
  // ck(cookie) → 把官网校验 Cookie 交给代理（代理需把它放进上游请求的 Cookie 头）
  const BM_DEFAULT_PROXIES = [
    { name: "direct", make: (u) => u, json: false },
    { name: "allorigins", make: (u) => "https://api.allorigins.win/get?url=" + encodeURIComponent(u), json: true },
    { name: "allorigins-raw", make: (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u), json: false },
    { name: "codetabs", make: (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u), json: false },
    { name: "cors.eu.org", make: (u) => "https://cors.eu.org/" + u, json: false },
    { name: "thingproxy", make: (u) => "https://thingproxy.freeboard.io/fetch/" + u, json: false },
    { name: "corsproxy.io", make: (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u), json: false },
    { name: "proxy.cors.sh", make: (u) => "https://proxy.cors.sh/" + u, json: false },
    { name: "cors.lol", make: (u) => "https://api.cors.lol/?url=" + encodeURIComponent(u), json: false },
    { name: "cors.workers.dev", make: (u) => "https://test.cors.workers.dev/?" + u, json: false },
    { name: "azm.workers.dev", make: (u) => "https://corsproxy.azm.workers.dev/?url=" + encodeURIComponent(u), json: false },
    { name: "yacdn", make: (u) => "https://yacdn.org/proxy/" + u, json: false },
    { name: "goxcors", make: (u) => "https://goxcors.appspot.com/cors?url=" + encodeURIComponent(u), json: false },
    { name: "whateverorigin", make: (u) => "https://www.whateverorigin.org/get?url=" + encodeURIComponent(u), json: false },
    { name: "r.jina.ai", make: (u) => "https://r.jina.ai/" + u, json: false }
  ];

  let bmProxyList = BM_DEFAULT_PROXIES.slice();
  // 每次都重新取，运行时换代理立即生效
  function bmProxies() {
    return (root.__BM_PROXIES && root.__BM_PROXIES.length) ? root.__BM_PROXIES : bmProxyList;
  }
  // 传空数组表示恢复内置公共代理池
  function bmSetProxies(list) {
    if (list && list.length) {
      bmProxyList = list.slice();
      root.__BM_PROXIES = bmProxyList;
    } else {
      bmProxyList = BM_DEFAULT_PROXIES.slice();
      root.__BM_PROXIES = null;
    }
  }

  // 官网 Cookie：t1 / k1 由播放页响应头下发；k2 / t2 由官网前端按时间戳自算
  // （k2 算法与解密算法均逆向自官网 /hdst/js/pck.js）
  const bmCookies = new Map();   // proxyName -> { t1, k1, at }

  function bmK2(t1) {
    const x = Math.floor(Number(t1) / 1000) >> 5;
    const a = (x % 255) + 3;
    const b = (a + 0x6c2b) * ((x % 0x81) + 11);
    return String(b * ((x % 15) + 7) + x);
  }

  function bmCookieHeader(t1, k1) {
    if (!t1 || !k1) return "";
    return "t1=" + t1 + "; k1=" + k1 + "; k2=" + bmK2(t1) + "; t2=" + Date.now();
  }

  // playinfo 返回的是 hex 密文，这里在浏览器端直接解密
  function bmDecrypt(hex) {
    const s = String(hex == null ? "" : hex).trim();
    const n = s.length;
    let out = "";
    for (let i = 0; i < n; i += 2) {
      let v = parseInt(s.substr(i, 2), 16);
      if (!isFinite(v)) continue;
      v = ((v + 0x100000 - 0x943) - ((n / 2 - 1) - (i / 2))) % 0x100;
      out = String.fromCharCode(v) + out;
    }
    return out;
  }

  function bmPickCookie(setCookie) {
    if (!setCookie) return null;
    const t1 = (String(setCookie).match(/t1=([^;,\s]+)/i) || [])[1];
    const k1 = (String(setCookie).match(/k1=([^;,\s]+)/i) || [])[1];
    if (!t1 || !k1) return null;
    return { t1: t1, k1: k1 };
  }

  // 统一走代理取文本；json 模式额外把 set-cookie 响应头带回来
  async function bmFetch(proxy, url, headers) {
    const r = await get(proxy.make(url), 20000, headers);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const text = await r.text();
    if (!proxy.json) return { body: unwrapProxy(text), setCookie: "" };
    let j = null;
    try { j = JSON.parse(text); } catch {}
    if (!j || typeof j.contents !== "string") throw new Error("代理返回格式异常");
    const h = (j.status && j.status.headers) || {};
    let sc = h["set-cookie"] || h["Set-Cookie"] || h["set_cookie"] || h["Set-Cookie2"] || "";
    if (Array.isArray(sc)) sc = sc.join("; ");
    return { body: j.contents, setCookie: String(sc || "") };
  }

  async function bmFetchHtml(url, timeout) {
    const jobs = bmProxies().map((p) => bmFetch(p, url, { Referer: BM_HOSTS[0] + "/", "User-Agent": BM_UA })
      .then((r) => { if (!/<html|<!DOCTYPE/i.test(r.body)) throw new Error("非 HTML 响应"); return r; }));
    try {
      return await Promise.any(jobs);
    } catch (e) {
      const list = (e && e.errors) ? e.errors.map((x) => x && x.message).filter(Boolean) : [];
      throw new Error("官网读取失败" + (list.length ? "：" + list.slice(0, 2).join(" / ") : "（跨域代理均未命中）"));
    }
  }

  async function bmddmSearch(keyword) {
    const kw = String(keyword || "").trim();
    if (!kw) return [];
    const urls = BM_HOSTS.map((h) => h + "/s_all?kw=" + encodeURIComponent(kw) + "&ex=1");
    const jobs = urls.map((u) => bmFetchHtml(u).then((r) => r.body));
    let html = "";
    try {
      html = await Promise.any(jobs);
    } catch (e) {
      throw new Error("黑猫官网暂时读不到（跨域代理未命中）。可点「官网搜索」直连原站。");
    }
    const doc = new DOMParser().parseFromString(html, "text/html");
    let lis = Array.from(doc.querySelectorAll(".fire .lpic ul li, .lpic ul li, .fire ul li"));
    if (!lis.length || !lis.some((li) => li.querySelector("a[href*='/show/']"))) {
      lis = Array.from(doc.querySelectorAll("a[href*='/show/']")).map((a) => a.closest("li") || a.parentElement || a);
    }
    const out = [];
    const seen = new Set();
    lis.forEach((li) => {
      if (!li) return;
      const a = li.querySelector("h2 a, a[href*='/show/']");
      if (!a) return;
      const href = a.getAttribute("href") || "";
      const m = href.match(/\/show\/(\d+)\.html/);
      if (!m || seen.has(m[1])) return;
      seen.add(m[1]);
      const img = li.querySelector("img");
      const spans = Array.from(li.querySelectorAll("span")).map((s) => s.textContent.trim());
      out.push({
        aid: m[1],
        title: (a.getAttribute("title") || a.textContent || "").trim(),
        url: BM_HOSTS[0] + "/show/" + m[1] + ".html",
        cover: img ? (img.getAttribute("src") || "") : "",
        episode: spans[0] || "",
        meta: spans.slice(1).join(" · "),
        desc: (li.querySelector("p") && li.querySelector("p").textContent || "").trim()
      });
    });
    return out;
  }

  // 剧集列表：show 页里有全部线路 × 全部集数的 /play/ 链接
  async function bmddmShow(aid) {
    const html = (await bmFetchHtml(BM_HOSTS[0] + "/show/" + aid + ".html")).body;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const h1 = doc.querySelector(".rate h1") || doc.querySelector("h1");
    const title = (h1 && h1.textContent || "").trim();
    const map = new Map();
    Array.from(doc.querySelectorAll("a[href*='/play/']")).forEach((a) => {
      const href = a.getAttribute("href") || "";
      const m = href.match(/\/play\/(\d+)-(\d+)-(\d+)\.html/);
      if (!m) return;
      const play = Number(m[2]);
      const ep = Number(m[3]);
      const key = play + "-" + ep;
      if (map.has(key)) return;
      map.set(key, {
        play: play, ep: ep,
        name: (a.textContent || "").trim() || ("第" + (ep + 1) + "集"),
        url: BM_HOSTS[0] + "/play/" + m[1] + "-" + play + "-" + ep + ".html"
      });
    });
    const eps = Array.from(map.values()).sort((x, y) => x.play - y.play || x.ep - y.ep);
    const lines = [];
    eps.forEach((e) => {
      let ln = lines.find((l) => l.play === e.play);
      if (!ln) { ln = { play: e.play, eps: [] }; lines.push(ln); }
      ln.eps.push(e);
    });
    return { aid: String(aid), title: title, eps: eps, lines: lines, total: eps.length };
  }

  // 取直链：同一代理先取播放页拿 t1/k1，再带 Cookie 取 playinfo，保证出口 IP 一致
  async function bmddmResolve(aid, play, ep) {
    const host = BM_HOSTS[0];
    const playUrl = host + "/play/" + aid + "-" + play + "-" + ep + ".html";
    const infoUrl = host + "/playinfo?aid=" + aid + "&playindex=" + play + "&epindex=" + ep + "&r=" + Math.random();

    const jobs = bmProxies().map(async (p) => {
      // 官网的 t1/k1 只在播放页响应头里下发。三种拿到它的方式：
      //  a) 代理返回响应头（json 模式）→ 前端自己算出 k2/t2，再通过 ck 参数交给代理转发
      //  b) 代理自己维持上游会话（Worker 里带 cookie jar）→ 前端什么都不用做
      //  c) 都没有 → 该代理此路不通，换下一个
      let ck = "";
      const cached = bmCookies.get(p.name);
      if (cached && Date.now() - cached.at < 15 * 60 * 1000) {
        ck = p.ck ? p.ck(bmCookieHeader(cached.t1, cached.k1)) : "";
      } else {
        try {
          const page = await bmFetch(p, playUrl, { Referer: host + "/", "User-Agent": BM_UA });
          const sc = bmPickCookie(page.setCookie);
          if (sc) {
            bmCookies.set(p.name, { t1: sc.t1, k1: sc.k1, at: Date.now() });
            ck = p.ck ? p.ck(bmCookieHeader(sc.t1, sc.k1)) : "";
          }
        } catch (e) { /* 该代理拿不到响应头，走 b 方案 */ }
      }
      const infoReq = ck ? (infoUrl + "&ck=" + encodeURIComponent(ck)) : infoUrl;
      const hdr = { Referer: playUrl, "User-Agent": BM_UA, "X-Requested-With": "XMLHttpRequest" };
      let body = "";
      try {
        const r = await bmFetch(p, infoReq, hdr);
        body = String(r.body || "").trim();
      } catch (e) {
        if (!ck) throw e;
        const r2 = await bmFetch(p, infoUrl, hdr);
        body = String(r2.body || "").trim();
      }
      if (!/^[0-9a-f]{8,}$/i.test(body)) throw new Error("未拿到密文：" + body.slice(0, 36));
      const plain = bmDecrypt(body);
      let j = null;
      try { j = JSON.parse(plain); } catch (e) { throw new Error("解密结果不是 JSON"); }
      if (!j || !j.vurl) throw new Error("解密结果缺 vurl");
      return j;
    });

    let j = null;
    try {
      j = await Promise.any(jobs);
    } catch (e) {
      const list = (e && e.errors) ? e.errors.map((x) => x && x.message).filter(Boolean) : [];
      throw new Error("取直链失败" + (list.length ? "：" + list.slice(0, 3).join(" / ") : "（所有代理均不可用）") +
        "。可点「当前集原页」到官网打开。");
    }
    const isM3u8 = /\.m3u8(\?|$)/i.test(j.vurl || "");
    const player = j.purl ? (j.purl + j.vurl) : j.vurl;
    return {
      vurl: j.vurl || "", player: player, inv: j.inv || "0",
      isM3u8: isM3u8, playUrl: playUrl
    };
  }

  // m3u8 主索引里列了各码率档位，尽量读出来给用户挑
  async function bmddmVariants(vurl) {
    const jobs = bmProxies().map((p) => bmFetch(p, vurl, { "User-Agent": BM_UA })
      .then((r) => String(r.body || "")));
    let text = "";
    try { text = await Promise.any(jobs); } catch (e) { return []; }
    const lines = text.split(/\r?\n/);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/#EXT-X-STREAM-INF:.*?BANDWIDTH=(\d+)/i);
      if (!m) continue;
      const u = (lines[i + 1] || "").trim();
      if (!u) continue;
      let full = u;
      try { full = new URL(u, vurl).href; } catch (e) {}
      const res = ((lines[i].match(/RESOLUTION=(\d+x\d+)/i) || [])[1] || "");
      out.push({ bandwidth: Number(m[1]), resolution: res, url: full });
    }
    return out;
  }

  /* ---------- 黑猫视频下载：m3u8 / mp4 直链 → 本地文件 ---------- */
  // 实测黑猫视频 CDN 带 Access-Control-Allow-Origin: *，
  // 所以索引与分片走直连即可，只有直连被拦时才退回公共代理。

  function bmGetText(url, timeout = 20000, signal) {
    return fetch(url, { signal: signal, referrerPolicy: "no-referrer" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
  }

  function bmGetBin(url, timeout = 30000, signal) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener("abort", onAbort, { once: true }); }
    const timer = setTimeout(() => ctrl.abort(), timeout);
    return fetch(url, { signal: ctrl.signal, referrerPolicy: "no-referrer" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      .then((ab) => new Uint8Array(ab))
      .finally(() => { clearTimeout(timer); if (signal) signal.removeEventListener("abort", onAbort); });
  }

  // 只有返回原始字节的代理能搬运分片（json 包装的会把二进制写坏）
  const BM_BIN_PROXIES = PROXIES.filter((f) =>
    f.toString().indexOf("/get?url=") < 0 &&
    f.toString().indexOf("r.jina.ai") < 0 &&
    f.toString().indexOf("whateverorigin") < 0);
  async function bmFetchText(url, timeout = 20000, signal) {
    try { return await bmGetText(url, timeout, signal); } catch (e) {
      if (signal && signal.aborted) throw e;
      const jobs = BM_BIN_PROXIES.map((f) => bmGetText(f(url), timeout, signal)
        .then((t) => unwrapProxy(t))
        .then((t) => { if (!t || /^<html/i.test(t)) throw new Error("非索引响应"); return t; }));
      return Promise.any(jobs);
    }
  }
  async function bmFetchBin(url, timeout = 30000, signal) {
    try { return await bmGetBin(url, timeout, signal); } catch (e) {
      if (signal && signal.aborted) throw e;
      const jobs = BM_BIN_PROXIES.map((f) => bmGetBin(f(url), timeout, signal));
      return Promise.any(jobs);
    }
  }

  function bmAbsUrl(u, base) {
    try { return new URL(u, base).href; } catch (e) { return u; }
  }
  function bmSeqIv(seq) {
    const iv = new Uint8Array(16);
    let n = Number(seq) || 0;
    for (let i = 15; i >= 0; i--) { iv[i] = n & 255; n = Math.floor(n / 256); }
    return iv;
  }

  // 解析 m3u8：主索引给出码率档，媒体索引给出分片与加密信息
  function bmParseM3u8(text, base) {
    const lines = String(text || "").split(/\r?\n/);
    const out = { variants: [], segments: [], isMaster: false, duration: 0, isLive: true, hasMap: false, hasKey: false };
    let curKey = null, seq = 0, mapUri = "", mapKey = null;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (!ln) continue;
      if (ln.startsWith("#EXT-X-STREAM-INF:")) {
        out.isMaster = true;
        const bw = (ln.match(/BANDWIDTH=(\d+)/i) || [])[1];
        const res = (ln.match(/RESOLUTION=(\d+x\d+)/i) || [])[1];
        const next = (lines[i + 1] || "").trim();
        if (next && !next.startsWith("#")) {
          out.variants.push({ bandwidth: Number(bw) || 0, resolution: res || "", url: bmAbsUrl(next, base) });
        }
      } else if (ln.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
        seq = Number((ln.match(/:(\d+)/) || [])[1]) || 0;
      } else if (ln.startsWith("#EXT-X-KEY:")) {
        const method = ((ln.match(/METHOD=([^,]+)/i) || [])[1] || "").trim();
        const uri = ((ln.match(/URI="([^"]+)"/i) || [])[1] || "").trim();
        const iv = ((ln.match(/IV=0x([0-9a-f]+)/i) || [])[1] || "").trim();
        curKey = /AES-128/i.test(method) && uri ? { uri: bmAbsUrl(uri, base), iv: iv } : null;
        if (curKey) out.hasKey = true;
      } else if (ln.startsWith("#EXT-X-MAP:")) {
        const uri = ((ln.match(/URI="([^"]+)"/i) || [])[1] || "").trim();
        if (uri) {
          mapUri = bmAbsUrl(uri, base);
          mapKey = curKey;
          out.hasMap = true;
          out.segments.push({ url: mapUri, key: mapKey, seq: seq, init: true });
        }
      } else if (ln.startsWith("#EXTINF:")) {
        out.duration += Number((ln.match(/:([0-9.]+)/) || [])[1]) || 0;
      } else if (ln.startsWith("#EXT-X-ENDLIST")) {
        out.isLive = false;
      } else if (!ln.startsWith("#")) {
        out.segments.push({ url: bmAbsUrl(ln, base), key: curKey, seq: seq, init: false });
        seq++;
      }
    }
    return out;
  }

  async function bmDecryptAes128(data, key, ivHex, seq, cache) {
    let raw = cache.get(key.uri);
    if (!raw) {
      const kb = await bmFetchBin(key.uri, 20000, cache.signal);
      raw = await crypto.subtle.importKey("raw", kb, "AES-CBC", false, ["decrypt"]);
      cache.set(key.uri, raw);
    }
    let iv;
    if (key.iv) {
      const h = key.iv.replace(/^0x/i, "");
      iv = new Uint8Array(16);
      for (let i = 0; i < Math.min(16, h.length / 2); i++) iv[i] = parseInt(h.substr(i * 2, 2), 16);
    } else iv = bmSeqIv(seq);
    const dec = await crypto.subtle.decrypt({ name: "AES-CBC", iv: iv }, raw, data);
    return new Uint8Array(dec);
  }

  function bmSaveBlob(blob, filename) {
    const a = document.createElement("a");
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 120000);
  }
  function bmSafeName(s) {
    return String(s || "video").replace(/[\\/:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "video";
  }
  function bmSize(n) {
    n = clampNum(n);
    const u = ["B", "KB", "MB", "GB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? Math.round(n) : n.toFixed(2)) + " " + u[i];
  }

  // 主下载：url 可为 m3u8 或 mp4 直链；opts = { filename, variantUrl, onProgress, signal }
  async function bmDownload(url, opts) {
    const o = opts || {};
    const signal = o.signal;
    const report = (p) => { try { if (o.onProgress) o.onProgress(p); } catch (e) {} };
    const isM3u8 = /\.m3u8(\?|$)/i.test(url || "");
    const baseName = bmSafeName(o.filename);

    if (!isM3u8) {
      report({ phase: "downloading", done: 0, total: 1, bytes: 0, pct: 0, text: "正在下载视频文件…" });
      const buf = await bmFetchBin(url, 120000, signal);
      const ext = (url.match(/\.(mp4|mkv|webm|flv|ts)(\?|$)/i) || [])[1] || "mp4";
      const blob = new Blob([buf], { type: "video/" + (ext === "ts" ? "mp2t" : ext) });
      bmSaveBlob(blob, baseName + "." + ext);
      report({ phase: "done", done: 1, total: 1, bytes: buf.byteLength, pct: 100,
        text: "下载完成：" + bmSize(buf.byteLength) });
      return { bytes: buf.byteLength, ext: ext, segments: 1 };
    }

    report({ phase: "index", done: 0, total: 0, bytes: 0, pct: 0, text: "正在读取 m3u8 索引…" });
    let text = await bmFetchText(url, 25000, signal);
    let master = bmParseM3u8(text, url);
    let target = url;
    if (master.isMaster && master.variants.length) {
      const picked = o.variantUrl
        ? master.variants.find((v) => v.url === o.variantUrl)
        : master.variants.slice().sort((a, b) => b.bandwidth - a.bandwidth)[0];
      if (picked) target = picked.url;
      if (target !== url) text = await bmFetchText(target, 25000, signal);
    }
    const m = bmParseM3u8(text, target);
    const segs = m.segments;
    if (!segs.length) throw new Error("m3u8 里没有可下载的分片");
    if (m.isLive) throw new Error("这是直播流（无 ENDLIST），无法离线合并下载");

    const conc = Math.min(6, segs.length);
    const bufs = new Array(segs.length);
    const keyCache = new Map();
    keyCache.signal = signal;
    let next = 0, done = 0, bytes = 0;
    const t0 = Date.now();
        const est = Math.round(m.duration * (master.variants.length ? Math.max.apply(null, master.variants.map((v) => v.bandwidth)) : 0) / 8);
        report({ phase: "downloading", done: 0, total: segs.length, bytes: 0, pct: 0,
          text: "分片 0/" + segs.length + " · 时长 " + Math.round(m.duration) + " 秒 · 预计约 " + bmSize(est) });

    async function worker() {
      while (true) {
        if (signal && signal.aborted) throw new Error("已取消");
        const i = next++;
        if (i >= segs.length) break;
        const s = segs[i];
        let b = null, lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try { b = await bmFetchBin(s.url, 30000, signal); break; }
          catch (e) { lastErr = e; if (signal && signal.aborted) throw e; }
        }
        if (!b) throw new Error("分片 " + (i + 1) + " 下载失败：" + (lastErr && lastErr.message || "网络错误"));
        if (s.key) b = await bmDecryptAes128(b, s.key, s.key.iv, s.seq, keyCache);
        bufs[i] = b;
        bytes += b.byteLength;
        done++;
        const pct = Math.round(done / segs.length * 100);
        const sec = Math.max(0.1, (Date.now() - t0) / 1000);
        report({ phase: "downloading", done: done, total: segs.length, bytes: bytes, pct: pct,
          text: "分片 " + done + "/" + segs.length + " · " + bmSize(bytes) +
            " · " + bmSize(bytes / sec) + "/s · " + pct + "%" });
      }
    }
    await Promise.all(Array.from({ length: conc }, worker));

    report({ phase: "merging", done: segs.length, total: segs.length, bytes: bytes, pct: 99, text: "正在合并成完整视频文件…" });
    let totalLen = 0;
    for (let i = 0; i < bufs.length; i++) totalLen += bufs[i].byteLength;
    const ext = m.hasMap ? "mp4" : "ts";
    const mime = m.hasMap ? "video/mp4" : "video/mp2t";
    // 直接把分片数组交给 Blob，避免再拼一份大 Uint8Array 把手机内存撑爆
    bmSaveBlob(new Blob(bufs, { type: mime }), baseName + "." + ext);
    report({ phase: "done", done: segs.length, total: segs.length, bytes: totalLen, pct: 100,
      text: "下载完成：" + baseName + "." + ext + "（" + bmSize(totalLen) + "）" });
    return { bytes: totalLen, ext: ext, segments: segs.length, duration: m.duration, variants: master.variants };
  }

  root.VideoHub = {
    bili: { parse: biliParse, QUALITY_NAME, QUALITY_RANK },
    bmddm: {
      search: bmddmSearch, show: bmddmShow, resolve: bmddmResolve,
      variants: bmddmVariants, decrypt: bmDecrypt, hosts: BM_HOSTS,
      setProxies: bmSetProxies, proxyCount: () => bmProxies().length,
      download: bmDownload, parseM3u8: bmParseM3u8
    },
    formatSize: formatSize,
    formatBitrate: formatBitrate,
    proxies: PROXIES
  };
})(typeof window !== "undefined" ? window : globalThis);
