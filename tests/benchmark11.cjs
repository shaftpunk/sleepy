const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const { execFileSync } = require("node:child_process");
process.env.TZ = process.env.TZ || "Europe/Oslo";
function loader(ref) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    vm.runInNewContext(
      ts.transpileModule(ref ? execFileSync("git",["show",ref+":"+file.replaceAll("\\","/")],{encoding:"utf8"}):fs.readFileSync(file,"utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText,
      {
        exports,
        Date,
        Intl,
        require: (name) => load(path.join(path.dirname(file), name) + ".ts"),
      },
    );
    return exports;
  }
  return load;
}

const f=require("./helpers/intelligence.cjs").history();
const current=loader(), prior=loader("7206a52");
function daily(load){
  const {calculateNextSleep}=load("src/analytics/nextSleep.ts");
  const {calculateDailySleepForecast}=load("src/analytics/dailySleepForecast.ts");
  const p={...f,ageDays:184,active:null};
  return ()=>calculateDailySleepForecast({...p,nextSleep:calculateNextSleep(p)});
}
const old=daily(prior),candidate=daily(current);
assert.equal(JSON.stringify(old()),JSON.stringify(candidate()));
const {simulate}=current("src/intelligence/scenario.ts");
const {compareWeeks}=current("src/intelligence/week.ts");
const {backtestSleepPredictions}=current("src/analytics/sleepPredictionBacktest.ts");
for(const [name,fn] of Object.entries({
  main:old,candidate,whatIf:()=>simulate(f,{mode:"duration",value:85,index:0}),
  weekly:()=>compareWeeks(f.sessions,null,f.now),
  replay:()=>backtestSleepPredictions(f.sessions,f.now,f.birth)
})){
  fn(); const times=[];
  for(let i=0;i<15;i++){
    const start=performance.now(); fn(); times.push(performance.now()-start);
  }
  console.log(name,times.sort((a,b)=>a-b)[7].toFixed(2),"ms");
}
