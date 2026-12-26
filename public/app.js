const $=id=>document.getElementById(id);
const money=value=>'₹'+Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const conversation_id=crypto.randomUUID();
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
async function api(path,body,method=body?'POST':'GET',revision){
  const res=await fetch('/api/'+path,{method,credentials:'same-origin',headers:{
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
  $('location').textContent=data.city+' · '+({veg:'Vegetarian',jain:'Jain',nonveg:'Non-vegetarian',eggetarian:'Eggetarian'})[data.diet]+' · '+money(data.budget);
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
    const note='Saved default '+money(saved.budget)+'. '+(over?
      'Cart is '+money(cart.total-cart.budget)+' over budget. Remove items or change the budget.':
      cart.errors.length?'Remove blocked dishes before checkout.':
      cart.items.length?'Review your cart again before confirming.':'');
    $('cartMessage').className='';
    $('cartMessage').textContent=note;
    if($('catalog').open)await browse(1,over?'Saved default '+money(saved.budget)+'.':note);
    if(lastShortcut)await send(lastShortcut,true);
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
let settingsRevision,saving=false;
function budgetPending(value){
  saving=value;
  for(const id of ['newBudget','clearBudget','cancelBudget','saveBudget'])$(id).disabled=value;
}
async function changeBudget(){
  if(busy||budgetDialog.open)return;
  $('budgetError').textContent='';
  $('savedDefault').textContent='Loading saved default…';
  amount.value='';
  amount.removeAttribute('aria-invalid');
  budgetPending(true);
  budgetDialog.showModal();
  try{
    const {profile,revision}=await api('profile/settings');
    settingsRevision=revision;
    $('savedDefault').textContent='Saved default '+money(profile.budget)+
      (cart.constraints.max_total!==undefined?' · Explicit order limit '+money(cart.constraints.max_total):'');
    amount.value=String(profile.budget);
    budgetPending(false);
    amount.focus();
    amount.select();
  }catch{
    saving=false;
    $('cancelBudget').disabled=false;
    $('budgetError').textContent='Could not load your budget. Close and retry.';
  }
}
$('changeBudget').onclick=$('browseBudget').onclick=changeBudget;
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
    const saved=await api('profile',{budget},'PATCH',settingsRevision);
    await refreshProfile(saved);
    budgetDialog.close();
  }catch(err){
    $('budgetError').textContent=err.status===412?'Settings changed. Cancel and reopen Change budget.':
      'Could not save your budget. Check the amount and try again.';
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
  $('workspace').hidden=$('account').hidden=false;
  $('access').hidden=true;
  $('message').focus();
  if(invitation) $('groups').click();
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
  $('workspace').classList.toggle('cartOpen',open);
  $('cartToggle').setAttribute('aria-expanded',String(open));
  $('cartToggle').textContent=open?'Back to chat':cartCaption();
  if(open){$('cartPanel').scrollTop=0;$('cartPanel').focus();}
  else $('message').focus();
}
$('cartToggle').onclick=()=>cartView(!$('workspace').classList.contains('cartOpen'));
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
async function mutate(id,name,quantity,mode){
  if(busy)return;
  busy=true;
  clearApproval();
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
    retireSuggestion();
    lastShortcut=undefined;
    $('cartMessage').className='';
    $('cartMessage').textContent=name+(quantity?mode==='add'?' added.':' updated.':' removed.')+
      ' Total '+money(cart.total)+' · '+money(Math.max(0,cart.budget-cart.total))+' remaining.';
    if(browsing){
      await browse(1,name+' added. Cart total '+money(cart.total)+'.');
      $('resultsInfo').focus({preventScroll:true});
    }else if(mode==='add')editCart();
  }catch(err){
    let refreshed=false;
    try{cart=await api('cart');refreshed=true;}catch{}
    message.className='error';
    const reason=err.message!=='Budget exceeded'?err.message:reducing?
      'That quantity would still be over budget. Remove a dish or change the budget.':
      'This addition would exceed your order budget.';
    message.textContent=refreshed?reason+' '+money(Math.max(0,cart.budget-cart.total))+' remaining.':
      'Could not verify your cart. Reload before retrying.';
    if(browsing)$('catalog').scrollTop=0;
    else if(mode==='add')editCart();
  }finally{
    busy=false;
    $('lines').inert=$('compose').inert=$('shortcuts').inert=false;
    $('matches').inert=$('searchDishes').inert=false;
    $('pages').inert=false;
    $('changeBudget').disabled=$('browseBudget').disabled=$('profileBtn').disabled=$('backCart').disabled=false;
    showCart(cart);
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
  $('cartLimit').textContent='Limit '+money(data.budget)+(data.budget<data.profile_budget?' · Lower order limit':'');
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
  row(totals,'Order budget',money(cart.budget));
  row(totals,'Remaining',money(Math.max(0,cart.budget-cart.total)));
  row(totals,'Estimated arrival',cart.items.length?cart.eta_minutes+' min':'—');
  row(totals,'Total',money(cart.total));
  totals.lastElementChild.classList.add('total');
  for(const message of cart.errors)node(totals,'p',message==='Budget exceeded'?
    'Cart is '+money(cart.total-cart.budget)+' over budget. Remove items or explicitly change your budget before checkout.':message,'error');
  $('preview').disabled=busy||!cart.items.length||!!cart.errors.length;
}
function scroll(){const log=$('messages');log.scrollTop=log.scrollHeight;}
function bubble(text,cls='bubble'){
  $('welcome').hidden=true;
  const el=node($('messages'),'div',text,cls);
  scroll();
  return el;
}
// Format only literal monetary and time spans. Model output always remains text.
function highlight(el){
  const parts=el.textContent.split(/(₹\s*[\d,]+(?:\.\d{1,2})?|\b\d+\s*min(?:ute)?s?\b)/gi);
  el.replaceChildren();
  parts.forEach((part,i)=>{if(i%2)node(el,'strong',part);else el.append(part);});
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
  $('question').textContent=(second?'Second confirmation required · ':'Review simulated order · ')+money(e.total);
  $('expiry').textContent=(second?'Above ₹2,000. No order placed yet. ':'')+'Expires at '+new Date(e.expires_at).toLocaleTimeString();
  $('secondCheck').hidden=!second;
  $('reviewed').checked=false;
  $('yes').disabled=busy||second;
  $('yes').textContent=second?'Confirm again':'Yes, confirm';
  if(profile){
    const details=$('reviewDetails');
    details.replaceChildren();
    node(details,'h2',second?'Confirm again':'Review order');
    node(details,'p','Deliver to '+[profile.address,profile.city].filter(Boolean).join(', '));
    for(const i of cart.items){
      const article=node(details,'article','');
      row(article,i.quantity+' × '+i.name,money(i.subtotal));
      node(article,'small',i.restaurant+' · '+money(i.price)+' each');
    }
    row(details,'Estimated arrival',cart.eta_minutes+' min');
    row(details,'Budget',money(cart.budget));
    row(details,'Remaining',money(cart.budget-cart.total));
  }
  $('approval').hidden=false;
  $('approval').showModal?.();
  deadline=setTimeout(()=>{
    clearApproval();
    bubble('Approval expired. Review your cart again to get a new preview.','bubble error');
  },Math.max(0,e.expires_at-Date.now()));
}
async function send(message,refresh=false){
  if(busy||!message.trim())return;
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
  $('progress').textContent='Waiting for Genie…';
  if(!refresh)$('cartMessage').textContent='';
  showCart(cart);
  let text,trace,step,confirmation,suggestion,done=false;
  const outputs=[];
  function event(e){
    if(e.type==='text'){
      if(!text){text=bubble('');outputs.push(text);}
      text.append(e.text);
      latestReply+=e.text;
      $('progress').textContent='Receiving reply…';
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
      if(!e.ok){step.className='error';trace.open=true;}
      const count=trace.childElementCount-1;
      trace.firstElementChild.textContent='Order activity · '+count+(count===1?' step':' steps');
      step=undefined;
      $('progress').textContent='Waiting for Genie…';
    }else if(e.type==='cart')showCart(e.cart);
    else if(e.type==='order')follow(e);
    else if(e.type==='suggestion')suggestion=e;
    else if(e.type==='confirmation')confirmation=e;
    else if(e.type==='error'){confirmation=undefined;clearApproval();bubble(e.message,'bubble error');}
    else if(e.type==='done')done=true;
    scroll();
  }
  try{
    const res=await api('chat',{message,conversation_id,reply_to});
    const stream=res.body.pipeThrough(new TextDecoderStream());
    let pending='';
    for await(const chunk of stream){
      const lines=(pending+chunk).split('\n');
      pending=lines.pop();
      for(const line of lines)if(line)event(JSON.parse(line));
    }
    if(done&&!confirmation)showCart(await api('cart'));
    if(confirmation&&done)askForConsent(confirmation,await api('profile'));
    if(!done)throw Error('Connection interrupted. Check your cart or order status.');
  }catch(err){
    clearApproval();
    bubble(err.message,'bubble error');
    try{showCart(await api('cart'));}catch{}
  }finally{
    busy=false;
    for(const id of controls)$(id).disabled=false;
    if(step)step.textContent='Tool result unavailable';
    for(const output of outputs)highlight(output);
    if(outputs.length&&(lastShortcut||suggestion)){
      const output=outputs.at(-1);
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
    if(reply)$('editReview').focus();
    else if(!refresh)$('message').focus();
  }
}
$('compose').onsubmit=e=>{e.preventDefault();send($('message').value.trim());};
$('reviewed').onchange=()=>{$('yes').disabled=busy||!$('reviewed').checked;};
$('yes').onclick=()=>send('Yes');
$('ideaDiet').onclick=()=>send('Show me vegetarian dishes within my budget');
$('ideaPrice').onclick=()=>send('Show me dishes within my budget');
$('ideaTime').onclick=()=>send('Show me dishes that arrive within 30 minutes');
$('no').onclick=()=>send('No');
$('preview').onclick=()=>send('Review cart');
$('usual').onclick=()=>send('Show my usual');
$('groups').onclick=async()=>{
  try{
    const {openGroups}=await import('./groups.js');
    openGroups({api,node,money,invitation});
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
          bubble(title());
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

