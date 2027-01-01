const N='yaw4-map-1';
self.addEventListener('install',e=>e.waitUntil(caches.open(N).then(c=>c.add(new Request('/yaw4/map/',{cache:'reload'}))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('yaw4-map-')&&x!==N).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.mode!=='navigate')return;e.respondWith(new Promise(ok=>{const saved=()=>caches.match('/yaw4/map/').then(r=>r||Response.error());const t=setTimeout(()=>saved().then(ok),2500);fetch(e.request).then(r=>{clearTimeout(t);ok(r.ok?r:saved())},()=>{clearTimeout(t);saved().then(ok)})}))});
