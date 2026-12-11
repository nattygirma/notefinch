// The Mac app's Claude Code and Codex, with stand-ins for both programs: no real account is used.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nf-agents-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const bin = (name, code) => fs.writeFileSync(path.join(dir, name), code, { mode: 0o755 });
const mode = (m) => fs.writeFileSync(path.join(dir, "mode"), m);
const seen = () => JSON.parse(fs.readFileSync(path.join(dir, "seen.json"), "utf8"));
const node = `#!${process.execPath}\nconst fs=require("fs"),path=require("path"),args=process.argv.slice(2),at=(f)=>path.join(${JSON.stringify(dir)},f);const mode=fs.readFileSync(at("mode"),"utf8");
const say=(o)=>console.log(JSON.stringify(o));const text=(f)=>fs.readFileSync(args[args.indexOf(f)+1],"utf8");const input=()=>fs.readFileSync(0,"utf8");
const note=(o)=>fs.writeFileSync(at("seen.json"),JSON.stringify({args,env:Object.keys(process.env),cwd:process.cwd(),files:fs.readdirSync("."),...o}));
// Waits like a real sign-in: until the test says they've finished, or its stdin is closed.
const login=()=>{fs.appendFileSync(at("logins"),process.pid+"\\n");if(mode==="quit"){fs.writeFileSync(at("mode"),"out");return}process.stdin.on("end",()=>process.exit(1)).resume();setInterval(()=>{if(fs.existsSync(at("finish"))){fs.rmSync(at("finish"));fs.writeFileSync(at("mode"),"ok");process.exit(0)}},20)};
const fine=()=>{if(mode==="slow"){setTimeout(()=>{},60000);return false}if(mode==="out"){console.error("Not logged in");process.exitCode=1;return false}return true};\n`;
bin("claude", `${node}if(args.join(" ")==="auth login")login();else if(args[0]==="auth"){console.log(JSON.stringify(mode==="out"?{loggedIn:false,authMethod:"none"}:{loggedIn:true,authMethod:mode==="key"?"api_key":"claude.ai"}))}
else{note({system:text("--system-prompt-file"),input:input()});if(mode==="nomodel")say({type:"result",is_error:true,subtype:"success",result:"There's an issue with the selected model (claude-opus-5-5). It may not exist or you may not have access to it. Run /model to pick a different model."});else if(mode==="limit")say({type:"result",is_error:true,subtype:"success",result:"You've hit your usage limit"});
else if(mode==="expired")say({type:"result",is_error:true,subtype:"success",result:"Failed to authenticate: this login reached its time limit"});
else if(fine()){for(const t of ["Cells ","divide."])say({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:t}}});say({type:"result",subtype:"success",is_error:false,result:"Cells divide."})}}`);
bin("codex", `${node}if(args.join(" ")==="login")login();else if(args.join(" ")==="debug models")console.log(JSON.stringify({models:[{slug:"gpt-a",display_name:"GPT A",visibility:"list"},{slug:"gpt-b",display_name:"GPT B",visibility:"hide"},{slug:"--config",visibility:"list"},{slug:"gpt-c",visibility:"list",about:"x".repeat(3e6)}]}));else if(args[0]==="login"){console.error(mode==="out"?"Not logged in":mode==="key"?"Logged in using an API key":"Logged in using ChatGPT")}
else{const c=args.find(a=>a.startsWith("model_instructions_file="));note({system:fs.readFileSync(JSON.parse(c.split("=")[1]),"utf8"),input:input(),schema:args.includes("--output-schema")?text("--output-schema"):"",image:args.includes("-i")?fs.readFileSync(args[args.indexOf("-i")+1]).toString():""});
if(mode==="nomodel")say({type:"turn.failed",error:{message:"The 'gpt-a' model is not supported when using Codex with a ChatGPT account."}});else if(mode==="limit"){say({type:"turn.failed",error:{message:"usage limit reached"}})}else if(fine()){say({type:"error",message:"Reconnecting... 1/5"});say({type:"item.completed",item:{type:"agent_message",text:"Cells divide."}});say({type:"turn.completed"})}}`);
bin("shell", `#!/bin/sh\nprintf 'hello\\n__NF__%s__NF__' "${dir}:/usr/bin:/bin"\n`);
Object.assign(process.env, { HOME: dir, SHELL: path.join(dir, "shell"), ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "x", CLAUDECODE: "1" });
mode("ok");
const { answer, cancelSignIn, models, signIn, status, stopAll } = await import("../../desktop/src/agents.mjs");
const ASK = { system: "Write notes.", messages: [{ role: "user", content: "About cells" }], effort: "medium" };

test("knows whether each one is there and signed in to a plan", async () => {
  mode("ok"); assert.deepEqual(await status(), { claude: "ready", codex: "ready" });
  mode("out"); assert.deepEqual(await status(), { claude: "signed-out", codex: "signed-out" });
  mode("key"); assert.deepEqual(await status(), { claude: "signed-out", codex: "signed-out" }, "an API key would cost money per reply");
});
for (const which of ["claude", "codex"]) {
  test(`${which} answers, with no tools, files, settings or keys`, async () => {
    mode("ok");
    const heard = [];
    assert.equal(await answer(which, { ...ASK, schema: { type: "object" } }, (t) => heard.push(t)), "Cells divide.");
    assert.deepEqual(heard, which === "claude" ? ["Cells ", "Cells divide."] : ["Cells divide."]);
    const s = seen();
    assert.match(s.system, /^Write notes\./);
    assert.match(s.input, /About cells/);
    assert.deepEqual(s.files, [], "works in an empty folder");
    assert.ok(!fs.existsSync(s.cwd), "which is gone afterwards");
    assert.ok(!s.env.some((k) => /API_KEY|CLAUDECODE/.test(k)));
    if (which === "claude") { assert.equal(s.args[s.args.indexOf("--tools") + 1], ""); assert.ok(s.args.includes("--strict-mcp-config")); assert.match(s.system, /only JSON/); }
    else { assert.equal(s.args[s.args.indexOf("-s") + 1], "read-only"); assert.equal(s.schema, '{"type":"object"}'); }
    assert.ok(!s.args.some((a) => a.includes("About cells")), "what's in the notes isn't on the command line");
  });
  test(`${which}: pictures and earlier messages get there`, async () => {
    mode("ok");
    await answer(which, { ...ASK, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from("pic").toString("base64") } }, { type: "text", text: "Copy" }] }] }, () => {});
    assert.ok(which === "claude" ? seen().input.includes('"image/jpeg"') : seen().image === "pic");
    await answer(which, { ...ASK, messages: [{ role: "user", content: "Why?" }, { role: "assistant", content: "Because." }, { role: "user", content: "And?" }] }, () => {});
    assert.match(seen().input, /Student: Why\?.*You: Because\..*And\?/s);
  });
  test(`${which}: says what went wrong`, async () => {
    const out = { message: `You're signed out of ${which === "claude" ? "Claude" : "ChatGPT"}. Sign in to it, then try again.`, needs: "signed-out" };
    mode("out"); await assert.rejects(answer(which, ASK, () => {}), out);
    if (which === "claude") { mode("expired"); await assert.rejects(answer(which, ASK, () => {}), out); }
    mode("limit"); await assert.rejects(answer(which, ASK, () => {}), (e) => /used up your .* plan/.test(e.message) && !e.needs);
    mode("nomodel"); await assert.rejects(answer(which, { ...ASK, model: "x" }, () => {}), /can't use that model here/);
    mode("slow");
    const waiting = assert.rejects(answer(which, ASK, () => {}), /Stopped/);
    await new Promise((r) => setTimeout(r, 700));
    stopAll();
    await waiting;
  });
}

for (const which of ["claude", "codex"]) {
  test(`${which}: the model chosen is the one asked`, async () => {
    mode("ok");
    const flag = which === "claude" ? "--model" : "-m", used = () => (seen().args.includes(flag) ? seen().args[seen().args.indexOf(flag) + 1] : null);
    for (const [model, want] of [["claude-opus-5-5", "claude-opus-5-5"], [undefined, which === "claude" ? "sonnet" : null], ["", which === "claude" ? "sonnet" : null], ["--dangerous", which === "claude" ? "sonnet" : null], [{}, which === "claude" ? "sonnet" : null]]) {
      await answer(which, { ...ASK, model }, () => {});
      assert.equal(used(), want, String(model));
    }
  });
}
test("the models offered are the ones Codex lists", async () => {
  mode("ok");
  assert.deepEqual(await models("codex"), [{ id: "gpt-a", name: "GPT A" }, { id: "gpt-c", name: "gpt-c" }]);
  assert.deepEqual(await models("claude"), []);
});

// ---- signing in
const at = (f) => path.join(dir, f);
const logins = () => (fs.existsSync(at("logins")) ? fs.readFileSync(at("logins"), "utf8").trim().split("\n").map(Number) : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never: ${what}`); };
const begin = (m) => { for (const f of ["logins", "finish"]) fs.rmSync(at(f), { force: true }); mode(m); };
for (const which of ["claude", "codex"]) {
  test(`${which}: signing in waits for the browser`, async () => {
    begin("out");
    const r = signIn(which);
    await until(() => logins().length, "started");
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(alive(logins()[0]), "still waiting, with its stdin open");
    fs.writeFileSync(at("finish"), "");
    assert.deepEqual(await r, { ok: true });
  });
  test(`${which}: a sign-in that ends without one says so`, async () => {
    begin("quit");
    // It ends straight away, and the plan is still signed out.
    assert.match((await signIn(which)).error, /sign-in didn't finish/);
  });
  test(`${which}: cancelling, starting again and quitting stop the one before`, async () => {
    begin("out");
    const one = signIn(which);
    await until(() => logins().length === 1, "first");
    const two = signIn(which);
    await until(() => logins().length === 2, "second");
    assert.deepEqual(await one, { cancelled: true });
    assert.ok(!alive(logins()[0]), "the first is gone before the second starts");
    cancelSignIn();
    assert.deepEqual(await two, { cancelled: true });
    assert.ok(!alive(logins()[1]));
    const three = signIn(which);
    await until(() => logins().length === 3, "third");
    stopAll();
    assert.deepEqual(await three, { cancelled: true });
    const four = signIn(which), five = signIn(which);
    assert.deepEqual(await four, { cancelled: true }, "one that hadn't started yet never does");
    await until(() => logins().length === 4, "fourth");
    fs.writeFileSync(at("finish"), "");
    assert.deepEqual(await five, { ok: true });
  });
}
// A copy in one of the usual places would be found, and a real one isn't to be started.
test("a program that isn't there is said to be missing", { skip: ["/opt/homebrew/bin", "/usr/local/bin"].some((d) => fs.existsSync(`${d}/codex`)) }, async () => {
  begin("out");
  fs.renameSync(at("codex"), at("codex-away"));
  assert.equal((await status()).codex, "missing");
  assert.deepEqual(await signIn("codex"), { missing: true });
  await assert.rejects(answer("codex", ASK, () => {}), { needs: "missing" });
  fs.renameSync(at("codex-away"), at("codex"));
});
