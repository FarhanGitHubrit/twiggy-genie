// The supplied catalog has no meal column. Classify dish names only, never descriptions.
export const meals={
  snack:/\b(chaat|samosa|sandwich|roll|fries|momos?|pakora|vada|pani puri|bhel puri|pav bhaji|dabeli|chikki|chilli paneer)\b/i,
  breakfast:/\b(idli|dosa|poha|paratha|upma|toast|omelette|pancakes?|medu vada|chole bhature)\b/i,
  dessert:/\b(brownie|custard|gulab jamun|rasmalai|chikki|kheer|ice cream|halwa|cake)\b/i,
  lunch:/\b(thali|rice|biryani|pulao|dal|bowl|khichdi|salad|curry|paneer|noodles)\b/i,
  dinner:/\b(curry|tikka|paneer|pasta|korma|masala|noodles|biryani|rice|dal|thali|rogan josh|khichdi)\b/i
};
const aliases={
  snack:/\b(?:(?:evening|shaam ka) )?(?:snacks?|starters?|quick bites?)\b|स्नैक्स?/i,
  breakfast:/\b(?:breakfast|naashta|nashta|nasta)\b|नाश्ता/i,
  dessert:/\b(?:desserts?|sweets?|meetha|mitha|mithai)\b|मीठा|मिठाई/i,
  lunch:/\blunch\b/i,
  dinner:/\bdinner\b/i
};
export function category(text:string){
  return (Object.keys(aliases) as (keyof typeof meals)[]).find(k=>aliases[k].test(text));
}
export function mealQuery(args:Record<string,unknown>,message:string){
  const key=category(message);
  if(!key)return args;
  if(/\b(named|called|containing)\b|["“]/i.test(message))
    return typeof args.q==='string'?{...args,q:'"'+args.q+'"'}:args;
  const result={...args};
  for(const field of ['cuisine','name','q']){
    const value=result[field];
    if(typeof value!=='string')continue;
    const rest=value.replace(aliases[key],'').trim();
    if(rest)result[field]=rest;
    else delete result[field];
  }
  if(result.q===undefined||typeof result.q==='string')
    result.q=key+(result.q?' '+result.q:'');
  return result;
}
export function matchesQuery(q:string){
  const literal=q.startsWith('"')&&q.endsWith('"');
  if(literal)q=q.slice(1,-1);
  const key=literal?undefined:category(q);
  const term=(key?q.replace(aliases[key],''):q).trim().toLowerCase();
  return (dish:string,restaurant:string,cuisine:string)=>
    (!key||meals[key].test(dish)) && [dish,restaurant,cuisine].some(s=>s.toLowerCase().includes(term));
}
