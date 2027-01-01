import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.js';
import {openDb} from '../db.js';
import {DatabaseSync} from 'node:sqlite';
import {BUYER_PCT,SELLER_PCT,share} from '../public/shared.js';

const dir=mkdtempSync(join(tmpdir(),'tabys-')),{server,db}=createApp({dataDir:dir});
await new Promise(r=>server.listen(0,r));const base='http://localhost:'+server.address().port;
test.after(()=>{server.close();server.closeAllConnections();rmSync(dir,{recursive:true})});
const JPG='data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3]).toString('base64');
const person=()=>{let cookie='';return async(m,p,b,h={})=>{const r=await fetch(base+'/api'+p,{method:m,headers:{...(m==='GET'?{}:{'Content-Type':'application/json'}),cookie,...h},body:m==='GET'?undefined:JSON.stringify(b||{})}),c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return {s:r.status,c,...await r.json()}}};
const join_=async name=>{const u=person(),r=await u('POST','/register',{email:name+'@t.kz',name,city:'ala',password:'password1'});assert.equal(r.s,200);u.id=r.user.id;return u};
const anon=person(),sel=await join_('Seller'),buy=await join_('Buyer'),oth=await join_('Other'),adm=await join_('Admin');db.prepare('UPDATE users SET admin=1 WHERE id=?').run(adm.id);
const good={title:'Синее Платье',note:'',brand:'Zara',cat:'dress',who:'w',size:'M',cond:'g',city:'ala',price:10000,photos:[JPG]};
const list=async(x={})=>{const r=await sel('POST','/items',{...good,...x});assert.equal(r.s,200);return r.id};
const addr={ship:'pickup',name:'Buyer B',phone:'+7 700 123 45 67',address:'Almaty, Abay 1'};
const order=(u,id,price=10000,x={})=>u('POST',`/items/${id}/order`,{...addr,total:price+900+share(price,BUYER_PCT),...x});

test('accounts',async()=>{
  assert.equal((await anon('POST','/register',{email:'SELLER@t.kz',name:'Xx',city:'ala',password:'password1'})).s,409);
  assert.equal((await anon('POST','/register',{email:'a@b.kz',name:'Xx',city:'ala',password:'short'})).s,400);
  assert.equal((await anon('POST','/register',{email:'a@b.kz',name:'Xx',city:'constructor',password:'password1'})).s,400);
  const p=person();assert.equal((await p('POST','/login',{email:'seller@t.kz',password:'nope'})).s,401);
  const r=await p('POST','/login',{email:'Seller@t.kz',password:'password1'});assert.equal(r.s,200);assert.match(r.c,/HttpOnly/);assert.equal(r.user.pass,undefined);
  await p('POST','/logout');assert.equal((await p('GET','/me')).user,null);assert.equal((await p('GET','/orders')).s,401);
  for(let i=0;i<10;i++)await anon('POST','/login',{email:'x@x.kz',password:'z'});assert.equal((await anon('POST','/login',{email:'x@x.kz',password:'z'})).s,429);
});
test('requests from other sites are refused',async()=>{
  assert.equal((await sel('POST','/items',good,{origin:'https://evil.example'})).s,403);
  assert.equal((await sel('POST','/items',good,{'Content-Type':'text/plain'})).s,403);
});
test('listing rules and ownership',async()=>{
  assert.equal((await anon('POST','/items',good)).s,401);
  for(const x of [{price:499},{price:1.5},{price:'abc'},{price:null},{title:' '},{cat:'zzz'},{size:'99'},{photos:[]},{photos:['data:image/svg+xml;base64,AAAA']},{photos:['../../tabys.db']},{photos:Array(6).fill(JPG)}])assert.equal((await sel('POST','/items',{...good,...x})).s,400,JSON.stringify(x).slice(0,60));
  const id=await list(),it=(await anon('GET','/items/'+id)).item;
  const ph=await fetch(base+'/photos/'+it.photos[0]);assert.equal(ph.status,200);assert.equal(ph.headers.get('content-type'),'image/jpeg');
  assert.equal((await buy('PUT','/items/'+id,good)).s,404);assert.equal((await buy('DELETE','/items/'+id)).s,404);
  assert.equal((await sel('PUT','/items/'+id,{...good,price:9000,photos:[JPG,it.photos[0]]})).s,200);
  const e=(await anon('GET','/items/'+id)).item;assert.equal(e.price,9000);assert.equal(e.photos[1],it.photos[0]);
  await sel('PUT','/items/'+id,{...good,photos:[e.photos[0]]});assert.ok(!readdirSync(join(dir,'photos')).includes(it.photos[0]));
  await sel('DELETE','/items/'+id);assert.equal((await anon('GET','/items/'+id)).s,404);
});
test('search',async()=>{
  const id=await list({title:'ШЁЛКОВАЯ юбка 100%',cat:'skirt',price:7777});const f=async q=>(await anon('GET','/items?'+new URLSearchParams(q))).items.map(i=>i.id);
  assert.ok((await f({q:'шёлковая'})).includes(id));assert.ok((await f({q:'skirts zara'})).includes(id));assert.ok((await f({q:'100%'})).includes(id));assert.deepEqual(await f({q:'1_0%'}),[]);
  assert.ok((await f({cat:'skirt',max:'7777'})).includes(id));assert.deepEqual(await f({cat:'skirt',max:'7000'}),[]);assert.deepEqual(await f({q:"' OR 1=1 --"}),[]);
  for(let i=0;i<25;i++)await list({title:'Page item',cat:'bag'});const a=await f({cat:'bag'}),b=await f({cat:'bag',page:1});assert.equal(a.length,24);assert.equal(b.length,1);assert.ok(!a.includes(b[0]));
  await buy('POST',`/items/${id}/fav`,{on:true});assert.equal((await buy('GET','/items?fav=1')).total,1);await buy('POST',`/items/${id}/fav`,{on:false});assert.equal((await buy('GET','/items?fav=1')).total,0);
});
test('brand, price range and books',async()=>{
  const a=await list({brand:'Marc O’Polo',price:3000}),b=await list({brand:'MARC O’POLO',price:6000}),k=await list({cat:'book',size:'XL',who:'m',brand:'Author X',title:'Some book'}),f=async q=>(await anon('GET','/items?'+new URLSearchParams(q))).items.map(i=>i.id);
  assert.deepEqual((await f({brand:'marc o’polo'})).sort(),[a,b].sort());assert.deepEqual(await f({brand:'Marc O’Polo',min:3001}),[b]);assert.deepEqual(await f({brand:'Marc O’Polo',min:3000,max:3000}),[a]);
  const brands=(await anon('GET','/brands')).brands;assert.equal(brands.filter(x=>x.toLowerCase()==='marc o’polo').length,1);assert.ok(!brands.includes('Author X'));
  const i=(await anon('GET','/items/'+k)).item;assert.equal(i.size,'One size');assert.equal(i.who,'u');
});
test('following sellers',async()=>{
  const u='/users/'+sel.id;assert.equal((await anon('POST',u+'/follow',{on:true})).s,401);assert.equal((await sel('POST',u+'/follow',{on:true})).s,404);assert.equal((await buy('POST','/users/9999/follow',{on:true})).s,404);
  assert.equal((await buy('GET','/items?following=1')).total,0);await buy('POST',u+'/follow',{on:true});await buy('POST',u+'/follow',{on:true});
  const r=(await buy('GET',u)).user;assert.equal(r.followers,1);assert.equal(r.following,true);assert.equal((await oth('GET',u)).user.following,false);assert.ok((await buy('GET','/items?following=1')).total>0);assert.deepEqual((await buy('GET','/follows')).sellers.map(x=>x.id),[sel.id]);
  await buy('POST',u+'/follow',{on:false});assert.equal((await buy('GET','/items?following=1')).total,0);assert.equal((await anon('GET','/items?following=1')).total,0);
});
test('data from before the new name is kept',()=>{
  const d=mkdtempSync(join(tmpdir(),'tabys-old-'));const x=new DatabaseSync(join(d,'kiim.db'));x.exec('CREATE TABLE keep(a);INSERT INTO keep VALUES(7)');x.close();
  const y=openDb(d);assert.equal(y.prepare('SELECT a FROM keep').get().a,7);y.close();rmSync(d,{recursive:true});
});
test('chat, offers and the agreed price',async()=>{
  const id=await list(),c=(await buy('POST',`/items/${id}/chat`)).id;assert.equal((await buy('POST',`/items/${id}/chat`)).id,c);assert.equal((await sel('POST',`/items/${id}/chat`)).s,404);
  await buy('POST',`/chats/${c}/messages`,{text:'<b>hi</b>'});assert.equal((await sel('GET','/me')).user.unread,1);assert.equal((await oth('GET','/chats/'+c)).s,404);assert.equal((await oth('POST',`/chats/${c}/messages`,{text:'x'})).s,404);
  await sel('GET','/chats/'+c);assert.equal((await sel('GET','/me')).user.unread,0);
  assert.equal((await buy('POST',`/chats/${c}/offers`,{amount:10001})).s,400);
  const o1=(await buy('POST',`/chats/${c}/offers`,{amount:5000})).id,o2=(await sel('POST',`/chats/${c}/offers`,{amount:8000})).id;
  assert.equal((await sel('POST','/offers/'+o1,{accept:true})).s,409);assert.equal((await sel('POST','/offers/'+o2,{accept:true})).s,404);assert.equal((await oth('POST','/offers/'+o2,{accept:true})).s,404);
  assert.equal((await buy('POST','/offers/'+o2,{accept:true})).s,200);
  assert.equal((await buy('GET','/items/'+id)).item.yourPrice,8000);assert.equal((await oth('GET','/items/'+id)).item.yourPrice,10000);
  assert.equal((await order(oth,id,8000)).s,409);assert.equal((await order(buy,id,8000)).s,200);
});
test('order from payment to rating',async()=>{
  const id=await list();assert.equal((await order(sel,id)).s,400);assert.equal((await order(buy,id,1)).s,409);assert.equal((await order(buy,id,10000,{phone:'abc'})).s,400);
  const rs=await Promise.all([order(buy,id),order(oth,id)]);assert.deepEqual(rs.map(r=>r.s).sort(),[200,409]);
  const b=rs[0].s===200?buy:oth,x=b===buy?oth:buy,o=rs.find(r=>r.id).id,act=(u,a,t)=>u('POST',`/orders/${o}/${a}`,{text:t});
  assert.equal((await x('GET','/orders/'+o)).s,404);assert.equal((await sel('PUT','/items/'+id,good)).s,409);assert.equal((await sel('DELETE','/items/'+id)).s,409);
  assert.equal((await act(b,'ship')).s,409);assert.equal((await act(b,'confirm')).s,409);assert.equal((await act(b,'constructor')).s,404);assert.equal((await act(adm,'cancel')).s,409);
  assert.equal((await act(sel,'ship','KZ1')).s,200);assert.equal((await act(b,'cancel')).s,409);assert.equal((await act(sel,'receive')).s,409);
  assert.equal((await act(b,'receive')).s,200);assert.equal((await act(sel,'confirm')).s,409);assert.equal((await b('POST',`/orders/${o}/rate`,{rating:5})).s,409);
  assert.equal((await act(b,'confirm')).s,200);assert.equal((await b('POST',`/orders/${o}/rate`,{rating:6})).s,400);assert.equal((await b('POST',`/orders/${o}/rate`,{rating:4,text:'ok'})).s,200);assert.equal((await b('POST',`/orders/${o}/rate`,{rating:1})).s,409);
  const u=await anon('GET','/users/'+sel.id);assert.equal(u.user.avg,4);assert.equal(u.user.email,undefined);
});
test('cancel, problem and refund',async()=>{
  const id=await list();let o=(await order(buy,id)).id;await buy('POST',`/orders/${o}/cancel`);assert.equal((await anon('GET','/items/'+id)).item.status,'active');
  o=(await order(buy,id)).id;await sel('POST',`/orders/${o}/ship`);assert.equal((await buy('POST',`/orders/${o}/problem`,{text:''})).s,400);assert.equal((await buy('POST',`/orders/${o}/problem`,{text:'torn'})).s,200);
  assert.ok((await adm('GET','/admin')).orders.some(x=>x.id===o));assert.equal((await adm('POST',`/orders/${o}/refund`)).s,200);
  assert.equal((await anon('GET','/items/'+id)).s,404);assert.equal((await buy('GET','/items/'+id)).item.status,'hidden');
  await sel('PUT','/items/'+id,{...good,photos:(await sel('GET','/items/'+id)).item.photos});assert.equal((await anon('GET','/items/'+id)).item.status,'active');
});
test('TABYS earns its percent only on completed sales',async()=>{
  const before=(await adm('GET','/admin')),id=await list({price:9990}),o=(await order(buy,id,9990)).id,fee=share(9990,BUYER_PCT),com=share(9990,SELLER_PCT);
  const r=(await sel('GET','/orders/'+o)).order;assert.equal(r.fee,fee);assert.equal(r.commission,com);
  let a=await adm('GET','/admin');assert.equal(a.waiting-before.waiting,fee+com);assert.deepEqual(a.earned,before.earned);
  await sel('POST',`/orders/${o}/ship`);await buy('POST',`/orders/${o}/receive`);await buy('POST',`/orders/${o}/confirm`);
  a=await adm('GET','/admin');assert.equal(a.waiting,before.waiting);assert.equal(a.earned.sales,before.earned.sales+1);assert.equal(a.earned.buyers-before.earned.buyers,fee);assert.equal(a.earned.sellers-before.earned.sellers,com);
  const c=(await order(oth,await list())).id;await oth('POST',`/orders/${c}/cancel`);assert.deepEqual((await adm('GET','/admin')).earned,a.earned);
});
test('seller balance and withdrawals',async()=>{
  const s=await join_('Walletseller'),w=()=>s('GET','/wallet'),out=(amount,key='key-'+Math.random(),card='1234')=>s('POST','/withdrawals',{amount,card,key});
  const id=(await s('POST','/items',good)).id,net=10000-share(10000,SELLER_PCT),o=(await order(buy,id)).id;
  assert.equal((await w()).balance,0);assert.equal((await w()).pending,net);assert.equal((await out(100)).s,409);
  await s('POST',`/orders/${o}/ship`);await buy('POST',`/orders/${o}/receive`);assert.equal((await out(100)).s,409);await buy('POST',`/orders/${o}/confirm`);
  assert.equal((await w()).balance,net);assert.equal((await w()).pending,0);const owed=(await adm('GET','/admin')).owed;
  for(const a of [0,-500,99,1.5,'x',null])assert.equal((await out(a)).s,400);assert.equal((await out(net+1)).s,409);
  for(const c of ['123','12345','abcd','4400123412341234'])assert.equal((await out(100,undefined,c)).s,400);
  const a=await out(1000,'same-key-1'),b=await out(1000,'same-key-1');assert.equal(a.s,200);assert.equal(a.id,b.id);assert.equal((await w()).balance,net-1000);
  const rs=await Promise.all([out(net-1000),out(net-1000),out(net-1000)]);assert.deepEqual(rs.map(r=>r.s).sort(),[200,409,409]);
  const z=await w();assert.equal(z.balance,0);assert.equal(z.withdrawals.length,2);assert.equal((await adm('GET','/admin')).owed,owed-net);
  db.prepare("UPDATE withdrawals SET status='failed' WHERE id=?").run(a.id);assert.equal((await w()).balance,1000);
  assert.equal((await oth('GET','/wallet')).withdrawals.length,0);assert.equal((await anon('GET','/wallet')).s,401);
});
test('an older database gets the seller fee column',()=>{
  const d=mkdtempSync(join(tmpdir(),'tabys-old-'));openDb(d).close();let x=new DatabaseSync(join(d,'tabys.db'));x.exec('ALTER TABLE orders DROP COLUMN commission');x.close();
  x=openDb(d);assert.equal(x.prepare('SELECT count(commission) n FROM orders').get().n,0);x.close();openDb(d).close();rmSync(d,{recursive:true});
});
test('reports and moderation',async()=>{
  const id=await list();assert.equal((await buy('POST',`/items/${id}/report`,{text:'fake'})).s,200);assert.equal((await buy('GET','/admin')).s,404);
  const r=(await adm('GET','/admin')).reports.find(r=>r.item.id===id);assert.equal((await adm('POST','/admin/reports/'+r.id,{remove:true})).s,200);assert.equal((await anon('GET','/items/'+id)).s,404);
});
test('files outside the public folder stay private',async()=>{
  for(const p of ['/..%2fserver.js','/%2e%2e/tabys.db','/photos/..%2ftabys.db','/%00','/%','/nope','//'])assert.equal((await fetch(base+p)).status,404,p);
  const h=await fetch(base+'/');assert.equal(h.status,200);assert.match(h.headers.get('content-security-policy'),/default-src 'self'/);
});
