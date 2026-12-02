import {createVeilServer} from './server.js';
const application=await createVeilServer();
console.log(`VEIL server is listening at ${application.url}`);
console.log('Local profiles and memory persist in VEIL_DATA_DIR (default: ./data). No payment service is active.');
let closing=false;
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,async()=>{if(closing)return;closing=true;await application.close();process.exit(0);});
