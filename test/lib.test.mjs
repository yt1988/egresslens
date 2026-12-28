import { test } from "node:test";
import assert from "node:assert/strict";
import { readProbe, srflxOf, groupExits, exitOfProbe, findings, oddProbes, exitRoles, maskIp, parseTrace, sameNet, encodeShare, parseShare, verdictOf, tunneled, tzCountry, vantageOf, ownEndpoints, ownUrl, runnableProbes, fetchWithAuth, authedRead, fromEntries, flatMap, settleAll } from "../src/lib.mjs";
import { PROBES, GROUPS } from "../src/probes.mjs";
import { isRelayIp } from "../src/relay.mjs";

const P = id => PROBES.find(p => p.id === id);
const GROUP_OF = Object.fromEntries(PROBES.map(p => [p.id, p.read === "stun" ? "udp" : p.g]));

test("probes: unique ids, known groups and readers, https or stun", () => {
  const ids = new Set();
  for (const p of PROBES) {
    assert.ok(!ids.has(p.id), "duplicate " + p.id); ids.add(p.id);
    assert.ok(GROUPS.includes(p.g), p.id);
    // a probe either carries its URL, asks the page's own host, or takes its endpoint from the injected meta
    if (p.need) {
      assert.equal(p.url, undefined, p.id + ": a need probe gets its URL at runtime");
      assert.ok(["acn", "intl", "own.tcp", "own.udp", "owncn.tcp", "owncn.udp"].includes(p.need), p.id);
      if (/\.(tcp|udp)$/.test(p.need)) assert.ok(p.port > 0, p.id + ": a port probe needs a port");
    } else {
      assert.ok(p.self ? p.url === "/_ms/me" : p.read === "stun" ? p.url.startsWith("stun:") : p.url.startsWith("https://"), p.id);
      assert.ok(p.self || (p.host && (p.name || p.nameKey)), p.id);
    }
    assert.ok(p.self || p.name || p.nameKey, p.id);
  }
});

// the injected metas, as the page reads them (docs/tool-contract.md §2)
const docOf = metas => ({ querySelector: sel => {
  const name = /meta\[name="([^"]+)"\]/.exec(sel);
  return name && metas[name[1]] != null ? { getAttribute: () => metas[name[1]] } : null;
} });

test("own endpoints: from the injected metas, and none without them", () => {
  const E = ownEndpoints(docOf({
    "ms-anchors": "cn=https://cn.test:9443;intl=https://intl.test",
    "ms-egress": "stun=stun.intl.test:3478,cn.test:19302;echo=https://echo.intl.test:8443,https://cn.test:8443;ws=wss://echo.intl.test:8443/ws",
  }));
  assert.deepEqual(E, {
    acn: "https://cn.test:9443/conn", intl: "https://intl.test/conn",
    own: { tcp: "echo.intl.test", udp: "stun.intl.test" },
    owncn: { tcp: "cn.test", udp: "cn.test" },
  });
  // the shell hands over full anchor URLs: /conn is not appended twice
  const full = ownEndpoints(docOf({ "ms-anchors": "cn=https://cn.test:9443/conn;intl=https://intl.test/conn" }));
  assert.equal(full.acn, "https://cn.test:9443/conn");
  assert.equal(full.intl, "https://intl.test/conn");
  // a self-hosted copy: no metas, no own probes, and nothing invented
  const none = ownEndpoints(docOf({}));
  assert.deepEqual(none, { acn: "", intl: "", own: { tcp: "", udp: "" }, owncn: { tcp: "", udp: "" } });
  const probes = [{ id: "acn", need: "acn" }, { id: "t443", need: "intl" }, { id: "t4433", need: "own.tcp", port: 4433 },
    { id: "u3478", need: "own.udp", port: 3478 }, { id: "ipsb", url: "https://api.ip.sb/geoip" }];
  assert.deepEqual(runnableProbes(probes, E).map(p => p.id), ["acn", "t443", "t4433", "u3478", "ipsb"]);
  assert.deepEqual(runnableProbes(probes, none).map(p => p.id), ["ipsb"]);
  assert.equal(ownUrl(probes[2], E), "https://echo.intl.test:4433/");
  assert.equal(ownUrl(probes[3], E), "stun:stun.intl.test:3478");
});

test("readers", () => {
  // the shell's /_ms/me: Cloudflare's view of this connection
  assert.deepEqual(readProbe(PROBES.find(p => p.self), { ip: "203.0.113.9", family: 4, country: "JP", city: "Tokyo", asn: 16509, org: "Amazon.com, Inc.", colo: "NRT" }),
    { ip: "203.0.113.9", geo: { cc: "JP", city: "Tokyo", asn: 16509, org: "Amazon.com, Inc." }, cf: { colo: "NRT", loc: "JP", warp: "off" } });
  assert.deepEqual(readProbe(P("ipip"), { ret: "ok", data: { ip: "114.254.73.157", location: [] } }), { ip: "114.254.73.157" });
  assert.equal(readProbe(P("iqiyi"), { t: "CNC|BeiJing-114.254.73.157" }).ip, "114.254.73.157");
  assert.equal(readProbe(P("icanhazip"), "2406:da14::1\n").ip, "2406:da14::1");
  const tr = readProbe(P("chatgpt"), "fl=1\nh=chatgpt.com\nip=3.115.99.91\ncolo=NRT\nloc=JP\nwarp=off\n");
  assert.deepEqual(tr, { ip: "3.115.99.91", cf: { colo: "NRT", loc: "JP", warp: "off" } });
  assert.deepEqual(readProbe(P("ipinfo"), { ip: "3.115.99.91", city: "Tokyo", country: "JP", org: "AS16509 Amazon.com, Inc." }).geo,
    { cc: "JP", city: "Tokyo", asn: 16509, org: "Amazon.com, Inc." });
  assert.equal(readProbe(P("ipwho"), { ip: "1.2.3.4", success: true, country_code: "US", connection: { asn: 7922, isp: "Comcast" } }).geo.asn, 7922);
  // a single-version host answering with the other version, or garbage, is no answer
  assert.equal(readProbe(P("ipsb6"), { ip: "1.2.3.4" }), null);
  assert.equal(readProbe(P("icanhazip"), "<html>"), null);
  assert.equal(readProbe(P("ipip"), null), null);
});

test("STUN candidates", () => {
  assert.equal(srflxOf("candidate:1 1 udp 1677729535 114.254.73.157 51234 typ srflx raddr 0.0.0.0 rport 0 generation 0"), "114.254.73.157");
  assert.equal(srflxOf("candidate:1 1 udp 2122260223 abc.local 51234 typ host"), null);
});

test("addresses", () => {
  assert.equal(maskIp("114.254.73.157"), "114.254.•.•");
  assert.equal(maskIp("2408:8207:265b:52d0::1"), "2408:8207:…");
  assert.ok(sameNet("2408:8207:265b:52d0::1", "2408:8207:265b:52d0:aaaa::2"));
  assert.equal(parseTrace("a=1\nb=x=y\n").b, "x=y");
});

// A typical Chinese setup: mainland sites and WebRTC direct on China Unicom, everything abroad through AWS Tokyo,
// and the IPv6-only hosts bypassing the proxy.
const LOCAL4 = "114.254.73.157", LOCAL6 = "2408:8207:265b:52d0::1", PROXY4 = "3.115.99.91", PROXY6 = "2406:da14:3c2:6400::1";
const GEO = { [LOCAL4]: { cc: "CN", city: "Beijing", asn: 4808, org: "China Unicom" }, [PROXY4]: { cc: "JP", city: "Tokyo", asn: 16509, org: "Amazon.com" } };
function scenario() {
  const seen = [], ok = {};
  for (const p of PROBES) {
    const ip = p.g === "cn" ? (p.fam === 6 ? LOCAL6 : LOCAL4) : p.read === "stun" ? LOCAL4 : p.g === "stack" ? (p.fam === 6 ? LOCAL6 : PROXY4) : PROXY6;
    seen.push({ ip, probe: p.id, ...(p.fam ? { stack: true } : {}) }); ok[p.id] = true;
  }
  return { seen, ok };
}


test("endpoint tokens: our probes carry the page's token, a 401 renews once, none without it", async () => {
  const seen = [];
  const record = res => async (url, opts) => { seen.push((opts && opts.headers && opts.headers.Authorization) || ""); return res; };
  // our endpoints take the token; other services never see it
  assert.equal(authedRead("conn"), true);
  assert.equal(authedRead("echo"), true);
  await fetchWithAuth(record({ status: 200 }), "/x", {}, { read: "echo", token: "T" });
  assert.deepEqual(seen, ["Bearer T"]);
  seen.length = 0;
  await fetchWithAuth(record({ status: 200 }), "/x", {}, { read: "text", token: "T" });
  assert.deepEqual(seen, [""]);
  // no meta: nothing to send
  seen.length = 0;
  await fetchWithAuth(record({ status: 200 }), "/x", {}, { read: "conn", token: "" });
  assert.deepEqual(seen, [""]);
  // 401: one fresh token, one retry; a second 401 is the answer
  seen.length = 0;
  let renews = 0;
  const renew = async () => { renews++; return "fresh"; };
  const ok = await fetchWithAuth(async (url, opts) => { seen.push((opts && opts.headers && opts.headers.Authorization) || ""); return { status: seen.length === 2 ? 200 : 401 }; }, "/x", {}, { read: "echo", token: "old", renew });
  assert.equal(ok.status, 200);
  assert.equal(renews, 1);
  assert.deepEqual(seen, ["Bearer old", "Bearer fresh"]);
  seen.length = 0; renews = 0;
  const bad = await fetchWithAuth(async (url, opts) => { seen.push((opts && opts.headers && opts.headers.Authorization) || ""); return { status: 401 }; }, "/x", {}, { read: "echo", token: "old", renew });
  assert.equal(bad.status, 401);
  assert.equal(renews, 1);
  assert.deepEqual(seen, ["Bearer old", "Bearer fresh"]);
  // a token that never reaches the server (an endpoint without the preflight): one headerless attempt
  seen.length = 0;
  const fallback = await fetchWithAuth(async (url, opts) => { const a = (opts && opts.headers && opts.headers.Authorization) || ""; seen.push(a); if (a) throw new TypeError("cors"); return { status: 200 }; }, "/x", {}, { read: "conn", token: "T" });
  assert.equal(fallback.status, 200);
  assert.deepEqual(seen, ["Bearer T", ""]);
});


test("only this site's own servers answered: the rows degrade instead of throwing", () => {
  // an ad blocker or a network that blocks every third party but leaves 1ms.dog's own servers: exits exist, yet no
  // website abroad answered. This used to throw "Cannot read properties of undefined (reading 'cc')" (#151).
  const geo = { "203.0.113.9": { cc: "CN", city: "Beijing", asn: 4808, org: "China Unicom" } };
  // the 443 anchor is the abroad reference; it failed here too, so no website exit is known while echo/STUN answered
  const own = PROBES.filter(p => p.g === "own" && p.id !== "t443").map(p => ({ ip: "203.0.113.9", probe: p.id }));
  const E = groupExits(own, geo, GROUP_OF, "off");
  const F = findings(PROBES, E, {}, "CN");
  assert.deepEqual(F.route, { s: "none", k: "none", v: {} });
  assert.deepEqual(F.except, { s: "none", k: "none", v: {} });
  // UDP answered on the direct line, but there is no website exit to compare it with
  assert.equal(F.rtc.k, "unknown");
  assert.equal(verdictOf(F, E), null);
  // the 443 anchor (our own server) and this site's own host answered, but no third-party website did: "no exceptions"
  // would be a claim about probes that never answered (#152)
  const ownAndSelf = PROBES.filter(p => p.g === "own" || p.self).map(p => ({ ip: "203.0.113.9", probe: p.id }));
  const E3 = groupExits(ownAndSelf, geo, GROUP_OF, "off");
  const F3 = findings(PROBES, E3, {}, "CN");
  assert.deepEqual(F3.except, { s: "none", k: "none", v: {} });
  assert.equal(F3.route.s, "ok", "the route row still speaks from the anchors");
  // the single-stack hosts alone used to read the missing reference exit's family flags
  const stack = PROBES.filter(p => p.g === "stack").map(p => ({ ip: p.fam === 6 ? "2001:db8::1" : "203.0.113.9", probe: p.id }));
  const E2 = groupExits(stack, { ...geo, "2001:db8::1": geo["203.0.113.9"] }, GROUP_OF, "off");
  const F2 = findings(PROBES, E2, {}, "CN");
  assert.equal(F2.route.s, "none");
  assert.deepEqual(F2.except, { s: "none", k: "none", v: {} });
});

test("vantage: who saw an answer", () => {
  assert.equal(vantageOf({ self: 1 }), "cf");
  // our own servers are named by city
  assert.equal(vantageOf({ g: "cn", anchor: "cn" }), "sh");
  assert.equal(vantageOf({ g: "owncn" }), "sh");
  assert.equal(vantageOf({ g: "own" }), "tyo");
  assert.equal(vantageOf({ g: "own", anchor: "intl" }), "tyo");
  // another checkpoint is named by itself, not sorted by country (T0)
  assert.equal(vantageOf({ g: "cn" }), "other");
  assert.equal(vantageOf({ g: "ai" }), "other");
  assert.equal(vantageOf({ id: "stun-mi", g: "udp" }), "other");
});

test("exits: grouped by network, direct first, labeled D/P, from the shared core", () => {
  const { seen } = scenario();
  const E = groupExits(seen, { ...GEO, [LOCAL6]: GEO[LOCAL4], [PROXY6]: GEO[PROXY4] }, GROUP_OF, "off");
  assert.equal(E.length, 2);
  assert.deepEqual(E.map(e => [e.letter, e.kind, e.asn]), [["D", "direct", 4808], ["P", "proxy", 16509]]);
  assert.ok(E[0].v4 && E[0].v6 && E[1].v4 && E[1].v6);
  assert.deepEqual(exitOfProbe(E).chatgpt, ["P"]);
  // two proxies are numbered, a single direct line is not
  const E2 = groupExits([...seen, { ip: "47.76.29.28", probe: "cloudflare" }], { ...GEO, [LOCAL6]: GEO[LOCAL4], [PROXY6]: GEO[PROXY4], "47.76.29.28": { cc: "HK", asn: 45102, org: "Alibaba (US) Technology" } }, GROUP_OF, "off");
  assert.deepEqual(E2.map(e => e.letter), ["D", "P1", "P2"]);
});

test("anchors: path and kind are two dimensions; no owner information is unknown, not direct", () => {
  const geo = { "1.1.1.1": { cc: "CN", city: "Beijing", asn: 4808, org: "China Unicom" }, "5.5.5.5": { cc: "JP", city: "Tokyo", asn: 16509, org: "Amazon.com" } };
  const E = groupExits([{ ip: "1.1.1.1", probe: "acn" }, { ip: "1.1.1.1", probe: "ipip" },
    { ip: "5.5.5.5", probe: "t443" }, { ip: "5.5.5.5", probe: "ipsb" }], geo, GROUP_OF, "off", { cn: "1.1.1.1", intl: "5.5.5.5" });
  // the anchor says which route an exit is on; the kind is who owns it
  assert.deepEqual(E.map(e => [e.letter, e.kind, e.path]), [["D", "direct", "cn"], ["P", "proxy", "intl"]]);
  // Cloudflare's own network is a proxy with or without WARP; WARP on is the reason it gives
  const CF = { cc: "JP", asn: 13335, org: "Cloudflare, Inc." };
  assert.deepEqual(groupExits([{ ip: "8.8.8.8", probe: "ipsb" }], { "8.8.8.8": CF }, GROUP_OF, "off").map(e => [e.kind, e.dc, e.warp]), [["proxy", true, false]]);
  assert.deepEqual(groupExits([{ ip: "8.8.8.8", probe: "ipsb" }], { "8.8.8.8": CF }, GROUP_OF, "on").map(e => [e.kind, e.dc, e.warp]), [["proxy", false, true]]);
  // a VPN brand's exit follows the anchor too, and is still a proxy
  const V = groupExits([{ ip: "9.9.9.9", probe: "t443" }], { "9.9.9.9": { cc: "SE", asn: 64500, org: "Mullvad VPN AB" } }, GROUP_OF, "off", { intl: "9.9.9.9" });
  assert.deepEqual(V.map(e => [e.letter, e.kind, e.path]), [["P", "proxy", "intl"]]);
  // an exit no lookup knows: "?", unknown, and the verdict says so instead of calling it direct
  const U = groupExits([{ ip: "7.7.7.7", probe: "t443" }, { ip: "7.7.7.7", probe: "ipsb" }], {}, GROUP_OF, "off", { intl: "7.7.7.7" });
  assert.deepEqual(U.map(e => [e.letter, e.kind]), [["?", "unknown"]]);
  assert.equal(verdictOf(findings(PROBES, U, {}, "", null), U), "unknown");
});

test("exits: HostHatch is a proxy; a lone ISP exit is unknown; explicit privacy data is passed through", () => {
  const H = { "45.77.1.2": { cc: "US", city: "Los Angeles", asn: 63473, org: "HostHatch" } };
  const E = groupExits([{ ip: "45.77.1.2", probe: "ipsb" }], H, GROUP_OF, "off");
  assert.deepEqual(E.map(e => [e.letter, e.kind, e.network]), [["P", "proxy", "hosting"]]);
  const ONE = { "1.2.3.4": { cc: "US", city: "Austin", asn: 7922, org: "Comcast", networkType: "isp" } };
  assert.deepEqual(groupExits([{ ip: "1.2.3.4", probe: "ipsb" }], ONE, GROUP_OF, "off").map(e => [e.letter, e.kind, e.network]), [["?", "unknown", "isp"]]);
  const PX = { "8.8.4.4": { cc: "US", city: "Ashburn", asn: 7922, org: "Comcast", networkType: "isp", privacy: { proxy: true } } };
  assert.deepEqual(groupExits([{ ip: "8.8.4.4", probe: "ipsb" }], PX, GROUP_OF, "off").map(e => [e.letter, e.kind, e.network]), [["P", "proxy", "proxy"]]);
});

test("anchors: the routing row compares the anchors, not the group's majority", () => {
  const { seen } = scenario();
  // two mainland sites take another proxy while the anchors and the rest stay where they were: still one route each
  const HK = "47.76.29.28";
  const seen2 = seen.map(s => ["iqiyi", "ipifycn"].includes(s.probe) ? { ...s, ip: HK } : s);
  const geo2 = { ...GEO, [LOCAL6]: GEO[LOCAL4], [PROXY6]: GEO[PROXY4], [HK]: { cc: "HK", city: "Hong Kong", asn: 45102, org: "Alibaba (US) Technology" } };
  const exits = groupExits(seen2, geo2, GROUP_OF, "off", { cn: LOCAL4, intl: PROXY6 });
  const F = findings(PROBES, exits, cfAll("JP"), "CN");
  assert.deepEqual(F.route, { s: "info", k: "split", v: { a: "D", b: "P2" } });
  // the IPv6-only hosts are the exceptions; a mainland site on another exit does not change the route the anchor found
  assert.deepEqual(F.except.v.groups, [{ x: "D", list: ["@v6"] }]);
  // without the anchors the row falls back to each group's majority (an old share link): four of the six mainland
  // probes now on the proxy make the majority say "one route", while the anchor still says where mainland China goes
  const many = seen.map(s => ["ipip", "iqiyi", "ipifycn", "dnspod4"].includes(s.probe) ? { ...s, ip: PROXY4 } : s);
  const exits2 = groupExits(many, { ...GEO, [LOCAL6]: GEO[LOCAL4], [PROXY6]: GEO[PROXY4] }, GROUP_OF, "off", { cn: LOCAL4, intl: PROXY6 });
  assert.deepEqual(findings(PROBES, exits2, cfAll("JP"), "CN").route, { s: "info", k: "split", v: { a: "D", b: "P" } });
  assert.deepEqual(findings(PROBES.map(p => ({ ...p, anchor: null })), exits2, cfAll("JP"), "CN").route, { s: "ok", k: "one", v: { a: "P" } });
});

const BOTH = () => ({ ...GEO, [LOCAL6]: GEO[LOCAL4], [PROXY6]: GEO[PROXY4] });
const cfAll = loc => Object.fromEntries(["chatgpt", "openai", "claude", "anthropic"].map(id => [id, { loc, colo: "NRT" }]));

test("checks: split routing, AI region, WebRTC and IPv6 leaks, time zone", () => {
  const { seen } = scenario();
  const F = findings(PROBES, groupExits(seen, BOTH(), GROUP_OF, "off"), cfAll("JP"), "CN");
  assert.deepEqual(Object.keys(F).sort(), ["ai", "except", "route", "rtc", "v6"]);
  assert.equal("nat" in F, false, "NAT type was removed from the tool");
  assert.deepEqual(F.route, { s: "info", k: "split", v: { a: "D", b: "P" } });
  // the IPv6-only hosts take the local line: one exception item, consistent with the IPv6 row below
  assert.deepEqual(F.except, { s: "info", k: "some", v: { groups: [{ x: "D", list: ["@v6"] }] } });
  assert.deepEqual(F.ai, { s: "ok", k: "ok", v: { x: "P", c: "JP", dc: true } });
  assert.deepEqual(F.rtc, { s: "bad", k: "leak", v: { a: "D" } });
  assert.deepEqual(F.v6, { s: "bad", k: "leak", v: { a: "D" } });
});

test("checks: the port-protocol and time-zone rows were removed; an odd port probe still stands out", () => {
  const { seen } = scenario();
  // TCP 8443 alone goes direct; the row is no longer a finding, but the probe row still stands out
  const s2 = seen.filter(x => !/^u\d/.test(x.probe)).map(x => x.probe === "t8443" ? { ...x, ip: LOCAL4 } : x);
  const exits2 = groupExits(s2, BOTH(), GROUP_OF, "off");
  const F = findings(PROBES, exits2, cfAll("JP"), "JP");
  assert.equal("port" in F, false);
  assert.equal("tz" in F, false);
  assert.equal(oddProbes(PROBES, exits2).t8443.k, "odd");
  // the same with the server's probes excluded: no findings rows for them
  const exits3 = groupExits(seen.filter(x => !/^[tu]\d/.test(x.probe)), BOTH(), GROUP_OF, "off");
  assert.equal("port" in findings(PROBES, exits3, cfAll("JP"), "JP"), false);
});

test("tunnel hint from the MSS", () => {
  assert.ok(tunneled("1.2.3.4", 1380) && tunneled("2001:db8::1", 1360));
  assert.ok(!tunneled("1.2.3.4", 1452) && !tunneled("1.2.3.4", 1460) && !tunneled("2001:db8::1", 1440) && !tunneled("1.2.3.4", null));
  assert.deepEqual(readProbe({ read: "conn" }, { ip: "1.2.3.4", mss: 1380 }), { ip: "1.2.3.4", mss: 1380 });
  assert.equal(readProbe({ read: "conn" }, { ip: "1.2.3.4", tcp: { mss: 1452 } }).mss, 1452);
});

test("checks: AI services that see an unsupported region", () => {
  const { seen } = scenario();
  const cf = { ...cfAll("JP"), claude: { loc: "HK" }, anthropic: { loc: "HK" } };
  const F = findings(PROBES, groupExits(seen, BOTH(), GROUP_OF, "off"), cf, "JP");
  assert.deepEqual(F.ai, { s: "bad", k: "bad", v: { list: ["claude", "anthropic"], c: "HK", x: "P" } });
});

test("exit roles: what each exit card carries, matching the findings", () => {
  const { seen } = scenario();
  const E = groupExits(seen, BOTH(), GROUP_OF, "off");
  const F = findings(PROBES, E, cfAll("JP"), "CN");
  assert.deepEqual(exitRoles(E, F), {
    D: [{ k: "cn" }, { k: "except" }, { k: "rtc", bad: true }, { k: "v6", bad: true }],
    P: [{ k: "intl" }, { k: "ai" }],
  });
  // one exit for everything: one "all" tag, no split destinations
  const only = PROBES.filter(p => p.read !== "stun").map(p => ({ ip: p.fam === 6 ? "2001:db8::1" : "1.2.3.4", probe: p.id }));
  const geo = { "1.2.3.4": { cc: "US", asn: 7922, org: "Comcast" }, "2001:db8::1": { cc: "US", asn: 7922, org: "Comcast" } };
  const E1 = groupExits(only, geo, GROUP_OF, "off"), F1 = findings(PROBES, E1, cfAll("US"), "US");
  assert.deepEqual(exitRoles(E1, F1)["?"], [{ k: "all" }, { k: "ai" }, { k: "v6" }]);
});

test("checks: one exit, a service on its own route, no WebRTC answer", () => {
  const seen = PROBES.filter(p => p.read !== "stun").map(p => ({ ip: p.fam === 6 ? "2001:db8::1" : "1.2.3.4", probe: p.id }));
  const geo = { "1.2.3.4": { cc: "US", city: "Austin", asn: 7922, org: "Comcast" }, "2001:db8::1": { cc: "US", city: "Austin", asn: 7922, org: "Comcast" } };
  let F = findings(PROBES, groupExits(seen, geo, GROUP_OF, "off"), cfAll("US"), "US");
  // a lone ISP exit has no proxy peer and no local-path evidence: unknown (?), not direct
  assert.deepEqual(F.route, { s: "ok", k: "one", v: { a: "?" } });
  assert.equal(F.rtc.k, "none");
  assert.deepEqual(F.v6, { s: "ok", k: "ok", v: { a: "?" } });
  // ChatGPT and Claude through a US server, the rest local
  const seen2 = seen.map(s => ["chatgpt", "claude"].includes(s.probe) ? { ip: "5.6.7.8", probe: s.probe } : s);
  F = findings(PROBES, groupExits(seen2, { ...geo, "5.6.7.8": { cc: "US", city: "Ashburn", asn: 14618, org: "Amazon.com" } }, GROUP_OF, "off"), cfAll("US"), "US");
  assert.deepEqual(F.except, { s: "info", k: "some", v: { groups: [{ x: "P", list: ["chatgpt", "claude"] }] } });
  // no exits at all: every row is empty
  assert.ok(Object.values(findings(PROBES, [], {}, "US")).every(r => r.s === "none"));
});

test("iCloud Private Relay: an exit from Apple's ranges is named as the relay, not only a proxy", () => {
  // Apple's list has 104.28.83.5 and 2a09:bac3:2370::/45 as Shanghai and Yancheng exits: a station's false P2
  assert.equal(isRelayIp("104.28.83.5"), true);
  assert.equal(isRelayIp("2a09:bac3:2372:2787::3f0:12"), true);
  // Cloudflare's own addresses outside the list are not relay exits
  assert.equal(isRelayIp("104.16.1.1"), false);
  assert.equal(isRelayIp("2606:4700::1"), false);
  const geo = {
    "104.28.83.5": { cc: "CN", city: "Shanghai", asn: 13335, org: "Cloudflare, Inc." },
    "2a09:bac3:2372:2787::3f0:12": { cc: "CN", city: "Yancheng", asn: 13335, org: "Cloudflare, Inc." },
  };
  const E = groupExits([{ ip: "104.28.83.5", probe: "chatgpt" }, { ip: "2a09:bac3:2372:2787::3f0:12", probe: "radar6" }], geo, GROUP_OF, "off");
  assert.deepEqual(E.map(e => [e.letter, e.kind, e.relay]), [["P", "proxy", true]]);
  // the relay mark is in the link, so a shared result says the same
  const h = encodeShare({ ts: 1.7e12, tz: "CN", exits: E, rows: { chatgpt: { l: ["P"], ms: 5 } }, place: false });
  assert.equal(parseShare(h, PROBES.map(p => p.id)).exits[0].relay, true);
});

test("exceptions: a single-stack probe needs a reference exit of its own family", () => {
  // every dual-stack probe abroad on a v4-only proxy; the IPv6-only hosts on a direct v6 exit. The two families are
  // different exits, but the abroad exit has no IPv6 address to compare them with, so they are not an exception:
  // the IPv6 row is where that is judged.
  const geo = { "1.2.3.4": { cc: "JP", asn: 16509, org: "Amazon.com" }, "2001:db8::1": { cc: "CN", asn: 4808, org: "China Unicom" } };
  const seen = PROBES.filter(p => p.read !== "stun").map(p => ({ ip: p.fam === 6 ? "2001:db8::1" : "1.2.3.4", probe: p.id, ...(p.fam ? { stack: true } : {}) }));
  const F = findings(PROBES, groupExits(seen, geo, GROUP_OF, "off"), cfAll("JP"), "CN");
  assert.deepEqual(F.except, { s: "ok", k: "none", v: {} });
  assert.equal(F.v6.s, "bad");
});

test("time zones: the site's one table", () => {
  assert.equal(tzCountry("Asia/Shanghai"), "CN");
  assert.equal(tzCountry("Europe/Brussels"), "BE");
  assert.equal(tzCountry("Asia/Tehran"), "IR");
  assert.equal(tzCountry("America/Argentina/Buenos_Aires"), "AR");
});

test("odd rows: probes on another exit than their kind, and a WebRTC leak", () => {
  const { seen } = scenario();
  const O = oddProbes(PROBES, groupExits(seen, BOTH(), GROUP_OF, "off"));
  // the IPv6-only hosts take the local line while sites abroad take the proxy; STUN sees the local line too
  assert.deepEqual(O.ipsb6, { k: "odd", x: "D", y: "P" });
  assert.deepEqual(O["stun-cf"], { k: "leak", x: "D" });
  assert.equal(O.chatgpt, undefined);
  assert.equal(O.ipip, undefined);
});

test("share link: no addresses, and the receiver reads the same findings", () => {
  const { seen } = scenario();
  const exits = groupExits(seen, BOTH(), GROUP_OF, "off"), of = exitOfProbe(exits), cf = cfAll("JP");
  const rows = Object.fromEntries(PROBES.map(p => [p.id, of[p.id] ? { l: of[p.id], ms: 123.4, cf: cf[p.id] } : { why: { why: "http", n: 403 } }]));
  const F = findings(PROBES, exits, cf, "CN");
  assert.equal(verdictOf(F, exits), "leak");
  for (const place of [false, true]) {
    const h = encodeShare({ ts: 1.7e12, tz: "CN", exits, rows, place });
    assert.match(h, /^#r=1\|/);
    for (const ip of seen.map(s => s.ip)) assert.ok(!h.includes(encodeURIComponent(ip).replace(/[.:]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())) && !h.includes(ip), "address in link: " + ip);
    assert.equal(h.includes("Tokyo"), place);
    const R = parseShare(h, PROBES.map(p => p.id));
    assert.equal(R.tz, "CN");
    assert.deepEqual(R.exits.map(e => [e.letter, e.kind, e.cc]), exits.map(e => [e.letter, e.kind, e.cc]));
    const cf2 = Object.fromEntries(Object.entries(R.rows).filter(([, r]) => r.cf).map(([id, r]) => [id, r.cf]));
    assert.deepEqual(findings(PROBES, R.exits, cf2, R.tz), F);
    // an old link ending in the removed NAT row still opens and reads the same findings
    const old = parseShare(h + "|ncm", PROBES.map(p => p.id));
    assert.ok(old && !("nat" in old));
    assert.deepEqual(findings(PROBES, old.exits, cf2, old.tz), F);
    assert.deepEqual(oddProbes(PROBES, R.exits), oddProbes(PROBES, exits));
  }
  assert.equal(parseShare("#r=2|x", []), null);
  assert.equal(parseShare("#nope", []), null);
});

test("share link: an exit's kind travels with it, and links from before kinds still open", () => {
  const ids = PROBES.map(p => p.id);
  const P4 = groupExits([{ ip: "7.7.7.7", probe: "ipsb" }], { "7.7.7.7": { cc: "JP", asn: 16509, org: "Amazon.com" } }, GROUP_OF, "off");
  const hp = encodeShare({ ts: 1.7e12, tz: "JP", exits: P4, rows: { ipsb: { l: ["P"], ms: 10 } }, place: false });
  assert.deepEqual(parseShare(hp, ids).exits.map(e => [e.letter, e.kind]), [["P", "proxy"]]);
  // an exit with no owner information: "?" in the page and "unknown" in the verdict, never direct
  const U = groupExits([{ ip: "7.7.7.7", probe: "ipsb" }], {}, GROUP_OF, "off");
  const hu = encodeShare({ ts: 1.7e12, tz: "", exits: U, rows: {}, place: false });
  assert.deepEqual(parseShare(hu, ids).exits.map(e => [e.letter, e.kind]), [["?", "unknown"]]);
  assert.equal(parseShare(hu.replace("u4", "4"), ids).exits[0].kind, "direct", "a link from before kinds: the old reading");
});

test("WebRTC: a leak even when one site abroad is routed direct", () => {
  const { seen } = scenario();
  // www.cloudflare.com goes direct (sees the local line); the rest abroad through the proxy; STUN sees the local line
  const seen2 = seen.map(s => s.probe === "cloudflare" ? { ip: LOCAL4, probe: s.probe } : s);
  const exits = groupExits(seen2, BOTH(), GROUP_OF, "off");
  const F = findings(PROBES, exits, cfAll("JP"), "CN");
  assert.deepEqual(F.rtc, { s: "bad", k: "leak", v: { a: "D" } });
  assert.equal(oddProbes(PROBES, exits)["stun-cf"].k, "leak");
});

test("checks: NAT type and port/time-zone rows are not part of the result any more", () => {
  const { seen } = scenario();
  const exits = groupExits(seen, BOTH(), GROUP_OF, "off");
  const F = findings(PROBES, exits, {}, "CN");
  assert.equal("nat" in F, false);
  assert.equal("port" in F, false);
  assert.equal("tz" in F, false);
  assert.equal(srflxOf("candidate:1 1 udp 1677729535 114.254.73.157 60797 typ srflx raddr 0.0.0.0 rport 0 generation 0"), LOCAL4);
  assert.equal(srflxOf("candidate:1 1 udp 2122260223 abc.local 60797 typ host generation 0"), null);
});

test("old-kernel helpers: fromEntries, flatMap and settleAll work with the newer APIs removed", async () => {
  const saved = { fromEntries: Object.fromEntries, allSettled: Promise.allSettled, flatMap: Array.prototype.flatMap };
  try {
    delete Object.fromEntries; delete Promise.allSettled; delete Array.prototype.flatMap;
    assert.equal(typeof Object.fromEntries, "undefined");
    assert.equal(typeof Promise.allSettled, "undefined");
    assert.equal(typeof Array.prototype.flatMap, "undefined");
    assert.deepEqual(fromEntries([["a", 1], ["b", 2]]), { a: 1, b: 2 });
    assert.deepEqual(parseTrace("ip=203.0.113.4\nloc=JP"), { ip: "203.0.113.4", loc: "JP" });
    assert.deepEqual(flatMap([1, 2], x => [x, x * 10]), [1, 10, 2, 20]);
    const r = await settleAll([Promise.resolve(3), Promise.reject(new Error("x"))]);
    assert.equal(r.length, 2);
    assert.deepEqual(r.map(x => x.status), ["fulfilled", "rejected"]);
    assert.equal(r[0].value, 3);
  } finally {
    Object.fromEntries = saved.fromEntries;
    Promise.allSettled = saved.allSettled;
    Array.prototype.flatMap = saved.flatMap;
  }
});
