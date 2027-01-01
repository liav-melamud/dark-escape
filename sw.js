const C='dark-escape-v45',A='dark-escape-assets-1';
self.addEventListener('install',e=>{self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{const a=await caches.open(A);for(const k of await caches.keys()){if(k==C||k==A)continue;try{const o=await caches.open(k);for(const q of await o.keys())if(!/\.html$|\/$|\.js(on)?$/.test(new URL(q.url).pathname)){const res=await o.match(q);if(res)await a.put(q,res)}}catch(x){}await caches.delete(k)}await self.clients.claim()})())});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!='GET')return;const u=new URL(r.url);
 if(u.pathname.endsWith('hub.json')||u.hostname.endsWith('.workers.dev')||u.hostname.includes('peerjs')||u.hostname.includes('metered'))return;
 if(r.mode=='navigate'||u.pathname.endsWith('.html')||u.pathname.endsWith('/')){e.respondWith(fetch(r.url,{cache:'no-cache',credentials:'same-origin'}).then(res=>{const cp=res.clone();caches.open(C).then(c=>c.put(r,cp));return res}).catch(()=>caches.match(r)));return}
 e.respondWith(caches.match(r).then(hit=>hit||fetch(r).then(res=>{if(res.ok||res.type=='opaque'){const cp=res.clone();caches.open(/\.(glb|webp|jpg|png|mp3|mp4|task|wasm)$/.test(u.pathname)?A:C).then(c=>c.put(r,cp))}return res})))});
