import http from 'node:http';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {join,extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb} from './db.js';
import {CATS,WHO,COND,CITY,SIZES,SHIP,BUYER_PCT,SELLER_PCT,share,MIN_PRICE,MAX_PRICE,MIN_OFFER,MIN_WITHDRAW,MAX_PHOTOS} from './public/shared.js';

const ROOT=fileURLToPath(new URL('.',import.meta.url)),PUB=join(ROOT,'public');
const DAY=864e5,SESSION=30*DAY,PAGE=24,MAX_BODY=12e6,MAX_PHOTO=2e6;
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json'};
const CSP="default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

class Fail extends Error{constructor(code,en,ru){super(en);this.code=code;this.msg=[en,ru]}}
const fail=(code,en,ru)=>{throw new Fail(code,en,ru)};
const notFound=()=>fail(404,'Not found','Не найдено');
const sha=s=>createHash('sha256').update(s).digest('hex');
const kdf=promisify(scrypt);
export async function hashPass(p){const salt=randomBytes(16).toString('hex');return salt+':'+(await kdf(p,salt,64)).toString('hex')}
async function checkPass(p,stored){const [salt,h]=stored.split(':');return timingSafeEqual(Buffer.from(h,'hex'),await kdf(p,salt,64))}
export const searchText=(title,brand,cat)=>[title,brand,...CATS[cat]].join(' ').toLowerCase();

export function createApp({dataDir=join(ROOT,'data'),demo=false,trustProxy=false}={}){
  const db=openDb(dataDir),cache=new Map();
  const st=q=>{let s=cache.get(q);if(!s)cache.set(q,s=db.prepare(q));return s};
  const one=(q,...a)=>st(q).get(...a),many=(q,...a)=>st(q).all(...a),run=(q,...a)=>st(q).run(...a);
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};

  // --- input checks
  const str=(v,max,min,en,ru)=>{const s=typeof v==='string'?v.trim():'';if(s.length<min||s.length>max)fail(400,en,ru);return s};
  const int=(v,min,max,en,ru)=>{const n=typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;if(!Number.isInteger(n)||n<min||n>max)fail(400,en,ru);return n};
  const pick=(v,o)=>typeof v==='string'&&Object.hasOwn(o,v)?v:fail(400,'Choose a value from the list','Выберите значение из списка');

  // --- simple in-memory limits
  const hits=new Map();
  const limit=(key,max,ms)=>{const now=Date.now(),h=hits.get(key);if(!h||h.until<now){if(hits.size>20000)for(const [k,v] of hits)if(v.until<now)hits.delete(k);hits.set(key,{n:1,until:now+ms});return}
    if(++h.n>max)fail(429,'Too many attempts. Try again later.','Слишком много попыток. Попробуйте позже.')};

  // --- shapes sent to the browser
  const ITEM=`SELECT i.*,u.name seller_name FROM items i JOIN users u ON u.id=i.seller`;
  const itemOut=(i,me)=>({id:i.id,title:i.title,note:i.note,brand:i.brand,cat:i.cat,who:i.who,size:i.size,cond:i.cond,city:i.city,price:i.price,status:i.status,photos:JSON.parse(i.photos),art:i.art?JSON.parse(i.art):null,seller:{id:i.seller,name:i.seller_name},fav:!!me&&!!one('SELECT 1 x FROM favs WHERE user=? AND item=?',me.id,i.id)});
  const getItem=id=>one(ITEM+' WHERE i.id=?',id)||notFound();
  const visible=(i,me)=>{if(i.status==='removed')return false;if(i.status==='active'||me&&(me.id===i.seller||me.admin))return true;return i.status==='sold'||!!me&&!!one('SELECT 1 x FROM orders WHERE item=? AND buyer=?',i.id,me.id)};
  const rating=id=>one('SELECT count(*) sales,avg(rating) avg,count(rating) reviews FROM orders WHERE seller=? AND status=\'completed\'',id);
  const agreed=(item,buyer)=>one(`SELECT m.amount FROM msgs m JOIN chats c ON c.id=m.chat WHERE c.item=? AND c.buyer=? AND m.kind='offer' AND m.state='accepted' ORDER BY m.id DESC LIMIT 1`,item,buyer)?.amount;
  const priceFor=(i,me)=>me?Math.min(i.price,agreed(i.id,me.id)??i.price):i.price;
  const unread=me=>one(`SELECT count(*) n FROM msgs m JOIN chats c ON c.id=m.chat JOIN items i ON i.id=c.item WHERE m.sender<>?1 AND ((c.buyer=?1 AND m.id>c.buyer_read) OR (i.seller=?1 AND m.id>c.seller_read))`,me.id).n;
  const meOut=me=>me?{id:me.id,name:me.name,email:me.email,city:me.city,admin:!!me.admin,unread:unread(me)}:null;

  // --- chats
  const chatId=(item,buyer)=>{run('INSERT OR IGNORE INTO chats(item,buyer) VALUES(?,?)',item,buyer);return one('SELECT id FROM chats WHERE item=? AND buyer=?',item,buyer).id};
  const post=(chat,sender,kind,text,amount=null,state=null)=>Number(run('INSERT INTO msgs(chat,sender,kind,text,amount,state,created) VALUES(?,?,?,?,?,?,?)',chat,sender,kind,text,amount,state,Date.now()).lastInsertRowid);
  const getChat=(id,me)=>{const c=one('SELECT c.*,i.seller FROM chats c JOIN items i ON i.id=c.item WHERE c.id=?',id);if(!c||(c.buyer!==me.id&&c.seller!==me.id))notFound();return c};
  const userName=id=>({id,name:one('SELECT name FROM users WHERE id=?',id).name});

  // --- photos: stored as separate files, named at random
  async function savePhotos(list,old=[]){
    if(!Array.isArray(list)||!list.length||list.length>MAX_PHOTOS)fail(400,`Add 1 to ${MAX_PHOTOS} photos`,`Добавьте от 1 до ${MAX_PHOTOS} фото`);
    const parsed=list.map(p=>{if(typeof p==='string'&&old.includes(p))return p;
      const m=typeof p==='string'&&/^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(p),b=m&&Buffer.from(m[1],'base64');
      if(!b||b.length>MAX_PHOTO||b.length<4||b[0]!==0xff||b[1]!==0xd8||b[2]!==0xff)fail(400,'This photo cannot be used','Это фото не подходит');return b});
    const names=[];for(const p of parsed){if(typeof p==='string'){if(!names.includes(p))names.push(p);continue}const n=randomBytes(16).toString('hex')+'.jpg';await writeFile(join(dataDir,'photos',n),p);names.push(n)}
    return names}
  const dropPhotos=names=>Promise.all(names.map(n=>unlink(join(dataDir,'photos',n)).catch(()=>{})));
  // Books have no size and are for everyone.
  const readItem=b=>{if(b.cat==='book')b={...b,size:'One size',who:'u'};return {title:str(b.title,70,3,'Write a title of 3 to 70 characters','Название: от 3 до 70 символов'),note:str(b.note??'',600,0,'The description is too long','Описание слишком длинное'),brand:str(b.brand??'',40,0,'The brand name is too long','Название бренда слишком длинное'),cat:pick(b.cat,CATS),who:pick(b.who,WHO),size:SIZES.includes(b.size)?b.size:fail(400,'Choose a size','Выберите размер'),cond:pick(b.cond,COND),city:pick(b.city,CITY),price:int(b.price,MIN_PRICE,MAX_PRICE,'Price must be a whole number from 500 to 5 000 000 ₸','Цена: целое число от 500 до 5 000 000 ₸')}};

  // --- orders. Each action: who may do it, from which status, to which status
  const STEP={ship:[['seller'],['paid'],'shipped'],cancel:[['buyer','seller'],['paid'],'cancelled'],receive:[['buyer'],['shipped'],'delivered'],confirm:[['buyer','admin'],['delivered','problem'],'completed'],problem:[['buyer'],['shipped','delivered'],'problem'],refund:[['seller','admin'],['problem'],'refunded']};
  const roles=(o,me)=>[o.buyer===me.id&&'buyer',o.seller===me.id&&'seller',me.admin&&'admin'].filter(Boolean);
  // A person who is only an admin may act on an order only while it has a problem.
  const canDo=(o,me,a)=>{const [who,from]=STEP[a],r=roles(o,me);return from.includes(o.status)&&who.some(w=>r.includes(w)&&(w!=='admin'||o.status==='problem'))};
  const getOrder=(id,me)=>{const o=one('SELECT * FROM orders WHERE id=?',id);if(!o||!roles(o,me).length)notFound();return o};
  const orderOut=(o,me)=>({id:o.id,price:o.price,ship:o.ship,shipCost:o.ship_cost,fee:o.fee,commission:o.commission,name:o.name,phone:o.phone,address:o.address,track:o.track,problem:o.problem,status:o.status,rating:o.rating,review:o.review,created:o.created,role:roles(o,me)[0],buyer:userName(o.buyer),seller:userName(o.seller),item:itemOut(getItem(o.item),me),can:Object.keys(STEP).filter(a=>canDo(o,me,a)),canRate:o.buyer===me.id&&o.status==='completed'&&o.rating==null});

  const session=(res,ctx,user)=>{const t=randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE expires<?',Date.now());run('INSERT INTO sessions VALUES(?,?,?)',sha(t),user,Date.now()+SESSION);
    res.setHeader('Set-Cookie',`tabys=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION/1000}${ctx.https?'; Secure':''}`)};
  const list=(rows,me)=>rows.map(i=>itemOut(i,me));

  // --- routes: [method, pattern, access, handler]
  const R=[];const on=(m,p,access,h)=>R.push([m,new RegExp('^/api'+p.replace(/:id/g,'(\\d{1,15})').replace(/:act/g,'([a-z]+)')+'$'),access,h]);

  on('GET','/me','any',({me})=>({user:meOut(me),demo}));
  on('POST','/register','any',async({body:b,ip,res,ctx})=>{limit('reg:'+ip,20,36e5);
    const email=str(b.email,120,5,'Enter your email','Введите email').toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Check the email address','Проверьте адрес email');
    const name=str(b.name,40,2,'Enter your name','Введите имя'),city=pick(b.city,CITY);
    if(typeof b.password!=='string'||b.password.length<8||b.password.length>200)fail(400,'Password: at least 8 characters','Пароль: не меньше 8 символов');
    const taken=()=>fail(409,'This email already has an account. Log in instead.','С этим email уже есть аккаунт. Войдите.');
    if(one('SELECT 1 x FROM users WHERE email=?',email))taken();
    const pass=await hashPass(b.password);if(one('SELECT 1 x FROM users WHERE email=?',email))taken();
    const id=Number(run('INSERT INTO users(email,name,city,pass,created) VALUES(?,?,?,?,?)',email,name,city,pass,Date.now()).lastInsertRowid);session(res,ctx,id);return {user:meOut(one('SELECT * FROM users WHERE id=?',id))}});
  const dummy=hashPass(randomBytes(8).toString('hex'));
  on('POST','/login','any',async({body:b,ip,res,ctx})=>{const email=String(b.email??'').trim().toLowerCase().slice(0,120),key='login:'+ip+':'+email;limit(key,10,9e5);limit('loginip:'+ip,100,9e5);
    const u=one('SELECT * FROM users WHERE email=?',email),ok=await checkPass(String(b.password??'').slice(0,200),u?u.pass:await dummy);
    if(!u||!ok)fail(401,'Wrong email or password','Неверный email или пароль');hits.delete(key);session(res,ctx,u.id);return {user:meOut(u)}});
  on('POST','/logout','user',({token,res})=>{run('DELETE FROM sessions WHERE hash=?',sha(token));res.setHeader('Set-Cookie','tabys=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');return {}});
  on('PUT','/me','user',({me,body:b})=>{run('UPDATE users SET name=?,city=? WHERE id=?',str(b.name,40,2,'Enter your name','Введите имя'),pick(b.city,CITY),me.id);return {user:meOut(one('SELECT * FROM users WHERE id=?',me.id))}});

  on('GET','/items','any',({me,q})=>{const w=["i.status='active'"],a=[];
    for(const word of (q.get('q')||'').toLowerCase().trim().slice(0,100).split(/\s+/).filter(Boolean)){w.push("i.search LIKE ? ESCAPE '\\'");a.push('%'+word.replace(/[\\%_]/g,'\\$&')+'%')}
    for(const k of ['cat','who','size','city'])if(q.get(k)){w.push(`i.${k}=?`);a.push(q.get(k))}
    if(q.get('brand')){w.push('i.brand=? COLLATE NOCASE');a.push(q.get('brand').slice(0,40))}
    const min=Number(q.get('min'));if(min>0){w.push('i.price>=?');a.push(min)}
    if(q.get('following')){if(!me)return {items:[],total:0};w.push('i.seller IN(SELECT seller FROM follows WHERE user=?)');a.push(me.id)}
    const max=Number(q.get('max'));if(max>0){w.push('i.price<=?');a.push(max)}
    if(q.get('fav')){if(!me)return {items:[],total:0};w[0]="i.status IN('active','sold')";w.push('i.id IN(SELECT item FROM favs WHERE user=?)');a.push(me.id)}
    const sort={low:'i.price,i.id DESC',high:'i.price DESC,i.id DESC'}[q.get('sort')]||'i.id DESC',page=Math.min(1e6,Math.max(0,Math.trunc(Number(q.get('page')))||0)),where=' WHERE '+w.join(' AND ');
    return {total:db.prepare('SELECT count(*) n FROM items i'+where).get(...a).n,items:list(db.prepare(`${ITEM}${where} ORDER BY ${sort} LIMIT ${PAGE} OFFSET ${page*PAGE}`).all(...a),me)}});
  on('GET','/brands','any',()=>({brands:many("SELECT brand FROM items WHERE status='active' AND brand<>'' AND cat<>'book' GROUP BY brand COLLATE NOCASE ORDER BY count(*) DESC,brand LIMIT 100").map(b=>b.brand).sort((a,b)=>a.localeCompare(b))}));
  on('GET','/follows','user',({me})=>({sellers:many('SELECT u.id,u.name FROM follows f JOIN users u ON u.id=f.seller WHERE f.user=? ORDER BY u.name LIMIT 500',me.id)}));
  on('POST','/users/:id/follow','user',({me,p,body})=>{if(p[0]===me.id||!one('SELECT 1 x FROM users WHERE id=?',p[0]))notFound();if(body.on)run('INSERT OR IGNORE INTO follows VALUES(?,?)',me.id,p[0]);else run('DELETE FROM follows WHERE user=? AND seller=?',me.id,p[0]);return {}});
  on('GET','/items/:id','any',({me,p})=>{const i=getItem(p[0]);if(!visible(i,me))notFound();const r=rating(i.seller);
    return {item:{...itemOut(i,me),yourPrice:priceFor(i,me),rating:r.avg,reviews:r.reviews,order:me?one("SELECT id FROM orders WHERE item=?1 AND (buyer=?2 OR seller=?2) AND status<>'cancelled' ORDER BY id DESC LIMIT 1",i.id,me.id)?.id:undefined},similar:list(many(ITEM+" WHERE i.status='active' AND i.id<>? ORDER BY (i.cat=?)*2+(i.who=?) DESC,i.id DESC LIMIT 4",i.id,i.cat,i.who),me)}});
  on('POST','/items','user',async({me,body})=>{limit('item:'+me.id,60,DAY);const d=readItem(body),ph=await savePhotos(body.photos);
    return {id:Number(run('INSERT INTO items(seller,title,note,brand,cat,who,size,cond,city,price,photos,search,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',me.id,d.title,d.note,d.brand,d.cat,d.who,d.size,d.cond,d.city,d.price,JSON.stringify(ph),searchText(d.title,d.brand,d.cat),Date.now()).lastInsertRowid)}});
  const mine=(id,me)=>{const i=getItem(id);if(i.seller!==me.id||i.status==='removed')notFound();if(i.status==='sold')fail(409,'This item is already sold','Вещь уже продана');return i};
  on('PUT','/items/:id','user',async({me,p,body})=>{const i=mine(p[0],me),d=readItem(body),old=JSON.parse(i.photos);
    const ph=i.art&&Array.isArray(body.photos)&&!body.photos.length?[]:await savePhotos(body.photos,old),fresh=ph.filter(n=>!old.includes(n));
    // The item may have been sold while the photos were being written.
    const done=run("UPDATE items SET title=?,note=?,brand=?,cat=?,who=?,size=?,cond=?,city=?,price=?,photos=?,search=?,status='active' WHERE id=? AND status IN('active','hidden')",d.title,d.note,d.brand,d.cat,d.who,d.size,d.cond,d.city,d.price,JSON.stringify(ph),searchText(d.title,d.brand,d.cat),i.id).changes;
    if(!done){await dropPhotos(fresh);fail(409,'This item is already sold','Вещь уже продана')}
    await dropPhotos(old.filter(n=>!ph.includes(n)));return {id:i.id}});
  on('DELETE','/items/:id','user',({me,p})=>{const i=mine(p[0],me);run("UPDATE items SET status='removed' WHERE id=?",i.id);return {}});
  on('POST','/items/:id/fav','user',({me,p,body})=>{const i=getItem(p[0]);if(body.on){if(!visible(i,me))notFound();run('INSERT OR IGNORE INTO favs VALUES(?,?)',me.id,i.id)}else run('DELETE FROM favs WHERE user=? AND item=?',me.id,i.id);return {}});
  on('POST','/items/:id/report','user',({me,p,body})=>{const i=getItem(p[0]);if(!visible(i,me)||i.seller===me.id)notFound();run('INSERT INTO reports(item,user,reason,created) VALUES(?,?,?,?) ON CONFLICT(item,user) DO UPDATE SET reason=excluded.reason,open=1',i.id,me.id,str(body.text,500,3,'Describe the problem','Опишите проблему'),Date.now());return {}});
  on('POST','/items/:id/chat','user',({me,p})=>{const i=getItem(p[0]);if(!visible(i,me)||i.seller===me.id)notFound();return {id:chatId(i.id,me.id)}});

  on('GET','/chats','user',({me})=>({chats:many(`SELECT c.*,i.seller,m.kind,m.text,m.amount,m.state,m.sender,m.id mid FROM chats c JOIN items i ON i.id=c.item JOIN msgs m ON m.id=(SELECT max(id) FROM msgs WHERE chat=c.id) WHERE c.buyer=?1 OR i.seller=?1 ORDER BY m.id DESC LIMIT 200`,me.id).map(c=>({id:c.id,other:userName(c.buyer===me.id?c.seller:c.buyer),item:itemOut(getItem(c.item),me),last:{kind:c.kind,text:c.text,amount:c.amount,state:c.state,mine:c.sender===me.id},unread:c.sender!==me.id&&c.mid>(c.buyer===me.id?c.buyer_read:c.seller_read)}))}));
  on('GET','/chats/:id','user',({me,p})=>{const c=getChat(p[0],me),buyer=c.buyer===me.id,msgs=many('SELECT * FROM (SELECT * FROM msgs WHERE chat=? ORDER BY id DESC LIMIT 300) ORDER BY id',c.id),last=msgs.at(-1)?.id||0;
    run(`UPDATE chats SET ${buyer?'buyer_read':'seller_read'}=? WHERE id=?`,last,c.id);const i=getItem(c.item);
    return {id:c.id,role:buyer?'buyer':'seller',other:userName(buyer?c.seller:c.buyer),item:itemOut(i,me),yourPrice:priceFor(i,{id:c.buyer}),order:one("SELECT id FROM orders WHERE item=? AND buyer=? AND status<>'cancelled' ORDER BY id DESC LIMIT 1",i.id,c.buyer)?.id,msgs:msgs.map(m=>({id:m.id,kind:m.kind,text:m.text,amount:m.amount,state:m.state,mine:m.sender===me.id}))}});
  on('POST','/chats/:id/messages','user',({me,p,body})=>{limit('msg:'+me.id,60,6e4);const c=getChat(p[0],me);return {id:post(c.id,me.id,'text',str(body.text,500,1,'Write a message of up to 500 characters','Напишите сообщение до 500 символов'))}});
  on('POST','/chats/:id/offers','user',({me,p,body})=>{limit('msg:'+me.id,60,6e4);const c=getChat(p[0],me),i=getItem(c.item);if(i.status!=='active')fail(409,'This item is no longer for sale','Вещь больше не продаётся');
    const n=int(body.amount,MIN_OFFER,i.price,`Offer from ${MIN_OFFER} ₸ up to the listed price`,`Предложите от ${MIN_OFFER} ₸ до цены в объявлении`);
    return tx(()=>{run("UPDATE msgs SET state='replaced' WHERE chat=? AND kind='offer' AND state='pending'",c.id);return {id:post(c.id,me.id,'offer','',n,'pending')}})});
  on('POST','/offers/:id','user',({me,p,body})=>{const m=one("SELECT * FROM msgs WHERE id=? AND kind='offer'",p[0])||notFound(),c=getChat(m.chat,me);if(m.sender===me.id)notFound();if(m.state!=='pending')fail(409,'This offer is no longer open','Это предложение уже неактуально');
    if(body.accept&&getItem(c.item).status!=='active')fail(409,'This item is no longer for sale','Вещь больше не продаётся');run('UPDATE msgs SET state=? WHERE id=?',body.accept?'accepted':'declined',m.id);
    // Lets the person who made the offer see a new message.
    post(c.id,me.id,'answer',body.accept?'accepted':'declined',m.amount);return {}});

  on('POST','/items/:id/order','user',({me,p,body:b})=>{const ship=pick(b.ship,SHIP),name=str(b.name,80,2,'Enter the name of the person receiving the parcel','Введите имя получателя'),phone=str(b.phone,25,1,'Enter a phone number','Введите номер телефона'),address=str(b.address,200,5,'Enter the city and address','Введите город и адрес');
    if(!/^\+?[\d\s()-]+$/.test(phone)||phone.replace(/\D/g,'').length<10||phone.replace(/\D/g,'').length>15)fail(400,'Check the phone number','Проверьте номер телефона');
    return tx(()=>{const i=getItem(p[0]);if(i.seller===me.id)fail(400,'This is your own item','Это ваша вещь');if(i.status!=='active')fail(409,'Sorry, this item is no longer for sale','Вещь больше не продаётся');
      const price=priceFor(i,me),fee=share(price,BUYER_PCT);if(Number(b.total)!==price+SHIP[ship]+fee)fail(409,'The price has changed. Check the new total.','Цена изменилась. Проверьте новую сумму.');
      run("UPDATE items SET status='sold' WHERE id=?",i.id);
      const id=Number(run("INSERT INTO orders(item,buyer,seller,price,ship,ship_cost,fee,commission,name,phone,address,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,'paid',?)",i.id,me.id,i.seller,price,ship,SHIP[ship],fee,share(price,SELLER_PCT),name,phone,address,Date.now()).lastInsertRowid);
      const c=chatId(i.id,me.id);run("UPDATE msgs SET state='replaced' WHERE chat IN(SELECT id FROM chats WHERE item=?) AND kind='offer' AND state='pending'",i.id);post(c,me.id,'order','paid',id);return {id}})});
  on('GET','/orders','user',({me})=>({orders:many('SELECT * FROM orders WHERE buyer=?1 OR seller=?1 ORDER BY id DESC LIMIT 200',me.id).map(o=>orderOut(o,me))}));
  on('GET','/orders/:id','user',({me,p})=>({order:orderOut(getOrder(p[0],me),me)}));
  on('POST','/orders/:id/rate','user',({me,p,body})=>{const o=getOrder(p[0],me);if(!(o.buyer===me.id&&o.status==='completed'&&o.rating==null))fail(409,'This order cannot be rated','Этот заказ нельзя оценить');run('UPDATE orders SET rating=?,review=? WHERE id=?',int(body.rating,1,5,'Choose 1 to 5 stars','Поставьте от 1 до 5 звёзд'),str(body.text??'',500,0,'The review is too long','Отзыв слишком длинный'),o.id);return {}});
  on('POST','/orders/:id/:act','user',({me,p:[id,act],body})=>tx(()=>{if(!Object.hasOwn(STEP,act))notFound();const o=getOrder(id,me);if(!canDo(o,me,act))fail(409,'The order has already changed. Refresh the page.','Заказ уже изменился. Обновите страницу.');
    const to=STEP[act][2],track=act==='ship'?str(body.text??'',60,0,'The tracking number is too long','Трек-номер слишком длинный'):o.track,problem=act==='problem'?str(body.text,500,3,'Describe the problem','Опишите проблему'):o.problem;
    run('UPDATE orders SET status=?,track=?,problem=? WHERE id=?',to,track,problem,o.id);
    if(to==='cancelled')run("UPDATE items SET status='active' WHERE id=? AND status='sold'",o.item);
    if(to==='refunded')run("UPDATE items SET status='hidden' WHERE id=? AND status='sold'",o.item);
    // An admin is not part of the chat, so the message is posted for the side that gains.
    const from=me.id===o.buyer||me.id===o.seller?me.id:to==='refunded'?o.seller:o.buyer;post(chatId(o.item,o.buyer),from,'order',to,o.id);return {}}));

  // --- seller balance. TEST MODE: a withdrawal is marked as sent and no money moves.
  // With a payment provider: save it as 'processing', ask the provider to pay, then set 'sent' or 'failed' from its answer.
  const sum=(q,...a)=>one(q,...a).n;
  const balance=id=>sum("SELECT coalesce(sum(price-commission),0) n FROM orders WHERE seller=? AND status='completed'",id)-sum("SELECT coalesce(sum(amount),0) n FROM withdrawals WHERE user=? AND status<>'failed'",id);
  on('GET','/wallet','user',({me})=>({balance:balance(me.id),pending:sum("SELECT coalesce(sum(price-commission),0) n FROM orders WHERE seller=? AND status IN('paid','shipped','delivered','problem')",me.id),
    sales:many("SELECT o.id,i.title,o.price-o.commission amount FROM orders o JOIN items i ON i.id=o.item WHERE o.seller=? AND o.status='completed' ORDER BY o.id DESC LIMIT 100",me.id),withdrawals:many('SELECT id,amount,card,status,created FROM withdrawals WHERE user=? ORDER BY id DESC LIMIT 100',me.id)}));
  on('POST','/withdrawals','user',({me,body})=>{limit('out:'+me.id,20,36e5);const card=str(body.card,4,4,'Enter the last 4 digits of the card','Введите последние 4 цифры карты');if(!/^\d{4}$/.test(card))fail(400,'Enter the last 4 digits of the card','Введите последние 4 цифры карты');const key=str(body.key,64,8,'Bad request','Неверный запрос');
    return tx(()=>{const old=one('SELECT id FROM withdrawals WHERE user=? AND key=?',me.id,key);if(old)return old;const have=balance(me.id),n=int(body.amount,MIN_WITHDRAW,MAX_PRICE*1000,`The smallest withdrawal is ${MIN_WITHDRAW} ₸`,`Минимальная сумма вывода: ${MIN_WITHDRAW} ₸`);if(n>have)fail(409,'There is not enough money in your balance','На балансе недостаточно денег');
      return {id:Number(run("INSERT INTO withdrawals(user,amount,card,status,key,created) VALUES(?,?,?,'sent',?,?)",me.id,n,card,key,Date.now()).lastInsertRowid)}})});

  on('GET','/users/:id','any',({me,p})=>{const u=one('SELECT id,name,city,created FROM users WHERE id=?',p[0])||notFound(),own=me?.id===u.id;
    return {user:{...u,...rating(u.id),followers:one('SELECT count(*) n FROM follows WHERE seller=?',u.id).n,following:!!me&&!!one('SELECT 1 x FROM follows WHERE user=? AND seller=?',me.id,u.id)},items:list(many(`${ITEM} WHERE i.seller=? AND i.status IN(${own?"'active','sold','hidden'":"'active'"}) ORDER BY i.id DESC LIMIT 200`,u.id),me),reviews:many("SELECT o.rating,o.review,b.name FROM orders o JOIN users b ON b.id=o.buyer WHERE o.seller=? AND o.rating IS NOT NULL ORDER BY o.id DESC LIMIT 50",u.id)}});

  on('GET','/admin','admin',({me})=>({earned:one("SELECT count(*) sales,coalesce(sum(fee),0) buyers,coalesce(sum(commission),0) sellers FROM orders WHERE status='completed'"),waiting:one("SELECT coalesce(sum(fee+commission),0) n FROM orders WHERE status IN('paid','shipped','delivered','problem')").n,owed:sum("SELECT coalesce(sum(price-commission),0) n FROM orders WHERE status='completed'")-sum("SELECT coalesce(sum(amount),0) n FROM withdrawals WHERE status<>'failed'"),reports:many('SELECT r.id,r.reason,r.item,u.name FROM reports r JOIN users u ON u.id=r.user WHERE r.open=1 ORDER BY r.id LIMIT 200').map(r=>({...r,item:itemOut(getItem(r.item),me)})),orders:many("SELECT * FROM orders WHERE status='problem' ORDER BY id LIMIT 200").map(o=>orderOut(o,me))}));
  on('POST','/admin/reports/:id','admin',({p,body})=>{const r=one('SELECT * FROM reports WHERE id=?',p[0])||notFound();tx(()=>{if(body.remove){run("UPDATE items SET status='removed' WHERE id=? AND status<>'sold'",r.item);run('UPDATE reports SET open=0 WHERE item=?',r.item)}else run('UPDATE reports SET open=0 WHERE id=?',r.id)});return {}});

  // --- http
  const readBody=req=>new Promise((ok,no)=>{const parts=[];let n=0,over=false;req.on('data',c=>{n+=c.length;if(n>MAX_BODY)over=true;else parts.push(c)});req.on('error',no);
    req.on('end',()=>{try{if(over)fail(413,'The photos are too large','Фото слишком большие');const b=JSON.parse(Buffer.concat(parts).toString()||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw 0;ok(b)}catch(e){no(e instanceof Fail?e:new Fail(400,'Bad request','Неверный запрос'))}})});
  const reply=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
  async function file(res,base,name,cacheFor,head){const f=resolve(base,name);if(!f.startsWith(resolve(base)+sep)||!TYPES[extname(f)])return notFound();
    const data=await readFile(f).catch(notFound);res.writeHead(200,{'Content-Type':TYPES[extname(f)],'Cache-Control':cacheFor,'Content-Length':data.length});res.end(head?undefined:data)}

  const server=http.createServer(async(req,res)=>{
    res.setHeader('Content-Security-Policy',CSP);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');
    try{
      if(!req.url.startsWith('/')||!URL.canParse('http://x'+req.url))notFound();const url=new URL('http://x'+req.url),path=url.pathname,ctx={https:trustProxy&&req.headers['x-forwarded-proto']==='https'};
      if(!path.startsWith('/api/')){if(req.method!=='GET'&&req.method!=='HEAD')return notFound();const head=req.method==='HEAD';
        const ph=/^\/photos\/([0-9a-f]{32}\.jpg)$/.exec(path);if(ph)return await file(res,join(dataDir,'photos'),ph[1],'public, max-age=31536000, immutable',head);
        let name;try{name=decodeURIComponent(path).slice(1)}catch{return notFound()}if(name.includes('\0'))return notFound();
        return await file(res,PUB,name||'index.html','no-cache',head)}
      if(req.method!=='GET'){let from=null;try{from=req.headers.origin&&new URL(req.headers.origin).host}catch{from='?'}
        if(from&&from!==req.headers.host||!(req.headers['content-type']||'').startsWith('application/json'))fail(403,'Request refused','Запрос отклонён')}
      const token=/(?:^|;\s*)tabys=([0-9a-f]{64})/.exec(req.headers.cookie||'')?.[1],me=token?one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE s.hash=? AND s.expires>?',sha(token),Date.now()):undefined;
      const ip=trustProxy&&req.headers['x-forwarded-for']?.split(',').at(-1).trim()||req.socket.remoteAddress;
      for(const [m,re,access,h] of R){const k=m===req.method&&re.exec(path);if(!k)continue;
        if(access!=='any'&&!me)fail(401,'Please log in','Войдите в аккаунт');if(access==='admin'&&!me.admin)notFound();
        const p=k.slice(1).map(x=>/^\d+$/.test(x)?Number(x):x),body=m==='GET'?{}:await readBody(req);
        return reply(res,200,await h({me,token,p,q:url.searchParams,body,ip,res,ctx}))}
      notFound();
    }catch(e){if(!(e instanceof Fail))console.error(e);if(res.headersSent)return res.destroy();reply(res,e.code>=400&&e instanceof Fail?e.code:500,{error:e instanceof Fail?e.msg:['Something went wrong. Try again.','Что-то пошло не так. Попробуйте ещё раз.']})}
  });
  server.on('close',()=>db.close());
  return {server,db};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT)||3000,{server}=createApp({dataDir:process.env.DATA_DIR||undefined,trustProxy:process.env.TRUST_PROXY==='1'});
  server.listen(port,()=>console.log(`TABYS is running: http://localhost:${port}`));
  for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{server.close(()=>process.exit(0));server.closeIdleConnections();setTimeout(()=>process.exit(0),3000).unref()});
}
