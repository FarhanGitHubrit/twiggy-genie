const $=id=>document.getElementById(id);
const money=value=>'₹'+Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
let conversation_id=crypto.randomUUID();
let invitation=window.location?.hash.match(/^#join=(.*)$/)?.[1];
if(invitation){
  history.replaceState(null,'',location.pathname);
  $('inviteNotice').hidden=false;
}
let signup=false,reply,busy=false,cart;
let recognition, listening=false, muted=false, latestReply='';
// Injectable interfaces keep speech UI regressions reproducible without a microphone.
export const speechTestHooks={
  startRecognition, stopRecognition, speakLatest, stopVoice,
  capabilities:()=>({recognition:!!(window.SpeechRecognition||window.webkitSpeechRecognition),output:!!(window.speechSynthesis && window.SpeechSynthesisUtterance)})
};
function stopRecognition(){
  if(recognition){try{recognition.stop();}catch{} recognition=null;}
  listening=false;
  const button=$('mic');
  if(button){button.setAttribute('aria-pressed','false');button.textContent='Start microphone';}
}
function stopVoice(){
  window.speechSynthesis?.cancel();
  $('speak').setAttribute('aria-pressed','false');
}
function startRecognition(){
  const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Speech){$('speechStatus').textContent='Speech recognition is unavailable in this browser. You can still type normally.';return;}
  stopRecognition();stopVoice();
  try{
    recognition=new Speech();
    recognition.lang=$('speechLanguage').value;
    recognition.continuous=false;
    recognition.interimResults=false;
    recognition.onstart=()=>{listening=true;$('mic').textContent='Stop microphone';$('mic').setAttribute('aria-pressed','true');$('speechStatus').textContent='Listening. Your speech will become an editable draft and will not be sent automatically.';};
    recognition.onresult=event=>{
      const transcript=Array.from(event.results).slice(event.resultIndex).map(row=>row[0]?.transcript||'').join(' ').trim();
      if(transcript){$('message').value=transcript;$('message').focus();$('speechStatus').textContent='Transcript ready to edit. Press Send when you want to submit it.';}
    };
    recognition.onerror=event=>{$('speechStatus').textContent=event.error==='not-allowed'||event.error==='service-not-allowed'?'Microphone or recognition permission was denied. Check browser site permissions and retry.':'Speech recognition error ('+event.error+'). You can retry or type your message.';};
    recognition.onend=()=>{listening=false;recognition=null;$('mic').textContent='Start microphone';$('mic').setAttribute('aria-pressed','false');};
    recognition.start();
  }catch{$('speechStatus').textContent='Could not start speech recognition. Check microphone permission and retry.';stopRecognition();}
}
function speakLatest(){
  if(muted||!latestReply||!speechTestHooks.capabilities().output){
    $('speechStatus').textContent='Speech output is unavailable or muted. The written reply remains available.';return;
  }
  stopVoice();
  const failed=()=>{
    $('speechStatus').textContent='Speech playback failed. The written reply remains available.';
    $('speak').setAttribute('aria-pressed','false');
  };
  try{
    const utterance=new SpeechSynthesisUtterance(latestReply);
    utterance.lang=$('speechLanguage').value;
    utterance.onend=()=>$('speak').setAttribute('aria-pressed','false');
    utterance.onerror=failed;
    $('speak').setAttribute('aria-pressed','true');
    window.speechSynthesis.speak(utterance);
  }catch{failed();}
}
const labels={
  search_restaurants:'Searching restaurants',get_menu:'Reading menu',add_to_cart:'Updating cart',
  view_cart:'Checking cart',preview_order:'Preparing preview',place_order:'Checking consent',
  track_order:'Tracking order',cancel_order:'Cancelling order'
};
function node(parent,tag,text,cls=''){
  const el=document.createElement(tag);
  el.textContent=text;
  el.className=cls;
  parent.append(el);
  return el;
}
function error(form,text){form.querySelector('.error').textContent=text;}
async function api(path,body,method=body?'POST':'GET',revision,signal){
  const res=await fetch('/api/'+path,{method,signal,credentials:'same-origin',headers:{
    'Content-Type':'application/json','X-Twiggy-Client':'browser','X-Twiggy-Conversation':conversation_id,...(revision?{'If-Match':revision}:{})},
    body:JSON.stringify(body),redirect:'error'});
  if (res.status===401 && !$('workspace').hidden) {watch?.abort();location.reload();throw Error('Session expired');}
  if (!res.ok) throw Object.assign(Error((await res.json()).error||'Request failed'),{status:res.status});
  return path==='chat'?res:res.json();
}
function fields(form){
  const data=Object.fromEntries(new FormData(form));
  data.address=data.address.trim()||null;
  data.allergens=data.allergens.split(',').map(a=>a.trim()).filter(Boolean);
  data.budget=Number(data.budget);
  return data;
}
function revealPassword(show){
  $('authPassword').type=show?'text':'password';
  $('reveal').setAttribute('aria-label',show?'Hide password':'Show password');
}
$('reveal').onclick=()=>revealPassword($('authPassword').type==='password');
function mode(create){
  signup=create;
  $('signupFields').hidden=!create;
  $('signupFields').replaceChildren();
  if(create)$('signupFields').append($('fields').content.cloneNode(true));
  $('newHere').hidden=create;
  $('returning').hidden=!create;
  $('authTitle').textContent=create?'Create an account':'Welcome back';
  $('authHint').textContent=create?'Set your preferences for meal suggestions.':'Sign in to your Twiggy Genie account.';
  revealPassword(false);
  $('authPassword').placeholder=create?'At least 8 characters':'Enter your password';
  $('auth').elements.password.autocomplete=create?'new-password':'current-password';
  $('submitText').textContent=create?'Create account':'Sign in';
  error($('auth'),'');
  $('authEmail').focus();
}
$('signup').onclick=()=>mode(true);
$('login').onclick=()=>mode(false);
$('logout').onclick=async()=>{
  $('logout').disabled=true;
  stopRecognition();stopVoice();watch?.abort();
  try{await api('session/logout',{});location.reload();}
  catch{$('logout').disabled=false;bubble('Sign-out failed. Please retry.');}
};
function showProfile(data){
  $('location').textContent=data.city;
}
let lastShortcut,suggestedButton;
function retireSuggestion(){
  if(suggestedButton)suggestedButton.disabled=true;
  suggestedButton=undefined;
}
async function refreshProfile(saved){
  showProfile(saved);
  clearApproval();
  retireSuggestion();
  $('preview').disabled=true;
  try{
    showCart(await api('cart'));
    const over=cart.total>cart.budget;
    const note='Profile saved. '+(over?
      'Cart is '+money(cart.total-cart.budget)+' over budget. Remove items or change the budget.':
      cart.errors.length?'Remove blocked dishes before checkout.':
      cart.items.length?'Review your cart again before confirming.':'');
    $('cartMessage').className='';
    $('cartMessage').textContent=note;
    if($('catalog').open)await browse(1,note);
    if(lastShortcut&&!$('library').open)await send(lastShortcut,true);
    else bubble(note);
  }catch{
    const warning='Preferences saved. Reload to verify your cart before checkout.';
    $('cartMessage').textContent=$('browseNotice').textContent=warning;
    bubble(warning,'bubble error');
  }
}
async function openSettings(){
  try{
    const {openProfile}=await import('./profile.js');
    await openProfile(api,refreshProfile);
    $('close').focus();
  }catch{
    const text='Could not open Profile. Check your connection and try again.';
    if($('catalog').open)$('resultsInfo').textContent=text;
    else bubble(text);
  }
}
$('profileBtn').onclick=openSettings;
const budgetDialog=$('budgetDialog'),amount=$('newBudget');
let saving=false;
function budgetPending(value){
  saving=value;
  for(const id of ['newBudget','clearBudget','cancelBudget','saveBudget'])$(id).disabled=value;
}
function changeBudget(){
  if(busy||budgetDialog.open)return;
  $('budgetError').textContent='';
  $('budgetTitle').textContent=cart.selected_budget?'Change order budget':'Choose budget';
  amount.value='';
  amount.removeAttribute('aria-invalid');
  budgetDialog.showModal();
  amount.focus();
  amount.select();
}
$('miniBudget').onclick=$('changeBudget').onclick=$('browseBudget').onclick=changeBudget;
budgetDialog.oncancel=e=>{if(saving)e.preventDefault();};
$('cancelBudget').onclick=()=>budgetDialog.close();
amount.oninput=()=>{
  $('budgetError').textContent='';
  amount.removeAttribute('aria-invalid');
};
$('clearBudget').onclick=()=>{amount.value='';amount.oninput();amount.focus();};
$('budgetForm').onsubmit=async e=>{
  e.preventDefault();
  if(saving||$('saveBudget').disabled)return;
  const value=amount.value.trim(),budget=Number(value);
  if(!/^\d+(?:\.\d{1,2})?$/.test(value)||budget<=0||budget*100>2**52){
    $('budgetError').textContent='Enter a positive INR amount with up to two decimal places.';
    amount.setAttribute('aria-invalid','true');
    amount.focus();
    return;
  }
  budgetPending(true);
  $('budgetError').textContent='';
  amount.removeAttribute('aria-invalid');
  $('saveBudget').textContent='Saving…';
  try{
    await updateOrder('cart/budget',{budget});
    budgetDialog.close();
    const note='Order limit '+money(cart.budget)+'. '+(cart.total>cart.budget?'Remove dishes or increase your limit before checkout.':'');
    $('cartMessage').textContent=note;
    if($('catalog').open)await browse(1,note);
    else if($('library').open)$('libraryNote').textContent=note+' Select a draft to load.';
    else if(!$('cartPanel').open)bubble(note);
    if(lastShortcut&&!$('library').open)await send(lastShortcut,true);
  }catch(err){
    $('budgetError').textContent=err.message;
  }finally{
    budgetPending(false);
    $('saveBudget').textContent='Save';
  }
};
async function restore(){
  const user=await api('profile');
  const savedCart=await api('cart');
  showProfile(user);
  showCart(savedCart);
  loadChats();
  syncMenu();
  $('navigation').addEventListener('click',e=>{
    if(menu.open&&e.target.closest('button'))dismissMenu();
  },true);
  $('workspace').hidden=$('account').hidden=false;
  $('access').hidden=true;
  $('message').focus();
  if(invitation) $('groups').click();
  api('orders').then(rows=>{
    const active=rows.find(o=>!['DELIVERED','CANCELLED'].includes(o.status));
    if(active&&!watch)follow(active);
  }).catch(()=>{});
}
window.addEventListener('pageshow',event=>{
  if(event.persisted){location.reload();return;}
  restore().catch(err=>{
    $('access').hidden=false;
    if(err.status!==401)error($('auth'),'Session check failed. Reload to retry.');
  });
});
$('auth').onsubmit=async e=>{
  e.preventDefault();
  const form=$('auth');
  $('authSubmit').disabled=true;
  error(form,'');
  try{
    const data=signup?fields(form):Object.fromEntries(new FormData(form));
    await api(signup?'session/signup':'session/login',data);
    form.reset();
    await restore();
  }catch(err){
    const reason=err.status===401?'Check your email and password and try again.':
      err.status===409?'This email is already registered. Try signing in.':
      err.status===400&&signup?'Check your email, password and budget. For allergens, use comma-separated names such as peanut, dairy or gluten.':
      err.status===400?'Enter a valid email and a password of at least 8 characters.':err.message;
    error(form,reason);
    $('authError').focus();
  }
  finally{$('authSubmit').disabled=false;}
};
function row(parent,left,right){
  const line=node(parent,'div','','item');
  node(line,'span',left);
  node(line,'span',right);
}
function cartCaption(){
  return $('status').hidden?'Cart · '+(cart?.items.length??0):'Cart & order';
}
function cartView(open){
  const panel=$('cartPanel');
  $('workspace').classList.toggle('cartOpen',open);
  $('cartToggle').setAttribute('aria-expanded',String(open));
  if(open){
    $('closeCart').after($('status'));
    panel.showModal();
    panel.scrollTop=0;
    $('closeCart').focus();
  }else{
    panel.close();
    $('tracking').append($('status'));
    $('cartToggle').textContent=cartCaption();
  }
}
$('cartPanel').oncancel=e=>{e.preventDefault();cartView(false);};
$('closeCart').onclick=()=>cartView(false);
$('viewCart').onclick=$('cartToggle').onclick=()=>cartView(true);
function action(parent,title,work,label=title){
  const button=node(parent,'button',title);
  button.setAttribute('aria-label',label);
  button.onclick=work;
  return button;
}
function stepper(parent,name,count,change){
  const box=node(parent,'div','','stepper');
  const less=action(box,'−',()=>change(Number(value.textContent)-1),'Decrease quantity of '+name);
  const value=node(box,'span',count);
  const more=action(box,'+',()=>change(Number(value.textContent)+1),'Increase quantity of '+name);
  less.disabled=count===1;
  return {less,more,value};
}
function editCart(){
  clearApproval();
  $('catalog').close();
  cartView(true);
}
$('editReview').onclick=editCart;
$('approval').oncancel=editCart;
$('backCart').onclick=editCart;
$('catalog').oncancel=e=>{if(busy)e.preventDefault();};
let toastTimer,cartMotion;
function clearToast(){
  clearTimeout(toastTimer);
  cartMotion?.cancel();
  $('cartToast').textContent='';
}
function additions(before,after){
  const counts=new Map(before.items.map(i=>[i.dish_id??i.dish.id,i.quantity]));
  return after.items.flatMap(i=>{
    const amount=i.quantity-(counts.get(i.dish_id??i.dish.id)??0);
    return amount>0?[amount+' × '+(i.name??i.dish.name)]:[];
  });
}
function added(lines){
  if(!lines.length)return;
  clearToast();
  const toast=$('cartToast');
  const dialog=$('approval').open?$('approval'):$('catalog').open?$('catalog'):$('cartPanel').open?$('cartPanel'):null;
  (dialog??document.body).prepend(toast);
  toast.textContent='✓ Added '+lines.join(', ');
  toastTimer=setTimeout(clearToast,3000);
  if(window.matchMedia('(prefers-reduced-motion: no-preference)').matches){
    const target=dialog===$('catalog')?$('backCart'):dialog===$('approval')?$('reviewDetails'):
      $('cartPanel').open?$('cartFooter'):$('compact').offsetWidth?$('miniLines'):$('cartToggle');
    cartMotion=target.animate([{transform:'translateY(0)'},{transform:'translateY(-3px)'},{transform:'translateY(0)'}],
      {duration:320,easing:'ease-out'});
  }
}
async function mutate(id,name,quantity,mode){
  if(busy||resetting)return;
  if(mode==='add'&&!cart.selected_budget)return changeBudget();
  busy=true;
  clearApproval();
  clearToast();
  const before=cart;
  let confirmed=[];
  const browsing=$('catalog').open;
  const reducing=mode==='set' && cart.items.some(i=>(i.dish_id??i.dish.id)===id && i.quantity>quantity);
  const focused=document.activeElement?.getAttribute('aria-label');
  const message=$(browsing?'resultsInfo':'cartMessage');
  message.className='';
  message.textContent='Updating '+name+'…';
  $('lines').inert=true;
  $('browse').disabled=true;
  $('compose').inert=$('shortcuts').inert=true;
  $('profileBtn').disabled=true;
  $('matches').inert=$('searchDishes').inert=true;
  $('pages').inert=true;
  $('changeBudget').disabled=$('browseBudget').disabled=$('backCart').disabled=true;
  $('preview').disabled=true;
  try{
    cart=await api('cart/items',{dish_id:id,quantity,mode},'POST','"'+cart.version+'"');
    confirmed=additions(before,cart);
    retireSuggestion();
    lastShortcut=undefined;
    $('cartMessage').className='';
    $('cartMessage').textContent=confirmed.length?'':name+(quantity?' updated.':' removed.')+
      ' Total '+money(cart.total)+' · '+money(Math.max(0,cart.budget-cart.total))+' remaining.';
    if(browsing){
      await browse();
      $('resultsInfo').focus({preventScroll:true});
    }else if(mode==='add')editCart();
  }catch(err){
    let refreshed=false;
    try{cart=await api('cart');refreshed=true;}catch{}
    message.className='error';
    let reason=err.message;
    if(err.message==='Budget exceeded'){
      reason=reducing?'That quantity would still be over budget.':'This addition would exceed your order budget.';
      reason+=' Remove a dish or change the budget.';
    }
    message.textContent=refreshed?reason:'Could not verify your cart. Reload before retrying.';
    if(browsing)$('catalog').scrollTop=0;
    else if(mode==='add')editCart();
  }finally{
    busy=false;
    $('lines').inert=$('compose').inert=$('shortcuts').inert=false;
    $('matches').inert=$('searchDishes').inert=false;
    $('pages').inert=false;
    $('changeBudget').disabled=$('browseBudget').disabled=$('profileBtn').disabled=$('backCart').disabled=false;
    showCart(cart);
    added(confirmed);
    if(!$('catalog').open){
      const line=[...$('lines').children].find(el=>el.dataset.id===id);
      const buttons=line?[...line.querySelectorAll('button:enabled')]:[];
      (buttons.find(b=>b.getAttribute('aria-label')===focused)??buttons[0]??$('browse')).focus();
      $('cartMessage').scrollIntoView({block:'nearest'});
    }
  }
}
let request=0;
async function browse(page=1,notice=''){
  const serial=++request;
  const panel=$('catalog'),list=$('matches'),info=$('resultsInfo');
  const q=$('dishQuery').value.trim();
  list.replaceChildren();
  $('pages').replaceChildren();
  $('browseNotice').textContent=notice;
  panel.scrollTop=0;
  const min=$('minPrice').value,max=$('maxPrice').value;
  if(min&&max&&Number(min)>Number(max)){
    info.textContent='Minimum price must be at most the maximum price.';
    $('minPrice').focus();
    return;
  }
  info.className='';
  info.textContent='Finding eligible dishes…';
  try{
    const query=new URLSearchParams({page,sort:$('dishSort').value});
    for(const [key,value] of Object.entries({q,min,max}))if(value)query.set(key,value);
    const data=await api('cart/dishes?'+query);
    if(serial!==request||!panel.open)return;
    $('browseLimit').textContent='Cart '+money(data.total_paise/100)+' of '+money(data.budget);
    const reasons={
      keyword:'No dishes, restaurants or cuisines match that search.',
      range:'No eligible dishes in that price range.',
      blocked:data.remaining<0?'Cart is '+money(-data.remaining)+' over budget. Remove items or change the budget.':'Resolve the blocked items in your cart first.',
      city:'The cart city differs from your delivery city. Check Profile or edit your cart.',
      unavailable:'No available matches under your diet, allergen exclusions and order restrictions.',
      budget:'Matching dishes exceed the remaining budget.'
    };
    info.textContent=data.city+' · '+money(Math.max(0,data.remaining))+' remaining · '+
      (reasons[data.reason]??data.total+(data.total===1?' match':' matches'));
    if(!data.items.length){
      action(list,'Edit cart',editCart);
      action(list,'Check profile',openSettings);
      return;
    }
    for(const {dish:d,restaurant} of data.items){
      const card=node(list,'article','');
      row(card,d.name,money(d.price));
      node(card,'small',restaurant+' · '+d.eta_minutes+' min');
      node(card,'small',d.veg_type+(d.jain_friendly?' · Jain friendly':'')+' · Spice '+d.spice_level+'/5');
      const controls=node(card,'div','','cartActions');
      let count=1;
      const steps=stepper(controls,d.name,count,next=>{
        count=next;
        steps.value.textContent=count;
        steps.less.disabled=count===1;
        update();
      });
      const add=action(controls,'Add',()=>mutate(d.id,d.name,count,'add'),'Add '+d.name);
      add.className='primary';
      function update(){
        steps.more.disabled=(count+1)*d.price_paise>Math.round(data.remaining*100);
        add.textContent='Add · '+money(count*d.price);
      }
      update();
    }
    if(page>1)action($('pages'),'Previous dishes',()=>browse(page-1));
    if(page*12<data.total)action($('pages'),'More dishes',()=>browse(page+1));
  }catch{
    if(serial!==request)return;
    info.textContent='Could not load dishes.';
    action(list,'Retry',()=>browse(page));
  }
}
$('browse').onclick=()=>{
  if(!cart.selected_budget)return changeBudget();
  $('searchDishes').reset();
  $('browseLimit').textContent='Order limit '+money(cart.budget);
  $('catalog').showModal();
  browse();
};
$('resetFilters').onclick=()=>{$('searchDishes').reset();$('dishQuery').focus();browse();};
$('dishSort').onchange=()=>$('searchDishes').requestSubmit();
$('searchDishes').onsubmit=e=>{e.preventDefault();browse();};
function showCart(data){
  $('browse').textContent=data.items.length?'+ Add more':'Browse dishes';
  const limit=$('cartLimit');
  limit.replaceChildren();
  const chosen=data.selected_budget!=null;
  $('ideaPrice').textContent=chosen?'Within my budget':'Choose budget';
  node(limit,'span',chosen?'Order limit '+money(data.budget):'No order budget selected');
  $('changeBudget').textContent=$('miniBudget').textContent=chosen?'Change budget':'Choose budget';
  const mini=$('miniLines');
  mini.replaceChildren();
  if(!data.items.length)node(mini,'p','Your cart is empty.');
  for(const i of data.items)row(mini,i.quantity+' × '+(i.name??i.dish.name),money(i.subtotal));
  if(data.items.length)row(mini,'Total · '+data.eta_minutes+' min',money(data.total));
  node(mini,'p',chosen?'Limit '+money(data.budget)+' · '+money(Math.max(0,data.budget-data.total))+' left':'No order budget selected');
  if(data.errors.length)node(mini,'p','Check blocked items in View cart.','error');
  $('miniBudget').disabled=$('viewCart').disabled=$('cartToggle').disabled=busy;
  $('saveDraft').hidden=!data.items.length&&!chosen&&!Object.keys(data.constraints).length;
  $('draftName').parentElement.hidden=$('saveDraft').querySelector('small').hidden=
    $('saveDraft').querySelector('button').hidden=!data.items.length;
  $('saveDraft').inert=busy;
  $('changeBudget').disabled=$('browseBudget').disabled=$('browse').disabled=busy;
  cart=data;
  const lines=$('lines'),totals=$('totals');
  lines.replaceChildren();
  totals.replaceChildren();
  $('count').textContent=cart.items.length+(cart.items.length===1?' dish':' dishes');
  if(!$('workspace').classList.contains('cartOpen'))$('cartToggle').textContent=cartCaption();
  $('emptyCart').hidden=!!cart.items.length;
  for(const i of cart.items){
    const line=node(lines,'div','');
    row(line,i.quantity+' × '+(i.name??i.dish.name),money(i.subtotal));
    node(line,'small',typeof i.restaurant==='string'?i.restaurant:i.restaurant.name);
    node(line,'small',money(i.price??i.dish.price)+' each · '+(i.eta_minutes??i.dish.eta_minutes)+' min');
    const id=i.dish_id??i.dish.id,name=i.name??i.dish.name;
    line.dataset.id=id;
    const controls=node(line,'div','','cartActions');
    const set=n=>mutate(id,name,n,'set');
    const steps=stepper(controls,name,i.quantity,set);
    steps.more.disabled=busy||!!cart.errors.length;
    steps.less.disabled||=busy;
    action(controls,'Remove',()=>set(0),'Remove '+name).disabled=busy;
    if(i.blocked)node(line,'p',i.blocked,'error');
  }
  row(totals,'Order limit',chosen?money(cart.budget):'Choose budget');
  if(chosen)row(totals,'Remaining',money(Math.max(0,cart.budget-cart.total)));
  row(totals,'Estimated arrival',cart.items.length?cart.eta_minutes+' min':'—');
  $('cartTotal').textContent=money(cart.total);
  for(const message of cart.errors)node(totals,'p',message==='Budget exceeded'?
    'Cart is '+money(cart.total-cart.budget)+' over budget. Remove items or explicitly change your budget before checkout.':message,'error');
  $('miniReview').hidden=!cart.items.length;
  $('miniReview').disabled=$('preview').disabled=busy||!chosen||!cart.items.length||!!cart.errors.length;
}
function scroll(){const log=$('messages');log.scrollTop=log.scrollHeight;}
function bubble(text,cls='bubble'){
  $('welcome').hidden=true;
  const el=node($('messages'),'div',text,cls);
  scroll();
  return el;
}
// Only the browser presentation changes. Keep the original streamed text and tool IDs intact.
const wantsIds=message=>/\b(?:ids?|identifiers?|dish[ _]?codes?|D\d{4,})\b/i.test(message);
function rememberDishes(dishes,items){
  for(const dish of items)dishes.set(dish.dish_id.toUpperCase(),dish);
}
function displayLine(line,dishes,showIds){
  line=line.replace(/\x60+([^\x60]+)\x60+/g,'$1')
    .replace(/^\s*#{1,6}\s+/,'')
    .replace(/__(.+?)__/g,'**$1**')
    .replace(/\*\*((?:dish[ _]?)?id\s*:?\s*(?:D\d{4,})?)\*\*/gi,'$1')
    .replace(/\b(?:guaranteed\s+)?(?:peanut[- ]free|without peanuts?|no peanuts?|free (?:of|from) peanuts?|safe for (?:people with )?peanut allergies)\b/gi,'no listed peanut allergen');
  if(!dishes.size)return line;
  const found=new Set();
  const plain=line.replaceAll('*','').toLowerCase();
  const visible=line.replace(/(?:\b(?:dish[ _]?)?id\s*:\s*)?(\*\*|\x60|)\b(D\d{4,})\b\1/gi,(token,wrapper,id)=>{
    const dish=dishes.get(id.toUpperCase());
    if(!dish)return token;
    found.add(dish);
    if(showIds||dish.ambiguous)return token;
    return plain.includes(dish.name.toLowerCase())?'':dish.name;
  });
  if(!found.size)return line;
  let result=visible.replace(/\s*[(\[]\s*(?:(?:dish[ _]?)?id\s*:?\s*)?[)\]]/gi,'')
    .trimEnd();
  if(found.size===1){
    const [dish]=found;
    if(dish.price!=null && !/₹|\b(?:INR|Rs)\b/i.test(line))result+=' · '+money(dish.price);
    if(dish.eta_minutes!=null && !/\b\d+\s*(?:min(?:ute)?s?|hr?s?)\b/i.test(line))result+=' · '+dish.eta_minutes+' min';
  }
  return result;
}

// A small allowlist, never HTML. Even text inside bold and list items stays inert.
function highlight(el,source=el.textContent,dishes=new Map(),showIds=false){
  el.replaceChildren();
  // Only options actually presented together need disambiguation.
  const referenced=new Map(),names=new Set();
  for(const id of new Set(source.toUpperCase().match(/\bD\d{4,}\b/g))){
    const dish=dishes.get(id);
    if(!dish)continue;
    if(names.has(dish.name)){
      for(const other of referenced.values())if(other.name===dish.name)other.ambiguous=true;
      referenced.set(id,{...dish,ambiguous:true});
    }else referenced.set(id,{...dish});
    names.add(dish.name);
  }
  let list,kind,previousText=false;
  for(const raw of source.split(/\r?\n/)){
    const line=displayLine(raw,referenced,showIds);
    const marker=line.match(/^\s*(?:[-*+]|(\d{1,6})[.)])\s+(.+)$/);
    let parent=el;
    if(marker){
      const tag=marker[1]?'ol':'ul';
      if(!list||kind!==tag){
        kind=tag;
        list=node(el,tag,'');
        if(marker[1])list.start=Number(marker[1]);
      }
      parent=node(list,'li','');
    }else{
      list=undefined;
      if(previousText)el.append('\n');
    }
    previousText=!marker;
    const parts=(marker?marker[2]:line).split(/(\*\*[^*\n]+\*\*|₹\s*[\d,]+(?:\.\d{1,2})?|\b\d+\s*min(?:ute)?s?\b)/gi);
    parts.forEach((part,i)=>{
      if(i%2)node(parent,'strong',part.startsWith('**')?part.slice(2,-2):part);
      else if(part)parent.append(part);
    });
  }
}
let deadline;
function clearApproval(){
  clearTimeout(deadline);
  reply=undefined;
  $('approval').close?.();
  $('approval').hidden=true;
}
function askForConsent(e,profile){
  clearApproval();
  reply=e.turn;
  const second=e.stage===2;
  $('approval').classList.toggle('second',second);
  $('question').textContent=(second?'Confirm again for ':'Place this simulated order for ')+money(e.total)+'?';
  $('expiry').textContent=(second?'Above ₹2,000. No order placed yet. ':'')+'Expires at '+new Date(e.expires_at).toLocaleTimeString();
  $('secondCheck').hidden=!second;
  $('reviewed').checked=false;
  $('yes').disabled=busy||second;
  $('yes').textContent=second?'Confirm again':'Yes, confirm';
  if(profile){
    const details=$('reviewDetails');
    details.replaceChildren();
    node(details,'h2',second?'Confirm again':'Review order');
    node(details,'p','Deliver to '+[profile.flat,profile.address,profile.landmark,profile.city].filter(Boolean).join(', '));
    node(details,'small',profile.locationSource==='exact'?'ETA uses saved coordinates':'City-only ETA');
    const edits=node(details,'div','','cartActions');
    action(edits,'Edit delivery',async()=>{
      editCart();
      await openSettings();
      $('edit').elements.flat.focus();
    });
    action(edits,'Change budget',()=>{editCart();changeBudget();});
    for(const i of cart.items){
      const article=node(details,'article','');
      row(article,i.quantity+' × '+(i.name??i.dish.name),money(i.subtotal));
      node(article,'small',(i.restaurant.name??i.restaurant)+' · '+money(i.price??i.dish.price)+' each');
    }
    row(details,'Estimated arrival',cart.eta_minutes+' min');
    row(details,'Subtotal',money(cart.total));
    row(details,'Total',money(e.total));
    row(details,'Order limit',money(cart.budget));
    row(details,'Remaining',money(cart.budget-cart.total));
  }
  $('approval').hidden=false;
  $('approval').showModal?.();
  deadline=setTimeout(()=>{
    clearApproval();
    bubble('Approval expired. Review your cart again to get a new preview.','bubble error');
  },Math.max(0,e.expires_at-Date.now()));
}
let activeTurn,resetting=false;
async function resetChat(){
  if(resetting||$('newChat').disabled)return;
  resetting=true;
  $('newChat').disabled=true;
  activeTurn?.abort();
  $('progress').classList.toggle('notice',true);
  clearToast();
  clearApproval();
  $('reviewDetails').replaceChildren();
  $('reviewed').checked=false;
  if(recognition)recognition.onresult=null;
  stopRecognition();
  stopVoice();
  retireSuggestion();
  lastShortcut=undefined;
  latestReply='';
  $('workspace').inert=true;
  try{
    ({conversation_id}=await api('chat/reset',{conversation_id}));
    loadChats();
    const welcome=$('welcome');
    $('messages').replaceChildren(welcome);
    welcome.hidden=false;
    $('voice').open=false;
    $('speechStatus').textContent=$('message').value=$('cartMessage').textContent='';
    $('progress').textContent='New chat · Profile, cart and orders kept. Previous approval cleared.';
    showCart(await api('cart'));
  }catch{
    $('progress').textContent='Could not verify reset. Retry New chat before continuing.';
  }finally{
    resetting=false;
    $('workspace').inert=false;
    $('newChat').disabled=false;
    cartView(false);
  }
}
$('newChat').onclick=$('resetReview').onclick=resetChat;
async function send(message,refresh=false){
  if(busy||resetting||!message.trim())return;
  clearToast();
  const controller=activeTurn=new AbortController();
  const {signal}=controller;
  $('newChat').disabled=!!reply;
  retireSuggestion();
  lastShortcut=['Show my usual','Suggest a meal for now'].includes(message)?message:undefined;
  if(!refresh&&$('workspace').classList.contains('cartOpen'))cartView(false);
  busy=true;
  $('voice').open=false;
  stopRecognition();stopVoice();latestReply='';
  const reply_to=reply;
  clearApproval();
  if(!refresh){
    $('message').value='';
    bubble(message,'bubble me');
  }
  const controls=['send','preview','usual','meal','groups','profileBtn','yes','no'];
  for(const id of controls)$(id).disabled=true;
  $('progress').classList.toggle('notice',false);
  $('progress').textContent='Waiting for Genie…';
  if(!refresh)$('cartMessage').textContent='';
  showCart(cart);
  let needsBudget=false,changeAfterTurn=false,text,trace,step,confirmation,suggestion,reviewCart,done=false;
  const dishes=new Map();
  const confirmed=[];
  let edited=false,failed=false;
  const showIds=wantsIds(message);
  let source='';
  const replies=[];
  function event(e){
    if(signal.aborted)return;
    if(e.type==='text'){
      if(!text){text=bubble('');replies.push(text);source='';}
      source+=e.text;
      highlight(text,source,dishes,showIds);
      $('progress').textContent='Receiving reply…';
    }else if(e.type==='display_dishes'){
      rememberDishes(dishes,e.dishes);
    }else if(e.type==='model_retry'){
      $('progress').textContent='Gemini temporarily unavailable (HTTP '+e.status+'). Retrying this search once in 8 seconds…';
    }else if(e.type==='tool_start'){
      text=undefined;
      if(!trace){
        trace=node($('messages'),'details','','trace');
        node(trace,'summary','Order activity');
      }
      $('progress').textContent=labels[e.name]+'…';
      step=node(trace,'p',labels[e.name]+'…');
    }else if(e.type==='tool_result' && step){
      step.textContent=labels[e.name]+' · '+String(e.summary).replace(/^1 cart lines$/,'1 cart line');
      if(e.name==='add_to_cart'&&e.ok)edited=true;
      if(!e.ok){failed=true;step.className='error';trace.open=true;}
      const count=trace.childElementCount-1;
      trace.firstElementChild.textContent='Order activity · '+count+(count===1?' step':' steps');
      step=undefined;
      $('progress').textContent='Waiting for Genie…';
    }else if(e.type==='cart'){
      if(edited&&reviewCart)confirmed.push(...additions(reviewCart,e.cart));
      edited=false;
      reviewCart=e.cart;
    }
    else if(e.type==='budget_required')needsBudget=true;
    else if(e.type==='order')follow(e);
    else if(e.type==='placed')celebrate(e);
    else if(e.type==='history_error')bubble('This turn could not be saved.');
    else if(e.type==='suggestion')suggestion=e;
    else if(e.type==='confirmation')confirmation=e;
    else if(e.type==='error'){failed=true;confirmation=undefined;clearApproval();bubble(e.message,'bubble error');}
    else if(e.type==='done')done=true;
    scroll();
  }
  try{
    const res=await api('chat',{message,conversation_id,reply_to},'POST',undefined,signal);
    const stream=res.body.pipeThrough(new TextDecoderStream());
    let pending='';
    for await(const chunk of stream){
      const lines=(pending+chunk).split('\n');
      pending=lines.pop();
      for(const line of lines)if(line)event(JSON.parse(line));
    }
    // Intermediate view_cart events can precede the turn's stricter constraints.
    if(done&&confirmation){
      const profile=await api('profile',undefined,'GET',undefined,signal);
      const current=await api('cart',undefined,'GET',undefined,signal);
      if(current.version!==reviewCart.version||current.total!==confirmation.total)
        throw Error('Cart changed. Review it again to confirm.');
      showCart(current);
      if(current.selected_budget==null)changeAfterTurn=true;
      else askForConsent(confirmation,profile);
    }else if(done)showCart(await api('cart',undefined,'GET',undefined,signal));
    if(!done)throw Error('Connection interrupted. Check your cart or order status.');
    if(!failed&&!signal.aborted)added(confirmed);
  }catch(err){
    if(signal.aborted)return;
    clearApproval();
    bubble(err.message,'bubble error');
    try{showCart(await api('cart',undefined,'GET',undefined,signal));}catch{}
  }finally{
    activeTurn=undefined;
    busy=false;
    $('newChat').disabled=resetting;
    for(const id of controls)$(id).disabled=false;
    if(signal.aborted){showCart(cart);return;}
    if(step)step.textContent='Tool result unavailable';
    latestReply=replies.map(el=>el.innerText).join('\n');
    if(text&&needsBudget)action(text,'Choose budget',changeBudget);
    else if(text&&(lastShortcut||suggestion)){
      const output=text;
      if(suggestion&&done){
        suggestedButton=action(output,'Add suggested dish',()=>mutate(suggestion.dish_id,suggestion.name,1,'add'));
        suggestedButton.className='primary';
      }
      if(cart.items.length)action(output,'Edit cart',editCart);
      action(output,'Browse dishes',()=>$('browse').click());
    }
    $('progress').textContent='';
    if(reply && !$('secondCheck').hidden)$('yes').disabled=true;
    scroll();
    showCart(cart);
    loadChats();
    if(changeAfterTurn)changeBudget();
    else if(reply)$('editReview').focus();
    else if(!refresh)$('message').focus();
  }
}
$('compose').onsubmit=e=>{e.preventDefault();send($('message').value.trim());};
$('reviewed').onchange=()=>{$('yes').disabled=busy||!$('reviewed').checked;};
$('yes').onclick=()=>send('Yes');
$('ideaDiet').onclick=()=>send('Show me vegetarian dishes within my budget');
$('ideaPrice').onclick=()=>cart.selected_budget?send('Show me dishes within my budget'):changeBudget();
$('ideaTime').onclick=()=>send('Show me dishes that arrive within 30 minutes');
$('no').onclick=()=>send('No');
$('miniReview').onclick=$('preview').onclick=()=>send('Review cart');
$('usual').onclick=()=>send('Show my usual');
$('groups').onclick=async()=>{
  try{
    const {openGroups}=await import('./groups.js');
    openGroups({api,node,money,invitation,celebrate,follow});
    invitation=undefined;
  }catch{bubble('Could not open group orders. Check your connection and try again.','bubble error');}
};
$('meal').onclick=()=>send('Suggest a meal for now');
$('mic').onclick=()=>listening?stopRecognition():startRecognition();
$('speak').onclick=()=>speakLatest();
$('stopSpeech').onclick=()=>{stopVoice();$('speechStatus').textContent='Speech output stopped. Press Speak latest reply to play it again.';};
$('speechLanguage').onchange=()=>{if(listening)stopRecognition();stopVoice();};
window.addEventListener('pagehide',()=>{stopRecognition();stopVoice();});
if(!(window.SpeechRecognition||window.webkitSpeechRecognition))$('speechStatus').textContent='Speech recognition is unavailable in this browser. You can still type normally.';
if(!speechTestHooks.capabilities().output)$('speak').disabled=true;

let watch;
window.addEventListener('pagehide',()=>watch?.abort());
const lifecycle=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
function timeline(order_id,status,deliveryAt){
  const panel=$('status');
  panel.hidden=false;
  if(!$('workspace').classList.contains('cartOpen'))$('cartToggle').textContent=cartCaption();
  panel.replaceChildren();
  node(panel,'h3','Order #'+order_id);
  if(status==='CANCELLED')node(panel,'p','Cancelled');
  else{
    if(deliveryAt)node(panel,'p',(status==='DELIVERED'?'Delivered at ':'Estimated arrival ')+new Date(deliveryAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
    const list=node(panel,'ol','');
    for(const phase of lifecycle){
      const title=phase[0]+phase.slice(1).replaceAll('_',' ').toLowerCase();
      const line=node(list,'li',title);
      if(lifecycle.indexOf(phase)<lifecycle.indexOf(status))line.className='past';
      if(phase===status)line.setAttribute('aria-current','step');
    }
  }
  const notice=node(panel,'p','','small');
  notice.setAttribute('role','status');
  return notice;
}
async function follow({order_id,status}){
  watch?.abort();
  watch=new AbortController();
  const {signal}=watch;
  const title=()=> 'Order #'+order_id+' · '+status.replaceAll('_',' ');
  let notice=timeline(order_id,status);
  $('cartPanel').scrollTop=0;
  const terminal=()=>status==='DELIVERED'||status==='CANCELLED';
  function reconnect(reason){
    notice.textContent=reason;
    node($('status'),'button','Resume tracking').onclick=()=>send('Track order #'+order_id);
  }
  for(let attempt=0;attempt<4&&!signal.aborted&&!terminal();attempt++){
    notice.textContent=attempt?'Reconnecting…':'Connecting to order updates…';
    try{
      const res=await fetch('/api/orders/'+order_id+'/events',{signal,redirect:'error',
        headers:{'Last-Event-ID':order_id+'-'+status}});
      if(res.status===401){location.reload();return;}
      if(!res.ok)throw Error();
      notice.textContent='Live updates connected';
      let pending='';
      for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
        if(signal.aborted)return;
        const frames=(pending+chunk).split('\n\n');
        pending=frames.pop();
        for(const frame of frames){
          if(frame.startsWith('event: replaced'))return reconnect('Tracking moved to another view.');
          const data=frame.split('\n').find(line=>line.startsWith('data: '));
          if(!data)continue;
          const update=JSON.parse(data.slice(6));
          if(update.order_id!==order_id||update.status===status)continue;
          status=update.status;
          notice=timeline(order_id,status,update.delivery_at);
          if($('welcome').hidden)bubble(title());
          if(terminal())return;
          notice.textContent='Live updates connected';
        }
      }
    }catch{if(signal.aborted)return;}
    if(attempt<3){
      notice.textContent='Connection lost. Retrying…';
      await new Promise(resolve=>setTimeout(resolve,1000*2**attempt));
    }
  }
  if(!signal.aborted&&!terminal())reconnect('Order updates paused.');
}


// Personal orders share the same optimistic revision as direct dish edits.
async function updateOrder(path,body){
  const version=cart.version;
  try{
    const result=await api(path,body,'POST','"'+version+'"');
    clearApproval();
    retireSuggestion();
    if(path!=='cart/budget'){
      lastShortcut=undefined;
      $('draftName').value='';
    }
    showCart(result.cart);
    return result.repriced;
  }catch(err){
    if(err.status===412)showCart(await api('cart'));
    throw err;
  }
}
async function moveCart(save){
  if(busy)return;
  if(save&&!cart.selected_budget)return changeBudget();
  if(!save&&!confirm('Clear this cart and all current order limits?'))return;
  $('saveDraft').inert=true;
  const name=$('draftName').value.trim();
  try{
    await updateOrder(save?'cart/save':'cart/clear',save?{name}:{});
    $('draftName').value='';
    $('cartMessage').textContent=save?'Saved in Saved carts.':'Order cleared.';
    $('changeBudget').focus();
  }catch(err){$('cartMessage').textContent=err.message;}
  finally{$('saveDraft').inert=false;}
}
$('saveDraft').onsubmit=e=>{e.preventDefault();moveCart(true);};
$('clearOrder').onclick=()=>moveCart(false);

const library=$('library'),notice=$('libraryNote');
$('closeLibrary').onclick=()=>library.close();
async function openLibrary(saved){
  if(busy)return;
  const list=$('entries');
  list.replaceChildren();
  $('libraryTitle').textContent=saved?'Saved carts':'Order history';
  library.showModal();
  notice.textContent='Loading…';
  try{
    const data=await api(saved?'cart/saved':'orders');
    notice.textContent=data.length?'Restoring or reordering creates a draft at current prices.':
      saved?'Use Save for later in your cart to keep dishes here.':'No orders yet.';
    for(const item of data){
      const card=node(list,'article','');
      node(card,'h3',saved?item.name:'Order #'+item.order_id+' · '+item.status.replaceAll('_',' '));
      node(card,'p',new Date(item.saved_at??item.created_at).toLocaleString()+' · '+
        (saved?item.city+' · Previous limit '+money(item.budget):item.eta_minutes?'ETA at checkout '+item.eta_minutes+' min':'ETA unavailable'));
      let total=0;
      for(const line of item.items){
        const price=line.unit_price_paise*line.quantity;
        total+=price;
        row(card,line.quantity+' × '+(line.dish_name??line.dish_id),money(price/100));
      }
      row(card,saved?'Saved total':'Total',money(item.total??total/100));
      const buttons=node(card,'div','','cartActions');
      const feedback=node(card,'p','','error');
      feedback.setAttribute('role','alert');
      async function run(work){
        list.inert=true;
        feedback.textContent='';
        try{await work();}catch(err){feedback.textContent=err.message;}
        finally{list.inert=false;}
      }
      action(buttons,saved?'Restore':'Reorder',()=>{
        if(!cart.selected_budget)return changeBudget();
        const replace=cart.items.length>0;
        if(replace&&!confirm('Replace all dishes in your current cart? Your current restrictions still apply.'))return;
        run(async()=>{
          const path=saved?'cart/saved/'+item.id+'/restore':'orders/'+item.order_id+'/reorder';
          const changed=await updateOrder(path,{replace});
          library.close();
          cartView(true);
          $('cartMessage').textContent=changed.length?'Prices changed for '+changed.join(', ')+'. Check the new totals.':'Draft loaded. Review before placing.';
        });
      });
      if(saved)action(buttons,'Delete',()=>{
        if(confirm('Delete this saved cart?'))run(async()=>{
          await api('cart/saved/'+item.id,undefined,'DELETE');
          card.remove();
          notice.textContent='Saved cart deleted.';
          $('closeLibrary').focus();
        });
      });
      else action(buttons,'Track order',()=>{
        library.close();
        send('Track order #'+item.order_id);
      });
    }
  }catch{notice.textContent='Could not load your list. Close and try again.';}
}
$('historyLink').onclick=()=>openLibrary(false);
$('savedLink').onclick=()=>openLibrary(true);
$('chatLink').onclick=()=>$('message').focus();

const menu=$('mobileMenu');
function dismissMenu(){
  menu.close();
  $('side').append($('navigation'));
  $('menuToggle').setAttribute('aria-expanded','false');
  $('menuToggle').focus();
}
$('closeMenu').onclick=dismissMenu;
menu.oncancel=e=>{e.preventDefault();dismissMenu();};
$('menuToggle').onclick=()=>{
  const mobile=window.matchMedia('(max-width:1100px)').matches;
  if(mobile){
    menu.append($('navigation'));
    menu.showModal();
  }
  const collapsed=!mobile&&$('workspace').classList.toggle('collapsed');
  $('menuToggle').setAttribute('aria-expanded',String(!collapsed));
};
window.addEventListener('resize',syncMenu);
function syncMenu(){
  const mobile=window.matchMedia('(max-width:1100px)').matches;
  if(!mobile&&menu.open)dismissMenu();
  $('menuToggle').setAttribute('aria-expanded',String(menu.open||(!mobile&&!$('workspace').classList.contains('collapsed'))));
}

let listing=0;
async function loadChats(offset=0){
  const revision=++listing;
  const panel=$('recentChats');
  try{
    const rows=await api('chat/history?offset='+offset);
    if(revision!==listing)return;
    panel.replaceChildren();
    if(offset)action(panel,'Newer chats',()=>loadChats(offset-30));
    for(const entry of rows){
      const date=new Date(entry.updated_at);
      const button=action(panel,'',()=>readChat(entry),entry.title+' · '+date.toLocaleString());
      button.title=entry.title;
      node(button,'span',entry.title);
      node(button,'small',date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}));
    }
    if(rows.length===30)action(panel,'Older chats',()=>loadChats(offset+30));
  }catch{if(revision===listing)panel.textContent='Chat history unavailable';}
}
$('closeArchive').onclick=()=>$('archive').close();
async function readChat(entry){
  const path='chat/history/'+entry.id;
  const dialog=$('archive'),log=$('pastMessages');
  try{
    const messages=await api(path);
    $('archiveTitle').textContent=entry.title;
    log.replaceChildren();
    let showIds=false;
    for(const {role,body,dishes=[]} of messages){
      if(role==='user'){
        showIds=wantsIds(body);
        node(log,'p',body,'bubble me');
      }else{
        const known=new Map();
        rememberDishes(known,dishes);
        highlight(node(log,'div','','bubble'),body,known,showIds);
      }
    }
    dialog.showModal();
    dialog.scrollTop=0;
    $('deleteChat').onclick=async()=>{
      if(!window.confirm('Delete this conversation permanently?'))return;
      try{
        await api(path,undefined,'DELETE');
        dialog.close();
        if(entry.id===conversation_id){
          clearApproval();
          retireSuggestion();
          conversation_id=crypto.randomUUID();
          $('messages').replaceChildren($('welcome'));
          $('welcome').hidden=false;
          stopVoice();
          latestReply='';
          lastShortcut=undefined;
        }
        loadChats();
      }catch(err){node(log,'p',err.message,'error');}
    };
  }catch(err){$('progress').textContent=err.message;}
}

const celebrated=new Set();
function celebrate({order_id,total,eta_minutes}){
  if(!order_id||celebrated.has(order_id))return;
  celebrated.add(order_id);
  const dialog=$('success'),burst=$('confetti');
  $('receipt').textContent='Simulated order #'+order_id+' · '+money(total)+
    (eta_minutes?' · '+eta_minutes+' min':'');
  burst.replaceChildren();
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    for(let i=0;i<24;i++){
      const piece=node(burst,'i','');
      piece.style.setProperty('--travel',((i%2?-1:1)*(42+Math.random()*150))+'px');
      piece.style.animationDelay=(Math.random()*260)+'ms';
    }
  }
  dialog.showModal();
}
$('trackNow').onclick=()=>{
  $('success').close();
  cartView(true);
  $('status').scrollIntoView({block:'nearest'});
};
$('continueChat').onclick=()=>{
  $('success').close();
  $('message').focus();
};
