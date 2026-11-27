const label='topchan-public-v1';
const assets=['/offline.html','/logo.svg','/styles.css'];
self.addEventListener('install',event=>event.waitUntil(caches.open(label).then(cache=>cache.addAll(assets))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(x=>x.startsWith('topchan-public-')&&x!==label).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==location.origin) return;
  const path=new URL(event.request.url).pathname;
  if(event.request.mode==='navigate') event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')));
  else if(assets.includes(path)) event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));
});
