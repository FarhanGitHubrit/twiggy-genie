import type { preferences } from '../services/preferences.ts';
import type { Bridge, Cart } from './bridge.ts';
import { label, type Rules } from './guards.ts';

export function meal(now:number) {
  const hour=new Date(now+330*60000).getUTCHours();
  if (hour>=5 && hour<11) return 'breakfast';
  if (hour>=11 && hour<16) return 'lunch';
  if (hour>=16 && hour<19) return 'evening snack';
  return 'dinner';
}
const match={
  breakfast:/\b(idli|dosa|poha|paratha|upma|toast|omelette|pancakes?)\b/i,
  lunch:/\b(thali|rice|biryani|pulao|dal|bowl)\b/i,
  'evening snack':/\b(chaat|samosa|sandwich|roll|fries|momos|pakora|vada)\b/i,
  dinner:/\b(curry|tikka|paneer|pasta|korma|masala|noodles)\b/i
};

export async function suggest(message:string,now:number,history:(()=>ReturnType<typeof preferences>)|undefined,
  call:Bridge['call'],cart:Cart,rules:Rules,city:string) {
  const recent=/\b(last|recent|again)\b/i.test(message);
  const personal=history?.()??[];
  if (recent) personal.sort((a,b)=>b.recent-a.recent||b.order-a.order);
  const {max_total,...filters}=rules;
  const remaining=Math.round(Math.min(cart.budget,max_total??Infinity)*100)-cart.total_paise;
  const period=meal(now);
  const intro=!history||personal.length?'':'I have no previous non-cancelled orders for you. ';
  if (remaining<=0 || cart.errors.length)
    return {text:intro+'Please review your cart and budget first. What would you like to change?'};
  const result=await call('search_restaurants',{...filters,city:filters.city??city,limit:100,
    max_price:Math.min(filters.max_price??Infinity,remaining/100)});
  const options=result.restaurants.filter(r=>r.orderable).flatMap(r=>r.dishes.map(d=>({r,d})));
  const past=personal.find(p=>options.some(({r,d})=>p.dish===d.id && p.restaurant===r.id));
  const pick=past?options.find(({r,d})=>d.id===past.dish && r.id===past.restaurant):
    options.sort((a,b)=>Number(match[period].test(b.d.name))-Number(match[period].test(a.d.name))
      || b.d.rating-a.d.rating || a.d.id.localeCompare(b.d.id))[0];
  if (!pick) return {text:intro+'No current options fit your limits. What would you like to change?'};
  const {r,d}=pick;
  const lead=past?'From your history ('+past.frequency+' prior '+(past.frequency===1?'order':'orders')+'): ':
    (personal.length?'Your past dishes do not fit today’s menu or limits. ':intro)+'For '+period+' (IST): ';
  return {id:d.id,text:lead+label(d.name)+' from '+label(r.name)+' · ₹'+d.price.toFixed(2)+
    ' · '+d.eta_minutes+' min. Add one and review your cart?'};
}
