const fs = require("fs");
const file = "src/pluginRuntime.ts";
let t = fs.readFileSync(file, "utf8");

const before = `    log(...args) {
      // 插件自己的日志走同一条通道，带上插件 id 便于排查
      void fail(plugin.id, "plugin.log", new Error(args.map((a) => String(a)).join(" ")));
    },`;
const after = `    log(...args) {
      // 插件自己的日志不算故障：只往控制台写，别把"打印了一行字"当成崩溃
      // eslint-disable-next-line no-console
      console.log(\`[plugin \${plugin.id}]\`, ...args);
    },`;
if (t.includes(before)) {
  t = t.split(before).join(after);
  console.log("ok log");
} else {
  console.log("MISS log");
}

const dead = `    } catch (e) {
      const plugin = { id: inst.id } as PluginView;
      void plugin;
      await fail(inst.id, "hook", e);
    }`;
const live = `    } catch (e) {
      await fail(inst.id, "hook", e);
    }`;
if (t.includes(dead)) {
  t = t.split(dead).join(live);
  console.log("ok hook catch");
} else {
  console.log("MISS hook catch");
}

fs.writeFileSync(file, t, "utf8");
