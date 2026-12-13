const URL =
  "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

const data = await (await fetch(URL)).json();
const keys = Object.keys(data);
console.log("all top-level keys:", keys.join(", "));

for (const k of keys) {
  const v = data[k];
  const inner = v && typeof v === "object" ? Object.keys(v).slice(0, 4) : typeof v;
  console.log(k, "->", inner);
}

const win = data["windows-x64"];
if (win) {
  const components = Object.keys(win);
  console.log("windows-x64 components:", components.join(", "));
  for (const c of components.slice(0, 3)) {
    const first = win[c]?.[0];
    console.log(" ", c, "first keys:", first ? Object.keys(first).join(",") : "none", "manifest url:", first?.manifest?.url ?? "MISSING");
  }
}
