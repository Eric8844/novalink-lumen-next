const URL =
  "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

// 实际清单长什么样：顶层是组件名，平台在第二层；宿主代码按这个形状取。
const res = await fetch(URL);
const data = await res.json();
const top = Object.keys(data).slice(0, 6);
console.log("top level:", top.join(", "));

const majors = { "jre-legacy": 8, "java-runtime-alpha": 16, "java-runtime-beta": 17, "java-runtime-gamma": 17, "java-runtime-delta": 21, "java-runtime-epsilon": 21 };
for (const [component, major] of Object.entries(majors)) {
  const entry = data[component]?.["windows-x64"]?.[0];
  console.log(component, `(java ${major})`, entry?.manifest?.url ? "ok" : "MISSING");
}

// 复刻 choose_runtime 的选择逻辑，确认为 8 / 17 / 21 各能选到一档
function choose(needed) {
  let best = null;
  for (const [component, platforms] of Object.entries(data)) {
    const major = majors[component] ?? 0;
    if (major < Math.max(needed, 1)) continue;
    const url = platforms?.["windows-x64"]?.[0]?.manifest?.url;
    if (!url) continue;
    if (!best || major < best.major) best = { component, major, url };
  }
  return best;
}
for (const needed of [8, 17, 21, 25]) {
  const hit = choose(needed);
  console.log(`needed ${needed}:`, hit ? `${hit.component} (java ${hit.major})` : "none");
}
