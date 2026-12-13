const fs = require("fs");

const TOKEN = process.env.GH_TOKEN;
const OWNER = "Eric8844";
const REPO = "novalink-plugin-runner";
const FILE = "E:/NovaLink 软件系列/novalink-plugin-runner/README.md";

async function api(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "novalink-publisher",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : null;
}

(async () => {
  const content = fs.readFileSync(FILE);
  let sha;
  try {
    const existing = await api("GET", `/repos/${OWNER}/${REPO}/contents/README.md`);
    sha = existing.sha;
  } catch {
    sha = undefined;
  }
  await api("PUT", `/repos/${OWNER}/${REPO}/contents/README.md`, {
    message: sha ? "update README" : "add README",
    content: content.toString("base64"),
    branch: "main",
    ...(sha ? { sha } : {}),
  });
  console.log("README 已上传", content.length, "B");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
