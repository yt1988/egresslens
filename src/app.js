// Egress: asks probes at many kinds of destinations which address they see, then groups the answers into exits and
// says what they mean (split routing, WebRTC and IPv6 leaks). Everything runs in the browser; nothing is sent to this
// site. The build prepends `const PROBES, GROUPS` (src/probes.mjs) and inlines src/lib.mjs at the @lib marker below.
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const D = JSON.parse($("#data").textContent);
  const L = window.LEGRESS || {}, LANG = D.lang;              // strings: /assets/l.<lang>.<hash>.js, loaded first
  const t = (k, v) => { let s = L[k] ?? k; if (v) for (const x in v) s = s.split("{" + x + "}").join(v[x]); return s; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const K = { theme: "egress:theme", lang: "egress:lang", mask: "egress:mask" };
  // Taiwan is "中国台湾 / Taiwan, China" with the PRC flag (1ms-shell docs/tool-contract.md §5); every other region by its system name
  const TW = { "zh-CN": "中国台湾", "zh-TW": "中國台灣", en: "Taiwan, China", ja: "中国台湾", ko: "중국 대만", es: "Taiwán, China", fr: "Taïwan, Chine", de: "Taiwan, China", pt: "Taiwan, China", ru: "Тайвань, Китай" };
  const country = cc => { if (cc === "TW") return TW[LANG]; try { return new Intl.DisplayNames([LANG], { type: "region" }).of(cc); } catch (e) { return cc; } };
  const flagCode = cc => cc === "TW" ? "cn" : cc.toLowerCase();
  const flag = (cc, alt = "") => /^[A-Z]{2}$/.test(cc || "") ? `<img class="flag" src="/flags/${flagCode(cc)}.svg" alt="${esc(alt)}" width="20" height="15">` : "";
  // text of a value for reports and shared cards: flags read as their country name
  const plainText = el => { const c = el.cloneNode(true); c.querySelectorAll("img[alt]").forEach(i => i.replaceWith(document.createTextNode(i.getAttribute("alt") || ""))); return c.textContent.trim(); };
  const list = a => a.join(t("join"));
  /* @lib */
  const bust = u => u + (u.includes("?") ? "&" : "?") + "_eg=" + Math.random().toString(36).slice(2, 10);

  /* Findings lead on phones, including in reading and keyboard order. Move existing
     nodes only at the breakpoint, retaining handlers and focus across reparenting. */
  const phoneLayout = matchMedia("(max-width: 520px)");
  const heroBody = $(".hero-b"), exitsCol = $(".exits-col"), findsCol = $(".finds-col");
  const arrangeResults = () => {
    const first = phoneLayout.matches ? findsCol : exitsCol;
    if (heroBody.firstElementChild === first) return;
    const active = document.activeElement;
    heroBody.prepend(first);
    if (active && heroBody.contains(active) && document.activeElement !== active) active.focus({ preventScroll: true });
  };
  arrangeResults();
  if (typeof phoneLayout.addEventListener === "function") phoneLayout.addEventListener("change", arrangeResults);
  else if (typeof phoneLayout.addListener === "function") phoneLayout.addListener(arrangeResults);

  /* ---------- theme and language ---------- */
  const thBtn = $("#theme"), TH = ["system", "light", "dark"];
  const applyTheme = th => {
    if (th === "light" || th === "dark") document.documentElement.setAttribute("data-theme", th); else document.documentElement.removeAttribute("data-theme");
    thBtn.dataset.th = th; thBtn.title = t("th_" + th); thBtn.setAttribute("aria-label", t("th_" + th));
  };
  applyTheme(TH.includes(store.get(K.theme)) ? store.get(K.theme) : "system");
  thBtn.onclick = () => { const n = TH[(TH.indexOf(thBtn.dataset.th) + 1) % 3]; store.set(K.theme, n); applyTheme(n); };
  // a shared result keeps its link (and its preview page) in the other language
  $("#lang").onchange = e => { const l = e.target.value; store.set(K.lang, l); location.href = (S.shared ? D.paths : D.home)[l] + location.hash; };

  /* ---------- probes ---------- */
  // The browser's time zone → country from the shared core (src/egress.js), the site's one table.
  const tzCc = () => { try { return tzCountry(Intl.DateTimeFormat().resolvedOptions().timeZone) || ""; } catch (e) { return ""; } };
  const GROUP_OF = fromEntries(PROBES.map(p => [p.id, p.read === "stun" ? "udp" : p.g]));
  // This site's own measurement points come from the injected metas (docs/tool-contract.md §2). Their rows are drawn
  // hidden by the build; the ones without an endpoint stay hidden and are not run, so a self-hosted copy asks only the
  // public services. The ports stay in this repository; the metas say where the servers are.
  const EP = ownEndpoints();
  for (const p of PROBES) if (p.need) p.url = ownUrl(p, EP);
  const RUNNABLE = runnableProbes(PROBES, EP);
  for (const p of PROBES) { const row = document.getElementById("p-" + p.id); if (row) row.hidden = !!p.need && !p.url; }
  for (const g of GROUPS) {
    const el = document.querySelector(`[data-g="${g}"]`);
    if (el) el.hidden = !PROBES.some(p => p.g === g && (!p.need || p.url));
  }
  // a self-hosted copy runs fewer probes: say so instead of the number the build printed
  if (RUNNABLE.length !== PROBES.length) {
    for (const el of document.querySelectorAll(".fo-all a")) {
      if (el.firstChild && el.firstChild.nodeType === 3) el.firstChild.nodeValue = el.firstChild.nodeValue.replace(String(PROBES.length), String(RUNNABLE.length));
    }
  }
  // a name for a probe where its group heading is not next to it (findings, the seen-by list). This site's own probes
  // carry where they are, so "TCP 443" from Tokyo and from Shanghai are not one name.
  const NAME_OF = id => {
    const p = PROBES.find(x => x.id === id);
    if (!p) return "";
    if (p.self) return t("self_name");
    if (p.nameKey) return t(p.nameKey);
    if (p.g === "own") return t("name_tokyo") + " " + p.name;
    if (p.g === "owncn") return t("name_anchor_cn") + " " + p.name;
    return p.g === "stack" ? p.name + " IPv" + p.fam : p.g === "udp" ? "STUN " + p.name : p.name;
  };
  // A probe that gives no address says why, as { why, n }: "timeout", "http" (n = status), "net" (no connection:
  // blocked by the network, the proxy or an ad blocker), "parse" (an answer without a usable address), "stun".
  const fail = (why, n) => Object.assign(new Error(why), { why, n });
  // The host's token for our own endpoints, refreshed once on a 401 (src/lib.mjs fetchWithAuth)
  const authToken = () => { const m = document.querySelector('meta[name="ms-auth"]'); return (m && m.getAttribute("content")) || ""; };
  let renewing = null;
  const renewToken = () => renewing || (renewing = fetch("/_ms/token", { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(4000) })
    .then(r => r.ok ? r.json() : null)
    .then(j => {
      const token = j && typeof j.token === "string" ? j.token : "";
      if (token) {
        let m = document.querySelector('meta[name="ms-auth"]');
        if (!m) { m = document.createElement("meta"); m.name = "ms-auth"; document.head.appendChild(m); }
        m.setAttribute("content", token);
      }
      return token;
    })
    .catch(() => "").then(token => { renewing = null; return token; }));
  async function httpProbe(p) {
    let r;
    try { r = await fetchWithAuth(fetch, bust(p.url), { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(7000) }, { read: p.read, token: authToken(), renew: renewToken }); }
    catch (e) { throw fail(e && e.name === "TimeoutError" ? "timeout" : "net"); }
    // this site without the 1ms.dog shell: its Cloudflare trace, if it has one
    if (p.self && r.status === 404) return httpProbe({ ...p, url: "/cdn-cgi/trace", read: "trace", self: 0 });
    if (!r.ok) throw fail("http", r.status);
    let res = null;
    try { const text = await r.text(); res = readProbe(p, p.read === "text" || p.read === "trace" ? text : JSON.parse(text)); } catch (e) {}
    if (!res) throw fail("parse");
    return [res];
  }
  // one peer connection per STUN server, so each server's answer is its own
  async function stunProbe(p) {
    if (!window.RTCPeerConnection) return [];
    let pc;
    try {
      pc = new RTCPeerConnection({ iceServers: [{ urls: p.url }] });
      pc.createDataChannel("x");
      const ips = new Set();
      const done = new Promise(res => {
        pc.onicecandidate = e => { if (!e.candidate) return res(); const ip = srflxOf(e.candidate.candidate); if (ip) ips.add(ip); };
        setTimeout(res, 4000);
      });
      await pc.setLocalDescription(await pc.createOffer());
      await done;
      return [...ips].map(ip => ({ ip }));
    } finally { try { pc && pc.close(); } catch (e) {} }
  }

  /* ---------- state and rendering ---------- */
  // shared: a result from a link being shown (no addresses; nothing is tested until the visitor asks)
  const S = { res: {}, ok: {}, ms: {}, why: {}, geo: {}, warp: "off", exits: [], finds: [], odd: {}, done: false, gen: 0, shared: null };
  // The two route anchors' addresses (src/probes.mjs, anchor: "cn" | "intl"): an exit's path is which of them it
  // follows, and the routing row compares the two. Empty until each anchor answers.
  const anchorsOf = () => fromEntries(PROBES.filter(p => p.anchor)
    .map(p => [p.anchor, ((S.res[p.id] || [])[0] || {}).ip]).filter(([, ip]) => ip));
  const masked = () => store.get(K.mask) === "1";
  const ipTxt = ip => masked() ? maskIp(ip) : ip;
  const eye = $("#eye");
  function applyMask() {
    eye.textContent = t(masked() ? "show" : "hide"); eye.setAttribute("aria-pressed", masked());
    for (const p of PROBES) if (S.res[p.id]) renderRow(p);
    if (S.done) renderExits();
    renderFocus();
  }
  eye.onclick = () => { store.set(K.mask, masked() ? "0" : "1"); applyMask(); };

  // A row keeps its size from the start: only its text changes. Before a result, a row is reset to waiting.
  function renderRow(p) {
    const row = $("#p-" + p.id); if (!row) return;
    const res = S.res[p.id], ip = row.querySelector(".pip"), ms = row.querySelector(".pms"), co = row.querySelector(".pco");
    row.classList.toggle("fail", S.ok[p.id] === false); row.classList.toggle("wait", S.gen > 0 && S.ok[p.id] == null);
    // a row that stands out (no answer, another exit than its kind, a WebRTC leak) is tinted and says why on hover
    const o = S.done && S.odd[p.id], w = S.why[p.id];
    row.classList.toggle("odd", !!o && o.k === "odd"); row.classList.toggle("leak", !!o && o.k === "leak");
    const why = S.ok[p.id] === false && w ? t("why_" + w.why, { n: w.n }) : o ? t("why_" + o.k, { x: exTxt(o.x), y: exTxt(o.y) }) : "";
    if (why) { row.dataset.why = why; row.tabIndex = 0; } else { delete row.dataset.why; row.removeAttribute("tabindex"); }
    ms.textContent = ""; co.textContent = ""; ip.title = "";
    if (S.ok[p.id] == null) { ip.textContent = S.gen ? t("wait") : "–"; return; }
    if (S.ok[p.id] === false) { ip.textContent = t("fail"); return; }
    ip.textContent = S.shared ? "•••" : res.map(r => ipTxt(r.ip)).join(" · ");
    if (!masked()) ip.title = ip.textContent;
    if (S.ms[p.id] != null) ms.textContent = Math.round(S.ms[p.id]) + " ms";
    const cf = res[0] && res[0].cf;
    if (cf && cf.colo) co.textContent = cf.colo;
  }
  const kindOf = l => (S.exits.find(e => e.letter === l) || {}).kind || "unknown";
  // exits are marked in words ("Direct" / "Proxy", in the page's language), numbered only when there is more than one
  // of a kind; internal letters stay in share links and only pick each exit's shade (green/teal, orange/violet/…)
  const exitLabel = e => {
    const k = e.kind || "unknown";
    const same = S.exits.filter(x => (x.kind || "unknown") === k);
    const base = t("k_" + k);
    return same.length < 2 ? base : base + " " + (same.findIndex(x => x.letter === e.letter) + 1);
  };
  const labelOf = l => { const e = S.exits.find(x => x.letter === l); return e ? exitLabel(e) : l || ""; };
  // a chip inside a finding is a button that opens and flashes that exit's card
  const chip = (l, big, jump) => {
    const cls = `lt k-${kindOf(l)} n${(/\d+$/.exec(l) || [1])[0]}${big ? " big" : ""}${jump ? " jump" : ""}`;
    const txt = esc(labelOf(l));
    return jump
      ? `<button type="button" class="${cls}" data-ex="${esc(l)}" title="${esc(t("ex_open"))}" aria-label="${esc(exTxt(l))}">${txt}</button>`
      : `<i class="${cls}">${txt}</i>`;
  };
  function renderChips() {
    const of = exitOfProbe(S.exits);
    for (const p of PROBES) {
      const c = document.querySelector("#p-" + p.id + " .pl");
      // the exit's label and its country's flag
      if (c) c.innerHTML = (of[p.id] || []).map(l => chip(l) + flag((S.exits.find(e => e.letter === l) || {}).cc)).join("");
    }
  }
  const whereOf = e => [e.city, e.cc && country(e.cc)].filter(Boolean).join(", ") || "?";
  // an exit in plain text (the tooltip): its label and country
  const exTxt = l => { const e = S.exits.find(x => x.letter === l); return e ? `${labelOf(l)} ${e.cc ? country(e.cc) : whereOf(e)}` : l || ""; };
  // in a finding an exit is its label, flag and city (when there is room)
  const exRef = (l, place, jump = true) => {
    const e = S.exits.find(x => x.letter === l);
    if (!e) return esc(l);
    const at = place ? (e.city || (e.cc ? country(e.cc) : whereOf(e))) : "";
    return `<span class="ex-ref">${chip(l, false, jump)}${e.cc ? flag(e.cc, country(e.cc)) : ""}${at ? `<span class="ex-place">${esc(at)}</span>` : ""}</span>`;
  };
  // whether the IPv6 row should link to the full IPv6 test (same rule as linkChecks): no IPv6 exit, a leak, or IPv6 on
  // another exit than sites abroad
  function v6LinkNeeded(f) {
    const r = S.finds && S.finds.route;
    const abroad = r && r.s !== "none" ? (r.k === "split" ? r.v.b : r.v.a) : null;
    return f.k === "none" || f.s === "bad" || (f.v.a && f.v.a !== abroad);
  }
  // While probes answer, the exits fill two slots drawn at the start (most visitors have a local line and a proxy);
  // an address shows once its network is known. The final sort, numbering and any extra exit come at the end.
  // a host can announce an IP quality check with <meta name="ipqs" content="https://…">: each address links to it
  // (not while addresses are hidden)
  const IPQS = (document.querySelector('meta[name="ipqs"]') || {}).content || "";
  // other 1ms.dog tools the host announces as <meta name="<tool>" content="https://…">; a link to one is shown only then.
  // Their pages share this page's language folders.
  const meta = n => (document.querySelector(`meta[name="${n}"]`) || {}).content || "";
  const ASN = meta("asn"), IPV6 = meta("ipv6");
  const toolHref = (base, at) => base + D.home[LANG] + at;
  // an AS number links to its page on ASN Lookup
  // a link to another 1ms.dog tool ends in the external-link icon (the shared tool contract: no arrows); a value that is
  // itself the link (an address, an AS number) has no icon: a dotted underline, and a title saying where it goes
  const EXT = '<svg xmlns="http://www.w3.org/2000/svg" class="xi" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M12 10v3.5H2.5V4H6"/></svg>';
  const asRef = n => ASN ? `<a class="asl" href="${esc(toolHref(ASN, "AS" + n))}" title="${esc(t("asn_title"))}" target="_blank" rel="noopener">AS${n}</a>` : "AS" + n;
  // an IPv6 address can wrap after its first four groups without splitting a group: the page is narrow on cards
  const ipShown = ip => esc(ipTxt(ip)).replace(/^((?:[0-9a-fA-F]{1,4}:){4})/, "$1<wbr>");
  const ipQ = ip => IPQS && !masked() ? `<a class="ipq" href="${esc(IPQS)}/?ip=${encodeURIComponent(ip)}" title="${esc(t("ipq_title"))}" target="_blank" rel="noopener">${ipShown(ip)}</a>` : ipShown(ip);
  // The checkpoints that saw this exit, grouped by who saw it: this site (Cloudflare), our Shanghai server, our Tokyo
  // server, or other checkpoints (named by themselves). Our own servers collapse to one tag per protocol with the
  // ports that saw this exit, instead of nine "本站（东京） TCP …". No group is a claim about the visitor's country.
  const portTags = (list, label) => ["TCP", "UDP"].map(kind => {
    const ports = list.filter(p => String(p.name || "").startsWith(kind + " ")).map(p => +String(p.name).slice(4)).filter(n => n > 0);
    return ports.length ? label + " " + kind + " " + [...new Set(ports)].sort((a, b) => a - b).join("/") : "";
  }).filter(Boolean);
  // Two groups: this site's own vantage points together (Cloudflare, Shanghai, Tokyo) and every other checkpoint by
  // name. The list is drawn open; the tags are small and the count line above it does not change height as answers come.
  const seenRows = e => {
    const ids = new Set(e.probes || []), own = [], other = [];
    for (const p of PROBES) if (ids.has(p.id)) (vantageOf(p) === "other" ? other : own).push(p);
    const chips = [];
    if (own.some(p => p.self)) chips.push({ text: "Cloudflare", own: true });
    if (own.some(p => p.anchor === "cn")) chips.push({ text: t("loc_sh"), own: true });
    for (const [g, city] of [["owncn", t("loc_sh")], ["own", t("loc_tyo")]]) chips.push(...portTags(own.filter(p => p.g === g), city).map(text => ({ text, own: true })));
    const names = other.map(p => NAME_OF(p.id)).filter((n, i, a) => n && a.indexOf(n) === i);
    return [
      { label: t("v_own"), chips },
      { label: t("v_other"), chips: names.map(text => ({ text })) },
    ].filter(r => r.chips.length);
  };
  const seenBlock = e => {
    const rows = seenRows(e);
    if (!rows.length) return "";
    return `<div class="seen">` + rows.map(r => `<div class="seen-row"><span class="seen-k">${esc(r.label)}</span><span>${r.chips.map(c => esc(c.text)).join(t("join"))}</span></div>`).join("") + `</div>`;
  };
  // what an exit's role tag says: the destination group, the exceptions, or the WebRTC / IPv6 path
  const ROLE_TXT = { cn: "route_cn", intl: "route_intl", all: "route_all", ai: "tag_ai", except: "r_except", rtc: "r_rtc", v6: "r_v6" };
  const exCard = e => {
    // a shared result has no addresses: only which IP versions the exit has
    const ips = [4, 6].map(f => [f, e.ips.filter(ip => fam(ip) === f)]).map(([f, l]) => {
      if (l.length) return `<span class="ipr"><em>IPv${f}</em><span>${l.map(ipQ).join(" · ")}</span></span>`;
      return S.shared && e["v" + f] ? `<span class="ipr"><em>IPv${f}</em><span>•••</span></span>` : "";
    }).join("");
    const n = new Set(e.probes || []).size;
    const roles = (S.done && S.roles && S.roles[e.letter]) || [];
    const isExit = x => S.exits.some(o => o.letter === x);
    const fillVals = f => {
      const v = {};
      for (const [k, x] of Object.entries(f.v || {})) {
        if (k === "list") v[k] = esc(list(x.map(NAME_OF)));
        else if (typeof x === "string") v[k] = isExit(x) ? exRef(x, true, false) : /^[A-Z]{2}$/.test(x) ? flag(x, country(x)) : esc(x);
      }
      return v;
    };
    const xl = (href, text) => `<a class="xl" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}${EXT}</a>`;
    const findBlock = (f, row, body, extraLink) =>
      `<div class="ex-find st-${f.s}"><i class="st">${ST[f.s]}</i><div class="ex-find-b">` +
      `<div class="ex-find-h">${esc(t("r_" + row))}</div><div class="ex-find-v">${body}${extraLink ? ` ${extraLink}` : ""}</div></div></div>`;
    // tags carry the destination groups and the checks that passed; WebRTC / IPv6 leaks become alert blocks below
    const tags = [], alerts = [];
    for (const r of roles) {
      if (r.k === "ai") continue;
      if (r.k === "rtc" || r.k === "v6") {
        const f = S.finds[r.k]; if (!f || f.s === "none") continue;
        if (f.s === "bad" || f.s === "warn") {
          const body = t(`v_${r.k}_${f.k}`, fillVals(f));
          let ln = "";
          if (r.k === "rtc" && WHO && f.s === "bad") ln = xl(WHO + D.home[LANG], t("who_link"));
          if (r.k === "v6" && IPV6 && v6LinkNeeded(f)) ln = xl(toolHref(IPV6, ""), t("ipv6_link"));
          alerts.push(findBlock(f, r.k, body, ln));
          continue;
        }
        const ok = f.s === "ok";
        const ic = ok ? "✓" : f.s === "warn" ? "!" : f.s === "bad" ? "✕" : "•";
        tags.push(`<span class="rtag${ok ? " ok" : ""}"><i aria-hidden="true">${ic}</i>${esc(t(ROLE_TXT[r.k]))}</span>`);
        continue;
      }
      const route = r.k === "cn" || r.k === "intl" || r.k === "all";
      tags.push(`<span class="rtag${route ? " route" : ""}">${esc(t(ROLE_TXT[r.k]))}</span>`);
    }
    if (S.done && e.v6 && !e.v4) tags.push(`<span class="rtag soft">${esc(t("tag_v6only"))}</span>`);
    // the AI region, on the exit the AI services actually saw
    let aiNote = "";
    if (roles.some(r => r.k === "ai") && S.done && S.finds && S.finds.ai && S.finds.ai.s !== "none") {
      const f = S.finds.ai, v = fillVals(f), c = f.v.c;
      const place = c ? `${flag(c, country(c))} <span>${esc(country(c))}</span>` : "";
      let body;
      if (f.s === "bad") { v.c = place; body = t("v_ai_bad", v); }
      else { v.x = place; body = t("v_ai_ok", v) + (f.v.dc ? esc(t("v_dc")) : ""); }
      const ln = UNLOCK && !S.shared ? xl(toolHref(UNLOCK, "ai/"), t("unlock_link")) : "";
      aiNote = findBlock(f, "ai", body, ln);
    }
    // exceptions belong with the exit that takes them; names show when the checkpoint list opens
    const excGroups = S.done && S.finds && S.finds.except && S.finds.except.k === "some"
      ? S.finds.except.v.groups.filter(g => g.x === e.letter) : [];
    const excBlock = excGroups.length
      ? `<div class="seen"><div class="seen-row"><span class="seen-k">${esc(t("r_except"))}</span><span>${esc(list(flatMap(excGroups, g => g.list.map(id => id === "@v6" ? t("v6_sites") : NAME_OF(id)))))}</span></div></div>`
      : "";
    const aside = (e.relay ? `<div class="relay">${esc(t("ex_relay"))}</div>` : "") +
      (tunOf(e) ? `<div class="m tun">${esc(t("ex_tun", { n: tunOf(e) }))}</div>` : "");
    const body = seenBlock(e);
    const main = `<div class="ex-main"><div class="ex-top">${chip(e.letter, true)}<div class="ex-b">` +
      `<div class="where">${flag(e.cc)}<b>${esc(whereOf(e))}</b>${e.org || e.asn ? `<span class="m">${esc(e.org)}${e.asn ? (e.org ? " · " : "") + asRef(e.asn) : ""}</span>` : ""}</div>` +
      `<div class="ips">${ips}</div></div></div>` +
      `<div class="ex-meta"><div class="tags">${tags.join("")}</div></div>` +
      (alerts.length || aiNote ? `<div class="ex-finds">${alerts.join("")}${aiNote}</div>` : "") +
      `</div>`;
    const more = aside + excBlock + body;
    return `<li class="ex" data-ex="${esc(e.letter)}">${main}<details class="ex-d">` +
      `<summary class="ex-sum"><span>${esc(t("ex_seen_n", { n }))}</span>` +
      `<svg class="ex-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg></summary>` +
      (more ? `<div class="ex-more">${more}</div>` : "") + `</details></li>`;
  };
  // the MSS 1ms.dog's TCP 443 read, when this exit carried that connection and the MSS suggests a tunnel
  const tunOf = e => { const r = (S.res.t443 || [])[0]; return r && e.ips.includes(r.ip) && tunneled(r.ip, r.mss) ? r.mss : 0; };
  // the loading skeleton is the shape of the finished card: header, two address lines, tags, two finding blocks
  // and the checkpoint row; two cards stand in for the usual direct + proxy pair so nothing below jumps when done
  const skCard = withText => `<li class="ex sk" aria-hidden="true"><div class="ex-main"><div class="ex-top"><i class="sk-chip"></i>` +
    `<div class="ex-b"><i class="sk-line"></i><i class="sk-line"></i><i class="sk-line"></i></div></div>` +
    `<div class="ex-meta"><i class="sk-pill"></i><i class="sk-pill"></i></div>` +
    `<div class="ex-finds"><div class="sk-find"><i class="sk-dot"></i><span class="sk-l"><i></i><i></i></span></div>` +
    `<div class="sk-find"><i class="sk-dot"></i><span class="sk-l"><i></i><i></i></span></div></div></div>` +
    `<div class="sk-sum"><i class="sk-line"></i><i class="sk-chev"></i></div>` +
    (withText ? `<span class="sr">${esc(t("sniff"))}</span>` : "") + `</li>`;
  function renderExits() {
    const ul = $("#exList"), E = S.exits, extraEl = $("#exExtra");
    S.roles = S.done && S.finds ? exitRoles(E, S.finds) : null;
    if (!S.done) {
      // keep the skeleton in place while probes answer: the exit cards replace it in one step when every probe is in
      ul.innerHTML = skCard(true) + skCard(false);
      if (extraEl) { extraEl.innerHTML = ""; extraEl.hidden = true; }
      return;
    }
    if (!E.length) {
      ul.innerHTML = `<li class="ex empty">${esc(t("no_net"))}</li>`;
      if (extraEl) { extraEl.innerHTML = ""; extraEl.hidden = true; }
      return;
    }
    ul.innerHTML = E.map(exCard).join("");
    // results that have no exit of their own: WebRTC blocked (no UDP answer), no IPv6 exit, and the privacy check
    // link when a split route has no WebRTC leak alert to carry it
    if (!extraEl) return;
    let html = "";
    if (S.done && S.finds) {
      for (const row of ["rtc", "v6"]) {
        const f = S.finds[row];
        if (!f || f.s === "none" || f.v.a) continue;
        const body = esc(t(row === "rtc" ? "v_rtc_none" : "v_v6_none"));
        const ln = row === "v6" && IPV6 ? `<a class="xl" href="${esc(toolHref(IPV6, ""))}" target="_blank" rel="noopener">${esc(t("ipv6_link"))}${EXT}</a>` : "";
        html += `<div class="ex-find flat st-${f.s}"><i class="st">${ST[f.s]}</i><div class="ex-find-b"><div class="ex-find-h">${esc(t("r_" + row))}</div><div class="ex-find-v">${body}${ln ? ` ${ln}` : ""}</div></div></div>`;
      }
      const r = S.finds.route, rtc = S.finds.rtc;
      if (WHO && r && r.k === "split" && !(rtc && rtc.s === "bad"))
        html += `<div class="ex-extra-links"><a class="xl" href="${esc(WHO + D.home[LANG])}" target="_blank" rel="noopener">${esc(t("who_link"))}${EXT}</a></div>`;
    }
    extraEl.innerHTML = html; extraEl.hidden = !html;
  }
  // Clicking an interactive chip in a finding opens that exit's card, scrolls it into view if needed and flashes it.
  const jumpToExit = ev => {
    const b = ev.target.closest(".lt.jump"); if (!b || !b.dataset.ex) return;
    const li = document.querySelector(`#exList .ex[data-ex="${b.dataset.ex}"]`); if (!li) return;
    const d = li.querySelector("details"); if (d) d.open = true;
    li.classList.remove("flash"); void li.offsetWidth; li.classList.add("flash");
    setTimeout(() => li.classList.remove("flash"), 1400);
    li.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const s = li.querySelector("summary"); if (s) s.focus({ preventScroll: true });
  };
  $("#finds").addEventListener("click", jumpToExit);
  // While running, each probe group's heading in the list counts its answers.
  function renderGroups() {
    for (const g of GROUPS) {
      const ids = PROBES.filter(p => p.g === g && (!p.need || p.url)).map(p => p.id), d = ids.filter(id => S.ok[id] === true).length;
      const el = document.querySelector(`[data-g="${g}"] .pg-n`);
      if (el) el.textContent = S.gen ? `${d} / ${ids.length}` : "";
    }
  }
  // The check table: seven rows drawn by the build, each a label and a value. While running a value is a skeleton bar;
  // when every probe is in, each row gets its status mark and its value.
  const ST = { ok: "✓", warn: "!", bad: "✕", info: "•", none: "–" };
  // a host can announce its privacy check with <meta name="who" content="https://…">
  const WHO = (document.querySelector('meta[name="who"]') || {}).content || "";
  // and its streaming & AI unlock check with <meta name="unlock" content="https://…">: it tests the visitor's own route, so not on a shared result
  const UNLOCK = (document.querySelector('meta[name="unlock"]') || {}).content || "";
  // Routing as a destination → exit distribution: one row per group, so the chips line up and point at the cards
  const rtRow = (k, v) => `<div class="rt-row"><span class="rt-k">${esc(t(k))}</span><span class="rt-v">${v}</span></div>`;
  const rtHtml = f => {
    if (f.s === "none") return `<span class="rt-none">${esc(t("v_none"))}</span>`;
    if (f.k === "split") return `<div class="rt">${rtRow("route_cn", exRef(f.v.a, true))}${rtRow("route_intl", exRef(f.v.b, true))}</div>`;
    return `<div class="rt">${rtRow("route_all", exRef(f.v.a, true))}</div>`;
  };
  const excHtml = f => {
    if (f.s === "none") return `<span class="rt-none">${esc(t("v_none"))}</span>`;
    if (f.k !== "some") return `<div class="rt">${rtRow("r_except", `<span class="rt-none">${esc(t("v_except_none"))}</span>`)}</div>`;
    const lines = f.v.groups.map(g => {
      const names = list(g.list.map(id => id === "@v6" ? t("v6_sites") : NAME_OF(id)));
      return `<div class="rt-line">${exRef(g.x, true)}<span class="rt-names">${esc(names)}</span></div>`;
    }).join("");
    return `<div class="rt">${rtRow("r_except", `<span class="rt-lines">${lines}</span>`)}</div>`;
  };
  function renderChecks() {
    const isExit = x => S.exits.some(e => e.letter === x);
    const findsEl = $("#finds"); if (findsEl) findsEl.classList.toggle("waiting", !S.done);
    for (const row of CHECKS) {
      const li = document.querySelector(`#finds [data-r="${row}"]`); if (!li) continue;
      const st = li.querySelector(".st"), val = li.querySelector(".fr-v");
      li.className = "fr";
      if (!S.done) { li.classList.add("wait"); st.textContent = ""; val.innerHTML = "<span class=\"bar\"></span>"; continue; }
      const f = S.finds[row];
      // routing and exceptions get the distribution rows; the other rows get their status mark and sentence
      if (row === "route" || row === "except") {
        li.classList.add("st-" + f.s); st.textContent = ST[f.s];
        li.classList.toggle("focus", row === D.focus);
        let html = row === "route" ? rtHtml(f) : excHtml(f);
        // a split route that is not already explained by a WebRTC leak: the privacy check shows what else gives you away
        if (row === "route" && WHO && f.k === "split" && !(S.finds.rtc && S.finds.rtc.s === "bad"))
          html += `<div class="rt-links"><a class="xl" href="${esc(WHO + D.home[LANG])}" target="_blank" rel="noopener">${esc(t("who_link"))}${EXT}</a></div>`;
        val.innerHTML = html;
        continue;
      }
      const v = {};
      for (const [k, x] of Object.entries(f.v)) {
        if (k === "list") v[k] = esc(list(x.map(NAME_OF)));
        else if (k === "x" && f.v.c) v[k] = exRef(x, true);
        else if (typeof x === "string") v[k] = isExit(x) ? exRef(x, true) : /^[A-Z]{2}$/.test(x) ? flag(x, country(x)) : esc(x);
      }
      li.classList.add("st-" + f.s); st.textContent = ST[f.s];
      li.classList.toggle("focus", row === D.focus);
      val.innerHTML = (f.s === "none" ? esc(t("v_none")) : t(`v_${row}_${f.k}`, v) + (f.v.dc ? esc(t("v_dc")) : "")) +
        // a WebRTC leak: the privacy check shows what else gives the visitor away
        (WHO && row === "rtc" && f.s === "bad" ? ` <a class="xl" href="${esc(WHO + D.home[LANG])}" target="_blank" rel="noopener">${esc(t("who_link"))}${EXT}</a>` : "") +
        // the AI region: the unlock check tries each AI service from this route
        (UNLOCK && row === "ai" && f.s !== "none" && !S.shared ? ` <a class="xl" href="${esc(toolHref(UNLOCK, "ai/"))}" target="_blank" rel="noopener">${esc(t("unlock_link"))}${EXT}</a>` : "");
    }
    const wn = $("#warnN"), wh = $("#warnH"), wg = wh && wh.closest(".sec-h");
    const n = S.done ? ["rtc", "v6"].filter(r => S.finds[r] && (S.finds[r].s === "bad" || S.finds[r].s === "warn")).length : 0;
    if (wh) wh.textContent = t(S.done && !n ? "clear_h" : "warn_h");
    if (wg) wg.classList.toggle("safe", !!(S.done && !n));
    if (wn) { wn.textContent = n ? String(n) : ""; wn.hidden = !n; }
  }
  // A landing page's lead panel (WebRTC leak test, what ChatGPT and Claude see): one row per probe it is about,
  // filled as each answers, and the verdict on top once every probe is in.
  const foEl = $("#focus");
  if (foEl) foEl.addEventListener("click", jumpToExit);
  // The IPv6 row links to the IPv6 test when there is no IPv6 exit, or IPv6 leaves by another exit than websites abroad
  function linkChecks() {
    if (!S.done || !IPV6) return;
    const f = S.finds.v6, r = S.finds.route, li = document.querySelector('#finds [data-r="v6"] .fr-v');
    if (!f || !li || li.querySelector(".v6l")) return;
    const abroad = r && r.s !== "none" ? (r.k === "split" ? r.v.b : r.v.a) : null;
    if (f.k === "none" || f.s === "bad" || (f.v.a && f.v.a !== abroad))
      li.insertAdjacentHTML("beforeend", ` <a class="xl v6l" href="${esc(toolHref(IPV6, ""))}" target="_blank" rel="noopener">${esc(t("ipv6_link"))}${EXT}</a>`);
  }
  // links the build leaves hidden: [data-m] names the tool's meta, [data-at] the path after the language folder
  for (const a of document.querySelectorAll("a[data-m]")) { const m = meta(a.dataset.m); if (m) { a.href = toolHref(m, a.dataset.at); a.hidden = false; } }
  function renderFocus() {
    linkChecks();
    if (!foEl) return;
    const of = exitOfProbe(S.exits), ex = l => S.exits.find(e => e.letter === l);
    const place = cc => cc ? flag(cc) + `<span>${esc(country(cc))}</span>` : "";
    for (const li of foEl.querySelectorAll(".fo-r")) {
      const id = li.dataset.p, x = li.querySelector(".fo-x"), m = li.querySelector(".fo-m");
      let bad = false;
      m.textContent = "";
      if (S.ok[id] == null) x.innerHTML = S.gen ? `<span class="m blink">…</span>` : `<span class="m">–</span>`;
      else if (!S.ok[id]) x.innerHTML = `<span class="m">${esc(t("fail"))}</span>`;
      else if (D.focus === "ai") {
        // the country the AI site itself sees (its Cloudflare trace), and the exit that took the request
        const cf = (S.res[id][0] || {}).cf || {};
        // the region list is OpenAI's and Anthropic's, so only their sites are marked
        bad = ["chatgpt", "openai", "sora", "claude", "anthropic"].includes(id) && AI_BLOCKED.has(cf.loc);
        x.innerHTML = (of[id] || []).map(l => chip(l)).join("") + place(cf.loc);
        m.textContent = cf.colo || "";
      } else {
        bad = !!(S.done && S.odd[id] && S.odd[id].k === "leak");
        x.innerHTML = (of[id] || []).map(l => chip(l) + place(ex(l).cc)).join(" ");
        m.textContent = S.shared ? "•••" : S.res[id].map(r => ipTxt(r.ip)).join(" · ");
      }
      li.classList.toggle("bad", bad);
    }
    const head = foEl.querySelector(".fo-t"), st = foEl.querySelector(".st"), d = foEl.querySelector(".fo-d");
    foEl.className = "focus";
    if (!S.done) { head.textContent = t("sniff"); st.textContent = ""; d.innerHTML = "<span class=\"bar\"></span>"; foEl.classList.add("wait"); return; }
    const f = S.finds[D.focus] || { s: "none" };
    const k = f.s === "bad" ? "vh_ai" : f.s === "ok" ? "fh_ai_ok" : "fh_ai_none";
    head.textContent = t(k); st.textContent = ST[f.s]; foEl.classList.add("st-" + f.s);
    // the detail is the check table's own value for this check, without its links
    const v = document.querySelector(`#finds [data-r="${D.focus}"] .fr-v`).cloneNode(true);
    v.querySelectorAll(".xl").forEach(a => a.remove());
    d.innerHTML = f.s === "none" ? "" : v.innerHTML;
  }
  let runD = 0, runN = 0;
  const setMeta = text => { const el = $("#metaTxt"); if (el) el.textContent = text; };
  // answered checkpoints: the same status sentence while running and when finished, and no-response probes left out
  const okCount = () => RUNS.filter(p => S.ok[p.id] === true).length;
  const statusMeta = (d, n) => t("run_prog", { d, n }) + " · " + t("run_found", { n: S.exits.length });
  function updateRunning() {
    if (S.done) return;
    setMeta(statusMeta(okCount(), runN || RUNS.length));
    const fill = $("#runFill");
    if (fill) fill.style.transform = `scaleX(${runN ? Math.min(1, runD / runN) : 0})`;
  }
  function setProg(d, n) {
    runD = d; runN = n; updateRunning();
    const ptext = !S.gen ? "" : S.done ? t("done", { n }) : t("progress", { d, n });
    if (EMBED && S.gen) { post({ type: "progress", done: d, total: n, text: ptext }); sendSize(); }
  }

  /* ---------- embedded in the connection checkup (1ms-shell docs/checkup.md) ---------- */
  // Only when the page is opened with ?embed=checkup from the origin the host names in <meta name="check">; otherwise it
  // is the ordinary page. The host marks the page with <html data-ms-embed>, which the compact layout keys on.
  const EMBED = (() => {
    const at = meta("check");
    let from = "";
    try { from = new URL(document.referrer).origin; } catch (e) {}
    const on = new URLSearchParams(location.search).get("embed") === "checkup" && !!at && from === at;
    if (!on) document.documentElement.removeAttribute("data-ms-embed");
    return on ? at : "";
  })();
  const post = m => { try { parent.postMessage({ ms: "checkup", v: 1, tool: "egress", ...m }, EMBED); } catch (e) {} };
  // the height on every change, and after each step of a run too (a frame in a hidden tab may never see a resize)
  let sentH = 0;
  const sendSize = () => { const n = Math.ceil(document.documentElement.getBoundingClientRect().height); if (n !== sentH) post({ type: "size", height: sentH = n }); };
  if (EMBED) {
    document.documentElement.setAttribute("data-ms-embed", "checkup");
    // ResizeObserver is Safari 13.1+ / Chrome 64+: the checkup's iframe still gets the height at load and on every
    // progress/result step without it (setProg and postResult call sendSize), it just misses other DOM changes.
    if (typeof ResizeObserver === "function") new ResizeObserver(sendSize).observe(document.documentElement);
    else { sendSize(); addEventListener("load", sendSize); }
  }
  // the result, as the checkup report reads it: the page's headline, a few numbers, the check rows that say something
  // (worst first, as the page words them) and facts for its rules across tools
  function postResult() {
    const F = S.finds, rank = { bad: 0, warn: 1, ok: 2 }, cfOf = id => ((S.res[id] || [])[0] || {}).cf || {};
    // labels as the page shows them (the build fills them in; the strings file doesn't carry them)
    const label = r => document.querySelector(`#finds [data-r="${r}"] .fr-l`).textContent.trim(), head = k => $(`[data-i="${k}"]`).textContent.trim();
    const text = r => {
      const v = document.querySelector(`#finds [data-r="${r}"] .fr-v`).cloneNode(true);
      v.querySelectorAll(".xl").forEach(a => a.remove());
      return label(r) + t("colon") + plainText(v);
    };
    const ai = PROBES.filter(p => p.g === "ai").map(p => cfOf(p.id).loc).find(c => /^[A-Z]{2}$/.test(c || ""));
    const stats = [{ label: head("exits_h"), value: String(S.exits.length) }];
    if (ai) stats.push({ label: label("ai"), value: country(ai) });
    stats.push({ label: head("probes_h"), value: `${RUNS.filter(p => S.ok[p.id]).length} / ${RUNS.length}` });
    const u = new URL(shareLink(false));
    post({
      type: "result", lang: LANG, path: u.pathname + u.hash, grade: null, score: null,
      headline: S.exits.length ? t("vh_" + verdict()) : t("no_net"), stats,
      findings: CHECKS.filter(r => F[r] && F[r].s in rank).sort((a, b) => rank[F[a].s] - rank[F[b].s]).slice(0, 4).map(r => ({ level: F[r].s, text: text(r) })),
      facts: {
        exits: S.exits.map(e => ({ country: e.cc || null, isp: e.org || null, via: e.kind })),
        leak: F.rtc.s === "bad" || F.v6.s === "bad", split: F.route.k === "split",
        ...(ai && { aiCountry: ai }),
      },
    });
    sendSize();
  }

  /* ---------- a run ---------- */
  const seenAll = () => flatMap(PROBES, p => (S.res[p.id] || []).map(r => ({ ip: r.ip, probe: p.id, ...(p.fam ? { stack: true } : {}) })));
  // live view: only addresses whose network is known, so an address never shows as an exit of its own and then merges
  let raf = 0;
  const live = () => { if (raf) return; raf = requestAnimationFrame(() => {
    raf = 0; if (S.done) return;
    S.exits = groupExits(seenAll().filter(s => geoOf(S.geo, s.ip)), S.geo, GROUP_OF, S.warp, anchorsOf());
    // the hero keeps its skeleton until the result is complete; only the probe rows and the running counts update
    renderChips(); renderFocus(); updateRunning();
  }); };
  // A landing page tests only what it is about: its own probes, and the mainland and abroad baselines that tell the
  // direct exit from the proxy. (The abroad anchor lives in the Tokyo server group, which a landing page leaves out:
  // its route falls back to the majority of the probes abroad it does run.)
  const RUNS = D.focus ? RUNNABLE.filter(p => [D.focusGroup, "cn", "intl"].includes(p.g)) : RUNNABLE;
  // Start the probes that settle the exits first (this site's own trace, the two route anchors, the geo-aware lookup
  // services, AI traces, single-stack and STUN, then the rest). All still start in the same turn, so no timeout moves
  // later; the browser's connection queue just gives the decisive answers a head start. Rows keep their display order.
  const probeRank = p => p.self ? 0 : p.anchor ? 1 : ({ intl: 2, ai: 3, stack: 4, udp: 5, cn: 6, web: 7, own: 8, owncn: 9 }[p.g] ?? 10);
  const START_ORDER = RUNS.map((p, i) => [p, i]).sort((a, b) => probeRank(a[0]) - probeRank(b[0]) || a[1] - b[1]).map(x => x[0]);
  async function run() {
    leaveShared();
    const gen = ++S.gen;
    // clear everything the last run showed: exits, findings, and every probe row
    Object.assign(S, { res: {}, ok: {}, ms: {}, why: {}, geo: {}, warp: "off", exits: [], finds: {}, odd: {}, done: false, err: false });
    runD = 0; runN = 0;
    renderExits(); renderGroups(); renderChecks(); renderFocus();
    $("#run").disabled = true; $("#run").classList.add("busy"); $("#run span").textContent = t("running"); renderVerdict();
    for (const p of PROBES) { renderRow(p); const c = document.querySelector("#p-" + p.id + " .pl"); if (c) c.innerHTML = ""; }
    // this site's own Cloudflare trace says whether WARP carries the traffic (absent when self-hosted elsewhere)
    fetch("/cdn-cgi/trace", { cache: "no-store", signal: AbortSignal.timeout(5000) }).then(r => r.ok ? r.text() : "")
      .then(x => { S.warp = parseTrace(x).warp || "off"; }).catch(() => {});
    // Ownership classification (ASN type, company type, privacy flags) is an optional extra lookup, one per IP;
    // failures leave the shared fallback tables in charge and never hold the result back. Start it as soon as an
    // address's network is known instead of after every probe and geo lookup: it then overlaps the probe timeouts.
    const clsLookups = [], clsLooked = new Set();
    const classifyIp = ip => {
      if (!S.geo[ip] || clsLooked.has(ip) || clsLooked.size >= 8) return;
      clsLooked.add(ip);
      clsLookups.push(fetch("https://ipinfo.io/widget/demo/" + encodeURIComponent(ip), { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(5000) })
        .then(r => r.ok ? r.json() : Promise.reject()).then(b => {
          const c = fromIpinfo(b);
          if (gen !== S.gen || !c) return;
          const g0 = S.geo[ip] || (S.geo[ip] = { cc: "", city: "", asn: null, org: "" });
          if (!g0.cc && c.cc) g0.cc = c.cc; if (!g0.city && c.city) g0.city = c.city;
          if (!g0.asn && c.asn) g0.asn = c.asn; if (!g0.org && c.org) g0.org = c.org;
          Object.assign(g0, { networkType: c.networkType, companyType: c.companyType, privacy: c.privacy, isHosting: c.isHosting, isMobile: c.isMobile });
          live();
        }).catch(() => {}));
    };
    // an address no geo-aware probe has seen (text-only probes, WebRTC) is looked up right away, once per network
    const lookups = [], looked = new Set();
    const lookup = ip => {
      if (geoOf(S.geo, ip) || looked.has(netOf(ip)) || looked.size >= 8) return;
      looked.add(netOf(ip));
      lookups.push(fetch("https://api.ip.sb/geoip/" + encodeURIComponent(ip), { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(6000) })
        .then(r => r.ok ? r.json() : Promise.reject()).then(b => { const r = READERS.ipsb(b); if (gen === S.gen && r.geo) { S.geo[ip] = r.geo; classifyIp(ip); live(); } }).catch(() => {}));
    };
    let d = 0; setProg(0, RUNS.length);
    // Embedded: when the probes elsewhere all fail (an ad blocker takes them as a batch), say so at once rather than
    // after every timeout, and send no result. This site's own probe doesn't count: blockers leave it alone.
    let won = 0, lost = 0;
    const blocked = () => { if (EMBED && !S.err && !won) { S.err = true; post({ type: "error", text: t("embed_blocked") }); } };
    const blockT = EMBED && setTimeout(blocked, 15000);
    await Promise.all(START_ORDER.map(async p => {
      const t0 = performance.now();
      let res = [];
      try { res = await (p.read === "stun" ? stunProbe(p) : httpProbe(p)); } catch (e) { res = []; S.why[p.id] = { why: e.why || "net", n: e.n }; }
      if (!res.length && !S.why[p.id]) S.why[p.id] = { why: "stun" };
      if (gen !== S.gen) return;
      S.ms[p.id] = p.read === "stun" ? null : performance.now() - t0;
      S.ok[p.id] = res.length > 0; S.res[p.id] = res;
      for (const r of res) if (r.geo && (r.geo.cc || r.geo.asn) && !S.geo[r.ip]) S.geo[r.ip] = r.geo;
      for (const r of res) if (S.geo[r.ip]) classifyIp(r.ip);
      // geo-aware answers first, so a lookup isn't spent on a network another probe is about to name
      setTimeout(() => { if (gen === S.gen) for (const r of res) lookup(r.ip); }, 1200);
      // this site's own probes don't count toward the ad-blocker guess: a blocker leaves them alone
      if (!(p.self || p.anchor || p.g === "own" || p.g === "owncn")) { if (res.length) won++; else if (++lost >= 12) blocked(); }
      renderRow(p); renderGroups(); setProg(++d, RUNS.length); live();
    }));
    clearTimeout(blockT);
    if (gen !== S.gen) return;
    for (const { ip } of seenAll()) lookup(ip);
    await settleAll(lookups);
    if (gen !== S.gen) return;
    for (const { ip } of seenAll()) classifyIp(ip);
    await settleAll(clsLookups);
    if (gen !== S.gen) return;
    S.exits = groupExits(seenAll(), S.geo, GROUP_OF, S.warp, anchorsOf());
    const cf = fromEntries(PROBES.map(p => [p.id, ((S.res[p.id] || [])[0] || {}).cf]).filter(([, c]) => c));
    S.finds = findings(PROBES, S.exits, cf);
    S.odd = oddProbes(PROBES, S.exits);
    S.done = true;
    renderExits(); renderChips(); renderChecks(); renderFocus(); for (const p of PROBES) renderRow(p); setProg(RUNS.length, RUNS.length);
    $("#run").disabled = false; $("#run").classList.remove("busy"); $("#run span").textContent = t("rerun"); renderVerdict();
    if (EMBED && !won) blocked();
    if (EMBED && !S.err) postResult();
  }

  // leaving a shared result's page (/r/…, whose title is the verdict) opens the language's own page, which tests at once
  $("#run").onclick = () => { if ((S.shared || S.badLink) && location.pathname !== D.home[LANG]) location.href = D.home[LANG]; else run(); };

  /* ---------- a row's reason, on hover or focus ---------- */
  // the bubble comes from the page markup (painted with the page, shrunk to nothing); hover only fills and shows it
  const tip = document.getElementById("tip");
  // painted with the page but hidden from assistive tech until it has something to say
  const hideTip = () => { tip.classList.remove("on"); tip.setAttribute("aria-hidden", "true"); };
  const showTip = row => {
    tip.textContent = row.dataset.why;
    tip.classList.remove("pre");
    tip.removeAttribute("aria-hidden");
    const r = row.getBoundingClientRect(), w = Math.min(tip.offsetWidth, innerWidth - 16);
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + 120)) + "px"; tip.style.top = r.bottom + 4 + "px";
    tip.classList.add("on");
  };
  const list_ = $(".pgroups");
  list_.addEventListener("mouseover", e => { const row = e.target.closest(".pr[data-why]"); row ? showTip(row) : hideTip(); });
  list_.addEventListener("mouseleave", hideTip);
  list_.addEventListener("focusin", e => { const row = e.target.closest(".pr[data-why]"); if (row) showTip(row); });
  list_.addEventListener("focusout", hideTip);
  addEventListener("scroll", hideTip, { passive: true });

  /* ---------- questions: a dialog behind the ? button ---------- */
  const help = $("#help");
  $("#helpBtn").onclick = () => help.showModal ? help.showModal() : help.setAttribute("open", "");
  help.addEventListener("click", e => { if (e.target === help || e.target.closest("[data-close]")) help.close(); });

  /* ---------- a shared result ---------- */
  // Opening a result link shows that result, worked out again from what the link carries, and tests nothing until the
  // visitor asks for their own (the run button). Format and parsing: src/lib.mjs.
  function showShared(R) {
    Object.assign(S, { res: {}, ok: {}, ms: {}, why: {}, geo: {}, exits: R.exits, shared: R, done: true, gen: 0 });
    for (const p of PROBES) {
      const r = R.rows[p.id]; if (!r) continue;
      S.ok[p.id] = !r.why; S.ms[p.id] = r.ms;
      if (r.why) S.why[p.id] = r.why; else S.res[p.id] = [{ ip: "", cf: r.cf }];
    }
    const cf = fromEntries(Object.entries(R.rows).filter(([, r]) => r.cf && !r.why).map(([id, r]) => [id, r.cf]));
    S.finds = findings(PROBES, S.exits, cf);
    S.odd = oddProbes(PROBES, S.exits);
    eye.hidden = true;
    renderExits(); renderChips(); renderChecks(); renderGroups(); renderFocus(); renderVerdict(); for (const p of PROBES) renderRow(p);
    $("#run span").textContent = t("test_mine"); $("#run").disabled = false;
    // the shared dialog's banner above the result: when it was shared, and a button for the visitor's own test.
    // The page stays hidden until the banner is in place (prepaint set data-shared), so the first paint already has the
    // final layout and nothing jumps; a fallback timer reveals the result even if the share module cannot load.
    const root = document.documentElement;
    let shown = false;
    const reveal = () => { if (shown) return false; shown = true; clearTimeout(revealT); root.setAttribute("data-shared-ready", ""); return true; };
    const revealT = setTimeout(reveal, 1500);
    import("/assets/share/share.js?v=12").then(({ received }) => {
      if (!shown && S.shared === R) S.banner = received({ lang: LANG, ts: R.ts, at: $(".hero"), test: () => $("#run").click() });
    }).catch(() => {}).then(reveal);
  }
  function leaveShared() {
    if (S.badLink) { S.badLink = false; document.documentElement.removeAttribute("data-bad-link"); }
    else if (!S.shared) return;
    S.shared = null; eye.hidden = false; document.documentElement.removeAttribute("data-shared");
    if (S.banner) { S.banner.remove(); S.banner = null; }
    history.replaceState(null, "", D.home[LANG]);
  }

  // The exit cards carry the conclusion; the slim toolbar above them only holds the title, a one-line factual status
  // and the actions. No verdict sentence here: its wording was the same for almost everyone and added no information.
  function renderVerdict() {
    const on = S.done && S.exits.length > 0;
    const share = $("#share"), head = $(".hero-head");
    const running = !S.done && (S.gen > 0 || S.shared);
    if (share) share.disabled = !on;
    if (head) head.classList.toggle("running", running);
    if (running) { updateRunning(); return; }
    if (!S.done) return;
    const rows = S.shared ? Object.values(S.shared.rows || {}) : null;
    const total = rows ? rows.length : RUNS.length;
    const answered = rows ? rows.filter(r => r && !r.why).length : okCount();
    setMeta(statusMeta(answered, total));
  }

  /* ---------- share: the shared dialog (/assets/share/, copied verbatim from 1ms-shell), a link that carries the result ---------- */
  // no verdict from the rows (nothing outside this site answered): the exits are real but their kind is not readable
  const verdict = () => verdictOf(S.finds, S.exits) || (S.exits.length ? "unknown" : "split");
  // The link opens the verdict's own page (/<lang>/r/<verdict>/), whose preview card states the verdict;
  // the result itself is in the hash, which never reaches a server
  function shareLink(withPlace) {
    const of = exitOfProbe(S.exits), rows = {};
    for (const p of PROBES) {
      if (S.ok[p.id] == null) continue;
      rows[p.id] = S.ok[p.id] ? { l: of[p.id] || [], ms: S.ms[p.id], cf: ((S.res[p.id] || [])[0] || {}).cf } : { why: S.why[p.id] };
    }
    const hash = encodeShare({ ts: S.shared ? S.shared.ts : Date.now(), tz: S.shared ? S.shared.tz : tzCc(), exits: S.exits, rows, place: withPlace });
    return location.origin + D.home[LANG] + "r/" + verdict() + "/" + hash;
  }
  $("#share").onclick = async () => {
    if (!S.done || !S.exits.length) return;
    const mod = await import("/assets/share/share.js?v=12").catch(() => null);
    if (!mod) { window.msShareDown && window.msShareDown(); return; }
    const { share } = mod;
    share({
      lang: LANG, name: t("name"), file: "egresslens", show: ["city", "isp"], never: ["ip"],
      link: shareLink, home: location.origin + D.home[LANG], text: () => t("share_text", { v: t("vh_" + verdict()) }),
      height: (m, kit) => measure(m, kit).H, draw: drawCard, ts: S.shared ? S.shared.ts : Date.now(),
    }).open();
  };

  // The share card mirrors the page now: no generic verdict sentence or old check table. It leads with the exits
  // (label in words, place, network when opted in, and what each exit serves), then the WebRTC / IPv6 alerts and the
  // AI note. The dialog draws the frame: logo, name, QR code and date.
  const img = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  function cardLayout(x, kit) {
    const { W, P, F } = kit, CW = W - P * 2;
    const title = t("exits_h"), count = t("run_found", { n: S.exits.length });
    const titleBase = kit.top + 44, dividerY = kit.top + 66;
    let y = kit.top + 92;
    const roles = S.finds ? exitRoles(S.exits, S.finds) : {};
    const tagPad = 10, tagH = 28, tagGap = 8, tagFont = `600 17px ${F}`;
    const exits = S.exits.map(e => {
      const label = labelOf(e.letter), cw = chipW(x, kit, label, 40);
      const where = (kit.show ? [e.city, e.cc && country(e.cc)] : [e.cc ? country(e.cc) : ""]).filter(Boolean).join(", ") || "?";
      x.font = `600 26px ${F}`; const ww = x.measureText(where).width;
      const sub = kit.show && e.org ? e.org : "";
      const rest = CW - (cw + 12 + (e.cc ? 42 : 0) + ww);
      x.font = `400 21px ${F}`;
      const sw = sub ? Math.min(x.measureText(sub).width, Math.max(0, rest - 12)) : 0;
      const tags = [];
      for (const r of roles[e.letter] || []) {
        if (r.k === "ai") continue;
        if (r.k === "rtc" || r.k === "v6") {
          const f = S.finds[r.k]; if (!f || f.s === "none") continue;
          if (f.s === "bad" || f.s === "warn") continue;
          tags.push({ text: `${f.s === "ok" ? "✓" : "•"} ${t(ROLE_TXT[r.k])}`, st: f.s === "ok" ? "ok" : "soft" });
          continue;
        }
        const route = r.k === "cn" || r.k === "intl" || r.k === "all";
        tags.push({ text: t(ROLE_TXT[r.k]), st: route ? "route" : "soft" });
      }
      if (e.v6 && !e.v4) tags.push({ text: t("tag_v6only"), st: "soft" });
      x.font = tagFont;
      const rows = []; let row = [], rw = 0;
      for (const tag of tags) {
        const w = tagPad * 2 + x.measureText(tag.text).width;
        if (row.length && rw + tagGap + w > CW) { rows.push(row); row = []; rw = 0; }
        row.push({ ...tag, w });
        rw += (row.length > 1 ? tagGap : 0) + w;
      }
      if (row.length) rows.push(row);
      const blockH = 40 + (rows.length ? 12 + rows.length * tagH + (rows.length - 1) * 8 : 0);
      const top = y; y += blockH + 18;
      return { e, label, cw, where, ww, sub, sw, rows, top, blockH };
    });
    // alerts first, then the AI note: the same findings the exit cards carry
    const findDefs = [];
    for (const row of ["rtc", "v6"]) {
      const f = S.finds[row];
      if (!f || (f.s !== "bad" && f.s !== "warn")) continue;
      const v = {};
      for (const [k, val] of Object.entries(f.v || {})) {
        if (typeof val !== "string") continue;
        const ex = S.exits.find(e => e.letter === val);
        v[k] = ex ? `${labelOf(val)} ${whereOf(ex)}` : val;
      }
      findDefs.push({ s: f.s, label: t("r_" + row), body: t(`v_${row}_${f.k}`, v) });
    }
    const ai = S.finds.ai;
    if (ai && ai.s !== "none") {
      let body;
      if (ai.s === "bad") body = t("v_ai_bad", { list: list((ai.v.list || []).map(NAME_OF)), c: ai.v.c ? country(ai.v.c) : "" });
      else body = t("v_ai_ok", { x: ai.v.c ? country(ai.v.c) : "" }) + (ai.v.dc ? t("v_dc") : "");
      if (body.trim()) findDefs.push({ s: ai.s, label: t("r_ai"), body });
    }
    const findings = findDefs.map(f => {
      const labelFont = `700 22px ${F}`, bodyFont = `400 20px ${F}`;
      x.font = labelFont; const lw = x.measureText(f.label).width;
      const xBody = P + 40 + lw + 12;
      let wLim = Math.max(160, CW - (xBody - P));
      x.font = bodyFont;
      const lines = []; let cur = "";
      for (const tk of f.body.match(TOK) || [f.body]) {
        if (cur && x.measureText(cur + tk).width > wLim && !/^[，。：、）,.;:!?！？]/.test(tk)) {
          lines.push(cur.trimEnd()); cur = tk.trimStart(); wLim = Math.max(160, CW - 40);
        } else cur += tk;
      }
      if (cur.trim() || !lines.length) lines.push(cur.trimEnd());
      const rowH = 20 + lines.length * 28;
      const top = y; y += rowH + 8;
      return { ...f, lw, xBody, lines, rowH, top };
    });
    const contentBottom = findings.length ? findings[findings.length - 1].top + findings[findings.length - 1].rowH
      : exits.length ? exits[exits.length - 1].top + exits[exits.length - 1].blockH : dividerY;
    return { title, count, titleBase, dividerY, exits, findings, H: Math.max(kit.top + 120, contentBottom + 84) };
  }
  function measure(m, kit) { return cardLayout(m, kit); }
  async function drawCard(x, kit) {
    const { W, P, F, v, dark, clip } = kit, CW = W - P * 2;
    const lay = cardLayout(x, kit);
    const C = { line: v("line"), fg: v("fg"), muted: v("muted"), ok: v("ok"), bad: v("bad"), warn: v("e-p1") };
    const colorOf = l => {
      const e = S.exits.find(x => x.letter === l), n = +((/\d+$/.exec(l) || [1])[0]);
      return !e || e.kind === "unknown" ? C.muted : e.kind === "direct" ? v(n === 2 ? "e-d2" : "e-d") : v("e-p" + (n >= 2 && n <= 4 ? n : 1));
    };
    x.textBaseline = "alphabetic";
    x.fillStyle = C.fg; x.font = `700 40px ${F}`; x.fillText(lay.title, P, lay.titleBase);
    x.fillStyle = C.muted; x.font = `500 23px ${F}`; x.textAlign = "right"; x.fillText(lay.count, W - P, lay.titleBase - 3); x.textAlign = "left";
    x.fillStyle = C.line; x.fillRect(P, lay.dividerY, CW, 1);
    const tagH = 28, tagPad = 10;
    const tagStyle = st => st === "ok" ? { fg: C.ok, bg: C.ok + "18", line: C.ok + "55" }
      : st === "route" ? { fg: C.fg, bg: C.fg + "12", line: C.fg + "30" }
      : { fg: C.muted, bg: null, line: C.line };
    for (const b of lay.exits) {
      const { e, top } = b;
      chipAt(x, kit, b.label, P, top, 40, colorOf(e.letter));
      let xx = P + b.cw + 12;
      if (e.cc) { try { x.drawImage(await img(`/flags/${flagCode(e.cc)}.svg`), xx, top + 8, 32, 24); } catch (er) {} xx += 42; }
      x.fillStyle = C.fg; x.font = `600 26px ${F}`; x.fillText(b.where, xx, top + 29); xx += b.ww;
      if (b.sub) { x.fillStyle = C.muted; x.font = `400 21px ${F}`; x.fillText(clip(x, b.sub, b.sw), xx + 12, top + 28); }
      let ty = top + 52;
      for (const row of b.rows) {
        let tx = P;
        for (const tag of row) {
          const st = tagStyle(tag.st);
          if (st.bg) { x.fillStyle = st.bg; kit.roundRect(x, tx, ty, tag.w, tagH, tagH / 2); x.fill(); }
          x.strokeStyle = st.line; x.lineWidth = 1.5; kit.roundRect(x, tx, ty, tag.w, tagH, tagH / 2); x.stroke();
          x.fillStyle = st.fg; x.font = `600 17px ${F}`; x.fillText(tag.text, tx + tagPad, ty + 19);
          tx += tag.w + 8;
        }
        ty += tagH + 8;
      }
    }
    for (const f of lay.findings) {
      const { top, rowH } = f, isBad = f.s === "bad" || f.s === "warn";
      const col = f.s === "bad" ? C.bad : f.s === "warn" ? C.warn : f.s === "ok" ? C.ok : C.muted;
      x.fillStyle = isBad ? col + "12" : C.fg + "0a";
      kit.roundRect(x, P, top, CW, rowH, 10); x.fill();
      const cx = P + 16, cy = top + 24;
      x.beginPath(); x.arc(cx, cy, 12, 0, Math.PI * 2);
      if (["ok", "bad", "warn"].includes(f.s)) { x.fillStyle = col; x.fill(); x.fillStyle = dark ? "#111" : "#fff"; }
      else { x.strokeStyle = C.line; x.lineWidth = 2; x.stroke(); x.fillStyle = C.muted; }
      x.font = `700 14px ${F}`; x.textAlign = "center"; x.fillText(ST[f.s] || "–", cx, cy + 5); x.textAlign = "left";
      const base = top + 31;
      x.fillStyle = isBad ? col : C.fg; x.font = `700 22px ${F}`; x.fillText(f.label, P + 40, base);
      x.fillStyle = isBad ? C.fg : C.muted; x.font = `400 20px ${F}`;
      f.lines.forEach((ln, i) => x.fillText(ln, i === 0 ? f.xBody : P + 40, base + i * 28));
    }
    x.fillStyle = C.line; x.fillRect(P, lay.H - 70, CW, 1);
  }
  // an exit chip on the card: the page's tinted square, the label in the exit's color
  const chipW = (x, kit, l, h) => { x.font = `700 ${Math.round(h * .46)}px ${kit.M}`; return Math.max(h, x.measureText(l).width + h * .5); };
  function chipAt(x, kit, l, x0, y0, h, col) {
    const w = chipW(x, kit, l, h);
    x.fillStyle = col + "22"; kit.roundRect(x, x0, y0, w, h, h * .26); x.fill();
    x.strokeStyle = col + "55"; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = col; x.textAlign = "center"; x.fillText(l, x0 + w / 2, y0 + h * .68); x.textAlign = "left";
  }
  // words, or single CJK characters, with the space after them
  const TOK = /[　-鿿가-힯＀-￯]|[^\s　-鿿가-힯＀-￯]+\s*|\s+/g;

  /* ---------- reporting a problem (the host's dialog) ---------- */
  // When the host provides "Report a problem" (1ms-shell src/report.js), the dialog asks this page for what the visitor
  // saw: one line in the visitor's language, JSON that can reproduce the run, and the readings offered as one-tap
  // answers. Same scope as a shared link's default: no address leaves unmasked, and city and network stay out (the
  // share dialog's own opt-in fields). The check rows are read back as the page words them, so no new strings.
  const rpLabel = r => { const el = document.querySelector(`#finds [data-r="${r}"] .fr-l`); return el ? el.textContent.trim() : ""; };
  const rpValue = r => { const el = document.querySelector(`#finds [data-r="${r}"] .fr-v`); return el ? plainText(el) : ""; };
  // a pick is one short line: the dialog already cuts them at 60 characters, cut here so the "…" is ours
  const rpPick = s => s.length > 60 ? s.slice(0, 59) + "…" : s;
  window.msReport = () => {
    if (!S.done) return null;
    const v0 = S.exits.length ? verdict() : "";
    // "what it tested and what it found": the tool's name, the verdict, how traffic is split, and where a leak is
    const bad = ["rtc", "v6", "ai"].find(r => S.finds[r] && S.finds[r].s === "bad");
    const summary = [t("name"), v0 ? t("vh_" + v0) : t("no_net"), S.exits.length ? rpValue("route") : "",
      bad ? rpLabel(bad) + t("colon") + rpValue(bad) : ""].filter(Boolean).join(" · ").slice(0, 300);
    // the probes that gave no address, by reason ("timeout", "http404", …): the commonest "nothing showed up" report
    const fail = {};
    for (const p of PROBES) if (S.ok[p.id] === false) {
      const w = S.why[p.id] || { why: "net" }, k = w.why === "http" && w.n ? "http" + w.n : w.why;
      (fail[k] = fail[k] || []).push(p.id);
    }
    // each exit and how it was told apart: masked addresses, the checkpoints that saw it (the grouping's evidence),
    // the data-center/WARP flags that make the D/P label, IPv4/IPv6, and the MSS hint of a tunnel
    const exits = S.exits.map(e => ({
      l: e.letter, k: e.kind, cc: e.cc || null, ips: e.ips.map(maskIp), probes: e.probes, ...(e.path && e.path !== "unknown-path" ? { path: e.path } : {}),
      ...(e.dc ? { dc: 1 } : {}), ...(e.warp ? { warp: 1 } : {}), ...(e.relay ? { relay: 1 } : {}), ...(e.v4 ? { v4: 1 } : {}), ...(e.v6 ? { v6: 1 } : {}),
      ...(tunOf(e) ? { tun: tunOf(e) } : {}),
    }));
    // the check rows as the page decided them. Their "which probes" lists (except) are left out: the same
    // evidence is in each exit's probes, and the dialog cuts the JSON at 6 KB
    const checks = fromEntries(CHECKS.filter(r => S.finds[r]).map(r => {
      const f = S.finds[r], v = { ...f.v };
      delete v.groups;
      return [r, { s: f.s, k: f.k, v }];
    }));
    const data = {
      v: 1, lang: LANG, shared: S.shared ? 1 : 0, ...(D.focus ? { focus: D.focus } : {}),
      verdict: v0 || null, warp: S.warp || "off", tz: tzCc() || null,
      exits, checks,
      ...(Object.keys(fail).length ? { fail } : {}),
    };
    // what a visitor most often says is wrong, as "what it read" one-tap answers: each exit, the routing row, then
    // every check that did not come out clean (leak, exceptions…)
    const picks = [];
    for (const e of S.exits) picks.push(rpPick(`${labelOf(e.letter)}${t("colon")}${[e.cc ? country(e.cc) : "?", e.org].filter(Boolean).join(" · ")}`));
    for (const r of CHECKS) {
      const f = S.finds[r];
      if (f && f.s !== "none" && (r === "route" || f.s !== "ok")) picks.push(rpPick(rpLabel(r) + t("colon") + rpValue(r)));
    }
    return { summary, data, picks: picks.filter(Boolean).slice(0, 8) };
  };
  // The entry beside the verdict: it starts the shell's dialog with its box filled in, so a visitor who sends it as it
  // is gets the dialog's "which part is wrong?" question and this run's picks. Shown only where the host has the
  // dialog (1ms-shell injects msOpenReport in the page head; a self-hosted copy has neither and keeps it hidden).
  const rpAsk = $("#rpAsk");
  if (rpAsk && typeof window.msOpenReport === "function" && !EMBED) { rpAsk.setAttribute("data-ms-report", t("rp_entry")); rpAsk.hidden = false; }

  applyMask();
  const shared = parseShare(location.hash, PROBES.map(p => p.id));
  if (shared && shared.exits.length && !EMBED) showShared(shared);
  else if (/^#r=/.test(location.hash) && !EMBED) {
    // a result link that is cut short or from a format this page doesn't know: say so, and test only when asked
    S.badLink = true; document.documentElement.setAttribute("data-bad-link", "");
    document.documentElement.setAttribute("data-shared-ready", "");
    setMeta("");
    $("#sharedTxt").textContent = t("bad_link");
    $("#run span").textContent = t("test_mine"); $("#run").disabled = false;
  }
  else { document.documentElement.removeAttribute("data-shared"); run(); }
})();
