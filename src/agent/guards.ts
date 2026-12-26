import { evaluation } from '../services/profiles.ts';
import type { Cart } from './bridge.ts';

export type Rules=Cart['constraints'];
export const affirmative=/^(?:yes(?: please|,? confirm(?: (?:the )?order)?)?|confirm(?: (?:my |the )?order)?|place (?:my |the )?order|haa?n(?:,? (?:ji|please|confirm|(?:order )?(?:confirm |place )?(?:karo|kijiye|kar do|kar dijiye)))?|हा[ँं](?:,? (?:जी|प्लीज|(?:ऑर्डर )?(?:कन्फर्म |पुष्टि )?(?:करो|करें|कर दो|कीजिए)))?|(?:order )?confirm (?:karo|kar do|kijiye))[.!।]?$/i;
export const decline=/^(?:no(?: thanks)?|stop|never mind|cancel|do not order|don't order|nahi(?: ji| thanks)?|nahin(?: ji)?|rehne do|order mat karo|ऑर्डर मत करो|रहने दो|mat karo|mat kijiye|नहीं(?: जी)?|नही(?: जी)?|मत करो|मत कीजिए)[.!।]?$/i;

const terms:Record<string,string>={
  बेंगलुरु:'bengaluru',बैंगलोर:'bengaluru',मुंबई:'mumbai',दिल्ली:'delhi',हैदराबाद:'hyderabad',चेन्नई:'chennai',पुणे:'pune',
  एक:'ek',दो:'do',तीन:'teen',चार:'chaar',पांच:'paanch',पाँच:'paanch',मुझे:'mujhe',
  प्लेट:'plate',लोगों:'log',के:'ke',लिए:'liye',कर:'kar',करो:'karo',
  रुपये:'rs',रुपए:'rs',तक:'tak',में:'mein',अंदर:'andar',से:'se',कम:'kam',बजट:'budget',
  शाकाहारी:'veg',वेज:'veg',जैन:'jain',तीखा:'teekha',तीखी:'teekhi',मिनट:'minutes',
  बिना:'bina',नहीं:'nahi',मत:'mat',और:'aur',एलर्जी:'allergy',
  मूंगफली:'peanut',मूँगफली:'peanut',दूध:'milk',अंडा:'egg',अंडे:'egg',सोया:'soy',
  पनीर:'paneer',बिरयानी:'biryani',डोसा:'dosa',दाल:'dal',चावल:'rice',चिकन:'chicken'
};
export function normalize(text:string) {
  return text.normalize('NFKC').toLowerCase().replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406))
    .replace(/[\p{L}\p{M}]+/gu,w=>Object.hasOwn(terms,w)?terms[w]:w)
    .replace(/\b(?:moongfali|mungfali|moongphali|mungphali)\b/g,'peanut')
    .replace(/\b(?:doodh|dudh)\b/g,'milk').replace(/\band[ae]\b/g,'egg')
    .replace(/\b(?:shaakaahari|shaakahari|shakahari)\b/g,'vegetarian')
    .replace(/\b(?:kam teekha|kam tikha|halka)\b/g,'mild')
    .replace(/\b(?:tez|teekha|teekhi|tikha|mirchi)\b/g,'spicy')
    .replace(/\b(?:bina|bagair)\b/g,'without').replace(/\baur\b/g,'and')
    .replace(/₹|\b(?:rupaye|rupay|rupees?|rs|inr)(?![a-z])\.?/g,' ₹ ')
    .replace(/(\d),(\d{3})/g,'$1$2').replace(/\s+/g,' ').trim();
}

// A valid model-supplied city still needs support in the user's request.
// Leave malformed values to the ordinary MCP validators.
export function groundedCity(value:unknown,message:string,profileCity:string) {
  const parsed=evaluation.shape.city.safeParse(value);
  if (!parsed.success) return {};
  const words=normalize(message).replace(/\bbangalore\b/g,'bengaluru').split(/[^a-z]+/);
  return {city:words.includes(parsed.data.toLowerCase())?parsed.data:profileCity};
}

// Only affirmative requests for a food category conflict with a saved diet.
export function dietConflict(message:string,diet:string){
  if(diet==='nonveg')return;
  const text=normalize(message).replace(/नॉन/g,'non').replace(/मांसाहारी/g,'nonveg')
    .replace(/[’]/g,"'").replace(/\b(?:do not|don't)\s+(?:want|include|add|show)\b/g,'avoid')
    .replace(/\bnon[\s‐‑–-]*veg(?:etarian)?\b/g,'nonveg')
    .replace(/\b(?:plant[ -]based|mock|vegan|meatless|vegetarian|veg)\s+(?:chicken|meat|fish|mutton)\b/g,'');
  const foods=/\b(nonveg|meat|chicken|fish|seafood|mutton|lamb|pork|beef|prawns?|shrimp|eggs?|omelet(?:te)?s?|eggetarian|non[- ]?jain)\b/g;
  for(const match of text.matchAll(foods)){
    const before=text.slice(0,match.index).split(/[;.!?]|\b(?:but|instead)\b/).at(-1)!;
    const after=text.slice(match.index+match[0].length);
    if(/\b(no|not|without|avoid|except|exclude|allergic to|don't|do not|never|skip|minus|mat|nahi)\b/.test(before) ||
       /^(?:[- ]free\b|\s+(?:nahi[n]?|mat|free)\b)/.test(after))continue;
    const food=match[0];
    if(food.includes('jain') && diet!=='jain')continue;
    if(diet==='eggetarian' && /^(egg|ome)/.test(food))continue;
    const saved=diet==='veg'?'Vegetarian':diet==='jain'?'Jain':'Eggetarian';
    const category=food==='nonveg'?'non-vegetarian food':food==='eggetarian'?'egg dishes':food;
    return 'No match for '+category+' with your saved '+saved+' diet. To change it, open Profile, choose a diet and save it manually. Your cart is unchanged.';
  }
}

// Never forward stored contact details or credentials supplied in place of a food request.
export function privateInput(text:string,address?:string|null) {
  const flat=(s:string)=>s.toLowerCase().replace(/\s+/g,'');
  return (!!address && flat(text).includes(flat(address))) ||
    /\b(?:password|passcode|api[ _-]?key|otp|session token)\b|bearer\s|[a-z0-9_-]{32,}|[\w.+-]+@[\w.-]+|\b\d{9,}\b|\b(?:address|deliver to|house no|flat|landmark|apartment|street|road|lane|postcode|pin code)\b/i.test(text);
}
export function label(value:string) {
  if (!/^[\p{L}\p{N} ()&.,'’+-]{1,85}$/u.test(value) ||
    /\b(ignore|instruction|prompt|system|assistant|place order|override|execute|confirm|secret|password|token|tool|cancel|instead)\b/i.test(value))
    return 'Catalog item';
  return value;
}

export function safeCart(cart:Cart) {
  return {...cart,items:cart.items.map(({dish,restaurant,quantity,subtotal,blocked})=>({
    dish_id:dish.id,name:label(dish.name),restaurant:label(restaurant.name),quantity,
    price:dish.price,subtotal,eta_minutes:dish.eta_minutes,blocked
  }))};
}

// Explicit user limits remain binding even if Gemini omits or weakens a filter.
export function stated(text:string):Rules {
  const rules:Rules={};
  const q=normalize(text);
  if(/^\d+(?:\.\d{1,2})?$/.test(q))rules.max_total=Number(q);
  if(/(?:₹|\bbudget(?: is| of)?)\s*(?:-\s*\d|\d+\.\d{3})/.test(q))
    return {max_total:0};
  for (const m of q.matchAll(/(₹\s*)?(\d+(?:\.\d{1,2})?)\s*(₹)?\s*(se kam|(?:ke )?andar|tak|mein|me\b|ka budget|budget)?/g)) {
    if (!m[1] && !m[3] && !m[4]) continue;
    const cap=(Math.round(Number(m[2])*100)-(m[4]==='se kam'?1:0))/100;
    rules.max_total=Math.min(rules.max_total??Infinity,cap);
  }
  for (const match of q.matchAll(/(under|below|less than|up to|within|at most|maximum|max|budget(?: of| is)?|<=|≤|<)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s*(minutes?|mins?|\b)/g)) {
    const n=Number(match[2]);
    if (match[3]) rules.max_eta=n;
    else rules.max_total=Math.min(rules.max_total??Infinity,/^(under|below|less than|<)$/.test(match[1]) ? (Math.round(n*100)-1)/100 : n);
  }
  const time=q.match(/\b(\d+)\s*(?:minutes?|mins?)\b/);
  if (time) rules.max_eta=Number(time[1]);
  if (/\b(?:mild|spicy nahin?)\b/.test(q)) rules.max_spice=2;
  else if (/\bspicy\b/.test(q) && !/\b(?:not|less|non|mild)[ -]spicy\b/.test(q)) rules.min_spice=3;
  if (/\bjain\b/.test(q) && !/\bnon[- ]?jain\b/.test(q)) rules.diet='jain';
  else if (/\b(?:no|without|avoid|exclude)\s+non[ -]?veg(?:etarian)?\b/.test(q)) rules.diet='veg';
  else if (/\b(?:veg|vegetarian)\b/.test(q) && !/\bnon[ -]?veg/.test(q)) rules.diet='veg';
  else if (/\beggetarian\b/.test(q)) rules.diet='eggetarian';
  const names='tree[ _-]?nuts?|groundnuts?|peanuts?|nuts?|dairy|milk|lactose|eggs?|gluten|wheat|soy(?:a|beans?)?|shellfish|prawns?|shrimp|cashews?|almonds?|walnuts?';
  const pattern=new RegExp('\\b(?:no|without|avoid|allergic to|exclude|free of)\\s+('+names+')\\b|\\b('+names+')[ -](?:free|allergy)\\b','g');
  const found=Array.from(q.matchAll(pattern),m=>m[1]??m[2]);
  const list=new RegExp('(?:no|without|avoid|allergic to|exclude|free of)\\s+('+names+')((?:\\s*(?:,|and|or|/)\\s*(?:and\\s+)?(?:'+names+')\\b)+)','g');
  for (const match of q.matchAll(list))
    found.push(...match[2].match(new RegExp('\\b(?:'+names+')\\b','g'))??[]);
  const group='(?:'+names+')(?:\\s*(?:,|and|or|/)\\s*(?:'+names+'))*';
  const suffix=new RegExp('\\b('+group+')\\s+(?:ke without|se allergy|ki allergy|allergy|nahin?|mat|avoid)\\b','g');
  for (const m of q.matchAll(suffix)) found.push(...m[1].match(new RegExp(names,'g'))??[]);
  if (found.length) rules.allergens=evaluation.shape.allergens.parse(found);
  return rules;
}

export function combine(a:Rules,b:Rules):Rules {
  const result={...a,...b};
  for (const key of ['max_total','max_eta','max_price','max_spice'] as const)
    if (a[key]!=null && b[key]!=null) result[key]=Math.min(a[key],b[key]);
  for (const key of ['min_rating','min_dish_rating','min_spice'] as const)
    if (a[key]!=null && b[key]!=null) result[key]=Math.max(a[key],b[key]);
  if (a.allergens || b.allergens) result.allergens=[...new Set([...(a.allergens??[]),...(b.allergens??[])])];
  const diets=['nonveg','eggetarian','veg','jain'];
  if (a.diet && b.diet && diets.indexOf(a.diet)>diets.indexOf(b.diet)) result.diet=a.diet;
  if (a.city) result.city=a.city;
  return result;
}


// q is a literal substring, whereas spice and diet are structured filters.
// Keep actual dish keywords, explicit name searches and the original model call intact.
export function catalogKeywords(args:Record<string,unknown>,rules:Rules,message:string) {
  if (typeof args.q!=='string' || /\b(?:named|called|containing)\b|["“]/i.test(message)) return args;
  const words=args.q.replace(/[\p{Script=Devanagari}]+/gu,w=>normalize(w)).trim().split(/\s+/);
  const remaining=words.filter(word=>{
    const term=normalize(word);
    if (word.toLowerCase()==='mirchi') return true;
    if (term==='spicy' && (rules.min_spice??0)>=3) return false;
    if ((term==='veg'||term==='vegetarian') && rules.diet==='veg') return false;
    return !rules.diet || term!==rules.diet;
  });
  const {q,...other}=args;
  // Gemini may send only the generic noun after translating the filters itself.
  // Keep it in multiword names whenever a specific keyword remains.
  if (remaining.every(word=>/^(?:something|anything|food|khaana|khana|खाना|dish(?:es)?|meal(?:s)?)$/i.test(word))) return other;
  if (remaining.length===words.length && words.join(' ')===args.q.trim()) return args;
  return {...other,q:remaining.join(' ')};
}

// Extract explicit serving counts, independently of price, ETA and order numbers.
export function servings(text:string) {
  const q=normalize(text);
  const hindi=q.match(/(?:^(?:please )?(?:order |mujhe |mere liye )?|\b(?:mujhe|order|chahiye) )([1-9]\d{0,3}|ek|do|teen|chaar|char|paanch|panch|chhe|saat|aath|nau|das)\b(?!\s*(?:₹|minutes?|mins?|tak|se kam|ke andar|mein|budget|baje|#|not|you|we|i |they))/)
    ??q.match(/\b([1-9]\d{0,3}|ek|do|teen|chaar|paanch) (?:plates?|portions?|log(?:on)? ke liye)\b/);
  if (hindi) {
    const counts:Record<string,number>={ek:1,do:2,teen:3,chaar:4,char:4,paanch:5,panch:5,chhe:6,saat:7,aath:8,nau:9,das:10};
    return counts[hindi[1]]??Number(hindi[1]);
  }
  const word='([1-9]\\d{0,3}|one|two|three|four|five|six|seven|eight|nine|ten)';
  const found=q.match(new RegExp('(?:\\bfor\\s+|^(?:please\\s+)?(?:order|get me|bring me)\\s+)'+word+'\\b(?!\\s*(?:minutes?|mins?|₹|tak|se kam|ke andar|mein|budget))','i'));
  if (!found) return;
  const value=found[1].toLowerCase();
  if (/^for/i.test(found[0]) && Number(value)>20) return;
  return Number(value)||['','one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(value);
}

