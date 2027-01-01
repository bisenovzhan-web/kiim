// Drawn garments from the prototype: the home banner and demo items.
const SHAPE={
dress:['M72 40L84 34Q100 58 116 34L128 40L134 84L122 112Q150 168 160 208Q100 224 40 208Q50 168 78 112L66 84Z','<path d="M78 112Q100 120 122 112"/>'],
top:['M72 50Q100 74 128 50L170 76L153 110L139 101V202H61V101L47 110L30 76Z','<path d="M72 50Q100 82 128 50"/>'],
knit:['M70 58Q70 26 100 26Q130 26 130 58L160 78L176 184L150 189L140 122V206H60V122L50 189L24 184L40 78Z','<path d="M76 56Q100 96 124 56M72 162H128L138 192M72 162L62 192M92 78V104M108 78V104"/>'],
jacket:['M78 42L122 42L158 62L174 180L148 186L140 118V198H60V118L52 186L26 180L42 62Z','<path d="M78 42L100 116L122 42M100 116V198M78 42L68 78L82 80L100 116M122 42L132 78L118 80L100 116M68 152H88M112 152H132"/>'],
coat:['M76 30L124 30L156 50L172 160L148 166L140 106L148 224H52L60 106L52 166L28 160L44 50Z','<path d="M76 30L100 92L124 30M100 92V224M60 124H140M62 134H138M66 164H84M116 164H134"/>'],
pants:['M62 30H138L152 214H112L100 98L88 214H48Z','<path d="M61 46H139M100 46V98M68 46Q70 66 60 68M132 46Q130 66 140 68"/>'],
skirt:['M68 62H132L160 186Q100 204 40 186Z','<path d="M66 76H134M84 76L72 194M100 76V198M116 76L128 194"/>'],
shoes:['M24 162L28 92Q50 108 72 82L98 110Q128 128 164 134Q182 142 180 162Z','<path d="M72 82L98 110M82 106L94 96M94 116L106 106M108 124L118 113M24 162H180"/><path d="M22 162H182V172Q182 178 174 178H30Q22 178 22 170Z" fill="#fff"/>'],
acc:['M46 146Q44 60 100 56Q156 60 154 146L162 150V190H38V150Z','<path d="M42 148H158M66 150V190M92 150V190M118 150V190M142 150V190M72 140Q70 90 88 70M128 140Q130 90 112 70"/><circle cx="100" cy="46" r="15" fill="#fff"/>'],
book:['M48 42H146Q154 42 154 50V198H56Q46 198 46 188V44Z','<path d="M64 42V184M46 188Q46 184 56 184H154M84 78H134M84 96H118"/>'],
bag:['M44 96H156L168 200H32Z','<path d="M70 96Q70 40 100 40Q130 40 130 96M44 120H156"/><rect x="90" y="112" width="20" height="18" rx="3" fill="#fff"/>']};
let uid=0;
export const art=(k,c,pat)=>{const id='c'+(uid++),[d,x]=SHAPE[k]||SHAPE.top;let p='';
 if(pat==='s')for(let y=30;y<230;y+=20)p+=`<rect y="${y}" width="200" height="8" fill="#fff" opacity=".75"/>`;
 if(pat==='d')for(let y=36;y<230;y+=20)for(let i=(y/20|0)%2*11;i<200;i+=22)p+=`<circle cx="${i}" cy="${y}" r="4" fill="#fff" opacity=".85"/>`;
 if(pat==='c')for(let i=20;i<230;i+=26)p+=`<path d="M${i} 0V240M0 ${i}H200" stroke="#fff" stroke-width="6" opacity=".38"/>`;
 return `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${c}"/><g clip-path="url(#${id})">${p}<rect x="112" width="90" height="240" opacity=".13"/></g><g fill="none" stroke="#0008" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${x}</g>`};
export const rail=()=>{const g=[['coat','#ffffff',''],['dress','#ff8c9b','d'],['jacket','#f3f0e6','c'],['pants','#3a3a44',''],['top','#ff5a6e','s']];
 return `<svg viewBox="0 0 560 330" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="560" height="330" fill="#a50d26"/><circle cx="420" cy="150" r="150" fill="#dc2c45"/><path d="M0 290H560V330H0Z" fill="#7d0a1e"/><path d="M-10 44H570" stroke="#ffe3e6" stroke-width="9"/>${g.map(([k,c,p],n)=>`<g transform="translate(${n*102-10} 58)"><path d="M100 26V4Q100 -14 112 -14M100 14L64 42M100 14L136 42" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><g transform="translate(0 8)">${art(k,c,p)}</g></g>`).join('')}</svg>`};
