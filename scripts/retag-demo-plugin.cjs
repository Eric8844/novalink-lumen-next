// 把示例插件仓库的清单 id 换成 demo.market，好让「从商店装一个」这件事能干净地演示一次。
// 用户名/令牌从 git 凭据管理器里取，不写在文件里。
const { execFileSync } = require("child_process");

const REPO = "Eric8844/novalink-plugin-demo";
const API = `https://api.github.com/repos/${REPO}/contents`;

function token() {
  const out = execFileSync("git", ["credential", "fill"], {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
  });
  const line = out.split(/\r?\n/).find((l) => l.startsWith("password="));
  return line ? line.slice("password=".length) : "";
}

async function put(path, text, message) {
  const auth = { Authorization: `Bearer ${token()}`, "User-Agent": "novalink", Accept: "application/vnd.github+json" };
  const head = await fetch(`${API}/${path}`, { headers: auth });
  const meta = head.ok ? await head.json() : null;
  const body = {
    message,
    content: Buffer.from(text, "utf8").toString("base64"),
  };
  if (meta && meta.sha) body.sha = meta.sha;
  const res = await fetch(`${API}/${path}`, {
    method: "PUT",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  console.log(path, res.status);
}

const toml = `[plugin]
id = "demo.market"
name = "示例：商店插件"
version = "1.0.0"
author = "NovaLink"
description = "从插件商店一键装进来的示例：往启动参数里加一条 JVM 参数、在主页插入一张卡片与一行页脚、再提供一个 greeting 服务。"

[extensions]
hooks = ["app.routeChanged", "kernel.launchArgs"]
ui = ["home.afterCards", "nav.footer"]
services = ["greeting"]
`;

put("plugin.toml", toml, "demo plugin: install straight from the market").catch((e) =>
  console.log("err", e.message),
);
