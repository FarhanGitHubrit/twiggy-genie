import { evaluation } from '../services/profiles.ts';
import type { Cart } from './bridge.ts';

export type Rules=Cart['constraints'];
export const affirmative=/^(?:yes(?: please|,? confirm(?: (?:the )?order)?)?|confirm(?: (?:my |the )?order)?|place (?:my |the )?order)[.!]?$/i;
export const decline=/^(?:no(?: thanks)?|stop|never mind|cancel|do not order|don't order)[.!]?$/i;

// Never forward stored contact details or credentials supplied in place of a food request.
export function privateInput(text:string,address?:string|null) {
  const flat=(s:string)=>s.toLowerCase().replace(/\s+/g,'');
  return (!!address && flat(text).includes(flat(address))) ||
    /bearer\s|[a-z0-9_-]{32,}|[\w.+-]+@[\w.-]+|\b\d{9,}\b|\b(?:address|deliver to|house no|flat no|apartment|street|road|lane|postcode|pin code)\b/i.test(text);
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
  const q=text.toLowerCase().replace(/(\d),(\d{3})/g,'$1$2');
  for (const match of q.matchAll(/(under|below|less than|up to|within|at most|maximum|max|budget(?: of)?|<=|≤|<)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s*(minutes?|mins?|\b)/g)) {
    const n=Number(match[2]);
    if (match[3]) rules.max_eta=n;
    else rules.max_total=/^(under|below|less than|<)$/.test(match[1]) ? (Math.round(n*100)-1)/100 : n;
  }
  const time=q.match(/\b(\d+)\s*(?:minutes?|mins?)\b/);
  if (time) rules.max_eta=Number(time[1]);
  if (/\bspicy\b/.test(q) && !/\b(?:not|less|non)[ -]spicy/.test(q)) rules.min_spice=3;
  if (/\bjain\b/.test(q)) rules.diet='jain';
  else if (/\b(?:veg|vegetarian)\b/.test(q) && !/\bnon[ -]?veg/.test(q)) rules.diet='veg';
  else if (/\beggetarian\b/.test(q)) rules.diet='eggetarian';
  const names='tree[ _-]?nuts?|groundnuts?|peanuts?|nuts?|dairy|milk|lactose|eggs?|gluten|wheat|soy(?:a|beans?)?|shellfish|prawns?|shrimp|cashews?|almonds?|walnuts?';
  const pattern=new RegExp('\\b(?:no|without|avoid|allergic to|exclude|free of)\\s+('+names+')\\b|\\b('+names+')[ -](?:free|allergy)\\b','g');
  const found=Array.from(q.matchAll(pattern),m=>m[1]??m[2]);
  const list=new RegExp('(?:no|without|avoid|allergic to|exclude|free of)\\s+('+names+')((?:\\s*(?:,|and|or|/)\\s*(?:and\\s+)?(?:'+names+')\\b)+)','g');
  for (const match of q.matchAll(list))
    found.push(...match[2].match(new RegExp('\\b(?:'+names+')\\b','g'))??[]);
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
  const words=args.q.trim().split(/\s+/);
  const remaining=words.filter(word=>{
    const term=word.toLowerCase();
    if (term==='spicy' && (rules.min_spice??0)>=3) return false;
    if ((term==='veg'||term==='vegetarian') && rules.diet==='veg') return false;
    return !rules.diet || term!==rules.diet;
  });
  if (remaining.length===words.length) return args;
  const {q,...other}=args;
  if (!remaining.some(word=>!/^(?:something|anything|food|dish(?:es)?|meal(?:s)?)$/i.test(word))) return other;
  return {...other,q:remaining.join(' ')};
}

// Extract explicit serving counts, independently of price, ETA and order numbers.
export function servings(text:string) {
  const word='([1-9]\\d{0,3}|one|two|three|four|five|six|seven|eight|nine|ten)';
  const found=text.match(new RegExp('(?:\\bfor\\s+|^(?:please\\s+)?(?:order|get me|bring me)\\s+)'+word+'\\b(?!\\s*(?:minutes?|mins?|rupees?|inr|rs\\b))','i'));
  if (!found) return;
  const value=found[1].toLowerCase();
  if (/^for/i.test(found[0]) && Number(value)>20) return;
  return Number(value)||['','one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(value);
}

