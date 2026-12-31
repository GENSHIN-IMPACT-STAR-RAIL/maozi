/**
 * © 2026 CatTomato · 猫子爱吃洋柿子
 * 纯浏览器端直连引擎：把原 Python / Node 后端的加密、签名与请求逻辑
 * 全部搬到前端执行，GitHub Pages 静态托管即可直接使用，无需自建服务器。
 *
 * 网易云：内置 eapi(MD5 + AES-128-ECB) 加密与公开 CORS 节点自动切换。
 * QQ 音乐：内置 zzcSign(SHA-1)、Android 设备指纹、JSONP 直连 u.y.qq.com。
 */
(function () {
  "use strict";

  const BUILTIN_COOKIE =
    "MUSIC_U=00C58A231AE6C9842E0BB7A097282F2AE2F858369A0117CF4C8DACEF758A96BB7EFA4A9D353CDEEFFD1DADC53FCC71AE46F2CFA25C00C2759CBCBD23D969346EB25C568224E19E65A19371846E9097BA8743EE7EB42F6FE90580FDBB865A5FD28B66DD905EA7829DADB3DC4ED590969A96EA481C2F0EFA2B896A259F87B2A33A409A4D40227E0C2A10B11D417803364FAFF1A833DF2992FF67A6EE6D5D11B1AEAA397F40CA1B11E8A7E52EFEBC096A2B57BEFB0053B12DF81AB1A31CD4DFFC030E963770DCC072580F83E9D40B5439A44B4BAA11F46949741FA357986484D94BB02E339A1C964F84036E9A0D4085A4EC4DE039353AF8B88944E0F8B906ABE3C7B8701E75F3BCE338A027D29F5AF12DC5329A81CDB6CAC893C1D5D17DA5FC84517A30EADD7281BDE6089F717C7B76E4270B4E630097E53B5D29A1D47AAB7EA9F2817FB0E73FBF996673BA5619EDCC49923046CDC2F466F5850FFB836511C1F254EF945B7443247CE8EAA7E99DE6ACA50CF57561262CD95F852270ED88594F44BE1EC57E621D02141DFB8C0898F11765B6FD;appver=8.9.75;os=pc;";
  const BUILTIN_QQ = {
    openid: "", refreshToken: "", accessToken: "", expiredAt: 0,
    musicid: 0, musickey: "", unionid: "", strMusicid: "",
    refreshKey: "", musickeyCreateTime: 0, keyExpiresIn: 0,
    firstLogin: 0, bindAccountType: 0, needRefreshKeyIn: 0,
    encryptUin: "", loginType: 0
  };

  // 多个公开 CORS 节点：前两个是 api-enhanced 维护版，支持 weapi + 国内 IP 通道，
  // 可避开海外机房触发的 404 / -460；最后一个是兼容兜底节点（含第三方音源替换）。
  const NCM_BACKENDS = [
    { base: "https://neteasecloudmusicapi-zpj80231.vercel.app", weapi: true, realIP: "116.25.146.177" },
    { base: "https://api-enhanced-ochre-kappa.vercel.app", weapi: true, realIP: "116.25.146.177" },
    { base: "https://neteasecloudmusicapi.vercel.app", weapi: false, realIP: "" },
    { base: "https://netease-cloud-music-wheat.vercel.app", weapi: false, realIP: "" }
  ];
  const QQ_MUSICU = "https://u.y.qq.com/cgi-bin/musicu.fcg";
  const QQ_MUSICS = "https://u.y.qq.com/cgi-bin/musics.fcg";
  const QQ_COMMON = "https://c.y.qq.com";

  /* ==================== 基础编码工具 ==================== */

  function utf8Bytes(str) {
    const s = String(str);
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const c2 = s.charCodeAt(++i);
        c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f),
          0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  function bytesToHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }

  function hexToBytes(hex) {
    const h = String(hex).replace(/[^0-9a-f]/gi, "");
    const out = new Uint8Array(h.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
  }

  function bytesToBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function base64ToBytes(b64) {
    const s = atob(String(b64));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function base64ToUtf8(b64) {
    return new TextDecoder("utf-8").decode(base64ToBytes(b64));
  }

  function forceHttps(url) {
    if (!url) return "";
    return String(url).replace(/^http:\/\//i, "https://");
  }

  function randomHex(n) {
    const b = new Uint8Array(n);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
    return bytesToHex(b);
  }

  /* ==================== 纯 JS MD5 ==================== */

  function md5Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : utf8Bytes(input);
    const len = bytes.length;
    const withOne = len + 1;
    const padLen = (withOne % 64 <= 56) ? (56 - withOne % 64) : (120 - withOne % 64);
    const total = withOne + padLen + 8;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[len] = 0x80;
    const bitLen = len * 8;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, bitLen >>> 0, true);
    dv.setUint32(total - 4, Math.floor(bitLen / 4294967296), true);

    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const K = new Uint32Array(64);
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;

    for (let off = 0; off < total; off += 64) {
      const M = new Uint32Array(16);
      for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const tmp = (A + F + K[i] + M[g]) >>> 0;
        const rot = S[Math.floor(i / 16) * 4 + (i % 4)];
        const shifted = ((tmp << rot) | (tmp >>> (32 - rot))) >>> 0;
        A = D; D = C; C = B; B = (B + shifted) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    const odv = new DataView(out.buffer);
    odv.setUint32(0, a0, true); odv.setUint32(4, b0, true);
    odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
    return out;
  }

  function md5Hex(input) { return bytesToHex(md5Bytes(input)); }

  /* ==================== 纯 JS SHA-1 ==================== */

  function sha1Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : utf8Bytes(input);
    const len = bytes.length;
    const padLen = 64 - ((len + 9) % 64);
    const total = len + 1 + padLen + 8;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    const bitLen = len * 8;
    dv.setUint32(total - 8, Math.floor(bitLen / 4294967296), false);
    dv.setUint32(total - 4, bitLen >>> 0, false);

    let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe,
      h3 = 0x10325476, h4 = 0xc3d2e1f0;
    const W = new Uint32Array(80);

    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 80; i++) {
        const v = W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16];
        W[i] = ((v << 1) | (v >>> 31)) >>> 0;
      }
      let A = h0, B = h1, C = h2, D = h3, E = h4;
      for (let i = 0; i < 80; i++) {
        let f, k;
        if (i < 20) { f = (B & C) | (~B & D); k = 0x5a827999; }
        else if (i < 40) { f = B ^ C ^ D; k = 0x6ed9eba1; }
        else if (i < 60) { f = (B & C) | (B & D) | (C & D); k = 0x8f1bbcdc; }
        else { f = B ^ C ^ D; k = 0xca62c1d6; }
        const tmp = ((((A << 5) | (A >>> 27)) >>> 0) + f + E + k + W[i]) >>> 0;
        E = D; D = C; C = ((B << 30) | (B >>> 2)) >>> 0; B = A; A = tmp;
      }
      h0 = (h0 + A) >>> 0; h1 = (h1 + B) >>> 0; h2 = (h2 + C) >>> 0;
      h3 = (h3 + D) >>> 0; h4 = (h4 + E) >>> 0;
    }
    const out = new Uint8Array(20);
    const odv = new DataView(out.buffer);
    odv.setUint32(0, h0, false); odv.setUint32(4, h1, false);
    odv.setUint32(8, h2, false); odv.setUint32(12, h3, false);
    odv.setUint32(16, h4, false);
    return out;
  }

  function sha1Hex(input) { return bytesToHex(sha1Bytes(input)); }

  /* ==================== 纯 JS AES-128-ECB(PKCS7) ==================== */

  const AES_SBOX = new Uint8Array([
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
  ]);

  const RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36];

  function xtime(x) {
    return ((x << 1) ^ (x & 0x80 ? 0x1b : 0)) & 0xff;
  }

  function aesExpandKey(key) {
    const w = new Uint8Array(176);
    w.set(key, 0);
    for (let i = 4; i < 44; i++) {
      let t0 = w[(i - 1) * 4], t1 = w[(i - 1) * 4 + 1],
        t2 = w[(i - 1) * 4 + 2], t3 = w[(i - 1) * 4 + 3];
      if (i % 4 === 0) {
        const tmp = t0;
        t0 = AES_SBOX[t1] ^ RCON[i / 4 - 1];
        t1 = AES_SBOX[t2]; t2 = AES_SBOX[t3]; t3 = AES_SBOX[tmp];
      }
      w[i * 4] = w[(i - 4) * 4] ^ t0;
      w[i * 4 + 1] = w[(i - 4) * 4 + 1] ^ t1;
      w[i * 4 + 2] = w[(i - 4) * 4 + 2] ^ t2;
      w[i * 4 + 3] = w[(i - 4) * 4 + 3] ^ t3;
    }
    return w;
  }

  function aesEncryptBlock(block, w) {
    const s = new Uint8Array(block);
    for (let i = 0; i < 16; i++) s[i] ^= w[i];
    for (let r = 1; r <= 10; r++) {
      for (let i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
      // ShiftRows（列主序：s[4*c + r]）
      let t = new Uint8Array(s);
      for (let r = 1; r < 4; r++) {
        for (let c = 0; c < 4; c++) s[4 * c + r] = t[4 * ((c + r) % 4) + r];
      }
      // MixColumns
      if (r < 10) {
        t = new Uint8Array(s);
        for (let c = 0; c < 4; c++) {
          const i = c * 4;
          const a0 = t[i], a1 = t[i + 1], a2 = t[i + 2], a3 = t[i + 3];
          const x0 = xtime(a0), x1 = xtime(a1), x2 = xtime(a2), x3 = xtime(a3);
          s[i] = x0 ^ (x1 ^ a1) ^ a2 ^ a3;
          s[i + 1] = a0 ^ x1 ^ (x2 ^ a2) ^ a3;
          s[i + 2] = a0 ^ a1 ^ x2 ^ (x3 ^ a3);
          s[i + 3] = (x0 ^ a0) ^ a1 ^ a2 ^ x3;
        }
      }
      if (r < 10) {
        for (let c = 0; c < 4; c++) {
          const i = c * 4;
          for (let j = 0; j < 4; j++) s[i + j] ^= w[r * 16 + c * 4 + j];
        }
      } else {
        for (let i = 0; i < 16; i++) s[i] ^= w[160 + i];
      }
    }
    return s;
  }

  function aes128EcbEncrypt(plain, keyBytes) {
    const w = aesExpandKey(keyBytes);
    const pad = 16 - (plain.length % 16);
    const total = plain.length + pad;
    const input = new Uint8Array(total);
    input.set(plain);
    for (let i = plain.length; i < total; i++) input[i] = pad;
    const out = new Uint8Array(total);
    for (let off = 0; off < total; off += 16) {
      out.set(aesEncryptBlock(input.subarray(off, off + 16), w), off);
    }
    return out;
  }

  /* ==================== 网易云 eapi 加密 ==================== */

  const NCM_AES_KEY = utf8Bytes("e82ckenh8dichen8");

  function ncmEncryptParams(apiPath, payload) {
    const body = JSON.stringify(payload);
    const digest = md5Hex("nobody" + apiPath + "use" + body + "md5forencrypt");
    const text = apiPath + "-36cd479b6b5-" + body + "-36cd479b6b5-" + digest;
    return bytesToHex(aes128EcbEncrypt(utf8Bytes(text), NCM_AES_KEY));
  }

  function getCookie() {
    return (localStorage.getItem("mh_netease_cookie") || BUILTIN_COOKIE).trim();
  }

  function getQQCredential() {
    try {
      const raw = localStorage.getItem("mh_qq_credential");
      return raw ? JSON.parse(raw) : BUILTIN_QQ;
    } catch {
      return BUILTIN_QQ;
    }
  }

  function ncmFetch(path, params = {}, withCookie = false, timeout = 15000, backend = NCM_BACKENDS[0]) {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
    });
    if (withCookie) q.set("cookie", getCookie());
    if (backend.weapi && path.startsWith("/song/url")) {
      if (backend.realIP) q.set("realIP", backend.realIP);
    }
    const url = backend.base + path + (q.toString() ? "?" + q.toString() : "");
    return fetchWithTimeout(url, {}, timeout)
      .then(async (r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j = await r.json();
        if (j.code !== undefined && j.code !== 200) throw new Error(j.message || ("code " + j.code));
        return j;
      });
  }

  async function ncmFetchAny(path, params = {}, withCookie = false, timeout = 12000) {
    if ((path === "/search" || path === "/cloudsearch") && (params.keywords || params.s)) {
      const kw = String(params.keywords || params.s);
      const limit = Number(params.limit) || 20;
      const tasks = [
        ...NCM_BACKENDS.map((b) => ncmFetch(path, params, withCookie, timeout, b).then((j) => {
          if (!(j?.result?.songs?.length)) throw new Error("搜索结果为空");
          return j;
        })),
        fetchWithTimeout("https://music-api.gdstudio.xyz/api.php?types=search&source=netease&name=" +
          encodeURIComponent(kw) + "&count=" + limit + "&pages=1", {}, timeout)
          .then((r) => r.json())
          .then((arr) => {
            if (!Array.isArray(arr) || !arr.length) throw new Error("GD 搜索结果为空");
            return {
              code: 200,
              result: {
                songs: arr.map((x) => ({
                  id: Number(x.id),
                  name: x.name || "",
                  ar: (x.artist || []).map((n) => ({ name: n })),
                  al: { name: x.album || "", picId: x.pic_id || "" },
                  dt: 0
                }))
              }
            };
          })
      ];
      // 国内直连官方搜索走 CORS 代理兜底（官方接口无 ACAO，但手机 IP 不会触发 -462）
      const official = "https://music.163.com/api/search/get/web?csrf_token=&s=" +
        encodeURIComponent(kw) + "&type=1&offset=0&limit=" + limit;
      const proxyList = [
        (u) => "https://cors.eu.org/" + u,
        (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
        (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u)
      ];
      for (const make of proxyList) {
        tasks.push(fetchWithTimeout(make(official), {}, 12000).then((r) => r.json()).then((j) => {
          if (!(j?.result?.songs?.length)) throw new Error("官方代理搜索为空");
          return j;
        }));
      }
      // 并行竞速：谁先返回有效歌曲列表就用谁；单个节点失败必须 reject，绝不能吞成成功值
      const cap = (p) => Promise.race([
        p,
        new Promise((_, rej) => setTimeout(() => rej(new Error("节点超时")), Math.max(timeout, 20000)))
      ]);
      const first = await Promise.any(tasks.map(cap)).catch(() => null);
      if (first) return first;
      throw new Error("所有网易云搜索节点暂不可用，请稍后重试");
    }
    const cap2 = (p) => Promise.race([
      p,
      new Promise((_, rej) => setTimeout(() => rej(new Error("节点超时")), Math.max(timeout, 10000)))
    ]);
    const first = await Promise.any(NCM_BACKENDS.map((b) =>
      cap2(ncmFetch(path, params, withCookie, Math.max(timeout, 10000), b))
    )).catch(() => null);
    if (first) return first;
    throw new Error("所有网易云节点暂不可用，请稍后重试");
  }

  function isTrialRow(row) {
    if (!row) return false;
    if (row.freeTrialInfo) return true;
    const u = String(row.url || "");
    return /jd-musicrep-ts|trial|kuwo\.cn/i.test(u);
  }

  function levelRank(lv) {
    return { jymaster: 900, hires: 800, lossless: 700, sky: 600, jyeffect: 550,
      vivid: 500, dolby: 450, exhigh: 400, standard: 100 }[lv] || 0;
  }

  function betterUrl(a, b) {
    if (!a) return true;
    if (!b) return true;
    const ta = isTrialRow(a), tb = isTrialRow(b);
    if (ta !== tb) return !ta;
    const ra = levelRank(a.level), rb = levelRank(b.level);
    if (ra !== rb) return ra > rb;
    if (Boolean(a.level) !== Boolean(b.level)) return Boolean(a.level);
    return (Number(a.size) || 0) > (Number(b.size) || 0);
  }

  /** 按真实码率判定档位，避免把 320kbps 虚标成高规格 */
  function brToLevel(br) {
    const b = Number(br) || 0;
    if (b >= 3000000) return "jymaster";
    if (b >= 1500000) return "hires";
    if (b >= 900000) return "lossless";
    if (b >= 300000) return "exhigh";
    if (b >= 100000) return "standard";
    return "";
  }

  /** 免费高解析度节点（站点自带会员，访问者免登录） */
  const FREE_HQ_LEVEL = {
    jymaster: "atmos", hires: "hires", lossless: "flac24bit",
    exhigh: "320k", standard: "128k", sky: "atmos",
    jyeffect: "hires", dolby: "atmos", vivid: "hires"
  };
  const FREE_HQ_BR = {
    jymaster: "999", hires: "999", lossless: "999",
    exhigh: "320", standard: "128", sky: "999",
    jyeffect: "999", dolby: "999", vivid: "999"
  };

  async function freeHqRows(id, level) {
    const q = FREE_HQ_LEVEL[level] || "hires";
    const br = FREE_HQ_BR[level] || "999";
    const tasks = [
      {
        name: "星海免费高解析节点",
        url: "https://yy.zddyr.top/lx/api/?source=netease&songmid=" + encodeURIComponent(id) + "&quality=" + q,
        parse: (j) => ({
          url: j.url || "",
          level: brToLevel(j.br),
          size: Number(j.size) || 0,
          br: Number(j.br) || 0,
          source: "星海免费高解析节点"
        })
      },
      {
        name: "GDStudio 免费高解析节点",
        url: "https://music-api.gdstudio.xyz/api.php?use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light&types=url&source=netease&id=" + encodeURIComponent(id) + "&br=" + br,
        parse: (j) => ({
          url: j.url || "",
          level: j.br >= 1500 ? "hires" : brToLevel(Number(j.br) * 1000),
          size: Number(j.size) || 0,
          br: Number(j.br) * 1000 || 0,
          source: "GDStudio 免费高解析节点"
        })
      },
      {
        name: "溯音公开节点",
        url: "https://oiapi.net/api/Music_163?id=" + encodeURIComponent(id) + "&type=json",
        parse: (j) => ({
          url: j.data?.items?.[0]?.url || "",
          level: "standard",
          size: 0,
          br: 128000,
          source: "溯音公开节点"
        })
      },
      {
        name: "念心高解析节点",
        url: "https://mcp.nianxinxz.com/share/ceshi/wy.php?id=" + encodeURIComponent(id) + "&level=hires",
        parse: (j) => ({
          url: j.url || "",
          level: brToLevel(Number(j.br) || 0) || "hires",
          size: Number(j.size) || 0,
          br: Number(j.br) || 0,
          source: "念心高解析节点"
        })
      },
      {
        name: "BugPk 高解析节点",
        url: "https://api.bugpk.com/api/163_music?type=json&ids=" + encodeURIComponent(id) + "&level=hires",
        parse: (j) => ({
          url: j.url || "",
          level: brToLevel(Number(j.br) || 0) || "hires",
          size: Number(j.size) || 0,
          br: Number(j.br) || 0,
          source: "BugPk 高解析节点"
        })
      },
      {
        name: "必理真音频流节点",
        url: "https://api.bileizhen.top/api/netease?id=" + encodeURIComponent(id) + "&level=hires",
        stream: true,
        parse: () => ({ url: "", level: "hires", size: 0, br: 0, source: "必理真音频流节点" })
      },
      {
        name: "栖杰 Meting 音频流节点",
        url: "https://api.qijieya.cn/meting/?server=netease&type=url&br=320&id=" + encodeURIComponent(id),
        stream: true,
        parse: () => ({ url: "", level: "exhigh", size: 0, br: 0, source: "栖杰 Meting 音频流节点" })
      },
      {
        name: "Metings 公开节点",
        url: "https://metings.qjqq.cn/Song_V1?url=" + encodeURIComponent(id) + "&level=hires&type=json",
        parse: (j) => ({
          url: j.data?.url || j.url || "",
          level: brToLevel(Number(j.bitrate) || 0) || "lossless",
          size: Number(j.size) || 0,
          br: Number(j.bitrate) || 0,
          source: "Metings 公开节点"
        })
      },
      {
        name: "溯音备用档节点",
        url: "https://oiapi.net/api/Music_163?id=" + encodeURIComponent(id) + "&type=json",
        parse: (j) => ({
          url: j.data?.items?.[1]?.url || "",
          level: "exhigh", size: 0, br: 320000, source: "QiJieYa 旧版节点"
        })
      }
    ];
    const settled = await Promise.allSettled(tasks.map(async (t) => {
      let lastErr;
      for (let attempt = 0; attempt < 1; attempt++) {
        try {
          const r = await fetchWithTimeout(t.url, t.post ? { method: "POST" } : {}, 4500);
          if (!r.ok) throw new Error("HTTP " + r.status);
          if (t.stream) {
            const ct = r.headers.get("content-type") || "";
            if (/audio|flac|mpeg|octet-stream/i.test(ct) || Number(r.headers.get("content-length") || 0) > 100000) {
              return Object.assign(t.parse({}), { url: t.url });
            }
            throw new Error("非音频流");
          }
          const row = t.parse(await r.json());
          if (row.url) return row;
          lastErr = new Error("空链接");
        } catch (e) { lastErr = e; }
      }
      throw lastErr || new Error("免费节点无响应");
    }));
    return settled
      .filter((x) => x.status === "fulfilled" && x.value.url)
      .map((x) => x.value);
  }

  function fetchWithTimeout(url, options = {}, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => { ctrl.abort(); reject(new Error("请求超时")); }, timeout);
      fetch(url, Object.assign({}, options, { signal: ctrl.signal }))
        .then((r) => { clearTimeout(timer); resolve(r); })
        .catch((e) => { clearTimeout(timer); reject(e); });
    });
  }

  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let idx = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const i = idx++;
        out[i] = await fn(items[i]);
      }
    });
    await Promise.all(workers);
    return out;
  }

  const MAGIC = "3go8&$8*3*3h0k(2)2";
  function ncmPicUrl(picId, size = 300) {
    if (!picId) return "";
    let s = "";
    for (let i = 0; i < String(picId).length; i++) {
      s += String.fromCharCode(String(picId).charCodeAt(i) ^ MAGIC.charCodeAt(i % MAGIC.length));
    }
    const enc = bytesToBase64(md5Bytes(s)).replace(/\//g, "_").replace(/\+/g, "-");
    return "https://p3.music.126.net/" + enc + "/" + picId + ".jpg?param=" + size + "y" + size;
  }

  function ncmExtractId(input) {
    const s = String(input ?? "").trim();
    if (s.includes("163cn.tv")) return s;
    const m = s.match(/[?&]id=(\d+)/);
    if (m) return m[1];
    return /^\d+$/.test(s) ? s : s;
  }

  function ncmSongRow(item) {
    return {
      id: item.id,
      name: item.name || "",
      artists: (item.ar || item.artists || []).map((a) => a.name).join("/"),
      album: item.al?.name || item.album?.name || "",
      picUrl: item.al?.picUrl || (item.al?.picId ? ncmPicUrl(item.al.picId) : "")
    };
  }

  const NCM_LEVELS = ["jymaster", "hires", "lossless", "exhigh", "standard", "sky", "jyeffect", "dolby", "vivid"];
  const NCM_LEVEL_LABEL = {
    standard: "128kbps", exhigh: "320kbps",
    lossless: "16bit/44.1kHz", hires: "24bit/48kHz",
    sky: "环绕声", jyeffect: "环绕声",
    jymaster: "24bit/96kHz", dolby: "全景声", vivid: "全景声"
  };

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return "未知（无法核验）";
    const readable = n < 1048576
      ? (n / 1024).toFixed(1) + " KB"
      : (n / 1048576).toFixed(2) + " MB";
    return readable + " (" + n.toLocaleString("en-US") + " 字节)";
  }

  // 品质评分：档位（母带>高解析>无损>320k>128k）> 实测码率 > 文件大小，供候选直链表排序
  const TIER_RANK = { "母带": 50000, "高解析": 40000, "无损": 30000, "320k": 20000, "128k": 10000, "低质": 0 };
  function qualityScore(row) {
    const t = String(row?.spec || "");
    let s = 0;
    const tierM = t.match(/^\[(母带|高解析|无损|320k|128k|低质)/);
    if (tierM) s += TIER_RANK[tierM[1]] || 0;
    if (/FLAC|APE|WAV|ALAC/i.test(t)) s += 8000;
    const khz = t.match(/([\d.]+)\s*kHz/i);
    if (khz) s += parseFloat(khz[1]) * 100;
    const bit = t.match(/(\d+)\s*bit/i);
    if (bit) s += parseInt(bit[1], 10) * 10;
    const kb = t.match(/(\d+)\s*kbps/i);
    const mbps = t.match(/([\d.]+)\s*Mbps/i);
    if (mbps) s += parseFloat(mbps[1]) * 1000;
    else if (kb) s += parseInt(kb[1], 10);
    return s;
  }
  // 候选直链一律按真实文件大小由大到小排列，大小相同再按实测码率/规格排
  function qualitySort(rows) {
    return (rows || []).slice().sort(
      (a, b) => (Number(b?.size) || 0) - (Number(a?.size) || 0) || qualityScore(b) - qualityScore(a)
    );
  }

  /** 只取 1 字节，从 Content-Range 读真实文件总大小；跨域被拦时返回 0 */
  async function probeUrlSize(url) {
    if (!url) return 0;
    try {
      const r = await fetchWithTimeout(url, { headers: { "Range": "bytes=0-0" } }, 8000);
      try { if (r.body && r.body.cancel) await r.body.cancel(); } catch {}
      const cr = r.headers.get("Content-Range") || "";
      const m = cr.match(/\/(\d+)\s*$/);
      if (m) return Number(m[1]);
      const cl = Number(r.headers.get("Content-Length") || 0);
      return cl > 1 ? cl : 0;
    } catch {
      return 0;
    }
  }

  /** 从文件头读真实采样率/位深/码率，不依赖平台档位名称 */
  // FLAC STREAMINFO：解析采样率/位深/声道/总采样数（总采样数→时长）
  function flacInfo(bytes) {
    let off = 0;
    while (off + 4 <= bytes.length && !(bytes[off] === 102 && bytes[off + 1] === 76 && bytes[off + 2] === 97 && bytes[off + 3] === 67)) off++;
    if (off + 42 > bytes.length || (bytes[off + 4] & 0x7f) !== 0) return null;
    const s = bytes.subarray(off + 8, off + 8 + 34);
    let p = 0n;
    for (let i = 10; i < 18; i++) p = (p << 8n) | BigInt(s[i]);
    const sr = Number(p >> 44n);
    const ch = Number((p >> 41n) & 0x7n) + 1;
    const bps = Number((p >> 36n) & 0x1fn) + 1;
    if (!sr) return null;
    const total = Number(p & 0xFFFFFFFFFn);
    const dur = total / sr;
    return {
      sr, ch, bps, dur,
      spec: (sr / 1000).toFixed(sr % 1000 ? 1 : 0) + "kHz/" + bps + "bit · " + ch + "ch FLAC"
    };
  }
  function flacSpec(bytes) {
    const info = flacInfo(bytes);
    return info ? info.spec : "";
  }

  /* ==================== 码率判定标准（与歌曲时长无关） ====================
     下载前只做 Range 探测（不下载整首），从文件头读真实编码参数：
       FLAC → STREAMINFO 总采样数 / 采样率 得到精确时长，码率 = 字节×8÷时长
       MP3  → 首帧头读码率，Xing/Info 头可读帧数得精确时长，否则按 CBR 反推时长
       AAC  → moov/mvhd 或 mdhd 读时长，码率 = 字节×8÷时长
     按实测码率划档（不假设 4 分钟，几十秒到七八分钟都通用）：
       ≥2600kbps [母带] / ≥1400kbps [高解析] / ≥700kbps [无损] / ≥256kbps [320k] / ≥96kbps [128k] */
  function rateInfo(size, dur, kbpsOverride) {
    const d = Number(dur) || 0;
    const kbps = Number(kbpsOverride) > 0 ? Number(kbpsOverride)
      : (d > 0 ? (Number(size) || 0) * 8 / d / 1000 : 0);
    let tier = "未知", rank = 0;
    if (kbps >= 2600) { tier = "母带"; rank = 5; }
    else if (kbps >= 1400) { tier = "高解析"; rank = 4; }
    else if (kbps >= 700) { tier = "无损"; rank = 3; }
    else if (kbps >= 256) { tier = "320k"; rank = 2; }
    else if (kbps >= 96) { tier = "128k"; rank = 1; }
    else if (kbps > 0) { tier = "低质"; rank = 0; }
    return { tier, rank, kbps: Math.round(kbps) };
  }
  /** 把档位与实测码率拼进 spec；已带档位前缀时不重复添加 */
  function tieredSpec(spec, size, dur, kbpsOverride) {
    const r = rateInfo(size, dur, kbpsOverride);
    if (!r.kbps) return spec || "";
    if (/^\[(母带|高解析|无损|320k|128k|低质)/.test(String(spec || ""))) return spec;
    return "[" + r.tier + "] " + (spec ? spec + " · " : "") + r.kbps + "kbps";
  }

  function mp3Info(bytes) {
    const BR1 = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0];
    const BR2 = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160,0];
    const SR = [[44100,48000,32000],[22050,24000,16000],[11025,12000,8000]];
    let fallback = null;
    for (let i = 0; i + 4 <= bytes.length; i++) {
      if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
      const ver = (bytes[i + 1] >> 3) & 3;
      const layer = (bytes[i + 1] >> 1) & 3;
      const bi = (bytes[i + 2] >> 4) & 15;
      const si = (bytes[i + 2] >> 2) & 3;
      if (ver === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) continue;
      const br = (ver === 3 ? BR1 : BR2)[bi];
      const sr = SR[ver === 3 ? 0 : ver === 2 ? 1 : 2][si];
      if (!br || !sr) continue;
      const label = (sr / 1000).toFixed(sr % 1000 ? 1 : 0) + "kHz · " + br + "kbps MP3";
      const frameLen = Math.floor(144000 * br / sr) + ((bytes[i + 2] >> 1) & 1);
      const j = i + frameLen;
      const validNext = j + 4 <= bytes.length && bytes[j] === 0xff && (bytes[j + 1] & 0xe0) === 0xe0
        && ((bytes[j + 2] >> 2) & 3) === si && ((bytes[j + 1] >> 3) & 3) === ver;
      const obj = { br, sr, label };
      // Xing / Info 头：flags & 1 后有精确帧数
      const tag = String.fromCharCode(...bytes.slice(i + 36, i + 40));
      if ((tag === "Xing" || tag === "Info") && i + 44 <= bytes.length) {
        const flags = (bytes[i + 40] << 24) | (bytes[i + 41] << 16) | (bytes[i + 42] << 8) | bytes[i + 43];
        if ((flags & 1) && i + 48 <= bytes.length) {
          const frames = (bytes[i + 44] << 24) | (bytes[i + 45] << 16) | (bytes[i + 46] << 8) | bytes[i + 47];
          if (frames > 0) obj.dur = frames * (ver === 3 ? 1152 : 576) / sr;
        }
      }
      if (validNext) return obj;
      if (!fallback) fallback = obj;
    }
    return fallback;
  }
  function mp3Spec(bytes) {
    const m = mp3Info(bytes);
    return m ? m.label : "";
  }

  function readU32(b, o) {
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }
  function aacDurFromBoxes(bytes) {
    for (const name of ["mvhd", "mdhd"]) {
      let idx = -1;
      for (let i = 0; i + 4 <= bytes.length; i++) {
        if (bytes[i] === name.charCodeAt(0) && bytes[i + 1] === name.charCodeAt(1)
          && bytes[i + 2] === name.charCodeAt(2) && bytes[i + 3] === name.charCodeAt(3)) { idx = i; break; }
      }
      if (idx < 0) continue;
      const v = bytes[idx + 4];
      const tsOff = v === 1 ? idx + 20 : idx + 12;
      const duOff = v === 1 ? idx + 24 : idx + 16;
      if (duOff + (v === 1 ? 8 : 4) > bytes.length) continue;
      const ts = readU32(bytes, tsOff);
      const du = v === 1 ? (readU32(bytes, duOff) * 4294967296 + readU32(bytes, duOff + 4)) : readU32(bytes, duOff);
      if (ts > 0 && du > 0 && du / ts > 1 && du / ts < 7200) return du / ts;
    }
    return 0;
  }

  /** 下载前探测：Range 取文件头 + Content-Range 总字节数，算出真实码率与档位，不下载整首
   * 注意：Range 请求里 Content-Length 只是本次返回片段长度（例如 4096 字节），绝不是文件总大小。
   * 同时必须验真文件头魔数，避免把错误页/占位响应当成音频。 */
  async function inspectAudio(url, brHint = 0, durHint = 0) {
    let size = 0, spec = "", dur = 0, kbps = 0;
    if (!url) return { size, spec, dur, kbps, ok: false };
    try {
      const r = await fetchWithTimeout(url, { headers: { "Range": "bytes=0-4095" } }, 8500);
      const cr = r.headers.get("Content-Range") || "";
      const m = cr.match(/\/(\d+)\s*$/);
      // 只有 206 且明确给出 Content-Range 时才认总大小；否则 size 保持 0，绝不拿 Content-Length 冒充
      if (r.status === 206 && m) size = Number(m[1]);
      const buf = new Uint8Array(await r.arrayBuffer());
      // 文件头魔数验真：FLAC / ID3 / MP3 帧同步 / MP4 ftyp
      const head = String.fromCharCode.apply(null, Array.from(buf.subarray(0, Math.min(16, buf.length))));
      const isFlac = /^fLaC/.test(head);
      const isMp3 = /^ID3/.test(head) || (buf.length > 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
      const isMp4 = buf.length > 8 && head.slice(4, 8) === "ftyp";
      if (!isFlac && !isMp3 && !isMp4) {
        return { size: 0, spec: "[非音频响应·未验真]", dur: 0, kbps: 0, ok: false };
      }
      const fi = isFlac ? flacInfo(buf) : null;
      if (fi) { spec = fi.spec; dur = fi.dur; }
      if (!spec) {
        const mi = isMp3 ? mp3Info(buf) : null;
        if (mi) {
          spec = mi.label;
          dur = mi.dur || (size && mi.br ? size * 8 / (mi.br * 1000) : 0);
          if (size && dur) kbps = size * 8 / dur / 1000;
          else kbps = mi.br;
        }
      }
      if (!spec && isMp4) {
        let ab = buf;
        let boxDur = aacDurFromBoxes(ab);
        // moov 在头部或尾部：两处都尝试，拿到精确时长再算码率
        if (!boxDur && size > 65536) {
          try {
            const r2 = await fetchWithTimeout(url, { headers: { "Range": "bytes=0-65535" } }, 9000);
            const b2 = new Uint8Array(await r2.arrayBuffer());
            boxDur = aacDurFromBoxes(b2);
            if (b2.length > ab.length) ab = b2;
          } catch {}
        }
        if (!boxDur && size > 65536) {
          try {
            const start = size - 65536;
            const r3 = await fetchWithTimeout(url, { headers: { "Range": "bytes=" + start + "-" + (size - 1) } }, 9000);
            const b3 = new Uint8Array(await r3.arrayBuffer());
            boxDur = aacDurFromBoxes(b3);
          } catch {}
        }
        // 小体积 MP4 容器：moov 可能在中间，直接读完再解析（≤2MB，避免大文件开销）
        if (!boxDur && size > 0 && size <= 2097152) {
          try {
            const r4 = await fetchWithTimeout(url, {}, 9000);
            const b4 = new Uint8Array(await r4.arrayBuffer());
            boxDur = aacDurFromBoxes(b4);
          } catch {}
        }
        dur = boxDur;
        if (dur && size) kbps = size * 8 / dur / 1000;
        spec = "AAC/M4A";
      }
      if (!spec) {
        const ext = (url.split("?")[0].match(/\.([a-z0-9]+)$/i) || [])[1] || "";
        const fmt = /flac/i.test(ext) ? "FLAC" : /m4a|mp4/i.test(ext) ? "AAC" : "MP3";
        const br = Number(brHint) || 0;
        spec = br >= 1000 ? (br / 1000).toFixed(2) + "Mbps " + fmt
          : br > 0 ? Math.round(br / 1000) + "kbps " + fmt : fmt;
        if (br > 0) kbps = br;
      }
      // 无 Content-Range 时尝试尾部 64KB 读 moov，补齐 AAC 时长
      if (isMp4 && !boxDur && !size) {
        try {
          const r5 = await fetchWithTimeout(url, { headers: { "Range": "bytes=-65536" } }, 7000);
          const b5 = new Uint8Array(await r5.arrayBuffer());
          if (aacDurFromBoxes(b5)) dur = aacDurFromBoxes(b5);
        } catch {}
      }
      if (!dur && Number(durHint) > 0) dur = Number(durHint);
      if (!kbps && dur > 0 && size > 0) kbps = size * 8 / dur / 1000;
      const ri = rateInfo(size, dur, kbps);
      if (ri.kbps) spec = tieredSpec(spec, size, dur, ri.kbps);
      else if (!/^\[/.test(spec)) spec = "[码率未核验] " + spec;
      return { size, spec, dur, kbps: ri.kbps, tier: ri.tier, ok: size > 0 };
    } catch {}
    return { size, spec, dur, kbps, tier: "未知", ok: false };
  }

  /* ==================== 网易云对外接口 ==================== */

  const netease = {
    async search(keyword, limit = 30) {
      let j;
      try {
        j = await ncmFetchAny("/cloudsearch", { keywords: keyword, type: 1, limit: Math.min(Number(limit) || 30, 100) });
      } catch (e) {
        j = await ncmFetchAny("/search", { s: keyword, type: 1, limit: Math.min(Number(limit) || 30, 100) });
      }
      // 完全保留平台官方搜索顺序，不做任何过滤或重排
      const songs = (j.result?.songs || []).map(ncmSongRow);
      return { status: 200, data: songs };
    },

    async song(input, level = "lossless", onCandidates = null) {
      const id = ncmExtractId(input);
      if (!/^\d+$/.test(String(id))) throw new Error("请输入有效的网易云歌曲 ID");

      const cap = (p) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))]);
      const [detail, lj] = await Promise.all([
        cap(ncmFetchAny("/song/detail", { ids: id })),
        cap(ncmFetchAny("/lyric", { id }))
      ]);
      const info = detail?.songs?.[0] || {};
      let lyric = lj?.lrc?.lyric || "", tlyric = lj?.tlyric?.lyric || "";

      // 聚合免费高解析节点 + 官方多档节点，全部经音频头验真后按真实大小择优
      const candidates = await freeHqRows(id, level);
      const levels = NCM_LEVELS.includes(level)
        ? [level, ...NCM_LEVELS.filter((x) => x !== level).slice(0, 2)]
        : NCM_LEVELS.slice(0, 3);
      const officialTasks = [];
      for (const lv of levels) {
        officialTasks.push(...NCM_BACKENDS.map((b) =>
          ncmFetch("/song/url/v1", { id, level: lv }, true, 9000, b).catch(() => null)
        ));
      }
      const officialRows = await Promise.all(officialTasks);
      for (const j of officialRows) {
        const row = j?.data?.[0];
        if (row?.url) candidates.push(row);
      }
      const seen = new Set();
      const unique = candidates.filter((r) => {
        const u = String(r.url || "");
        if (!u || seen.has(u)) return false;
        seen.add(u);
        return true;
      });
      // 零丢弃：所有候选一律保留，跨域读不到大小也列出（size=0，按大小降序排末尾）
      const verified = await mapLimit(unique, 16, async (row) => {
        let ins = null;
        try {
          ins = await Promise.race([
            inspectAudio(row.url, Number(row.br) || 0),
            new Promise((r) => setTimeout(() => r(null), 3000))
          ]);
        } catch {}
        if (!ins || !ins.size) {
          const fb = window.AllSources && window.AllSources.inspect
            ? await Promise.race([
                window.AllSources.inspect(row.url, row.level || "", Number(info.t) ? Number(info.t) / 1000 : 0, 0),
                new Promise((r) => setTimeout(() => r({ spec: "[跨域不可读大小] 点击直下" }), 2000))
              ])
            : { spec: "[跨域不可读大小] 点击直下" };
          return Object.assign({}, row, { size: 0, _spec: fb.spec });
        }
        const r = rateInfo(ins.size, ins.dur);
        // 保留官方档位与线性判定的较高者（线性判定更真实）
        const official = levelRank(row.level) || 0;
        const rank = Math.max(r.rank * 100, official);
        const level = rank >= 800 ? "jymaster" : rank >= 700 ? "hires" : rank >= 600 ? "lossless" : rank >= 400 ? "exhigh" : "standard";
        return Object.assign({}, row, {
          size: ins.size,
          level,
          _spec: tieredSpec(ins.spec, ins.size, ins.dur)
        });
      });
      let urlInfo = null;
      for (const row of verified) {
        if (row && row.size > 0 && betterUrl(row, urlInfo)) urlInfo = row;
      }
      const outerUrl = "https://music.163.com/song/media/outer/url?id=" + encodeURIComponent(id) + ".mp3";
      // 全部候选直链，按文件大小由大到小排序，供页面列表展示
      let candidateRows = qualitySort(
        verified.filter(Boolean).map((row) => ({
          url: forceHttps(row.url),
          size: Number(row.size) || 0,
          spec: row._spec || "",
          br: Number(row.br) || 0,
          source: row.source || "官方接口"
        }))
      );
      if (!candidateRows.some((r) => r.url === outerUrl)) {
        candidateRows.push({ url: outerUrl, size: 0, spec: "[官方外链] 点击直下", br: 0, source: "网易云官方外链" });
      }
      if (typeof onCandidates === "function") {
        try { onCandidates(candidateRows, "解析中"); } catch {}
      }
      try {
        if (window.AllSources) {
          candidateRows = await Promise.race([
            window.AllSources.merge("netease", {
              id, name: info.name || "", singer: (info.ar || []).map((a) => a.name).join("/")
            }, candidateRows),
            new Promise((r) => setTimeout(() => r(candidateRows), 12000))
          ]);
        }
      } catch {}
      if (typeof onCandidates === "function") {
        try { onCandidates(candidateRows, "解析完成"); } catch {}
      }

      const url = forceHttps(urlInfo?.url || outerUrl);
      const inspected = await inspectAudio(url, Number(urlInfo?.br) || 0);
      let sizeBytes = inspected.size || Number(urlInfo?.size) || 0;
      if (!sizeBytes) sizeBytes = await probeUrlSize(url);
      const br = Number(urlInfo?.br) || 0;
      const durMs = Number(info.t) || 0;
      if (!sizeBytes && br && durMs) sizeBytes = Math.round((br * durMs) / 8);
      const trial = isTrialRow(urlInfo);
      const trialEnd = Number(urlInfo?.freeTrialInfo?.end) || 30;
      const requestedLabel = NCM_LEVEL_LABEL[level] || String(level);
      let spec = inspected.spec || urlInfo?._spec || "";
      if (!spec && br) {
        spec = br >= 1000
          ? (br / 1000).toFixed(2) + "Mbps"
          : Math.round(br / 1000) + "kbps";
        if (durMs) spec += " · " + Math.round(durMs / 1000) + "s";
      }
      if (!spec) spec = NCM_LEVEL_LABEL[urlInfo?.level] || "";
      const actualLabel = spec || (urlInfo ? "规格未知" : "官方外链 128kbps");
      let levelNotice = "";
      if (!urlInfo) levelNotice = "高规格节点暂不可用，已回退官方外链（版权受限时可能仅试听）";
      else if (trial) {
        levelNotice = "受版权限制，仅提供前 " + trialEnd + " 秒试听片段";
      } else if (urlInfo.source) {
        levelNotice = "来源：" + urlInfo.source + " · 免登录";
      } else if (requestedLabel !== actualLabel) {
        levelNotice = "目标 " + requestedLabel + "，实际文件头如上";
      }

      const pic = info.al?.picUrl || (info.al?.picId ? ncmPicUrl(info.al.picId) : "");
      return {
        status: 200,
        data: {
          name: info.name || "未知歌曲",
          ar_name: (info.ar || []).map((a) => a.name).join("/"),
          al_name: info.al?.name || "",
          level: actualLabel,
          requestedLevel: requestedLabel,
          levelNotice,
          isTrial: trial,
          sizeBytes,
          size: formatSize(sizeBytes),
          lyric,
          tlyric,
          url,
          pic,
          candidates: candidateRows,
          msg: urlInfo?.url ? "" : "已回退官方外链，高规格节点暂不可用"
        }
      };
    },

    async playlist(input) {
      const id = ncmExtractId(input);
      const j = await ncmFetchAny("/playlist/detail", { id });
      const pl = j.playlist;
      if (!pl) throw new Error("歌单不存在或已失效");
      return {
        status: 200,
        data: {
          playlist: {
            coverImgUrl: forceHttps(pl.coverImgUrl || ""),
            name: pl.name || "",
            creator: pl.creator?.nickname || "",
            description: pl.description || "",
            trackCount: pl.trackCount ?? (pl.tracks || []).length,
            tracks: (pl.tracks || []).map(ncmSongRow)
          }
        }
      };
    },

    async album(input) {
      const id = ncmExtractId(input);
      const j = await fetchWithTimeout(
        "https://music.163.com/api/v1/album/" + encodeURIComponent(id),
        { headers: { "Referer": "https://music.163.com/" } }, 12000
      ).then((r) => r.json()).catch(() => ({}));
      if (!j.album) throw new Error("当前公开节点未开放专辑接口，请使用搜索或歌单解析");
      const al = j.album;
      return {
        status: 200,
        data: {
          album: {
            coverImgUrl: forceHttps(al.picUrl || ""),
            name: al.name || "",
            artist: (al.artists || []).map((a) => a.name).join("/"),
            description: al.description || "",
            songs: (al.songs || []).map(ncmSongRow)
          }
        }
      };
    },

    async download(input, quality = "standard") {
      const song = await this.song(input, quality);
      const url = song.data.url;
      if (!url) throw new Error("未拿到可下载的音频链接，请填写自己的网易云 Cookie");
      const safeName = (song.data.name || "music").replace(/[\\/:*?"<>|]/g, "_");
      const safeLevel = String(song.data.level || "").replace(/[\\/:*?"<>|()（）·\s]/g, "");
      const ext = /FLAC/i.test(song.data.level) ? ".flac" : /AAC/i.test(song.data.level) ? ".m4a" : ".mp3";
      const filename = safeName + " [" + safeLevel + "]" + ext;
      try {
        const r = await fetchWithTimeout(url, {}, 180000);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const blob = await r.blob();
        return { blob, filename, url };
      } catch {
        // 音频 CDN 通常不开放 CORS，浏览器无法读成 Blob，改为直接打开直链
        return { blob: null, filename, url };
      }
    },

    /** 浏览器直连官方 eapi（若所在网络放开 CORS 时自动启用） */
    encryptParams: ncmEncryptParams
  };

  /* ==================== QQ 音乐签名与 JSONP ==================== */

  const SIGN_P1 = [23, 14, 6, 36, 16, 7, 19];
  const SIGN_P2 = [16, 1, 32, 12, 19, 27, 8, 5];
  const SIGN_SCRAMBLE = [89,39,179,150,218,82,58,252,177,52,186,123,120,64,242,133,143,161,121,179];

  function zzcSign(payload) {
    const h = sha1Hex(payload).toUpperCase();
    let part1 = "", part2 = "";
    for (const i of SIGN_P1) part1 += h[i];
    for (const i of SIGN_P2) part2 += h[i];
    const arr = new Uint8Array(20);
    for (let i = 0; i < 20; i++) {
      arr[i] = SIGN_SCRAMBLE[i] ^ parseInt(h.substr(i * 2, 2), 16);
    }
    return ("zzc" + part1 + bytesToBase64(arr).replace(/[\\/+=]/g, "") + part2).toLowerCase();
  }

  function getDevice() {
    let dev = {};
    try { dev = JSON.parse(localStorage.getItem("mh_qq_device") || "{}"); } catch {}
    if (!dev.guid) {
      dev = {
        guid: randomHex(16),
        aid: randomHex(8),
        fingerprint: "xiaomi/iarim/sagit:10/eomam.200122.001/" + (1000000 + Math.floor(Math.random() * 9000000)) + ":user/release-keys"
      };
      localStorage.setItem("mh_qq_device", JSON.stringify(dev));
    }
    return dev;
  }

  function makeComm() {
    const dev = getDevice();
    const cred = getQQCredential();
    return {
      ct: 11, cv: 14090008, v: 14090008,
      chid: "10003505", tmeAppID: "qqmusic",
      qq: cred.musicid ? String(cred.musicid) : undefined,
      authst: cred.musickey || undefined,
      QIMEI: "", QIMEI36: "",
      OpenUDID: dev.guid, udid: dev.guid, OpenUDID2: dev.guid,
      aid: dev.aid, os_ver: "10", phonetype: "MI 6",
      devicelevel: "29", newdevicelevel: "29", rom: dev.fingerprint
    };
  }

  // QQ 服务器固定用 b(...) 作为 JSONP 回调名，跨域多请求必须串行排队，避免互相覆盖
  let qqQueue = Promise.resolve();
  function qqJsonp(payload, signed, timeout = 8000, endpoint = "", rawParams = null) {
    const run = () => new Promise((resolve, reject) => {
      const cbName = "b";
      const prev = window[cbName];
      let done = false;
      const script = document.createElement("script");
      const q = new URLSearchParams();
      if (rawParams) {
        Object.entries(rawParams).forEach(([k, v]) => q.set(k, String(v)));
      } else {
        q.set("callback", cbName);
        q.set("data", JSON.stringify(payload));
      }
      if (signed) {
        q.set("sign", zzcSign(JSON.stringify(payload)));
        q.set("_", String(Date.now()));
      }
      const cleanup = () => {
        if (script.parentNode) script.parentNode.removeChild(script);
        window[cbName] = prev;
        clearTimeout(timer);
      };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error("QQ 接口请求超时"));
      }, timeout);
      window[cbName] = function (data) {
        if (done) return;
        done = true;
        cleanup();
        resolve(data);
      };
      script.onerror = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error("QQ 接口网络错误"));
      };
      script.src = (endpoint || (signed ? QQ_MUSICS : QQ_MUSICU)) + "?" + q.toString();
      document.head.appendChild(script);
    });
    const task = qqQueue.then(run, run);
    qqQueue = task.catch(() => {});
    return task;
  }

  async function qqRq(module, method, param, signed = false) {
    const payload = { comm: makeComm(), req_0: { module, method, param } };
    const j = await qqJsonp(payload, signed);
    const item = j?.req_0 || j?.[module] || {};
    if (item.code && item.code !== 0) throw new Error(item.message || ("code " + item.code));
    return item.data;
  }

  function qqExtOf(code) {
    if (code.startsWith("M") || code.startsWith("C") || code.startsWith("O")) return ".mp3";
    if (code.startsWith("F") || code.startsWith("Q") || code.startsWith("AI")) return ".flac";
    return ".m4a";
  }

  const QQ_TYPE_MAP = {
    M800: "M800", M500: "M500", C600: "C600", C400: "C400", C200: "C200",
    O801: "O801", O800: "O800", O600: "O600", O400: "O400",
    F000: "F000", AI00: "AI00", Q000: "Q000", Q001: "Q001", Q003: "Q003",
    D004: "D004", DT03: "DT03", TL01: "TL01"
  };

  async function qqSongUrl(mid, code) {
    const dev = getDevice();
    const cred = getQQCredential();
    const uin = cred?.musicid ? String(cred.musicid) : "";
    const type = QQ_TYPE_MAP[code] || code || "M800";
    const filename = type + mid + mid + qqExtOf(type);
    const d = await qqRq("music.vkey.GetVkey", "UrlGetVkey", {
      guid: dev.guid, songmid: [mid], songtype: [0], filename: [filename],
      uin, loginflag: 1, platform: "23", h5queryversion: 1, nettype: "",
      jsonpCallback: "jsonp1", cms: 0, firstlogin: 1, newver: 1, nohash: 0,
      format: "json", inCharset: "utf-8", outCharset: "utf-8", notice: 0,
      needNewCode: 0, songmid_pre: "", soundname: "", bitrate: 0, quality: type
    });
    const info = d?.midurlinfo?.[0];
    const purl = info?.purl || "";
    if (!purl) return { url: "", error: "该音质无可用直链（可能需要 QQ 音乐登录）" };
    let url;
    if (/^https?:\/\//i.test(purl)) {
      url = forceHttps(purl);
    } else {
      const prefix = forceHttps(d.sip?.[0] || d.thirdip?.[0] || "https://isure.stream.qqmusic.qq.com/");
      url = forceHttps((prefix.endsWith("/") ? prefix : prefix + "/") + purl);
    }
    return { url, size: info.size || 0 };
  }

  function parseQQTime(ms) {
    const d = new Date(Number(ms));
    if (isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function mapTrack(t) {
    if (!t) return null;
    return {
      id: t.id,
      mid: t.mid,
      name: t.name || t.title || "",
      singer: Array.isArray(t.singer) ? t.singer.map((s) => ({ name: s.name, mid: s.mid })) : [],
      album: {
        name: t.album?.name || t.album?.title || "",
        mid: t.album?.mid || ""
      },
      interval: t.interval || 0,
      time_public: parseQQTime(t.time_public)
    };
  }

  /* ==================== QQ 分支统一 API 适配 ==================== */

  function qqFallbackNodeDefs(mid) {
    return [
      {
        name: "Tang 会员无损节点",
        url: "https://tang.api.s01s.cn/music_open_api.php?mid=" + encodeURIComponent(mid),
        pick: (j) => j?.song_play_url_sq || j?.song_play_url_hq || j?.song_play_url_pq || j?.song_play_url_lq || ""
      },
      {
        name: "VKeys v1 高解析节点",
        url: "https://api.vkeys.cn/music/tencent/song/link?mid=" + encodeURIComponent(mid),
        pick: (j) => j?.data?.url || j?.url || ""
      },
      {
        name: "VKeys v2 母带节点",
        url: "https://api.vkeys.cn/v2/music/tencent/geturl?mid=" + encodeURIComponent(mid) + "&quality=16",
        pick: (j) => j?.data?.[0]?.url || j?.data?.url || ""
      },
      {
        name: "VKeys v2 公开节点",
        url: "https://api.vkeys.cn/v2/music/tencent/geturl?mid=" + encodeURIComponent(mid),
        pick: (j) => j?.data?.[0]?.url || j?.data?.url || ""
      },
      {
        name: "念心无损节点",
        url: "https://mcp.nianxinxz.com/share/ceshi/tx.php?id=" + encodeURIComponent(mid) + "&level=lossless",
        pick: (j) => j?.url || j?.data?.url || ""
      },
      {
        name: "巡回寺公开直链",
        url: "https://api.xunhuisi.store/API/QQMusic/Song.php?mid=" + encodeURIComponent(mid) + "&type=json",
        pick: (j) => j?.music_url || ""
      }
    ];
  }

  // 收集全部可用直链：官方各音质档 + 全部代理节点，逐条验真后按品质排序
  const qqRowsCache = {};
  const qqRowsInflight = {};
  async function qqAllRows(mid) {
    if (qqRowsCache[mid]) return qqRowsCache[mid];
    if (qqRowsInflight[mid]) return qqRowsInflight[mid];
    qqRowsInflight[mid] = (async () => {
    const types = ["F000", "M800", "C600", "C400", "M500"];
    const jobs = [];
    for (const t of types) {
      jobs.push((async () => {
        try {
          const r = await qqSongUrl(mid, t);
          if (r?.url) return { url: forceHttps(r.url), size: Number(r.size) || 0, spec: "", source: "官方接口 " + t };
        } catch {}
        return null;
      })());
    }
    for (const n of qqFallbackNodeDefs(mid)) {
      jobs.push((async () => {
        try {
          const j = await fetchWithTimeout(n.url, {}, 6500).then((r) => r.json());
          const raw = n.pick(j) || "";
          const u = forceHttps(raw);
          if (!/^https?:\/\//i.test(u)) return null;
          let ins = null;
          try { ins = await inspectAudio(u, 0); } catch {}
          if (!ins || !ins.size) {
            ins = window.AllSources && window.AllSources.inspect
              ? await window.AllSources.inspect(u, "", 0, Number(j?.size) || 0)
              : { size: 0, spec: "[跨域不可读大小] 点击直下", dur: 0 };
          }
          return { url: u, size: ins.size, spec: ins.size ? tieredSpec(ins.spec || "", ins.size, ins.dur) : ins.spec, source: n.name };
        } catch { return null; }
      })());
    }
    const rows = (await Promise.all(jobs)).filter(Boolean);
    const seen = new Set();
    const uniq = rows.filter((r) => {
      if (seen.has(r.url)) return false;
      seen.add(r.url);
      return true;
    });
    // 官方档返回的直链也补一次验真；读不到大小照样保留
    const finished = await Promise.all(uniq.map(async (r) => {
      if (r.spec) return r;
      let ins = null;
      try { ins = await inspectAudio(r.url, 0); } catch {}
      if (!ins || !ins.size) {
        ins = window.AllSources && window.AllSources.inspect
          ? await window.AllSources.inspect(r.url, "", 0, r.size || 0)
          : { size: r.size || 0, spec: "[跨域不可读大小] 点击直下" };
      }
      return Object.assign(r, {
        size: ins.size || r.size || 0,
        spec: ins.size ? tieredSpec(ins.spec || "", ins.size, ins.dur) : ins.spec
      });
    }));
    let out = qualitySort(finished.filter(Boolean));
    try {
      if (window.AllSources) {
        out = await window.AllSources.merge("qq", { songmid: mid, id: mid }, out);
      }
    } catch {}
    qqRowsCache[mid] = out;
    return out;
    })().finally(() => { delete qqRowsInflight[mid]; });
    return qqRowsInflight[mid];
  }

  const qqFallbackCache = {};
  async function qqFallbackUrl(mid, type) {
    const ck = mid + "|" + (type || "");
    if (qqFallbackCache[ck] !== undefined) return qqFallbackCache[ck];
    const rows = await qqAllRows(mid);
    const best = rows[0] || null;
    qqFallbackCache[ck] = best;
    return best;
  }

  async function qqApi(path) {
    const u = new URL(path, "https://local.test");
    const p = u.pathname;
    const q = u.searchParams;

    if (p === "/health") {
      const cred = getQQCredential();
      return { loggedIn: Boolean(cred && cred.musickey), musicid: cred?.musicid || 0 };
    }

    if (p === "/search") {
      const key = (q.get("key") || "").trim();
      if (!key) return { songs: [] };
      let list = [];
      // 与 QQ 音乐客户端一致的完整搜索结果，保留原始顺序，不做任何过滤或重排
      try {
        const d = await qqRq("music.search.SearchCgiService", "DoSearchForQQMusicDesktop", {
          search_type: 0, query: key, page_index: 0, page_size: 30
        });
        const raw = d?.body?.song_list || d?.song_list || [];
        list = raw.map((x) => ({
          id: x.songid || "", mid: x.songmid || "", name: x.title || x.name || "",
          singer: String(x.singer || "").split("/").map((n) => ({ name: n.trim() }))
        })).filter((x) => x.mid);
      } catch {}
      if (!list.length) {
        const params = {
          jsonpCallback: "b", key, format: "jsonp", inCharset: "utf-8",
          outCharset: "utf-8", notice: 0, platform: "h5", needNewCode: 1
        };
        const j = await qqJsonp(null, false, 12000,
          "https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg", params);
        list = (j?.data?.song?.itemlist || []).map((x) => ({
          id: x.id || "", mid: x.mid || "", name: x.name || "",
          singer: String(x.singer || "").split("/").map((n) => ({ name: n.trim() }))
        }));
      }
      return { songs: list };
    }

    if (p === "/search/hotkey" || p === "/hotkey") {
      const sid = String(Date.now());
      const d = await qqRq("music.musicsearch.HotkeyService", "GetHotkeyForQQMusicMobile", { search_id: sid });
      return {
        vec_hotkey: (d.vec_hotkey || []).map((x) => x.query || x.title || x.hotkey || x.key || x.name || "").filter(Boolean),
        track_info: (d.track_info || []).map(mapTrack).filter(Boolean)
      };
    }

    if (p === "/song/detail") {
      const mids = (q.get("mids") || "").split(",").map((x) => x.trim()).filter(Boolean);
      const tracks = [];
      for (const mid of mids) {
        try {
          const d = await qqRq("music.pf_song_detail_svr", "get_song_detail_yqq", { song_mid: mid });
          const t = mapTrack(d?.track_info);
          if (t) { t.mid = mid; tracks.push(t); }
        } catch {}
      }
      return { tracks };
    }

    if (p === "/song/urls") {
      const mid = q.get("mids") || "";
      const type = q.get("type") || "M800";
      const out = {};
      if (mid) {
        let row = null, lastErr;
        for (let i = 0; i < 2; i++) {
          try {
            row = await qqSongUrl(mid, type);
            if (row.url) break;
          } catch (e) { lastErr = e; }
        }
        out[mid] = row || { url: "", error: lastErr?.message || "无可用直链" };
        if (!out[mid].url) {
          const fb = await qqFallbackUrl(mid, type);
          if (fb) out[mid] = fb;
        }
      }
      return out;
    }

    if (p === "/song/all-urls") {
      const mid = q.get("mids") || q.get("mid") || "";
      if (!mid) return {};
      const rows = await qqAllRows(mid);
      return { [mid]: rows };
    }

    if (p === "/song/lyric") {
      const mid = q.get("mid") || "";
      const d = await qqRq("music.musichallSong.PlayLyricInfo", "GetPlayLyricInfo", {
        songMID: mid, crypt: 0, qrc: 0, trans: 1, type: 1, userIP: "127.0.0.1"
      });
      const raw = d?.lyric || "";
      let lyric = "";
      try { lyric = /^[A-Za-z0-9+/=\s]+$/.test(raw) ? base64ToUtf8(raw) : raw; } catch { lyric = raw; }
      return { lyric, trans: "", roma: "" };
    }

    if (p === "/song/similar") {
      return { list: [] };
    }

    throw new Error("未知接口: " + p);
  }

  /* ==================== 原唱解析（joox 索引对华语/热门歌最准） ==================== */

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

  const artistCache = {};
  async function guessArtist(keyword) {
    const key = String(keyword || "").trim().toLowerCase();
    if (!key) return "";
    if (artistCache[key] !== undefined) return artistCache[key];
    let artist = "";
    try {
      const r = await fetchWithTimeout("https://music-api.gdstudio.xyz/api.php?types=search&source=joox&name=" +
        encodeURIComponent(keyword) + "&count=1&pages=1", {}, 10000);
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length && Array.isArray(arr[0].artist)) {
        artist = arr[0].artist.filter(Boolean).join("/");
      }
    } catch {}
    artistCache[key] = artist;
    return artist;
  }

  /* ==================== 酷我母带（20900kmflac mflac）浏览器端解密 ====================
     链路：ekey（DES 变种解密）→ 704B base64 → TEA 派生 512B QMC key → RC4 分段流密码 → 真 FLAC。
     参考公开格式规范实现（酷我客户端逆向结论：DES key "ylzsxkwm"）。 */

  const KW_DES_EXP = [31,0,1,2,3,4,-1,-1, 3,4,5,6,7,8,-1,-1, 7,8,9,10,11,12,-1,-1, 11,12,13,14,15,16,-1,-1,
    15,16,17,18,19,20,-1,-1, 19,20,21,22,23,24,-1,-1, 23,24,25,26,27,28,-1,-1, 27,28,29,30,31,30,-1,-1];
  const KW_DES_IP = [57,49,41,33,25,17,9,1, 59,51,43,35,27,19,11,3, 61,53,45,37,29,21,13,5, 63,55,47,39,31,23,15,7,
    56,48,40,32,24,16,8,0, 58,50,42,34,26,18,10,2, 60,52,44,36,28,20,12,4, 62,54,46,38,30,22,14,6];
  const KW_DES_FP = [39,7,47,15,55,23,63,31, 38,6,46,14,54,22,62,30, 37,5,45,13,53,21,61,29, 36,4,44,12,52,20,60,28,
    35,3,43,11,51,19,59,27, 34,2,42,10,50,18,58,26, 33,1,41,9,49,17,57,25, 32,0,40,8,48,16,56,24];
  const KW_DES_P = [15,6,19,20,28,11,27,16, 0,14,22,25, 4,17,30,9, 1,7,23,13, 31,26,2,8, 18,12,29,5, 21,10,3,24];
  const KW_DES_PC1 = [56,48,40,32,24,16,8,0, 57,49,41,33,25,17,9,1, 58,50,42,34,26,18,10,2, 59,51,43,35,62,54,46,38,
    30,22,14,6, 61,53,45,37, 29,21,13,5, 60,52,44,36, 28,20,12,4, 27,19,11,3];
  const KW_DES_PC2 = [13,16,10,23,0,4,-1,-1, 2,27,14,5,20,9,-1,-1, 22,18,11,3,25,7,-1,-1, 15,6,26,19,12,1,-1,-1,
    40,51,30,36,46,54,-1,-1, 29,39,50,44,32,47,-1,-1, 43,48,38,55,33,52,-1,-1, 45,41,49,35,28,31,-1,-1];
  const KW_DES_ROT = [1,1,2,2,2,2,2,2,1,2,2,2,2,2,2,1];
  const KW_DES_ROTMASK = [0n, 0x100001n, 0x300003n];
  const KW_DES_SBOX = [
    [14,4,3,15,2,13,5,3,13,14,6,9,11,2,0,5,4,1,10,12,15,6,9,10,1,8,12,7,8,11,7,0,0,15,10,5,14,4,9,10,7,8,12,3,13,1,3,6,15,12,6,11,2,9,5,0,4,2,11,14,1,7,8,13],
    [15,0,9,5,6,10,12,9,8,7,2,12,3,13,5,2,1,14,7,8,11,4,0,3,14,11,13,6,4,1,10,15,3,13,12,11,15,3,6,0,4,10,1,7,8,4,11,14,13,8,0,6,2,15,9,5,7,1,10,12,14,2,5,9],
    [10,13,1,11,6,8,11,5,9,4,12,2,15,3,2,14,0,6,13,1,3,15,4,10,14,9,7,12,5,0,8,7,13,1,2,4,3,6,12,11,0,13,5,14,6,8,15,2,7,10,8,15,4,9,11,5,9,0,14,3,10,7,1,12],
    [7,10,1,15,0,12,11,5,14,9,8,3,9,7,4,8,13,6,2,1,6,11,12,2,3,0,5,14,10,13,15,4,13,3,4,9,6,10,1,12,11,0,2,5,0,13,14,2,8,15,7,4,15,1,10,7,5,6,12,11,3,8,9,14],
    [2,4,8,15,7,10,13,6,4,1,3,12,11,7,14,0,12,2,5,9,10,13,0,3,1,11,15,5,6,8,9,14,14,11,5,6,4,1,3,10,2,12,15,0,13,2,8,5,11,8,0,15,7,14,9,4,12,7,10,9,1,13,6,3],
    [12,9,0,7,9,2,14,1,10,15,3,4,6,12,5,11,1,14,13,0,2,8,7,13,15,5,4,10,8,3,11,6,10,4,6,11,7,9,0,6,4,2,13,1,9,15,3,8,15,3,1,14,12,5,11,0,2,12,14,7,5,10,8,13],
    [4,1,3,10,15,12,5,0,2,11,9,6,8,7,6,9,11,4,12,15,0,3,10,5,14,13,7,8,13,14,1,2,13,6,14,9,4,1,2,14,11,13,5,0,1,10,8,3,0,11,3,5,9,4,15,2,7,8,12,15,10,7,6,12],
    [13,7,10,0,6,9,5,15,8,4,3,10,11,14,12,5,2,11,9,6,15,12,0,3,4,1,14,13,1,2,7,8,1,2,12,15,10,4,0,3,13,14,6,9,7,8,9,6,15,1,5,12,3,10,14,5,8,7,11,0,4,13,2,11]
  ];

  function kwDesShuffle(tbl, bits, val) {
    let r = 0n;
    for (let p = 0; p < bits; p++) {
      const s = tbl[p];
      if (s >= 0 && ((val >> BigInt(s)) & 1n)) r |= (1n << BigInt(p));
    }
    return r;
  }
  function kwDesExecBlock(blk, rkeys) {
    const v = kwDesShuffle(KW_DES_IP, 64, blk);
    let lo = v & 0xFFFFFFFFn, hi = (v >> 32n) & 0xFFFFFFFFn;
    for (const rk of rkeys) {
      const e = kwDesShuffle(KW_DES_EXP, 64, hi) ^ rk;
      let s = 0n;
      for (let b = 0; b < 8; b++) {
        const six = Number((e >> BigInt(b * 8)) & 0x3Fn);
        s |= BigInt(KW_DES_SBOX[b][six]) << BigInt(b * 4);
      }
      const p = kwDesShuffle(KW_DES_P, 32, s);
      const nl = hi, nh = lo ^ p;
      lo = nl; hi = nh;
    }
    return kwDesShuffle(KW_DES_FP, 64, (lo << 32n) | hi);
  }
  function kwDesRoundKeys(keyBytes, forDecrypt) {
    let kv = 0n;
    for (let i = 0; i < 8; i++) kv |= BigInt(keyBytes[i]) << BigInt(i * 8);
    let cv = kwDesShuffle(KW_DES_PC1, 56, kv);
    const keys = [];
    for (let r = 0; r < 16; r++) {
      const amt = KW_DES_ROT[r], m = KW_DES_ROTMASK[amt];
      cv = (((cv & m) << BigInt(28 - amt)) | ((cv & ~m) >> BigInt(amt)));
      keys.push(kwDesShuffle(KW_DES_PC2, 64, cv));
    }
    return forDecrypt ? keys.reverse() : keys;
  }
  function kwDesDecrypt(data, key) {
    const rk = kwDesRoundKeys(key, true);
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 8) {
      let blk = 0n;
      for (let j = 0; j < 8; j++) blk |= BigInt(data[i + j]) << BigInt(j * 8);
      const enc = kwDesExecBlock(blk, rk);
      for (let j = 0; j < 8; j++) out[i + j] = Number((enc >> BigInt(j * 8)) & 0xFFn);
    }
    return out;
  }

  // Tencent TEA-CBC（16 轮）
  function kwTeaDecrypt(data, key) {
    const M = 0xFFFFFFFF, DELTA = 0x9E3779B9;
    const dv = (x) => x % 0x100000000;
    const k = [];
    for (let i = 0; i < 4; i++) k.push((key[i * 4] << 24) | (key[i * 4 + 1] << 16) | (key[i * 4 + 2] << 8) | key[i * 4 + 3]);
    const rd = (b, o) => dv(((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
    const n = data.length;
    if (n % 8 || n < 16) throw new Error("TEA 长度非法");
    const decryptBlock = (b0, b1) => {
      let v0 = b0, v1 = b1, sum = dv(DELTA * 16);
      for (let i = 0; i < 16; i++) {
        const t1 = dv(dv(v0 * 16) + k[2]), t2 = dv(v0 + sum), t3 = dv((v0 >>> 5) + k[3]);
        v1 = dv(v1 - ((t1 ^ t2 ^ t3) >>> 0));
        const u1 = dv(dv(v1 * 16) + k[0]), u2 = dv(v1 + sum), u3 = dv((v1 >>> 5) + k[1]);
        v0 = dv(v0 - ((u1 ^ u2 ^ u3) >>> 0));
        sum = dv(sum - DELTA);
      }
      return [v0, v1];
    };
    const wr = (v, out, o) => { out[o] = (v >>> 24) & 255; out[o + 1] = (v >>> 16) & 255; out[o + 2] = (v >>> 8) & 255; out[o + 3] = v & 255; };
    const first = new Uint8Array(8);
    const [f0, f1] = decryptBlock(rd(data, 0), rd(data, 4));
    wr(f0, first, 0); wr(f1, first, 4);
    const pad = first[0] & 7;
    const outLen = n - 1 - pad - 2 - 7;
    if (outLen < 0) throw new Error("TEA padding 非法");
    const out = new Uint8Array(outLen);
    let ivPrev = new Uint8Array(8), ivCur = data.slice(0, 8);
    let cur = first, pos = 8, dest = 1 + pad, op = 0;
    const nextBlock = () => {
      ivPrev = ivCur; ivCur = data.slice(pos, pos + 8);
      const x = new Uint8Array(8);
      for (let i = 0; i < 8; i++) x[i] = cur[i] ^ ivCur[i];
      const [a, b] = decryptBlock(rd(x, 0), rd(x, 4));
      cur = new Uint8Array(8); wr(a, cur, 0); wr(b, cur, 4);
      pos += 8; dest = 0;
    };
    let si = 1;
    while (si <= 2) { if (dest < 8) { dest++; si++; } else nextBlock(); }
    while (op < outLen) {
      if (dest < 8) { out[op] = cur[dest] ^ ivPrev[dest]; dest++; op++; }
      else nextBlock();
    }
    return out;
  }

  function kwSimpleKey8() {
    const out = new Uint8Array(8);
    for (let i = 0; i < 8; i++) out[i] = Math.min(255, Math.max(0, Math.floor(Math.abs(Math.tan(106.0 + i * 0.1) * 100))));
    return out;
  }
  function kwDeriveV1(raw) {
    if (raw.length < 16) throw new Error("QMC key 过短");
    const sk = kwSimpleKey8();
    const teaKey = new Uint8Array(16);
    for (let i = 0; i < 8; i++) { teaKey[i * 2] = sk[i]; teaKey[i * 2 + 1] = raw[i]; }
    const dec = kwTeaDecrypt(raw.subarray(8), teaKey);
    const out = new Uint8Array(8 + dec.length);
    out.set(raw.subarray(0, 8)); out.set(dec, 8);
    return out;
  }
  const KW_ENC_V2_PREFIX = btoa("QQMusic EncV2,Key:");
  const KW_V2_K1 = new Uint8Array([0x33,0x38,0x36,0x5A,0x4A,0x59,0x21,0x40,0x23,0x2A,0x24,0x25,0x5E,0x26,0x29,0x28]);
  const KW_V2_K2 = new Uint8Array([0x2A,0x2A,0x23,0x21,0x28,0x23,0x24,0x25,0x26,0x5E,0x61,0x31,0x63,0x5A,0x2C,0x54]);
  function kwDeriveQmcKey(rawKeyB64) {
    let decoded = Uint8Array.from(atob(rawKeyB64), (c) => c.charCodeAt(0));
    const prefix = Uint8Array.from(atob(KW_ENC_V2_PREFIX), (c) => c.charCodeAt(0));
    const hasV2 = decoded.length >= prefix.length && prefix.every((b, i) => decoded[i] === b);
    if (hasV2) {
      let buf = kwTeaDecrypt(decoded.subarray(prefix.length), KW_V2_K1);
      buf = kwTeaDecrypt(buf, KW_V2_K2);
      decoded = Uint8Array.from(atob(new TextDecoder().decode(buf)), (c) => c.charCodeAt(0));
    }
    return kwDeriveV1(decoded);
  }
  function kwExtractRawKey(ekeyB64) {
    const raw = Uint8Array.from(atob(ekeyB64), (c) => c.charCodeAt(0));
    const dec = kwDesDecrypt(raw, new TextEncoder().encode("ylzsxkwm"));
    // 去尾部 \0
    let end = dec.length;
    while (end > 0 && dec[end - 1] === 0) end--;
    const text = new TextDecoder("latin1").decode(dec.subarray(0, end));
    for (const kl of [704, 364]) {
      if (text.length < kl) continue;
      const cand = text.slice(-kl);
      try { atob(cand); return cand; } catch {}
    }
    throw new Error("酷我 ekey 解析失败");
  }

  // RC4 分段流密码（酷我 QMC key 512B → RC4）与 Map 密码（key ≤ 300B）
  const RC4_FIRST_SEG = 128, RC4_SEG = 5120;
  function kwMakeCipher(key) {
    const k = key;
    const n = k.length;
    if (!n) throw new Error("QMC key 为空");
    if (n <= 300) {
      // MapCipher
      return (data, off) => {
        const out = data;
        for (let i = 0; i < data.length; i++) {
          const o = off + i;
          const no = o > 0x7FFF ? o % 0x7FFF : o;
          const idx = (no * no + 71214) % n;
          const rot = (idx + 4) % 8;
          const v = k[idx];
          out[i] ^= ((v << rot) | (v >>> rot)) & 0xFF;
        }
        return out;
      };
    }
    // Rc4Cipher
    const box = new Uint8Array(n);
    for (let i = 0; i < n; i++) box[i] = i & 0xFF;
    let j0 = 0;
    for (let i = 0; i < n; i++) {
      j0 = (j0 + box[i] + k[i]) % n;
      const t = box[i]; box[i] = box[j0]; box[j0] = t;
    }
    let hash = 1;
    for (let i = 0; i < n; i++) {
      const v = k[i];
      if (!v) continue;
      const nh = Math.imul(hash, v) >>> 0;
      if (!nh || nh <= hash) break;
      hash = nh;
    }
    const skipCache = {};
    const getSkip = (segId) => {
      if (skipCache[segId] !== undefined) return skipCache[segId];
      const seed = k[segId % n];
      const r = seed ? Math.floor((hash / ((segId + 1) * seed)) * 100) % n : 0;
      return (skipCache[segId] = r);
    };
    const firstKS = (() => {
      const ks = new Uint8Array(RC4_FIRST_SEG);
      for (let i = 0; i < RC4_FIRST_SEG; i++) ks[i] = k[getSkip(i)];
      return ks;
    })();
    const segRange = (data, off, len) => {
      const box2 = box.slice();
      let j = 0, k = 0;
      const segId = Math.floor(off / RC4_SEG);
      const skipLen = (off % RC4_SEG) + getSkip(segId);
      const total = skipLen + len;
      let p = 0;
      for (let index = 0; index < total; index++) {
        j = (j + 1) % n;
        k = (box2[j] + k) % n;
        const t = box2[j]; box2[j] = box2[k]; box2[k] = t;
        if (index >= skipLen) {
          const xi = (box2[j] + box2[k]) % n;
          data[p++] ^= box2[xi];
        }
      }
    };
    return (data, off) => {
      let o = off, p = 0, left = data.length;
      if (o < RC4_FIRST_SEG) {
        const bl = Math.min(left, RC4_FIRST_SEG - o);
        for (let i = 0; i < bl; i++) data[p + i] ^= firstKS[o + i];
        o += bl; left -= bl; p += bl;
        if (!left) return data;
      }
      if (o % RC4_SEG !== 0) {
        const bl = Math.min(left, RC4_SEG - (o % RC4_SEG));
        segRange(data.subarray(p, p + bl), o, bl);
        o += bl; left -= bl; p += bl;
        if (!left) return data;
      }
      while (left > RC4_SEG) {
        segRange(data.subarray(p, p + RC4_SEG), o, RC4_SEG);
        o += RC4_SEG; left -= RC4_SEG; p += RC4_SEG;
      }
      if (left > 0) segRange(data.subarray(p, p + left), o, left);
      return data;
    };
  }

  /** 酷我母带下载并解密为真 FLAC：url 为 mflac 直链，ekey 为取链响应里的密钥
   *  酷我 CDN（car-bj / car-er / kw-*.kuwo.cn）不返回 Access-Control-Allow-Origin，
   *  浏览器直接 fetch 必然 Failed to fetch。这里做三级降级：
   *   1) 直连 fetch（若某天 CDN 开放了 CORS 直接成功）
   *   2) 直连 XHR（部分老浏览器对 XHR 更宽松）
   *   3) 公开 CORS 代理 + Range 分块（按 4MB 一块取，规避代理体积限制）
   *  任何一级成功即用其数据解密；全失败抛出可读错误。 */
  const MASTER_BLOCK = 4 * 1024 * 1024;
  const MASTER_PROXIES = [
    (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    (u) => "https://cors.eu.org/" + u,
    (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u),
    (u) => "https://test.cors.workers.dev/?" + u
  ];

  async function fetchBinaryDirect(url, signal) {
    const r = await fetch(url, { signal, credentials: "omit" });
    if (!r.ok && r.status !== 206) throw new Error("HTTP " + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    if (!buf.length) throw new Error("空响应");
    return { buf: buf, total: Number(r.headers.get("Content-Range") || "").match(/\/(\d+)/)?.[1] || 0 };
  }

  async function fetchBinaryProxy(url, signal) {
    let lastErr = null;
    for (const make of MASTER_PROXIES) {
      try {
        // 先用 Range 探测总大小
        const probeUrl = make(url);
        const head = await fetch(probeUrl, { headers: { Range: "bytes=0-1" }, signal });
        const cr = head.headers.get("Content-Range") || "";
        const total = Number(cr.match(/\/(\d+)/)?.[1] || 0);
        if (!total) {
          // 代理不支持 Range，退回一次性整取
          const r = await fetch(probeUrl, { signal });
          if (!r.ok) throw new Error("HTTP " + r.status);
          const buf = new Uint8Array(await r.arrayBuffer());
          if (!buf.length) throw new Error("空响应");
          return { buf: buf, total: buf.length };
        }
        // 分块取
        const chunks = [];
        let got = 0;
        while (got < total) {
          const end = Math.min(got + MASTER_BLOCK, total) - 1;
          const blkUrl = make(url);
          const r = await fetch(blkUrl, { headers: { Range: "bytes=" + got + "-" + end }, signal });
          if (!r.ok && r.status !== 206) throw new Error("HTTP " + r.status);
          const b = new Uint8Array(await r.arrayBuffer());
          if (!b.length) break;
          chunks.push(b);
          got += b.length;
          onProgressMaster(got, total);
        }
        const out = new Uint8Array(got);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.length; }
        return { buf: out, total: total };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("所有代理均无法下载");
  }

  let masterProgressCb = null;
  function onProgressMaster(got, total) {
    try { if (masterProgressCb) masterProgressCb(got, total); } catch {}
  }

  async function downloadKuwoMaster(url, ekey, filename, onProgress) {
    if (!ekey) throw new Error("缺少 ekey，无法解密母带");
    onProgress && onProgress("解析密钥…");
    masterProgressCb = (got, total) => {
      onProgress && onProgress("解密下载中 " + Math.round(got / (total || 1) * 100) + "%");
    };
    try {
      const qmcKey = kwDeriveQmcKey(kwExtractRawKey(ekey));
      const cipher = kwMakeCipher(qmcKey);
      onProgress && onProgress("连接服务器…");
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 180000);
      let got = null;
      try {
        got = await fetchBinaryDirect(forceHttps(url), ctrl.signal);
      } catch (e1) {
        onProgress && onProgress("直连被跨域拦截，改走代理…");
        got = await fetchBinaryProxy(forceHttps(url), ctrl.signal);
      } finally { clearTimeout(timer); }
      if (!got || !got.buf || !got.buf.length) throw new Error("下载到空数据");
      onProgress && onProgress("解密中…");
      cipher(got.buf, 0);
      onProgress && onProgress("打包文件…");
      const blob = new Blob([got.buf], { type: "audio/flac" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = String(filename || "master").replace(/[\\/:*?"<>|]/g, "_") + ".flac";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 12000);
      onProgress && onProgress("完成：" + formatSize(got.buf.length));
      return got.buf.length;
    } finally {
      masterProgressCb = null;
    }
  }

  /* ==================== 挂到全局，兼容原有页面 ==================== */

  window.MusicHub = Object.assign(window.MusicHub || {}, {
    netease,
    qqApi,
    qqSongUrl,
    inspectAudio,
    formatSize,
    qualitySort,
    qualityScore,
    zzcSign,
    ncmEncryptParams,
    guessArtist,
    t2s,
    rateInfo,
    tieredSpec,
    downloadKuwoMaster,
    getBuiltinCookie() { return BUILTIN_COOKIE; },
    getBuiltinQQCredential() { return BUILTIN_QQ; }
  });
})();
