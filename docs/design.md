# Design notes

Why EgressLens measures the way it does, and what was found by testing. The code comments say how; this says why.

## Ask many destinations, then group

A rule-based proxy (Clash, Surge, Shadowrocket, sing-box…) chooses the route per destination: mainland sites direct,
AI services through one server, the rest through another. A single "what is my IP" check sees one route. So the page
asks about 60 destinations at once and groups the addresses they report into exits.

- **One exit per network**, keyed by ASN when a lookup knows it, else by the address prefix (/16 for IPv4, /64 for
  IPv6). An ISP's IPv4 and IPv6 addresses are then one exit, not two.
- **iCloud Private Relay** leaves from Cloudflare and Akamai addresses, so its exit looks like a data-centre one. Apple
  publishes the egress ranges (`mask-api.icloud.com/egress-ip-ranges.csv`); the page cannot read that 12 MB list (no
  CORS header), so `src/relay.mjs` is a generated digest of it (`npm run relay`). An exit whose address is in the
  digest keeps its proxy kind and gets a sentence of its own: the location shown is the "alternative location" Apple
  picked for the visitor, which is exactly what the sites see.
- **Direct, proxy or can't tell** comes from the network's owner: a cloud or hosting company, a VPN brand
  (regexes over the org name), an ASN on the data-centre list, or Cloudflare WARP is a proxy; a network whose owner no
  lookup knows is unknown, never read as direct. A residential proxy, or a VPN on an ISP's network, can't be told
  apart this way, and the FAQ says so. The page shows those kinds in words in the page's language (Direct / Proxy /
  Can't tell; Proxy 1, Proxy 2… only when more than one of a kind exists). The internal letters D / P / ? remain in
  the share-link format, report data and the shade picked for each exit's marker, but they are not displayed as the
  label. The rules — with the data-centre, VPN, time-zone and AI-region tables — live in
  the site-wide core `src/egress.js` (vendored from 1ms.dog, copied verbatim; `docs/egress-contract.md` there has
  them). Do not add a regex here: change the core, then re-copy it.
- **An anchor says which route, not what kind.** Two probes sit at destinations no split-tunnel list names, one in
  mainland China and one on the Tokyo server (its TCP 443 probe; the page asks it once for both jobs). What they see is
  the route the visitor's rules did not choose, so the two of them tell a split route from a single one, and each exit
  keeps which anchor it follows (`path`). A proxy's exit follows an anchor too, so a matching anchor never makes an
  exit direct: the kind is who owns it. This site's own checkpoints are named by city everywhere — "This site
  (Tokyo)", "This site (Shanghai)" on group headings, findings and the seen-by list — and never by hostname: a rule
  list that learned an anchor's address would route around it. "This site (Cloudflare)" is the page's own host (the
  Cloudflare view of this connection), not a node.
- **The hover bubble is painted with the page, not when it is first hovered.** A bubble created by script and shown on
  the first hover is that element's first paint, and Chromium may take it as the largest contentful paint (1ms.dog #146
  i.5). So `.tip` sits in `src/page.html` with a sentence in it (an empty one is not painted), painted opaque at load
  and shrunk to nothing (`scale(0)`); hover only fills and reveals it. This settles Chromium; WebKit can still record it
  as a candidate, which the field data does not see much of.
- **Every exit says who saw it, and what it carries.** Each card carries its addresses, destination tags (mainland
  China sites / sites abroad / all sites, exceptions, IPv6-only), pass tags (`✓ WebRTC`, `✓ IPv6`), tinted alert
  blocks for WebRTC/IPv6 leaks, and the AI-region note on the exit AI services actually see. Its foot row ("N
  checkpoints saw it") opens the checkpoints that reported that exit, grouped by vantage — this site (Cloudflare),
  our Shanghai server, our Tokyo server, other checkpoints (named by themselves) — and lists any exception names for
  that exit. No group is a statement about the visitor's country: the site speaks to a global audience
  (tool-contract §0), so our own machines are named by city and other destinations by their own names. A visitor who
  sees Beijing here and Tokyo on a sibling tool then reads two destinations talking, not one tool being wrong. The AI
  service group is still the first in the probe list.
- **The reference exit** for "abroad" is the abroad anchor; when it did not answer, the majority of IP lookup
  services, AI services and popular sites. Mainland sites have the same pair (their anchor, else their majority). A
  probe on another exit than its kind is an exception.

## The result page: exit cards, loading and counts

- **No top verdict, no right findings column (2026-12-18 evening).** The result starts with a slim toolbar: `你的出口`
  on the left (same heading style as the probe section's `全部检测点`), the one-line status beside it, and `隐藏 IP`,
  `重新检测`, `分享结果` on the right. The generic red verdict sentence was removed: almost every proxy ruleset
  produced the same "IP leak: some traffic skips the proxy" line, so it added no information and pushed the exit
  cards down. All conclusions now live inside the exit cards in a responsive grid (two columns on desktop, one on
  narrow screens); red alert blocks inside a card carry the urgency. The old findings column stays in the DOM hidden:
  the landing pages' lead panel and the report/embed payload still read it, but the main page does not display it.
- **Status wording and counts stay the same through the run.** The module next to `你的出口` reads
  `检测点 51/54 · 已找到 3 条出口` while running and when finished, in the same order and wording; only the numbers
  move. The numerator counts **answered checkpoints**: timeouts and other no-response probes are excluded
  (`8833639`, 2026-12-19). The thin progress bar still tracks finished attempts, so it reaches the end even when some
  probes never answered; probe-group headings use the same answered/total rule (`常用网站 11 / 12` when one probe
  timed out), and a shared result page counts non-failed rows out of all rows in its link. Each exit's "N checkpoints
  saw it" has always counted only the probes that answered with that address. `已找到 N 条出口` changes only as
  answering probes form new exits.
- **Loading skeleton follows the finished card.** Two skeleton cards stand in for the usual direct + proxy pair:
  each mirrors the finished anatomy (chip and place/network lines, two address lines, tag row, two finding blocks,
  checkpoint row) and roughly its height (about 250px on desktop, 290px on narrow screens). The skeleton stays in
  place while probes answer — only the status line and the probe rows below update live — and is replaced by the
  finished cards in one step when every probe is in. This brought a normal run to CLS about 0.006 at 1100px and
  0.0007 at 375px. The skeleton assumes two exits: when a third exit appears the grid naturally adds a row instead
  of fitting the skeleton (measured three-exit CLS 0.092). A shared result page is painted only once the cards and
  the received banner are both in place (`data-shared-ready`, set by prepaint, with a modulepreload and a fallback
  timer), so its CLS is 0 at both 1100px and 375px.
- **Preload the active logo and scripts; let the font wait (2026-12-21).** The contract requires both header logos
  to be `loading="lazy"` in the markup (the shell adds it if missing), so after the layout no longer had a large
  verdict sentence the 17 KB (brotli) `logo-light.svg` became the mobile LCP element discovered only after CSS layout
  (~1.8s into a 375×667, 400ms RTT / 400kbps / 4× CPU load) and finished near 3.2s. Prepaint now preloads the active
  theme's logo (saved/system theme; skipped in the embed) with high priority, and the head preloads the app bundle
  and its strings script. The font preload was removed: it competed with the logo and the probe start, and came in
  with CSS (`font-display: swap`, no measurable CLS). In the same throttled lab run the logo finished 3.19s → 1.71s,
  DOMContentLoaded 2.74s → 2.47s, and probe rows p75 4.37s → 4.14s (before the card redesign: 4.17s); dark and light
  preload only their own logo. This only changes discovery and ordering; asset sizes and the lazy logo files stay as
  the shared contract requires.
- **RUM review 2026-12-23 (#198): watch a full week, no code change.** The first mobile RUM after the preload fix
  (12-21 12:16 → 12-23 12:07 CST, 102 page-painted loads) had first-screen LCP p75 **2,004 ms** (all page-painted
  elements, excluding script-filled exit cards and status): better than the pre-redesign 12-16/17 baseline (2,104 ms,
  n=178) and the pre-fix redesign window (2,578 ms, n=105). The report's `3,524* ms` is the largest page-painted
  element's own p75 (`logo-light.svg`), not all first-screen samples. Post-fix `logo-light` p75 was 3,182 ms (n=47)
  because of the slow tail: Safari 1,028 ms, WebView 1,420, ChromeMobile 2,196, Unknown Blink/WebKit 4,048 (TTFB
  2,475 ms, FCP 3,192 ms); `lcpInitiatorType=link` for 11/12 Unknown, 17/17 ChromeMobile and 13/13 WebView logo LCPs
  shows the preload is being used (WebKit reports `img` even for preloaded images, but Safari's logo p75 is 1,028 ms).
  Cloudflare RUM has no colour-theme dimension (`largestContentfulPaintObjectScheme` is `https`/`unknown`, not
  light/dark); as a proxy, dark-theme logo rows (`logo-dark`) were 15 loads at p75 2,396 ms, and a live browser check
  with system light/dark and `ms_theme` cookie overrides requested only the active theme's logo in all four cases
  (shell `prefs` runs before our prepaint; embed skips the logo preload and hides the header). Shared result pages
  (`/r/…`, the hash never reaches the server) had mobile LCP p75 2,040 ms over 7 days (16 loads) and ~2.0–2.1 s after
  the fix (10 loads), always the revealed result content, never the logo. Normal pages' 8.3 s all-LCP p75 is
  script-filled result rows (render delay 7.9 s: probe answers arriving), not first paint. Phase breakdown for the
  post-fix first screen: LCP 2,004 ms, FCP 1,540, TTFB 1,297, resource-load delay 100, load time 91, render delay
  631 — CSS/DCL wait is not what holds LCP at 3.5 s. Since only ~48 h of data existed after the 12-21 fix, wait one
  full week before considering further changes.
- **Error beacon review 2026-12-27 (#206): watch, no code change.** The four `zh-CN` rows of
  `Uncaught SyntaxError: "undefined" is not valid JSON` in the last 7 days (12-26 20:07:14/15) are one visit to
  `/zh-cn/` from a desktop US client with a canned Chrome 56 UA; the modern V8 wording shows it is not a real
  Chrome 56, and a live Chromium load of the page produces no error. The same signature has appeared since 11-09
  only from one Android phone (23113RKC6C) in in-app WebViews (QQ Browser / Twitter), and on `who.1ms.dog` as well.
  It began after 1ms.dog enabled Cloudflare's Google Tag Gateway on 11-02, which injects the same-origin `/metrics/`
  gtag.js into every tool page; native `JSON.parse` SyntaxErrors carry no script location, so the beacon reports
  the document URL `:1:1` with an empty script name whichever same-origin script threw, and that gtag bundle has
  unguarded `JSON.parse` calls. The page's own parses do not explain it: the prepaint `data-paths` parse is
  skipped on `/zh-cn/` (no `data-root`, and the fallback makes the argument a string), probe responses are parsed
  inside `try`, and `#data` is build-generated valid JSON (a missing element would throw `TypeError`, an empty one
  would say `Unexpected end of JSON input`). Leave the page unchanged and watch; the shell owns the injected
  script. Recorded for the shell's `docs/decisions.md` egress section.
- **Shared-result receiver and share component v12 (2026-12-28).** The shared `share.js`/`share.css`/`qr.js` are copied
  from the shell at `VERSION 12` (prepaint, `received` and the share dialog all import `?v=12`). The received banner
  is inserted before `.hero`, so the banner and its "test mine" button sit above the result cards and inside the first
  screen on phones: at 375×667 (zh-CN/ru/de) the banner is y 115–237 with a full-width 44px button at y 180–224, the
  toolbar's own test action is y 319–351 and the first exit card starts at y 373; at 1100×800 the banner is one 66px
  row. No second primary CTA was added; the shell's v12 mobile flex-basis fix (`e756cd3`) keeps the text intrinsic
  and the button uses `--ink-fg` (checked light `#fff` on teal, dark `#042f2a` on `#2dd4bf`).
- **Probe start order and early ownership lookups (2026-12-28).** Probes now start in priority order — this site's
  own trace, the two anchors, geo-aware lookup services, AI traces, single-stack, STUN, mainland, web, then the
  own-port groups — while rows keep their display order and every probe still starts in the same turn, so no timeout
  moves later. Ownership classification (ipinfo, optional and still awaited before the final render so a result never
  appears and then changes) starts as soon as an address's network is known, overlapping the probe timeouts instead
  of running after all probes and geo lookups. A/B at 375×667, 400 kbps / 400 ms / 4× CPU with the same shell and
  local assets: normal mobile LCP 8,868 → 8,312 ms and exit cards 8,760 → 8,181 ms; with ipinfo delayed 6 s (slow or
  blocked), LCP 13,324 → 10,092 ms and exit cards 13,210 → 9,983 ms; first answer and first exit count stayed at
  ~1.84 s / ~2.09 s. The status line and probe rows already update per answer (answered/total and found exits);
  measurement timeouts and probes are unchanged.
- **Old-kernel audit (2026-12-28).** Call-point fallbacks without global polyfills: `Object.fromEntries`,
  `Array.prototype.flatMap` and `Promise.allSettled` helpers in `src/lib.mjs` (modern path unchanged), `ownEndpoints`
  default document without `globalThis`, no `Promise.prototype.finally` in token renewal or shared reveal,
  `MediaQueryList.addListener` when `addEventListener` is missing, and an embed `ResizeObserver` guard (size still
  sent at load and on every progress/result step). The build target stays `es2019 / chrome70 / safari12` because the
  share dialog is loaded with dynamic `import()`. Verified in Playwright with `Promise.allSettled`,
  `Object.fromEntries`, `Array.prototype.flatMap`, `Promise.prototype.finally`, `MediaQueryList.prototype.addEventListener`,
  `Intl.DisplayNames`, `globalThis` and `ResizeObserver` removed: a normal run answered 65 probes and rendered 6
  exits, the share dialog opened with a link, the shared page showed the banner and 2 exits, and the checkup embed
  sent size/progress/result; unit tests cover the helpers and the `addListener` path.
- **The share dialog card matches the page.** The card drawn in the share dialog no longer shows the old verdict or
  the five-row check table: it has `你的出口` + `已找到 N 条出口`, one row per exit with word label, flag, place
  (city and network when the visitor ticks the box) and role tags, then tinted WebRTC/IPv6 alert blocks and the AI
  note. The static link-preview images `public/og/<lang>/<verdict>.png` (generated by `scripts/og.mjs`) are still the
  old verdict + D/P chip style.

## What each kind of probe reads

- **AI services and popular sites**: Cloudflare's `/cdn-cgi/trace` on the site's own domain. It returns the address
  that connected and the country Cloudflare places it in, with `Access-Control-Allow-Origin: *`. The browser connects
  through whatever route the rules pick for that domain, so the answer is exactly what chatgpt.com or claude.ai sees.
- **Single-stack hosts** (only A or only AAAA) show each IP version's exit even when the browser prefers the other.
  An IPv6-only host on the local line while IPv4 goes through the proxy is an IPv6 leak.
- **This site's own address**: the 1ms.dog shell's `/_ms/me` (what Cloudflare saw of this connection). A self-hosted
  page has no shell: on 404 the probe falls back to the host's `/cdn-cgi/trace`.
- **STUN over WebRTC**: the only UDP a page can send. Many proxies carry only TCP, so a STUN server can see the local
  line while websites see the proxy, and any page can read that answer without a prompt.

## STUN and the WebRTC leak

- **One peer connection per STUN server** for the leak check, so each server's answer is its own. With several
  servers on one connection the browser merges identical candidates and the attribution is lost.
- Google's STUN answers from mainland China only over IPv6, so two STUN servers that answer there over IPv4 were
  added (Bilibili, Mango TV): they give the leak check answers from mainland China over IPv4.
- Behind a proxy (a TUN-mode client too) STUN sees the proxy's UDP exit: the WebRTC row compares that UDP exit with
  the exits websites see.
- **No NAT-type test (2026-12-18).** The NAT type row and its shared peer connection were removed: telling a cone
  NAT from a symmetric one belongs to a connectivity or gaming tool, not to finding which exit your traffic takes.

## One server of its own: fix the destination, vary port and protocol

Comparing destinations can't tell a rule by domain from a rule by port or protocol. The echo server (`server/`) is
one address the page asks over TCP on six ports and over UDP on four. The destination stays the same, so a different
exit can only come from the proxy's rules: TCP proxied while UDP goes direct, one port on its own route, UDP blocked.
Tested on a real setup (2026-11): the rules sent that server's TCP 443 through the proxy while TCP 4433–10443 and
every UDP port went direct, which no other probe could have shown.

- **HTTPS, not plain HTTP**, on every TCP port: an https page can't read an http answer (mixed content). Ports
  browsers refuse (22, 25, 110, 143, 465, 587, 993, 995, 6000, 10080 and the rest of Chrome's list) are unusable.
- **STUN, not TURN**: a Binding request already returns the mapped address, which is all the page needs. TURN would
  relay traffic (bandwidth on a metered server), needs credentials handed to every page, and adds nothing to the
  measurement.
- **No amplification**: the server answers only a well-formed Binding request, and the answer (32 bytes for IPv4, 44
  for IPv6) is at most a little over twice the smallest request.
- **Ports**: 3478 (the STUN default), 19302 (Google's), 51820 (WireGuard's, which some rules single out) and one high
  port; 4433–10443 for TCP. 53 and 443 are left alone: a DNS server and other probes may want them.
- The new STUN ports count for the WebRTC leak too: same IP on another port is the cleanest test of a port-dependent
  mapping.
- **Where our own servers are is deploy data.** Their addresses arrive as `ms-anchors` / `ms-egress` `<meta>` tags
  that the hosting site writes into the page (on 1ms.dog the shell does it for every tool page); the repository keeps
  the ports, the parser and the placeholders. Without those values the page leaves those probes out (and says how many it runs) instead of falling
  back to another service, which is also the self-hosted path. The addresses are not advertising: a rule list that
  learned an anchor would route around it.
- **A mainland server is not a domestic speed test.** If this site's own machine in mainland China is added as a port
  group, every visitor's path to it is the one measured: a visitor abroad crosses a border to reach it, and even one in
  another province takes that province's route. The group and its row describe that route — its ports, its exit —
  never "domestic speed" or how fast the site is from mainland China.
- **No dedicated ports row (2026-12-18).** The result no longer draws a "ports and protocols" finding: the own-server
  port probes stay as checkpoints in the probe list (an exit that changes by port still shows up there and in the
  exit grouping), but the cards do not summarise them as a separate conclusion. The time-zone check was removed the
  same day; the share link still carries the time-zone country for old links and reports.

## The tunnel hint from the MSS

The TCP 443 probe reads the MSS (the most data one packet carries) of its own connection, as the server saw it in the
SYN. Ethernet gives 1460 (1440 over IPv6), PPPoE 1452; a tunnel's own header lowers it: WireGuard's usual MTU of 1420
gives 1380. So at 1400 or less (1380 over IPv6) the exit card says "maybe a tunnel". It is worded as a hint because an
ISP tunnel (DS-Lite) and some mobile networks lower it too. The other direction means nothing: a cloud host with jumbo
frames sends 8941 (seen from an AWS Tokyo exit).

## Embedded in a checkup

With `?embed=checkup`, and only when the host's `<meta name="check">` names the referrer's origin, the page hides
everything but the run, starts at once and posts progress, size and result to that origin alone. An ad blocker drops
the probes in one batch, so the page gives up early instead of waiting out every timeout: 12 failures and no success,
or no success after 15 seconds. This site's own probe doesn't count, since blockers leave it alone. `ResizeObserver`
doesn't fire in an iframe that isn't shown, so the size is also posted on each progress step.

## Share links

The result goes after the `#` (`#r=1|…`): browsers never send it to a server. The path is `/<lang>/r/<verdict>/`, so
the page's title, share text and a static link preview can state the internal verdict without the result; the page
itself no longer displays that verdict sentence. The receiver works the findings out again from the per-probe exits,
so a shared result reads exactly like the sender's. Probes added later are simply absent from older links.

The share dialog draws the new card in the browser (see "The result page"): title + `已找到 N 条出口`, exit rows
with word labels, flags, place/network (when shown) and role tags, then tinted WebRTC/IPv6 alerts and the AI note —
no old verdict headline or five-row check table. The static preview images `public/og/<lang>/<verdict>.png` (built by
`scripts/og.mjs` for the `/r/<verdict>/` pages) still use the old verdict headline and D/P chips until that script is
redesigned.

## Wording

- Country names in the strings stand alone as values ("Browser: China, exit: Japan"), never inside a sentence:
  Russian, French and Portuguese would need a case or an article the code can't supply ("выход в Япония", "en Japon").
- Russian and German are the longest; links and labels must wrap on a phone, or a single `nowrap` link widens the page.
