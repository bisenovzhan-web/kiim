// Runs the app with sample sellers and items, in a separate database (data-demo).
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp,hashPass,searchText} from './server.js';
const dataDir=process.env.DATA_DIR||join(fileURLToPath(new URL('.',import.meta.url)),'data-demo'),port=Number(process.env.PORT)||3000;
const {server,db}=createApp({dataDir,demo:true});
const SELLERS={Aigerim:'ala',Dana:'ast',Timur:'ala',Arman:'shy',Madina:'ala',Saule:'kar'};
const ITEMS=[
['coat','Camel wool coat','Massimo Dutti','w','S','g','ala',38000,'#c4935a','#f4f2f3','Aigerim','','Worn one winter, dry-cleaned.'],
['dress','Polka dot midi dress','Mango','w','M','g','ast',9500,'#d63a4c','#fbe9eb','Dana','d','Light fabric, good for summer.'],
['pants','Straight blue jeans',"Levi's",'m','L','o','ala',12000,'#4a6fa8','#f4f2f3','Timur','','Waist 34, length 32.'],
['knit','Green hoodie','Uniqlo','m','M','g','shy',7000,'#2f7a56','#fbe9eb','Arman','','Thick cotton, no pilling.'],
['shoes','White leather sneakers','Nike','w','38','g','ala',18500,'#f7f5f0','#f4f2f3','Madina','','Insole 24 cm. Box included.'],
['jacket','Checked blazer','Zara','w','M','n','kar',14000,'#7b6b8f','#fbe9eb','Saule','c','Tag still attached.'],
['top','Striped T-shirt','H&M','k','116','o','ast',1800,'#e88a2a','#f4f2f3','Dana','s','For 5 to 6 years.'],
['bag','Burgundy shoulder bag','','w','One size','g','ala',11000,'#8a2540','#fbe9eb','Aigerim','','Fits a small laptop.'],
['skirt','Pleated skirt','Bershka','w','S','g','shy',4500,'#1f8a8f','#f4f2f3','Saule','','Elastic at the back.'],
['coat','Kids winter coat','','k','104','g','ast',8500,'#e7b81f','#fbe9eb','Madina','','Warm lining, all buttons in place.'],
['jacket','Black denim jacket','Pull & Bear','m','L','o','kar',9000,'#33343d','#f4f2f3','Timur','','Slightly oversized fit.'],
['dress','Evening dress','','w','S','n','ala',26000,'#34419b','#fbe9eb','Dana','','Never worn, size did not fit.'],
['acc','Knitted winter hat','Zara','u','One size','g','ala',3500,'#c8102e','#f4f2f3','Madina','','Soft wool, no holes.'],
['book','The Path of Abai','Mukhtar Auezov','u','One size','g','ast',2500,'#3f6b52','#fbe9eb','Arman','','Hardcover, clean pages.']];
if(!db.prepare('SELECT 1 x FROM users').get()){
  const pass=await hashPass('tabys-demo'),now=Date.now(),id={};
  for(const [n,city] of Object.entries(SELLERS))id[n]=db.prepare('INSERT INTO users(email,name,city,pass,created) VALUES(?,?,?,?,?)').run(n.toLowerCase()+'@demo.tabys',n,city,pass,now).lastInsertRowid;
  for(const [cat,title,brand,who,size,cond,city,price,c,bg,seller,p,note] of ITEMS.toReversed())db.prepare('INSERT INTO items(seller,title,note,brand,cat,who,size,cond,city,price,art,search,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id[seller],title,note,brand,cat,who,size,cond,city,price,JSON.stringify({c,bg,p}),searchText(title,brand,cat),now);
}
server.listen(port,()=>console.log(`TABYS demo: http://localhost:${port}\nSample sellers: dana@demo.tabys, timur@demo.tabys, ... password: tabys-demo`));
