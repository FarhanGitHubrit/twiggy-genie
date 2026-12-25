const $=id=>document.getElementById(id);
const money=value=>'₹'+Number(value).toFixed(2);
const conversation_id=crypto.randomUUID();
let invitation=window.location?.hash.match(/^#join=(.*)$/)?.[1];
if(invitation){
  history.replaceState(null,'',location.pathname);
  $('inviteNotice').hidden=false;
}
let signup=false,reply,busy=false,cart,profile;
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
async function api(path,body,method=body?'POST':'GET'){
  const res=await fetch('/api/'+path,{method,credentials:'same-origin',headers:{
    'Content-Type':'application/json','X-Twiggy-Client':'browser'},body:JSON.stringify(body),redirect:'error'});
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
$('profileFields').append($('fields').content.cloneNode(true));
function showProfile(data){
  profile=data;
  $('location').textContent=data.city+' · '+data.diet;
  $('source').textContent=data.locationSource==='exact'?'Using supplied coordinates.':'ETA uses your city’s approximate center.';
}
$('profileBtn').onclick=()=>{
  for(const field of ['address','city','diet','allergens','budget']){
    $('edit').elements[field].value=field==='allergens'?profile[field].join(', '):profile[field]??'';
  }
  error($('edit'),'');
  $('profile').showModal();
};
$('close').onclick=()=>$('profile').close();
$('edit').onsubmit=async e=>{
  e.preventDefault();
  try{
    showProfile(await api('profile',fields($('edit')),'PATCH'));
    clearApproval();
    showCart(await api('cart'));
    $('profile').close();
    bubble('Profile updated. Review your cart again before confirming.');
  }catch(err){error($('edit'),err.message);}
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
function showCart(data){
  cart=data;
  const lines=$('lines'),totals=$('totals');
  lines.replaceChildren();
  totals.replaceChildren();
  $('count').textContent=cart.items.length+(cart.items.length===1?' dish':' dishes');
  if(!cart.items.length)node(lines,'p','No dishes yet.');
  for(const i of cart.items){
    row(lines,i.quantity+' × '+(i.name??i.dish.name),money(i.subtotal));
    node(lines,'small',typeof i.restaurant==='string'?i.restaurant:i.restaurant.name);
  }
  row(totals,'Total',money(cart.total));
  row(totals,'ETA',cart.items.length?cart.eta_minutes+' min':'—');
  row(totals,'Budget',money(cart.budget));
  for(const message of cart.errors)node(totals,'p',message,'error');
  $('preview').disabled=busy||!cart.items.length||!!cart.errors.length;
}
function scroll(){const log=$('messages');log.scrollTop=log.scrollHeight;}
function bubble(text,cls='bubble'){
  $('welcome').hidden=true;
  const el=node($('messages'),'div',text,cls);
  scroll();
  return el;
}
function clearApproval(){reply=undefined;$('approval').hidden=true;}
async function send(message){
  if(busy||!message.trim())return;
  busy=true;
  stopVoice();latestReply='';
  const reply_to=reply;
  clearApproval();
  $('message').value='';
  bubble(message,'bubble me');
  for(const id of ['send','preview','usual','meal','profileBtn','yes','no'])$(id).disabled=true;
  $('progress').textContent='Genie is working…';
  let text,trace,done=false;
  function event(e){
    if(e.type==='text'){
      text??=bubble('');
      text.textContent+=e.text;
      latestReply+=e.text;
    }else if(e.type==='tool_start'){
      text=undefined;
      trace=bubble(labels[e.name]+'…','trace');
    }else if(e.type==='tool_result' && trace){
      trace.textContent=labels[e.name]+' · '+e.summary;
    }else if(e.type==='cart')showCart(e.cart);
    else if(e.type==='order')follow(e);
    else if(e.type==='confirmation'){
      reply=e.turn;
      $('question').textContent=(e.stage===2?'Confirm again · ':'Confirm order · ')+money(e.total);
      $('approval').hidden=false;
    }else if(e.type==='error')bubble(e.message,'bubble error');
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
    if(!done)throw Error('Connection interrupted. Check your cart or order status.');
  }catch(err){
    clearApproval();
    bubble(err.message,'bubble error');
    try{showCart(await api('cart'));}catch{}
  }finally{
    busy=false;
    for(const id of ['send','usual','meal','profileBtn','yes','no'])$(id).disabled=false;
    $('progress').textContent='Keep your delivery address in Profile.';
    showCart(cart);
    $('message').focus();
  }
}
$('compose').onsubmit=e=>{e.preventDefault();send($('message').value.trim());};
$('yes').onclick=()=>send('Yes');
$('no').onclick=()=>send('No');
$('preview').onclick=()=>send('Review cart');
$('usual').onclick=()=>send('Show my usual');
$('groups').onclick=async()=>{
  const {openGroups}=await import('./groups.js');
  openGroups({api,node,money,invitation});
  invitation=undefined;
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
async function follow({order_id,status}){
  watch?.abort();
  watch=new AbortController();
  const {signal}=watch;
  const panel=$('status');
  const title=()=> 'Order #'+order_id+' · '+status.replaceAll('_',' ');
  panel.hidden=false;
  panel.textContent=title();
  const terminal=()=>status==='DELIVERED'||status==='CANCELLED';
  for(let attempt=0;attempt<4&&!signal.aborted&&!terminal();attempt++){
    try{
      const res=await fetch('/api/orders/'+order_id+'/events',{signal,redirect:'error',
        headers:{'Last-Event-ID':order_id+'-'+status}});
      if(res.status===401){location.reload();return;}
      if(!res.ok)throw Error();
      let pending='';
      for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
        if(signal.aborted)return;
        const frames=(pending+chunk).split('\n\n');
        pending=frames.pop();
        for(const frame of frames){
          if(frame.startsWith('event: replaced')){panel.textContent+=' · Live tracking moved to another view.';return;}
          const data=frame.split('\n').find(line=>line.startsWith('data: '));
          if(!data)continue;
          const update=JSON.parse(data.slice(6));
          if(update.order_id!==order_id||update.status===status)continue;
          status=update.status;
          panel.textContent=title();
          bubble(title());
          if(terminal())return;
        }
      }
    }catch{if(signal.aborted)return;}
    await new Promise(resolve=>setTimeout(resolve,1000*2**attempt));
  }
  if(!signal.aborted&&!terminal())panel.textContent+=' · Send “Track order #'+order_id+'” to reconnect.';
}

