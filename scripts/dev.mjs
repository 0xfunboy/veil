import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const cwd = fileURLToPath(new URL('..', import.meta.url));
const node = process.execPath;
const value=(flag,fallback)=>{const i=process.argv.indexOf(flag);return i>=0?process.argv[i+1]:fallback;};
const clientHost=value('--host','0.0.0.0');
const clientPort=value('--port',process.env.VEIL_CLIENT_PORT||'5173');
const serverPort=process.env.PORT||'8790';
const children = [
  spawn(node, ['--import','tsx','--watch','apps/server/src/index.ts'], {cwd, stdio:'inherit', env:{...process.env,PORT:serverPort}}),
  spawn(node, ['node_modules/vite/bin/vite.js','--config','apps/client/vite.config.ts','--host',clientHost,'--port',clientPort], {cwd, stdio:'inherit', env:{...process.env,PORT:serverPort}})
];
let stopping=false;
function stop(code=0) { if(stopping)return; stopping=true; for(const p of children)p.kill('SIGTERM'); setTimeout(()=>process.exit(code),300).unref(); }
for(const p of children)p.on('exit',(code)=>{if(!stopping)stop(code||0);});
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
