/**
 * © 2026 CatTomato · 猫子爱吃洋柿子
 * 本地凭证管理：页面内填入的 Cookie / 凭证 JSON 保存在 localStorage，
 * 留空时自动使用 engine.js 内置凭证。纯静态站点，不需要任何后端地址。
 */
(function () {
  const KEY_NC = "mh_netease_cookie";
  const KEY_QC = "mh_qq_credential";

  window.MusicHub = Object.assign(window.MusicHub || {}, {
    getCookie() {
      return localStorage.getItem(KEY_NC) || "";
    },
    setCookie(v) {
      if (v) localStorage.setItem(KEY_NC, String(v).trim());
      else localStorage.removeItem(KEY_NC);
    },
    getCredential() {
      return localStorage.getItem(KEY_QC) || "";
    },
    setCredential(v) {
      if (v) localStorage.setItem(KEY_QC, typeof v === "string" ? v.trim() : JSON.stringify(v));
      else localStorage.removeItem(KEY_QC);
    }
  });
})();
