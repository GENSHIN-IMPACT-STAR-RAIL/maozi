/* © 2026 CatTomato · 仅供个人测试使用，请在 24 小时内删除
 * 多平台纯前端解析引擎：酷狗 / 酷我 / 咪咕
 * 全部直连官方或公开 CORS 接口，无后端、无本地端口。
 * 音质一律以文件头解析出的采样率/位深/码率展示，不使用平台营销档位名。
 */
(function (root) {
  const H = root.MusicHub || {};

  function forceHttps(u) {
    return String(u || "").replace(/^http:\/\//i, "https://");
  }

  // 直连被浏览器 CORS 拦下时，公开代理竞速兜底（仅 JSON 接口，不用于媒体直链）
  const CORS_PROXIES = [
    (u) => "https://cors.eu.org/" + u,
    (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u)
  ];
  async function fetchViaProxy(url, timeout = 5500) {
    const jobs = CORS_PROXIES.map((make) => (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const r = await fetch(make(url), { signal: ctrl.signal });
        const t = (await r.text()).trim();
        if (!t.startsWith("{") && !t.startsWith("[")) throw new Error("non-json");
        return JSON.parse(t);
      } finally { clearTimeout(timer); }
    })());
    try { return await Promise.any(jobs); } catch { throw new Error("CORS 代理均未返回 JSON"); }
  }

  function fetchJson(url, options = {}, timeout = 9000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const isGet = !options.method || options.method.toUpperCase() === "GET";
    return fetch(url, Object.assign({}, options, { signal: ctrl.signal }))
      .then((r) => { clearTimeout(timer); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch((e) => {
        clearTimeout(timer);
        if (isGet) return fetchViaProxy(url, Math.min(timeout, 5500));
        throw e;
      });
  }

  // 纯文本直链接口（酷我 antiserver 返回 URL 字符串而非 JSON）
  async function fetchText(url, timeout = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const t = (await r.text()).trim();
      if (!/^https?:\/\//i.test(t)) throw new Error("非直链响应");
      return forceHttps(t);
    } finally { clearTimeout(timer); }
  }

  // JSONP 串行队列 + 动态回调名，避免不同请求互相覆盖
  let jq = Promise.resolve();
  function jsonp(url, timeout = 12000) {
    const run = () => new Promise((resolve, reject) => {
      const cb = "__mh_x_" + Math.random().toString(36).slice(2, 10);
      let done = false;
      const script = document.createElement("script");
      const timer = setTimeout(() => finish(new Error("接口超时")), timeout);
      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete root[cb]; } catch { root[cb] = undefined; }
        if (err) reject(err); else resolve(data);
      }
      root[cb] = (d) => finish(null, d);
      script.onerror = () => finish(new Error("网络错误"));
      script.src = url.replace(/([?&])(callback|jsonpCallback|cb)=[^&]*/, "$1$2=" + cb);
      document.head.appendChild(script);
    });
    const task = jq.then(run, run);
    jq = task.catch(() => {});
    return task;
  }

  // 星海后端自生成设备令牌（无需卡密）
  const xhDevice = "lx-multi-" + Math.random().toString(36).slice(2, 10);
  function xhHeaders() {
    const payload = JSON.stringify({
      device_id: xhDevice, ip: "0.0.0.0",
      timestamp: Math.floor(Date.now() / 1000),
      random: Math.random().toString(36).slice(2, 12)
    });
    return { "X-Token": btoa(unescape(encodeURIComponent(payload))), "X-Client": "MultiLineSource/v1.0.11" };
  }

  async function specOf(url, durHint = 0, hintQuality = "") {
    const u = forceHttps(url);
    let r = null;
    try { r = await H.inspectAudio(u, 0, durHint); } catch {}
    if (r && r.ok === false) return { url: u, size: 0, spec: r.spec || "[未验真·非音频响应]", dur: 0, kbps: 0 };
    if (r && r.size > 0) return { url: u, size: r.size, spec: r.spec, dur: r.dur, kbps: r.kbps };
    // 跨域读不到文件头：绝不删行，用聚合层估算或标记后原样保留
    if (root.AllSources && root.AllSources.inspect) {
      const ins = await root.AllSources.inspect(u, hintQuality, durHint, 0);
      return { url: u, size: ins.size, spec: ins.spec, dur: ins.dur, kbps: ins.kbps };
    }
    return { url: u, size: 0, spec: "[跨域不可读大小] 点击直下", dur: 0, kbps: 0 };
  }

  // 酷我母带（加密 mflac）的 ekey / 时长缓存：url → { ekey, duration }，collectAll 组装候选行时注入
  const kwEkeyMap = {};
  const kwMetaMap = {};

  // 常用繁体→简体映射（joox 返回繁体歌手名，平台多为简体，需归一后比对）
  const T2S_T = "倫傑亞國語愛發無網樂點風雲飛東車馬龍鳳島灣陽麗寶寧術營餘顏藝聽聲歡貓畫醫鐘長門問間電靈館齊華個們動務區卻廣張強彈從應戰時書會榮標機權歐濟為爾環眾禮種積節紀結絕經續維總繼義聯興葉處補見視詩話誠說調論諾謝豐質賽贈趙軍較輝農週進運過達遠選還鄉鎮陳難韵響頂項順須顧養體黃齣練隊員後臺雙歷歸當畢筆頭顆廢遊遲驱稳净备复";
  const T2S_S = "伦杰亚国语爱发无网乐点风云飞东车马龙凤岛湾阳丽宝宁术营余颜艺听声欢猫画医钟长门问间电灵馆齐华个们动务区却广张强弹从应战时书会荣标机权欧济为尔环众礼种积节纪结绝经续维总继义联兴叶处补见视诗话诚说调论诺谢丰质赛赠赵军较辉农周进运过达远选还乡镇陈难韵响顶项顺须顾养体黄出练队员后台双历归当毕笔头颗废游迟驱稳净备复";
  function t2s(s) {
    let out = "";
    for (const ch of String(s || "")) {
      const i = T2S_T.indexOf(ch);
      out += i >= 0 ? T2S_S[i] : ch;
    }
    return out;
  }

  // 同名歌曲智能排序：伴奏/KTV/翻唱/环绕版往后，有 FLAC 的往前，
  // 歌手与原唱（joox 解析）一致的再往前，其余保持平台原始排名
  function fameSort(items, wantArtist) {
    const bad = /(伴奏|KTV|cover|翻唱|翻自|翻跳|试听|remix|铃声|dj|钢琴版|纯钢琴|古筝版|纯音乐|demo|环绕|慢摇|抖音|车载|鼓点|女声版|男声版|温柔女声|8d|3d|现场版|live|原唱[\s\u4e00-\u9fa5A-Za-z])/i;
    const arts = String(wantArtist || "").split("/").map((a) => t2s(a).trim()).filter((a) => a.length >= 2);
    return items
      .map((x, i) => {
        let score = i;
        const nm = String(x.name || "");
        if (bad.test(nm)) score += 100;
        if (x.lossless || x.sqHash) score -= 3;
        if (Number(x.maxBitrate) >= 2000) score -= 1;
        const artistStr = t2s(String(x.artist || ""));
        if (arts.length && artistStr) {
          if (arts.some((a) => artistStr.includes(a))) score -= 60;
        }
        return { x, score };
      })
      .sort((a, b) => a.score - b.score)
      .map((o) => o.x);
  }

  // 并发收集全部通道直链 → 验真 → 仅按 URL 去重 → 按文件大小由大到小排序（零丢弃）
  async function collectAll(taskDefs) {
    const deadline = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
    const rows = await Promise.all(taskDefs.map((fn) => deadline((async () => {
      let url, hint = null;
      try {
        const out = await fn();
        if (!out) return null;
        if (typeof out === "string") url = out;
        else { url = out.url; hint = out; }
      } catch { return null; }
      if (!url) return null;
      // 任务自带官方元数据（码率/时长）时，优先用官方数据算真实大小，避免跨域读不到 Content-Range
      if (hint && (hint.size || (hint.dur && hint.kbps))) {
        const size = Number(hint.size) || Math.round(Number(hint.dur) * Number(hint.kbps) * 1000 / 8);
        const info = {
          url: forceHttps(url),
          size: size,
          spec: hint.spec || (hint.kbps + "kbps · " + (hint.format || "音频").toUpperCase()),
          dur: Number(hint.dur) || 0,
          kbps: Number(hint.kbps) || 0
        };
        if (hint.ekey) { info.ekey = hint.ekey; info.master = !!hint.master; }
        if (!info.source && fn.__src) info.source = fn.__src;
        return info;
      }
      const info = await specOf(url, 0, fn.__quality || "");
      if (!info.source && fn.__src) info.source = fn.__src;
      return info;
    })(), 14000)));
    // 同一音频在不同 source 下会带不同 source$ 参数，完整 URL 不同但实为同一文件。
    // 优先用聚合层的指纹去重；没有聚合层时用同样的指纹逻辑本地去重。
    const byUrl = root.AllSources && root.AllSources.dedupeByUrl
      ? root.AllSources.dedupeByUrl(rows)
      : (() => {
          const fp = (u) => {
            const t = String(u || "");
            const m = t.match(/\/trackmedia\/([^/?]+)/i);
            if (m) {
              const host = (t.match(/^(https?:\/\/[^/]+)/i) || [])[1] || "";
              return host + "/trackmedia/" + m[1];
            }
            return t.split("?")[0];
          };
          const m = new Map();
          for (const r of rows) {
            if (!r || !r.url) continue;
            const k = fp(r.url);
            const old = m.get(k);
            if (!old) { m.set(k, Object.assign({}, r)); continue; }
            if (!old.size && r.size) { old.size = r.size; old.spec = r.spec || old.spec; }
            if (!old.spec && r.spec) old.spec = r.spec;
            if (r.ekey && !old.ekey) { old.ekey = r.ekey; old.master = true; }
            const srcs = [];
            for (const one of String(old.source || "").split(" + ").concat(String(r.source || "").split(" + "))) {
              if (one && !srcs.includes(one)) srcs.push(one);
            }
            old.source = srcs.join(" + ");
          }
          return Array.from(m.values());
        })();
    return H.qualitySort(
      byUrl.map((r) => {
        // 酷我母带行：带 ekey，前端点下载时解密为真 FLAC；按官方时长算真实码率
        if (kwEkeyMap[r.url]) {
          const meta = kwMetaMap[r.url] || {};
          r.ekey = kwEkeyMap[r.url];
          r.master = true;
          const ri = H.rateInfo ? H.rateInfo(r.size, meta.duration || 0) : null;
          r.kbps = ri ? ri.kbps : 0;
          r.spec = "[母带·加密mflac] " + (ri && ri.kbps ? ri.kbps + "kbps · " : "") + "解密后真 FLAC（点击下载自动解密）";
        }
        r.source = r.source || "公开通道";
        return r;
      })
    );
  }

  /* ==================== 酷狗音乐 ==================== */
  // 念心节点档位映射（只接受 standard/exhigh/lossless）
  function nianxinLevel(level) {
    if (level === "hires" || level === "flac") return "lossless";
    if (level === "128k") return "standard";
    return "exhigh";
  }
  function nianxinPickUrl(j) {
    const u = j?.url || j?.data?.url || "";
    if (!u || u === "None" || u === "null") throw new Error("无直链");
    return forceHttps(u);
  }
  const kugou = {
    async search(keyword, limit = 15) {
      const q = new URLSearchParams({
        keyword: String(keyword || "").trim(),
        page: "1", pagesize: String(Math.min(Number(limit) || 15, 30)),
        platform: "WebFilter", format: "json", callback: "b"
      });
      const j = await jsonp("https://songsearch.kugou.com/song_search_v2?" + q.toString());
      const list = j?.data?.lists || [];
      const mapped = list.map((x) => {
        const num = (v) => Number(v) || 0;
        const tiers = [
          { hash: x.SuperFileHash || "", size: num(x.SuperFileSize), kbps: num(x.SuperBitrate) },
          { hash: x.ResFileHash || "", size: num(x.ResFileSize), kbps: num(x.ResBitrate) },
          { hash: x.SQFileHash || "", size: num(x.SQFileSize), kbps: num(x.SQBitrate) },
          { hash: x.HQFileHash || "", size: num(x.HQFileSize), kbps: num(x.HQBitrate) },
          { hash: x.FileHash || "", size: num(x.FileSize), kbps: num(x.Bitrate) }
        ].filter((t) => t.hash);
        const best = tiers.slice().sort((a, b) => b.size - a.size || b.kbps - a.kbps)[0] ||
          { hash: "", size: 0, kbps: 0 };
        return {
          platform: "kugou",
          id: String(x.FileHash || x.ID || ""),
          hash: x.FileHash || "",
          hqHash: x.HQFileHash || "",
          sqHash: x.SQFileHash || "",
          resHash: x.ResFileHash || "",
          superHash: x.SuperFileHash || "",
          tiers,
          bestHash: best.hash,
          bestSize: best.size,
          bestBitrate: best.kbps,
          name: x.SongName || x.Filename || "",
          artist: x.AuthorName || x.SingerName || "",
          album: x.AlbumName || "",
          duration: x.Duration || 0,
          size: best.size,
          bitrate: best.kbps,
          maxBitrate: Math.max(0, ...tiers.map((t) => t.kbps)),
          img: x.Img || ""
        };
      });
      const artist = await (H.guessArtist ? H.guessArtist(keyword).catch(() => "") : Promise.resolve(""));
      return mapped;
    },

    // 全部通道候选直链（按品质排序）
    async listAll(hash, level = "320k", songInfo = null, onBase = null) {
      const sq = String(hash || "").toUpperCase();
      const info = songInfo || {};
      const high = String(info.resHash || info.superHash || "").toUpperCase();
      const top = String(info.superHash || info.resHash || "").toUpperCase();
      const cands = [
        // 官方 H5 播放接口（JSONP）
        () => jsonp("https://wwwapi.kugou.com/yy/index.php?" + new URLSearchParams({
          r: "play/getdata", callback: "b", hash: sq,
          dfid: "0", mid: "1", plat: "1", version: "9108",
          author: "", song_name: "", album_id: "", "_": String(Date.now())
        }).toString()).then((j) => {
          const d = j?.data;
          const u = d?.play_url || d?.play_urls?.[0] || "";
          if (!u) throw new Error("官方接口无直链");
          return forceHttps(u);
        }),
        // GDStudio 公开转码（如仍支持酷狗源则启用）
        () => fetchJson("https://music-api.gdstudio.xyz/api.php?types=url&source=kg&id=" + encodeURIComponent(sq) + "&br=999").then((j) => { if (!j?.url) throw new Error("无直链"); return forceHttps(j.url); }),
        // 星海公开后端：全档位逐个重试（节点偶发波动，单档失败不影响其他档）
        ...["master", "flac", "sq", "exhigh", "128k"].map((q) => {
          const fn = async () => {
            for (let i = 0; i < 3; i++) {
              try {
                const j = await fetchJson("https://yy.zddyr.top/lx/api/?source=kg&songmid=" +
                  encodeURIComponent(sq) + "&quality=" + q, {}, 9000);
                if (j?.code === 200 && j.url) return forceHttps(j.url);
              } catch {}
            }
            throw new Error("星海 " + q + " 无直链");
          };
          fn.__src = "星海 zddyr " + q;
          return fn;
        }),
        // lerd 聚合后端
        () => fetchJson("https://api.music.lerd.dpdns.org/wy", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "kg", songmid: sq, type: "flac" })
        }).then((j) => { if (j?.code !== 200 || !j?.data?.url) throw new Error("无直链"); return forceHttps(j.data.url); }),
        // 海棠酷狗后端
        () => fetchJson("https://musicapi.haitangw.net/music/kg.php?id=" + encodeURIComponent(sq) + "&level=hires")
          .then((j) => { const u = j?.data?.url || j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }),
        // 星海后端（自生成设备令牌，高解析档）
        () => fetchJson("https://yy.kxwa.top/lx/api/?source=kg&quality=hires&songmid=" + encodeURIComponent(sq) + "&mainHash=" + encodeURIComponent(sq), { headers: xhHeaders() })
          .then((j) => { if (j?.code !== 200 || !j?.url) throw new Error(j?.msg || "无直链"); return forceHttps(j.url); }),
        // 官方移动端播放信息接口（免签名）
        () => fetchJson("https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=" + encodeURIComponent(sq))
          .then((j) => { const u = j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }),
        // 念心公开节点（无损档，无论请求档位都先试无损）
        () => fetchJson("https://mcp.nianxinxz.com/share/ceshi/kg.php?id=" + encodeURIComponent(sq) + "&level=lossless")
          .then(nianxinPickUrl),
        () => fetchJson("https://mcp.nianxinxz.com/share/ceshi/kg.php?id=" + encodeURIComponent(sq) + "&level=" + nianxinLevel(level))
          .then(nianxinPickUrl),
        // 层叠聚合节点（多线路并发，某条波动不影响其他通道）
        () => fetchJson("https://kw-api.cenguigui.cn?id=" + encodeURIComponent(sq) + "&type=song&format=json&level=lossless")
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u || u === "None") throw new Error("无直链"); return forceHttps(u); }),
        () => fetchJson("https://music.haitangw.cc/musicapi/kg.php?type=mp3&id=" + encodeURIComponent(sq) + "&level=lossless")
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u || u === "None") throw new Error("无直链"); return forceHttps(u); }),
        // 搜索接口给出的最高档 hash（SuperFileHash / ResFileHash）：单独再跑一轮高解析/母带
        ...(top && top !== sq ? ["master", "flac", "hires"].map((q) => {
          const fn = async () => {
            for (let i = 0; i < 2; i++) {
              try {
                const j = await fetchJson("https://yy.zddyr.top/lx/api/?source=kg&songmid=" +
                  encodeURIComponent(top) + "&quality=" + q, {}, 7000);
                if (j?.code === 200 && j.url) return forceHttps(j.url);
              } catch {}
            }
            throw new Error("母带档 " + q + " 无直链");
          };
          fn.__src = "酷狗最高档 Super/Res · 星海 zddyr " + q;
          return fn;
        }) : []),
        ...(high && high !== sq ? [
          (() => {
            const fn = () => fetchJson("https://musicapi.haitangw.net/music/kg.php?id=" +
              encodeURIComponent(high) + "&level=hires")
              .then((j) => { const u = j?.data?.url || j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); });
            fn.__src = "酷狗高解析档 Res · 海棠 hires";
            return fn;
          })(),
          (() => {
            const fn = () => fetchJson("https://yy.kxwa.top/lx/api/?source=kg&quality=hires&songmid=" +
              encodeURIComponent(high) + "&mainHash=" + encodeURIComponent(high), { headers: xhHeaders() })
              .then((j) => { if (j?.code !== 200 || !j?.url) throw new Error(j?.msg || "无直链"); return forceHttps(j.url); });
            fn.__src = "酷狗高解析档 Res · 星海 kxwa hires";
            return fn;
          })(),
          (() => {
            const fn = () => fetchJson("https://kw-api.cenguigui.cn?id=" + encodeURIComponent(high) +
              "&type=song&format=json&level=lossless")
              .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u || u === "None") throw new Error("无直链"); return forceHttps(u); });
            fn.__src = "酷狗高解析档 Res · 层叠聚合";
            return fn;
          })()
        ] : [])
      ];
      const SRC = [
        "酷狗官方 H5", "GDStudio 节点", "星海 zddyr 节点", "lerd 聚合节点",
        "海棠公开节点", "星海 kxwa 节点", "酷狗官方移动端", "念心无损节点",
        "念心档位节点", "层叠聚合 cenguigui", "海棠 .cc 节点"
      ];
      cands.forEach((fn, i) => { if (!fn.__src) fn.__src = SRC[i] || "公开通道"; });
      const base = await collectAll(cands);
      if (typeof onBase === "function") { try { onBase(base); } catch {} }
      if (root.AllSources) {
        return root.AllSources.merge("kugou", Object.assign({ hash: sq, songmid: sq }, songInfo || {}), base);
      }
      return base;
    },

    async url(hash, level = "320k") {
      const brMap = { "128k": "128", "320k": "320", "flac": "740", "hires": "999" };
      const qMap = { "128k": "128k", "320k": "320k", "flac": "flac", "hires": "hires" };
      const candidates = [
        // 官方 H5 播放接口（JSONP，需带完整参数）
        () => jsonp("https://wwwapi.kugou.com/yy/index.php?" + new URLSearchParams({
          r: "play/getdata", callback: "b", hash,
          dfid: "0", mid: "1", plat: "1", version: "9108",
          author: "", song_name: "", album_id: "", "_": String(Date.now())
        }).toString()).then((j) => {
          const d = j?.data;
          const u = d?.play_url || d?.play_urls?.[0] || "";
          if (!u) throw new Error("官方接口无直链");
          return forceHttps(u);
        }),
        // GDStudio 公开转码
        () => fetchJson("https://music-api.gdstudio.xyz/api.php?types=url&source=kg&id=" + encodeURIComponent(hash) + "&br=" + (brMap[level] || "320"))
          .then((j) => { if (!j?.url) throw new Error("无直链"); return forceHttps(j.url); }),
        // 星海公开后端
        () => fetchJson("https://yy.zddyr.top/lx/api/?source=kg&songmid=" + encodeURIComponent(hash) + "&quality=" + (qMap[level] || "320k"))
          .then((j) => { if (j?.code !== 200 || !j.url) throw new Error(j?.msg || "无直链"); return forceHttps(j.url); }),
        // lerd 聚合后端
        () => fetchJson("https://api.music.lerd.dpdns.org/wy", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "kg", songmid: hash, type: qMap[level] || "320k" })
        }).then((j) => { if (j?.code !== 200 || !j?.data?.url) throw new Error("无直链"); return forceHttps(j.data.url); }),
        // 海棠酷狗后端
        () => fetchJson("https://musicapi.haitangw.net/music/kg.php?id=" + encodeURIComponent(hash) +
          "&level=" + (level === "hires" ? "hires" : level === "flac" ? "lossless" : "hq"))
          .then((j) => { const u = j?.data?.url || j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }),
        // 星海后端（自生成设备令牌，高解析档）
        () => fetchJson("https://yy.kxwa.top/lx/api/?source=kg&quality=hires&songmid=" +
          encodeURIComponent(hash) + "&mainHash=" + encodeURIComponent(hash), { headers: xhHeaders() })
          .then((j) => { if (j?.code !== 200 || !j?.url) throw new Error(j?.msg || "无直链"); return forceHttps(j.url); }),
        // 官方移动端播放信息接口（免签名）
        () => fetchJson("https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=" + encodeURIComponent(hash))
          .then((j) => { const u = j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }),
        // 念心公开节点（无损档）
        () => fetchJson("https://mcp.nianxinxz.com/share/ceshi/kg.php?id=" + encodeURIComponent(hash) +
          "&level=" + nianxinLevel(level))
          .then(nianxinPickUrl)
      ];
      let lastErr;
      for (const fn of candidates) {
        try {
          const info = await specOf(await fn());
          if (!info.size || info.size < 100000) throw new Error("疑似试听片段，换下一通道");
          return info;
        }
        catch (e) { lastErr = e; }
      }
      throw lastErr || new Error("酷狗所有可用接口均未返回直链");
    }
  };

  /* ==================== 酷我音乐 ==================== */
  function kuwoText(s) {
    return String(s || "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  }
  const kuwo = {
    async search(keyword, limit = 15) {
      const q = new URLSearchParams({
        all: String(keyword || "").trim(), ft: "music", rformat: "json",
        encoding: "utf8", pn: "0", rn: String(Math.min(Number(limit) || 15, 30)),
        // isbd+vipver 走新版客户端排序，热门原唱排在翻唱/DJ 版前面
        isbd: "1", vipver: "MUSIC_9.0.2.6_W7",
        callback: "b"
      });
      const j = await jsonp("https://search.kuwo.cn/r.s?" + q.toString());
      const list = j?.abslist || [];
      const filtered = list.map((x) => {
        let maxBr = 0;
        String(x.MINFO || "").replace(/bitrate:(\d+)/g, (_, n) => { maxBr = Math.max(maxBr, Number(n)); return _; });
        return {
          platform: "kuwo",
          id: String(x.MUSICRID || x.MKVRID || "").replace(/^MUSIC_/, ""),
          name: kuwoText(x.SONGNAME || x.NAME),
          artist: kuwoText(x.ARTIST),
          album: kuwoText(x.ALBUM),
          duration: Number(x.DURATION) || 0,
          lossless: /format:(flac|ape)/i.test(x.MINFO || ""),
          maxBitrate: maxBr
        };
      }).filter((x) => x.id);
      const artist = await (H.guessArtist ? H.guessArtist(keyword).catch(() => "") : Promise.resolve(""));
      return filtered;
    },

    // 全部通道候选直链（按品质排序）：官方各档位 × 三个来源 + 公开代理
    async listAll(rid, level = "320k", songInfo = null, onBase = null) {
      const id = String(rid).replace(/^MUSIC_/, "");
      const brs = ["20900kmflac", "4000kflac", "2000kflac", "320kmp3", "2000kmp3", "128kmp3"];
      const sources = [
        "kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk",
        "kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk",
        "kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk"
      ];
      const tasks = [];
      for (const br of brs) {
        for (const src of sources) {
          const task = () => fetchJson("https://nmobi.kuwo.cn/mobi.s?" + new URLSearchParams({
            f: "web", user: "0", source: src, type: "convert_url_with_sign", rid: id, br
          }).toString(), {}, 6000).then((j) => {
            // type=1 才是试听片段，直接丢弃
            if (j?.data?.type === 1) throw new Error("试听片段");
            if (j?.data?.rid !== undefined && String(j.data.rid) !== String(id)) throw new Error("曲目不匹配");
            const fmt = String(j?.data?.format || "").toLowerCase();
            const bitrate = Number(j?.data?.bitrate) || 0;
            const dur = Number(j?.data?.duration) || 0;
            const u = j?.data?.url || j?.data?.surl || "";
            if (!u) throw new Error("无直链");
            const fu = forceHttps(u);
            const isMasterBr = br === "20900kmflac";
            // 母带（加密 mflac）：记录 ekey 与官方时长，供前端算码率并解密下载
            if (isMasterBr && j?.data?.ekey) {
              kwEkeyMap[fu] = String(j.data.ekey);
              kwMetaMap[fu] = { duration: dur, bitrate: bitrate };
              return { url: fu, dur: dur, kbps: bitrate, format: "mflac",
                       ekey: String(j.data.ekey), master: true };
            }
            // 降级档不再丢弃：保留行并如实标注上游实际给的格式与码率
            // （上游常把无损请求降级成 ogg/100kbps，隐藏比标错更糟）
            const realFmt = (fmt || "音频").toUpperCase();
            const realBr = bitrate || 0;
            const size = (realBr && dur) ? Math.round(realBr * 1000 * dur / 8) : 0;
            const downgraded = /flac/.test(br) && fmt !== "flac";
            const spec = (downgraded ? "[上游降级] " : "") + realFmt + " · " +
              (realBr ? realBr + "kbps" : "码率未标注") + (dur ? " · " + dur + "s" : "");
            return { url: fu, size: size, dur: dur, kbps: realBr, format: realFmt, spec: spec };
          });
          task.__src = "酷我官方 " + br;
          tasks.push(task);
        }
      }
      // 官方 antiserver 纯文本直链：mobis 档位降级时仍有真 MP3 可用
      for (const fmt of ["mp3", "320kmp3", "128kmp3"]) {
        const t = () => fetchText("https://antiserver.kuwo.cn/anti.s?type=convert_url&format=" + fmt + "&rid=MUSIC_" + encodeURIComponent(id) + "&response=url");
        t.__src = "酷我官方 antiserver " + fmt;
        tasks.push(t);
      }
      // 公开代理兜底：每家节点多档位并行，谁先返回用谁；全部档位都列出，不择优
      const KW_LV = ["master", "hires", "flac", "lossless", "320k", "128k"];
      for (const q of KW_LV) {
        tasks.push(() => fetchJson("https://yy.zddyr.top/lx/api/?source=kw&quality=" + q + "&songmid=" + encodeURIComponent(id), { headers: xhHeaders() })
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }));
        tasks[tasks.length - 1].__src = "星海公开节点 " + q;
        tasks.push(() => fetchJson("https://yy.kxwa.top/lx/api/?source=kw&quality=" + q + "&songmid=" + encodeURIComponent(id), { headers: xhHeaders() })
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }));
        tasks[tasks.length - 1].__src = "星海备用节点 " + q;
        tasks.push(() => fetchJson("https://musicapi.haitangw.net/music/kw.php?id=" + encodeURIComponent(id) + "&level=" + q)
          .then((j) => { const u = j?.data?.url || j?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }));
        tasks[tasks.length - 1].__src = "海棠公开节点 " + q;
        tasks.push(() => fetchJson("https://mcp.nianxinxz.com/share/ceshi/kw.php?id=" + encodeURIComponent(id) + "&level=" + q)
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }));
        tasks[tasks.length - 1].__src = "念心公开节点 " + q;
      }
      const base = await collectAll(tasks);
      if (typeof onBase === "function") { try { onBase(base); } catch {} }
      if (root.AllSources) {
        return root.AllSources.merge("kuwo", Object.assign({ id, songmid: id }, songInfo || {}), base);
      }
      return base;
    },

    async url(rid, level = "320k") {
      const brs = level === "128k" ? ["128kmp3"]
        : level === "320k" ? ["320kmp3", "2000kmp3", "128kmp3"]
        : ["20900kmflac", "4000kflac", "2000kflac", "320kmp3", "2000kmp3", "128kmp3"];
      const sources = [
        "kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk",
        "kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk",
        "kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk"
      ];
      let lastErr;
      for (const br of brs) {
        for (const src of sources) {
          const url = "https://nmobi.kuwo.cn/mobi.s?" + new URLSearchParams({
            f: "web", user: "0", source: src, type: "convert_url_with_sign",
            rid: String(rid), br
          }).toString();
          try {
            const j = await fetchJson(url, {}, 10000);
            if (j?.data?.type === 1) throw new Error("试听片段，换下一档位");
            if (j?.data?.rid !== undefined && String(j.data.rid) !== String(rid).replace(/^MUSIC_/, "")) throw new Error("曲目不匹配，换下一档位");
            const fmtv = String(j?.data?.format || "").toLowerCase();
            const isMasterBr = br === "20900kmflac";
            if (/flac/.test(br) && fmtv && fmtv !== "flac" && !(isMasterBr && fmtv === "mflac")) throw new Error("档位降级，换下一档位");
            const u = j?.data?.url || j?.data?.surl || "";
            if (!u) throw new Error("无直链");
            const meta = { bitrate: Number(j?.data?.bitrate) || 0, duration: Number(j?.data?.duration) || 0, format: j?.data?.format || "" };
            if (isMasterBr && j?.data?.ekey) {
              // 母带加密直链：直接返回带 ekey 的行，下载由前端解密
              const fu = forceHttps(u);
              kwEkeyMap[fu] = String(j.data.ekey);
              return {
                url: fu, size: 0, dur: meta.duration || 0,
                spec: "[母带·加密mflac] 解密后真 FLAC（点击下载自动解密）",
                ekey: String(j.data.ekey), master: true
              };
            }
            const info = await specOf(u);
            if (!info.size || info.size < 100000) throw new Error("疑似试听片段，换下一档位");
            if (!info.size && meta.bitrate && meta.duration) {
              info.size = Math.round(meta.bitrate * 1000 * meta.duration / 8);
              if (!info.spec) info.spec = meta.bitrate + "kbps " + (meta.format || "MP3").toUpperCase() + " · " + meta.duration + "s";
            }
            return info;
          } catch (e) { lastErr = e; }
        }
      }
      // 酷我公开代理兜底链（含星海无损档）
      for (const item of [
        { url: "https://yy.kxwa.top/lx/api/?source=kw&quality=flac&songmid=" + encodeURIComponent(rid), headers: xhHeaders() },
        { url: "https://musicapi.haitangw.net/music/kw.php?id=" + encodeURIComponent(rid) + "&level=hq" },
        { url: "https://mcp.nianxinxz.com/share/ceshi/kw.php?id=" + encodeURIComponent(rid) + "&level=hq" }
      ]) {
        try {
          const j = await fetchJson(item.url, item.headers ? { headers: item.headers } : {});
          const link = j?.data?.url || j?.url || "";
          if (link) {
            const info = await specOf(link);
            if (info.size >= 100000) return info;
          }
        } catch (e) { lastErr = e; }
      }
      throw lastErr || new Error("酷我官方接口未返回直链");
    }
  };

  /* ==================== 咪咕音乐 ==================== */
  const migu = {
    async search(keyword, limit = 10) {
      const key = String(keyword || "").trim();
      if (!key) return [];
      const url = "https://oiapi.net/api/MiGu_Music?" + new URLSearchParams({
        msg: key, br: "320", n: String(Math.min(Number(limit) || 10, 20))
      }).toString();
      let j = null;
      for (let i = 0; i < 3; i++) {
        try {
          j = await fetchJson(url, {}, 10000);
          if (j?.code === 0) break;
        } catch (e) { j = null; }
        await new Promise((ok) => setTimeout(ok, 800 * (i + 1)));
      }
      if (!j || j.code !== 0) {
        // 兜底：xcvts 咪咕聚合搜索
        try {
          const f = await fetchJson("https://api.xcvts.cn/api/music/migu?gm=" +
            encodeURIComponent(key) + "&n=" + String(Math.min(Number(limit) || 10, 20)) +
            "&num=" + String(Math.min(Number(limit) || 10, 20)) + "&type=json");
          const arr = Array.isArray(f?.data) ? f.data : (f?.data?.items || f?.items || []);
          if (arr.length) {
            return arr.map((x, i) => ({
              platform: "migu",
              id: String(x.copyrightId || x.id || i),
              name: x.songName || x.name || x.title || "",
              artist: x.singerName || x.artist || x.singer || "",
              album: x.albumName || x.album || "",
              url: x.url || ""
            })).filter((x) => x.name);
          }
        } catch (e) { /* 两个搜索通道都不可用 */ }
        throw new Error("咪咕搜索节点暂时繁忙，请稍后重试或输入 copyrightId");
      }
      const d = j?.data;
      const items = Array.isArray(d) ? d : (d && d.url ? [d] : (d?.items || []));
      return items.map((x, i) => ({
        platform: "migu",
        id: String(x.copyrightId || x.id || i),
        name: x.songName || x.name || x.title || "",
        artist: x.singerName || x.artist || x.singer || "",
        album: x.albumName || x.album || "",
        url: x.url || ""
      })).filter((x) => x.name);
    },

    async url(copyrightId, name = "", level = "320k") {
      const br = level === "128k" ? "128" : "320";
      let lastErr;
      // 1) 官方 H5 播放信息接口
      try {
        const j = await fetchJson("https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?copyrightId=" + encodeURIComponent(copyrightId));
        const u = j?.data?.playUrl || j?.data?.playUrl24Bit || "";
        if (u) return await specOf(u);
      } catch {}
      // 2) 溯音咪咕按歌名检索
      if (name) {
        const j = await fetchJson("https://oiapi.net/api/MiGu_Music?" + new URLSearchParams({
          msg: name, br, n: "1"
        }).toString());
        if (j?.code === 0 && j?.data?.url) {
          if (copyrightId && j.data.copyrightId && String(j.data.copyrightId) !== String(copyrightId)) {
            throw new Error("曲目不匹配，请重试");
          }
          return await specOf(j.data.url);
        }
      }
      // 咪咕公开检索兜底
      if (name) {
        try {
          const j = await fetchJson("https://api.xcvts.cn/api/music/migu?gm=" + encodeURIComponent(name) + "&n=1&num=1&type=json");
          const u = j?.data?.url || j?.url || j?.music_url || "";
          if (u) return await specOf(u);
        } catch (e) { lastErr = e; }
      }
      // 念心咪咕节点（按 copyrightId，无损档）
      if (copyrightId) {
        for (const lv of ["lossless", "exhigh"]) {
          try {
            const j = await fetchJson("https://mcp.nianxinxz.com/share/ceshi/mg.php?id=" +
              encodeURIComponent(copyrightId) + "&level=" + lv);
            const u = j?.url || j?.data?.url || "";
            if (u && u !== "None") return await specOf(forceHttps(u));
          } catch (e) { lastErr = e; }
        }
      }
      throw new Error("咪咕暂未返回可用直链");
    },

    // 全部通道候选直链（按品质排序）
    async listAll(copyrightId, name = "", level = "320k", songInfo = null) {
      const cid = String(copyrightId || "");
      const br = level === "128k" ? "128" : "320";
      const tasks = [
        // 官方 H5 播放信息接口（普通档 + 24bit 档）
        () => fetchJson("https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?copyrightId=" + encodeURIComponent(cid))
          .then((j) => {
            const u = j?.data?.playUrl24Bit || j?.data?.playUrl || "";
            if (!u) throw new Error("无直链");
            return forceHttps(u);
          }),
        () => fetchJson("https://music.migu.cn/v3/api/music/audioPlayer/getPlayInfo?copyrightId=" + encodeURIComponent(cid))
          .then((j) => {
            const u = j?.data?.playUrl || "";
            if (!u) throw new Error("无直链");
            return forceHttps(u);
          })
      ];
      if (name) {
        tasks.push(() => fetchJson("https://oiapi.net/api/MiGu_Music?" + new URLSearchParams({ msg: name, br, n: "1" }).toString())
          .then((j) => { if (j?.code !== 0 || !j?.data?.url) throw new Error("无直链"); return forceHttps(j.data.url); }));
        tasks.push(() => fetchJson("https://api.xcvts.cn/api/music/migu?gm=" + encodeURIComponent(name) + "&n=1&num=1&type=json")
          .then((j) => { const u = j?.data?.url || j?.url || j?.music_url || ""; if (!u) throw new Error("无直链"); return forceHttps(u); }));
      }
      if (cid) {
        tasks.push(() => fetchJson("https://mcp.nianxinxz.com/share/ceshi/mg.php?id=" + encodeURIComponent(cid) + "&level=lossless")
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u || u === "None") throw new Error("无直链"); return forceHttps(u); }));
        tasks.push(() => fetchJson("https://mcp.nianxinxz.com/share/ceshi/mg.php?id=" + encodeURIComponent(cid) + "&level=exhigh")
          .then((j) => { const u = j?.url || j?.data?.url || ""; if (!u || u === "None") throw new Error("无直链"); return forceHttps(u); }));
      }
      const base = await collectAll(tasks);
      if (root.AllSources) {
        return root.AllSources.merge("migu", Object.assign({ id: cid, name, songName: name }, songInfo || {}), base);
      }
      return base;
    }
  };

  H.extra = { kugou, kuwo, migu, jsonp, specOf };
  root.MusicHub = H;
})(window);
