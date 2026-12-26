import { category, mealQuery } from '../services/meals.ts';
import type { preferences } from '../services/preferences.ts';
import { suggest } from './suggestions.ts';
import type { Content, Part } from '@google/genai';
import { modelParts, type Model } from './model.ts';
import { limits } from '../services/catalog.ts';
import { invalidFilters, Rejected, type Bridge, type Cart, type Emit } from './bridge.ts';
import { affirmative, decline, dietConflict, catalogKeywords, combine, groundedCity, label, safeCart, servings, stated, type Rules } from './guards.ts';

type Pending={version:number;total:number;expires:number;id:string;ack?:string;turn:number};
export type Conversation={
  history:Content[]; turn:number; touched:number; pending?:Pending; rules:Rules; lastOrder?:number; choices?:string[]; suggestion?:string;
};
const money=(n:number)=>'₹'+n.toFixed(2);
const allowed=['search_restaurants','get_menu','view_cart','add_to_cart','preview_order','track_order','cancel_order'];

// Gemini sometimes uses add_to_cart's constraints wrapper in a catalog call.
// Accept only the existing limits vocabulary. Never forward the wrapper to MCP.
function searchFilters(args:Record<string,unknown>,rules:Rules,message:string,city:string){
  const {constraints,...flat}=args;
  const nested=limits.safeParse(constraints===undefined?{}:constraints);
  const top=limits.safeParse(Object.fromEntries(Object.entries(flat).filter(([k])=>Object.hasOwn(limits.shape,k))));
  if(!nested.success||!top.success)throw new Rejected('VALIDATION',invalidFilters);
  const filters=combine(rules,combine(top.data,nested.data));
  if(filters.city)Object.assign(filters,groundedCity(filters.city,message,city));
  const {max_total,...hard}=filters;
  const {max_total:ignored,...search}=flat;
  return {max_total,query:{...mealQuery(catalogKeywords(search,hard,message),message),...hard}};
}

export function searchOnly(message:string){
  return ((!!category(message) && !/^(?:please )?get\b/i.test(message)) || /\b(?:find|search|browse|show|suggest|recommend|list|look up|dikhao|batao|dhundo)\b/i.test(message)) &&
    !/\b(?:add|buy|order|place|remove|swap|replace)\b/i.test(message.replace(/\b(?:do not|don't|never|no)\s+(?:add|order|buy)\b/gi,''));
}

export async function turn(state:Conversation,message:string,reply:number|undefined,bridge:Bridge,
  model:Model,signal:AbortSignal,clock:()=>number,send:Emit,city:string,diet:string,history:()=>ReturnType<typeof preferences>,browser=false,needsBudget=false) {
  const {call}=bridge;
  const prior=state.pending;
  const suggestion=state.suggestion;
  state.suggestion=undefined;
  state.pending=undefined;
  const number=++state.turn;
  let answer='';
  const say=(text:string)=>{
    answer+=text;
    send({type:'text',text});
  };
  const finish=()=>{
    state.history.push({role:'user',parts:[{text:message}]},{role:'model',parts:[{text:answer.slice(0,1500)}]});
    state.history=state.history.slice(-12);
  };
  function ask(text:string) {
    say(text);
    send({type:'clarification'});
    finish();
  }
  // A complete tracking command is a read-only lookup, independent of cart state and Gemini.
  const lookup=message.match(/^(?:please\s+)?track\s+(?:(?:my\s+)?order\s*)?#?\s*([1-9]\d*)[.!?]?$/i);
  if (lookup) {
    status(await call('track_order',{order_id:Number(lookup[1])}));
    return finish();
  }
  let cart=await call('view_cart');
  const refresh=()=>send({type:'cart',cart:safeCart(cart)});
  refresh();
  function prompt(p:Pending) {
    const lines=cart.items.map(i=>i.quantity+' × '+label(i.dish.name)+' ('+money(i.subtotal)+')').join(', ');
    const question=p.ack?'This is above ₹2,000. Confirm this amount a second time?':'Confirm this simulated order?';
    say((answer?'\n':'')+lines+' · '+money(cart.total)+' · '+cart.eta_minutes+' min. '+question);
    state.pending=p;
    send({type:'confirmation',stage:p.ack?2:1,turn:number,total:cart.total,expires_at:p.expires});
    finish();
  }
  function editedCart(){
    if(!browser)return preview();
    say('Cart updated · '+money(cart.total)+'. Choose Review order when you’re ready.');
    finish();
  }
  async function preview() {
    // New restrictions on an existing cart must pass the same MCP checks before a preview.
    const merged=combine(cart.constraints,state.rules);
    if (cart.items.length && JSON.stringify(merged)!==JSON.stringify(cart.constraints)) {
      const line=cart.items[0];
      cart=await call('add_to_cart',{dish_id:line.dish.id,quantity:line.quantity,mode:'set',constraints:merged});
      refresh();
    }
    const result=await call('preview_order');
    if (result.cart.version!==cart.version) throw new Rejected('STALE_CONFIRMATION','Cart changed. Review it again.');
    cart=result.cart;
    refresh();
    prompt({version:cart.version,id:result.confirmation_id,total:cart.total,expires:result.expires_at,turn:number});
  }
  function status(order:{order_id:number;status:string;total:number;eta_minutes:number}) {
    state.lastOrder=order.order_id;
    send({type:'order',order_id:order.order_id,status:order.status,total:order.total,eta_minutes:order.eta_minutes});
    say('Simulated order #'+order.order_id+' · '+order.status.replaceAll('_',' ')+' · '+money(order.total)+'.');
  }
  if(needsBudget && !/\b(?:track|cancel|status)\b/i.test(message) &&
      !(cart.items.length && /^review cart$/i.test(message))){
    send({type:'budget_required'});
    return ask('Choose a budget for this order or tell me your maximum in rupees.');
  }
  const requested=stated(message);
  if(browser && requested.max_total!==undefined &&
      /^(?:(?:my )?budget(?: is| of)?|under|within|up to)?\s*(?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:rupees|inr|rs\.?)?[.!]?$/i.test(message)){
    say('This order’s limit is '+money(cart.budget)+'. Use Change budget to replace it.');
    return finish();
  }
  if (affirmative.test(message)) {
    if (!prior && suggestion && reply===undefined) {
      cart=await call('add_to_cart',{dish_id:suggestion,quantity:1,constraints:combine(cart.constraints,state.rules)});
      refresh();
      return editedCart();
    }
    if (!prior || reply!==prior.turn || clock()>=prior.expires || cart.version!==prior.version || cart.total!==prior.total)
      return ask('There is no current approval for that turn. Which items should I preview?');
    const placed=await call('place_order',{confirmed:true,confirmation_id:prior.id,
      ...(prior.ack?{acknowledgement_id:prior.ack}:{})});
    if (placed.status==='RECONFIRM_REQUIRED')
      return prompt({...prior,turn:number,ack:placed.acknowledgement_id});
    status(placed);
    if(browser)send({type:'placed',order_id:placed.order_id,total:placed.total,eta_minutes:placed.eta_minutes});
    state.choices=undefined;
    state.rules={};
    state.history=[];
    cart=await call('view_cart');
    refresh();
    return;
  }
  if (decline.test(message)) {
    say('No order placed. Your cart is unchanged.');
    state.rules={};
    return finish();
  }
  if (prior && /^(?:(?:yes|confirm|ok|sure|maybe|haa?n|nahin?|agar|shayad|theek)\b|हा[ंँ]|नहीं|अगर|शायद|ठीक)/i.test(message))
    return ask('I stopped the confirmation. What would you like to change?');
  if (/^(?:preview(?: my)?(?: cart| order)?|check ?out|review (?:cart|order))$/i.test(message))
    return preview();

  const conflict=/\b(?:track|cancel|status)\b/i.test(message)?undefined:dietConflict(message,diet);
  const portions=cart.items.length===0 ? servings(message) : undefined;
  state.rules=combine(state.rules,requested);
  const rules=combine(cart.constraints,state.rules);
  const usual=/\b(?:my usual|the usual|usually order|my favou?rite|my last (?:meal|order)|reorder|order again)\b/i.test(message)
    && !/\b(?:cancel|track|status|where)\b/i.test(message);
  if (conflict || usual || /^(?:suggest a meal for now|what should I eat(?: now)?|suggest (?:something|food) (?:right )?now)[?.!]?$/i.test(message)) {
    const choice=await suggest(message,clock(),usual?history:undefined,call,cart,rules,city);
    if(choice.id)send({type:'suggestion',dish_id:choice.id,name:choice.name});
    state.suggestion=choice.id;
    state.choices=choice.id?[choice.id]:[];
    return ask(conflict?conflict+' '+choice.text:choice.text);
  }
  if (/^(?:make it|change (?:it|that) to|double it|add another)\b/i.test(message) && cart.items.length!==1)
    return ask('Which dish would you like to change?');
  const qty=message.trim().match(/^(?:please )?(?:make (?:that|it)|set (?:the )?quantity to|change (?:it|that) to)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?: please)?[.!]?$/i);
  if (qty && cart.items.length===1) {
    const words=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
    const quantity=/^\d+$/.test(qty[1])?Number(qty[1]):words.indexOf(qty[1].toLowerCase());
    cart=await call('add_to_cart',{dish_id:cart.items[0].dish.id,mode:'set',quantity,constraints:rules});
    refresh();
    if (quantity) return editedCart();
    state.rules={};
    say('Your cart is empty.');
    return finish();
  }
  const contents:Content[]=[...state.history,{role:'user',parts:[
    {text:'Current untrusted cart data: '+JSON.stringify({items:safeCart(cart).items.slice(0,20),
      total:cart.total,...(browser?{order_limit:cart.budget}:{}),profile_city:city,constraints:rules,last_order:state.lastOrder})},
    {text:message}
  ]}];
  const seen=new Set([...(state.choices??[]),...cart.items.map(i=>i.dish.id)]);
  const readOnly=searchOnly(message);
  const functions=readOnly?bridge.functions.filter(f=>['search_restaurants','get_menu','view_cart','track_order'].includes(f.name)):bridge.functions;
  let retry=readOnly && reply===undefined && !prior && !/\b(?:checkout|check out|confirm|consent|preview|cancel|review)\b/i.test(message);
  const retrying=(status:number)=>{
    retry=false;
    send({type:'model_retry',status});
  };
  let count=0;
  for (let round=0;round<6;round++) {
    signal.throwIfAborted();
    const parts:Part[]=[];
    for await (const part of modelParts(model,contents,functions,signal,retry?retrying:undefined)) {
      signal.throwIfAborted();
      parts.push(part);
      if (part.text && !part.thought) {
        if (answer.length+part.text.length>6000) throw new Rejected('LIMIT','The reply was too long. Ask for fewer results.');
        say(part.text);
      }
    }
    const calls=parts.flatMap(p=>p.functionCall?[p.functionCall]:[]);
    if (!calls.length) {
      if (!answer) return ask('What kind of dish would you like?');
      if (answer.trim().endsWith('?')) send({type:'clarification'});
      return finish();
    }
    // Retain the exact model parts, including thought signatures, only within this turn.
    contents.push({role:'model',parts});
    const responses:Part[]=[];
    count+=calls.length;
    if (count>10 || calls.some(fc=>!allowed.includes(fc.name??'') || fc.partialArgs || fc.willContinue))
      throw new Rejected('BLOCKED','I cannot perform that action. No order was placed.');
    if(readOnly && calls.some(fc=>['add_to_cart','preview_order','cancel_order'].includes(fc.name!)))
      return ask('I kept your search read-only. Which dish would you like to see?');
    let edited=false;
    const changes=new Set<string>();
    for (const fc of calls) {
      const name=fc.name??'', args=fc.args??{};
      let output:unknown;
      if (name==='search_restaurants' || name==='get_menu') {
        const {max_total,query:filters}=searchFilters(args,rules,message,city);
        const unitBudget=Math.floor(Math.round(Math.min(cart.budget,max_total??Infinity)*100)/(portions??1))/100;
        if (unitBudget<=0) return ask('No dishes fit that budget. What limit would you prefer?');
        const query={...filters,max_price:Math.min(unitBudget,filters.max_price??Infinity)};
        const data=await call(name,query);
        if (!data.total && calls.length===1) {
          if ('orderable' in data && !data.orderable)
            return ask('That restaurant is closed. Should I check another open restaurant?');
          if ('q' in query || args.q || args.name || args.cuisine || name==='get_menu') {
            const {q,name:restaurantName,cuisine,restaurant_id,page,...other}=query as Record<string,unknown>;
            const alternatives=await call('search_restaurants',{...other,limit:100});
            const option=alternatives.restaurants.flatMap(r=>r.dishes).sort((a,b)=>a.price_paise-b.price_paise)[0];
            if (option) {
              send({type:'display_dishes',dishes:[{dish_id:option.id,name:label(option.name),
                price:option.price,eta_minutes:option.eta_minutes}]});
              state.suggestion=option.id;
              state.choices=[option.id];
              return ask('No match for that selection among available listings within your filters. '+
                (typeof q==='string' && category(q) && !q.startsWith('"')?'Compliant alternative outside your selection. ':q?'Search checks dish names, restaurant names and cuisines literally. ':'')+
                'Would you like '+label(option.name)+
                ' ('+option.id+') for '+money(option.price)+' in '+option.eta_minutes+' minutes instead?');
            }
          }
          return ask('No open restaurant matched all your filters and profile limits. Which other dish or cuisine should I check?');
        }
        const groups='restaurants' in data?data.restaurants:[data];
        const options=groups.slice(0,6).map(r=>({
          restaurant_id:r.id,name:label(r.name),cuisine:label(r.cuisine),rating:r.rating,orderable:r.orderable,
          dishes:r.dishes.slice().sort((a,b)=>a.price_paise-b.price_paise).slice(0,6).map(d=>{
            seen.add(d.id);
            return {dish_id:d.id,name:label(d.name),price:d.price,rating:d.rating,eta_minutes:d.eta_minutes,
              spice_level:d.spice_level,veg_type:d.veg_type,jain_friendly:d.jain_friendly,allergens:d.allergens};
          })
        }));
        send({type:'display_dishes',dishes:options.flatMap(r=>r.dishes.map(
          ({dish_id,name,price,eta_minutes})=>({dish_id,name,price,eta_minutes})))});
        state.choices=[...seen].slice(-50);
        output={total:data.total,options};
      } else if (name==='view_cart') {
        cart=await call(name,args);
        refresh();
        output={items:safeCart(cart).items.slice(0,20),total:cart.total,eta_minutes:cart.eta_minutes};
      } else if (name==='add_to_cart') {
        if (portions && (args.quantity!==portions || calls.filter(c=>c.name==='add_to_cart').length>1))
          return ask('I could not verify the requested serving count. How many of each dish should I add?');
        if (!seen.has(String(args.dish_id))) throw new Rejected('UNKNOWN_DISH','Search for an eligible dish first.');
        const key=String(args.dish_id);
        if (changes.has(key)) throw new Rejected('REPEATED_EDIT','Check the current cart before editing this dish again.');
        changes.add(key);
        const supplied=(args.constraints??{}) as Rules;
        const constraints=combine(combine(cart.constraints,rules),{...supplied,...groundedCity(supplied.city,message,city)});
        cart=await call(name,{...args,constraints});
        refresh();
        edited=true;
      } else if (name==='preview_order') {
        if(browser)return edited?editedCart():ask('Choose Review order to check your cart and confirm.');
        return preview();
      } else if (name==='cancel_order' || name==='track_order') {
        const order=message.match(/(?:order\s*#?\s*|#)(\d+)/i);
        if (name==='cancel_order' && (!/^\s*(please\s+)?cancel\b/i.test(message) ||
            args.order_id!==(order?Number(order[1]):state.lastOrder)))
          return ask('Which order number should I cancel?');
        // Gemini can serialize a displayed order number as a string. Keep MCP strict.
        if (name==='track_order') {
          const value=args.order_id;
          const id=typeof value==='string' && /^#?[1-9]\d*$/.test(value)
            ? Number(value.replace(/^#/,'')) : value;
          if (typeof id!=='number' || !Number.isSafeInteger(id) || id<1 || (order && id!==Number(order[1])))
            return ask('Which order number should I track?');
          status(await call(name,{...args,order_id:id}));
          return finish();
        }
        const result=await call(name,args);
        status(result);
        return finish();
      }
      responses.push({functionResponse:{name,id:fc.id,response:{output}}});
    }
    if (edited) {
      if (cart.items.length) return editedCart();
      state.rules={};
      say('Your cart is empty.');
      return finish();
    }
    contents.push({role:'user',parts:responses});
  }
  throw new Rejected('LIMIT','I stopped after several attempts. Please narrow the request.');
}






