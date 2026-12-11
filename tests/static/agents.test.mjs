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
const fine=()=>{if(mode==="slow"){setTimeout(()=>{},60000);return false}if(mode==="out"){console.error("Not logged in");process.exitCode=1;return false}return true};\n`;
bin("claude", `${node}if(args[0]==="auth"){console.log(JSON.stringify(mode==="out"?{loggedIn:false,authMethod:"none"}:{loggedIn:true,authMethod:mode==="key"?"api_key":"claude.ai"}))}
else{note({system:text("--system-prompt-file"),input:input()});if(mode==="limit")say({type:"result",is_error:true,subtype:"success",result:"You've hit your usage limit"});
else if(mode==="expired")say({type:"result",is_error:true,subtype:"success",result:"Failed to authenticate: this login reached its time limit"});
else if(fine()){for(const t of ["Cells ","divide."])say({type:"stream_event",event:{type:"content_block_delta",delta:{type:"text_delta",text:t}}});say({type:"result",subtype:"success",is_error:false,result:"Cells divide."})}}`);
bin("codex", `${node}if(args[0]==="login"){console.error(mode==="out"?"Not logged in":mode==="key"?"Logged in using an API key":"Logged in using ChatGPT")}
else{const c=args.find(a=>a.startsWith("model_instructions_file="));note({system:fs.readFileSync(JSON.parse(c.split("=")[1]),"utf8"),input:input(),schema:args.includes("--output-schema")?text("--output-schema"):"",image:args.includes("-i")?fs.readFileSync(args[args.indexOf("-i")+1]).toString():""});
if(mode==="limit"){say({type:"turn.failed",error:{message:"usage limit reached"}})}else if(fine()){say({type:"error",message:"Reconnecting... 1/5"});say({type:"item.completed",item:{type:"agent_message",text:"Cells divide."}});say({type:"turn.completed"})}}`);
bin("shell", `#!/bin/sh\nprintf 'hello\\n__NF__%s__NF__' "${dir}:/usr/bin:/bin"\n`);
Object.assign(process.env, { SHELL: path.join(dir, "shell"), ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "x", CLAUDECODE: "1" });
mode("ok");
const { answer, status, stopAll } = await import("../../desktop/src/agents.mjs");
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
    mode("out"); await assert.rejects(answer(which, ASK, () => {}), /isn't signed in on this Mac/);
    mode("limit"); await assert.rejects(answer(which, ASK, () => {}), /used up your .* plan/);
    if (which === "claude") { mode("expired"); await assert.rejects(answer(which, ASK, () => {}), /isn't signed in/); }
    mode("slow");
    const waiting = assert.rejects(answer(which, ASK, () => {}), /Stopped/);
    await new Promise((r) => setTimeout(r, 700));
    stopAll();
    await waiting;
  });
}
