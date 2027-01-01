import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,existsSync,renameSync} from 'node:fs';
import {join} from 'node:path';

export function openDb(dir){
  mkdirSync(join(dir,'photos'),{recursive:true});
  // The app was called Kiim before; keep the data of older copies.
  if(!existsSync(join(dir,'tabys.db')))for(const x of ['-wal','-shm',''])if(existsSync(join(dir,'kiim.db'+x)))renameSync(join(dir,'kiim.db'+x),join(dir,'tabys.db'+x));
  const db=new DatabaseSync(join(dir,'tabys.db'));
  db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,city TEXT NOT NULL,pass TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
-- status: active, sold, hidden (owner can list again), removed
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,seller INTEGER NOT NULL REFERENCES users(id),title TEXT NOT NULL,note TEXT NOT NULL,brand TEXT NOT NULL,cat TEXT NOT NULL,who TEXT NOT NULL,size TEXT NOT NULL,cond TEXT NOT NULL,city TEXT NOT NULL,price INTEGER NOT NULL,photos TEXT NOT NULL DEFAULT '[]',art TEXT,search TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS items_status ON items(status,id);
CREATE INDEX IF NOT EXISTS items_seller ON items(seller);
CREATE TABLE IF NOT EXISTS favs(user INTEGER NOT NULL REFERENCES users(id),item INTEGER NOT NULL REFERENCES items(id),PRIMARY KEY(user,item));
CREATE TABLE IF NOT EXISTS follows(user INTEGER NOT NULL REFERENCES users(id),seller INTEGER NOT NULL REFERENCES users(id),PRIMARY KEY(user,seller));
CREATE INDEX IF NOT EXISTS follows_seller ON follows(seller);
CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY,item INTEGER NOT NULL REFERENCES items(id),buyer INTEGER NOT NULL REFERENCES users(id),buyer_read INTEGER NOT NULL DEFAULT 0,seller_read INTEGER NOT NULL DEFAULT 0,UNIQUE(item,buyer));
-- kind: text, offer (amount + state pending/accepted/declined/replaced), order (text = new order status)
CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY,chat INTEGER NOT NULL REFERENCES chats(id),sender INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,text TEXT NOT NULL DEFAULT '',amount INTEGER,state TEXT,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS msgs_chat ON msgs(chat,id);
-- status: paid, shipped, delivered, completed, cancelled, problem, refunded
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,item INTEGER NOT NULL REFERENCES items(id),buyer INTEGER NOT NULL REFERENCES users(id),seller INTEGER NOT NULL REFERENCES users(id),price INTEGER NOT NULL,ship TEXT NOT NULL,ship_cost INTEGER NOT NULL,fee INTEGER NOT NULL,name TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,track TEXT NOT NULL DEFAULT '',problem TEXT NOT NULL DEFAULT '',status TEXT NOT NULL,rating INTEGER,review TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS orders_buyer ON orders(buyer);
CREATE INDEX IF NOT EXISTS orders_seller ON orders(seller);
-- A seller's balance is never stored: it is completed sales minus withdrawals.
-- card: last 4 digits only. Full card numbers must never reach this app. key: stops a repeated request from paying twice.
-- status: processing, sent, failed (a failed withdrawal goes back to the balance)
CREATE TABLE IF NOT EXISTS withdrawals(id INTEGER PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id),amount INTEGER NOT NULL CHECK(amount>0),card TEXT NOT NULL,status TEXT NOT NULL,key TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(user,key));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,item INTEGER NOT NULL REFERENCES items(id),user INTEGER NOT NULL REFERENCES users(id),reason TEXT NOT NULL,open INTEGER NOT NULL DEFAULT 1,created INTEGER NOT NULL,UNIQUE(item,user));
`);
  // Databases made before seller fees existed.
  if(!db.prepare('PRAGMA table_info(orders)').all().some(c=>c.name==='commission'))db.exec('ALTER TABLE orders ADD COLUMN commission INTEGER NOT NULL DEFAULT 0');
  return db;
}
