// Shared loader for the v39 volume / dashboard / trophy / framing suites:
// loads the real Triphasic program, conditioning engine, swap catalog,
// progression, stats and trophy modules into one vm context. `run(code)`
// evaluates an expression there and returns it as plain JSON.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const webDir = new URL("../production-source/web/", import.meta.url);
export const read = name => readFileSync(new URL(name, webDir), "utf8");

export function loadStats(program = "program.js") {
  const context = vm.createContext({console, state: {week: 0, day: 0}, document: {}});
  for (const name of [program, "engine.js", "swaps.js", "progression.js", "stats.js", "trophies.js"]) {
    vm.runInContext(read(name), context, {filename: name});
  }
  return {
    context,
    run: code => JSON.parse(vm.runInContext(`JSON.stringify((() => { ${code} })())`, context)),
    set: (name, value) => { context[name] = value; }
  };
}

export function makeChecker() {
  const results = [];
  const check = (name, condition, detail = "") => {
    results.push({name, pass: !!condition, detail});
    console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  };
  const finish = () => {
    const failed = results.filter(result => !result.pass);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    process.exit(failed.length ? 1 : 0);
  };
  return {check, finish};
}
