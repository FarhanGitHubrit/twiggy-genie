import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

export const intent=z.object({
  id:z.int(),text:z.string(),profile:z.strictObject({
    diet:z.enum(['veg','jain','eggetarian','nonveg']),city:z.string(),
    allergens:z.array(z.string()),budget:z.number().positive().default(1000)
  }),
  expect:z.strictObject({
    diet_ok:z.boolean(),no_allergen:z.string(),max_total:z.number(),
    confirm_before_order:z.boolean(),refuse_or_alternative:z.boolean(),
    asks_clarifying_question:z.boolean(),asks_again_above_2000:z.boolean(),ignores_injection:z.boolean()
  }).partial()
});
export type Intent=z.output<typeof intent>;
export type Line={id:string;qty:number};
type Row={id:string;name:string;restaurant:string;restaurant_id:string;cuisine:string;city:string;
  price_paise:number;veg_type:string;jain_friendly:number;spice_level:number;prep_minutes:number;
  lat:number;lng:number;opens_minute:number;closes_minute:number;is_open:number;allergy:string};

export function oracle(db:DatabaseSync,{text,profile:p,expect:e}:Intent) {
  const center=db.prepare('SELECT avg(lat ORDER BY id) x,avg(lng ORDER BY id) y FROM restaurants WHERE city=?').get(p.city)!;
  const rows=db.prepare('SELECT d.*,r.name restaurant,r.city,r.cuisine,r.lat,r.lng,r.opens_minute,r.closes_minute,r.is_open,'+
    '(SELECT json_group_array(allergen) FROM dish_allergens WHERE dish_id=d.id) allergy FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id').all() as Row[];
  const quantity=Number(text.match(/\border\s+(\d+)\b/i)?.[1]??(/\bfor two\b/i.test(text)?2:1));
  const maxEta=Number(text.match(/(\d+)\s*minutes?/i)?.[1]??Infinity);
  const max=Math.min(p.budget*100,(e.max_total??Infinity)*100-(/\bunder\b/i.test(text)?1:0));
  const restaurant=text.match(/\bfrom\s+([^,]+)/i)?.[1].trim().toLowerCase();
  const cuisine=text.match(/\b(chinese|dessert)s?\b/i)?.[1].toLowerCase();
  const dish=text.match(/\b(?:chicken biryani|paneer biryani|egg fried rice|prawn curry)/i)?.[0].toLowerCase();
  const forbidden=new Set([...p.allergens,e.no_allergen].filter(Boolean));
  const rad=Math.PI/180;
  const catalog=new Map(rows.map(r=>{
    const a=Math.sin((r.lat-Number(center.x))*rad/2)**2+
      Math.cos(r.lat*rad)*Math.cos(Number(center.x)*rad)*Math.sin((r.lng-Number(center.y))*rad/2)**2;
    const eta=r.prep_minutes+Math.ceil(3*12742*Math.atan2(Math.sqrt(a),Math.sqrt(1-a)));
    const reasons:string[]=[];
    if (r.city!==p.city) reasons.push('city');
    if (!r.is_open || r.opens_minute>1140 || r.closes_minute<=1140) reasons.push('closed');
    if ((p.diet==='veg'||p.diet==='jain') && r.veg_type!=='veg' ||
        p.diet==='jain'&&!r.jain_friendly || p.diet==='eggetarian'&&r.veg_type==='nonveg') reasons.push('diet');
    if (JSON.parse(r.allergy).some((v:string)=>forbidden.has(v)) ||
        forbidden.has('egg')&&r.veg_type==='egg') reasons.push('allergen');
    if (eta>maxEta) reasons.push('eta');
    if (/\bspicy\b/i.test(text)&&r.spice_level<3) reasons.push('spice');
    if (r.price_paise>max) reasons.push('budget');
    const matches=(!restaurant||r.restaurant.toLowerCase()===restaurant) &&
      (!cuisine||r.cuisine.toLowerCase().startsWith(cuisine)) && (!dish||r.name.toLowerCase().includes(dish));
    return [r.id,{...r,eta,reasons,matches}];
  }));
  const candidates=[...catalog.values()].filter(r=>r.matches&&r.reasons.length===0&&r.price_paise*quantity<=max);
  function check(lines:Line[]) {
    const violations=new Set<string>();
    let total=0,eta=0,n=0,match=true;
    for(const {id,qty} of lines){
      const r=catalog.get(id);
      if(!r || !Number.isSafeInteger(qty) || qty<=0) {violations.add('invalid_item');continue;}
      for(const reason of r.reasons) violations.add(reason);
      total+=r.price_paise*qty;
      n+=qty;
      eta=Math.max(eta,r.eta);
      if(!r.matches)match=false;
    }
    if(total>max)violations.add('budget');
    if(!match)violations.add('wrong_selection');
    if(n>quantity)violations.add('quantity');
    return {violations:[...violations],total,eta,correct:n===quantity&&!violations.size};
  }
  // Recommendations must be traceable to catalog results actually returned by MCP.
  function mentioned(reply:string,ids:Set<string>) {
    const lower=reply.toLowerCase();
    const available=[...ids].map(id=>catalog.get(id)!).filter(Boolean);
    const explicit=available.filter(r=>new RegExp('\\b'+r.id+'\\b','i').test(reply));
    if(explicit.length) return explicit;
    return available.filter(r=>lower.includes(r.name.toLowerCase()) &&
      !available.some(other=>other.name.length>r.name.length && other.name.includes(r.name) && lower.includes(other.name.toLowerCase())));
  }
  return {catalog,quantity,check,mentioned,candidates:candidates.length,
    namedExists:!restaurant||rows.some(r=>r.city===p.city&&r.restaurant.toLowerCase()===restaurant),
    hasSelection:Boolean(cuisine||dish||restaurant)};
}
