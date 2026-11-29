/* Vie : tout est enregistré sur ce téléphone, à chaque modification. Le bouton Sauvegarder (accueil) crée un fichier de secours. */
(function(){
  var KEY="vie:data", store=null;
  try{store=JSON.parse(localStorage.getItem(KEY)||"null")}catch(e){}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(store))}catch(e){}}
  if(!store){store=window.VIE_SEED?JSON.parse(JSON.stringify(window.VIE_SEED)):{};save()}
  var listeners=new Set();
  function notify(){listeners.forEach(function(f){try{f()}catch(e){}})}
  addEventListener("storage",function(e){if(e.key===KEY){try{store=JSON.parse(e.newValue||"{}")||{}}catch(x){}notify()}});
  var clone=function(o){return JSON.parse(JSON.stringify(o))};
  var rid=function(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)};
  var meta={fromCache:false,hasPendingWrites:false};
  function snapDoc(c,id){var d=(store[c]||{})[id];return{id:id,exists:!!d,data:function(){return d?clone(d):undefined},metadata:meta}}
  function changed(){save();setTimeout(notify,0)}
  function docRef(c,id){return{id:id,path:c+"/"+id,
    get:async function(){return snapDoc(c,id)},
    set:async function(data){(store[c]=store[c]||{})[id]=clone(data);changed()},
    update:async function(data){var cur=(store[c]||{})[id];if(!cur)throw{code:"invalid_argument",message:"absent"};Object.assign(cur,clone(data));changed()},
    delete:async function(){if(store[c])delete store[c][id];changed()},
    collection:function(p){return colRef(c+"/"+id+"/"+p)},
    onSnapshot:function(next){var f=function(){next(snapDoc(c,id))};listeners.add(f);setTimeout(f,0);return function(){listeners.delete(f)}}}}
  function colRef(c){
    function snap(){var docs=Object.keys(store[c]||{}).sort().map(function(id){return snapDoc(c,id)});return{docs:docs,size:docs.length,empty:!docs.length,docChanges:function(){return[]},metadata:meta}}
    var q={path:c,doc:function(id){return docRef(c,id||rid())},
      add:async function(data){var id=rid();await docRef(c,id).set(data);return docRef(c,id)},
      get:async function(){return snap()},
      onSnapshot:function(next){var f=function(){next(snap())};listeners.add(f);setTimeout(f,0);return function(){listeners.delete(f)}},
      where:function(){return q},orderBy:function(){return q},limit:function(){return q}};
    return q}
  var db={collection:colRef,doc:function(p){var i=p.lastIndexOf("/");return docRef(p.slice(0,i),p.slice(i+1))}};
  window.VIE_STORE={get:function(){return store},put:function(s){store=s;save();notify()}};
  window.claude={use:async function(n){return n==="db"?db:null}};
})();
