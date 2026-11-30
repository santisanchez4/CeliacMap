// Evaluates an expression in a page reached through the DevTools protocol (desktop Chrome, or a WebView / Chrome on
// Android after `adb forward tcp:PORT localabstract:webview_devtools_remote_<pid>`), and prints console output.
//   node spike/maplibre/cdp-eval.mjs <port> "<expression>" [--listen ms] [--reload]
const [port, expression = "1", ...rest] = process.argv.slice(2);
const listen = Number(rest.includes("--listen") ? rest[rest.indexOf("--listen") + 1] : 0);
const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = pages.find((p) => p.type === "page" && p.url) || pages[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled") console.log(`[console.${m.params.type}]`, m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 2000));
  if (m.method === "Runtime.exceptionThrown") console.log("[exception]", m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Network.loadingFailed") console.log("[failed]", m.params.errorText, m.params.requestId);
};
await new Promise((r) => { ws.onopen = r; });
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await send("Runtime.enable");
if (rest.includes("--reload")) { await send("Network.enable"); await send("Page.reload", { ignoreCache: true }); }
const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify(res.result?.result?.value ?? res.result?.exceptionDetails ?? res, null, 1));
if (listen) await new Promise((r) => setTimeout(r, listen));
ws.close();
