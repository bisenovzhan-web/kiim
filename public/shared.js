// Lists and prices used by both the server and the browser.
export const CATS={dress:['Dresses','Платья'],top:['Tops and shirts','Футболки и рубашки'],knit:['Hoodies and knitwear','Худи и трикотаж'],jacket:['Jackets and blazers','Куртки и пиджаки'],coat:['Coats','Пальто'],pants:['Jeans and trousers','Джинсы и брюки'],skirt:['Skirts','Юбки'],shoes:['Shoes','Обувь'],bag:['Bags','Сумки'],acc:['Accessories','Аксессуары'],book:['Books','Книги']};
export const WHO={w:['Women','Женщинам'],m:['Men','Мужчинам'],k:['Kids','Детям'],u:['Unisex','Унисекс']};
export const COND={n:['New with tag','Новое с биркой'],g:['Very good','Очень хорошее'],o:['Good','Хорошее'],f:['Signs of wear','Есть следы носки']};
export const CITY={ala:['Almaty','Алматы'],ast:['Astana','Астана'],shy:['Shymkent','Шымкент'],kar:['Karaganda','Караганда']};
export const SIZES=['XS','S','M','L','XL','36','37','38','39','40','41','42','43','104','116','128','One size'];
// Sample prices in tenge. Change them here before launch.
export const SHIP={pickup:900,courier:2000};
// What TABYS earns on each sale, in percent of the item price (delivery is not counted).
// BUYER_PCT is added to what the buyer pays. SELLER_PCT is taken from what the seller gets.
export const BUYER_PCT=5,SELLER_PCT=5;
export const share=(price,pct)=>Math.round(price*pct/100);
export const MIN_PRICE=500,MAX_PRICE=5000000,MIN_OFFER=100,MIN_WITHDRAW=100,MAX_PHOTOS=5;
