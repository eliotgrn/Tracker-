// Garde l'appli disponible hors connexion. Change VERSION à chaque mise à jour des fichiers.
const VERSION="finance-v14-parents-chaque-semaine";
const FILES=["./","index.html","store.js","manifest.webmanifest","icon-192.png","icon-512.png","apple-touch-icon.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.pathname.indexOf("/api/")>=0||u.hostname.indexOf("script.google")>=0||u.hostname.indexOf("googleusercontent")>=0)return;
  e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();if(r.ok||r.type==="opaque")caches.open(VERSION).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match("index.html"))));
});
