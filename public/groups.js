const panel=document.getElementById('groupPanel');
const body=document.getElementById('groupBody');
const message=document.getElementById('groupMessage');
const invites=new Map();
const label=seat=>seat===1?'Host':'Member '+seat;

export function openGroups({api,node,money,invitation,celebrate,follow}){
  const actions=parent=>node(parent,'div','','actions');
  let expiry;
  const reset=()=>{clearTimeout(expiry);body.replaceChildren();message.textContent='';};
  const get=id=>api('groups/'+id);
  const post=(id,action,data={})=>api('groups/'+id+'/'+action,data);
  let pending=false;
  async function run(work){
    if(pending)return;
    pending=true;
    const previous=document.activeElement;
    body.inert=true;
    body.setAttribute('aria-busy','true');
    const loading=setTimeout(()=>{message.textContent='Updating group…';},350);
    message.textContent='';
    try{await work();}
    catch(error){message.textContent=error.message+' Check the current group before retrying.';panel.scrollTop=0;}
    finally{
      clearTimeout(loading);
      if(message.textContent==='Updating group…')message.textContent='';
      pending=false;body.inert=false;body.setAttribute('aria-busy','false');
      if(panel.open)(previous?.isConnected&&body.contains(previous)?previous:body).focus({preventScroll:true});
    }
  }
  function button(parent,title,work,primary=false){
    const b=node(parent,'button',title,primary?'primary':'');
    b.onclick=()=>run(work);
    return b;
  }
  function field(parent,title,type='text'){
    const input=node(parent,'input','');
    input.type=type;
    input.placeholder=title;
    input.setAttribute('aria-label',title);
    return input;
  }
  async function home(){
    reset();
    panel.scrollTop=0;
    node(body,'h3','Join with an invitation');
    const join=actions(body);
    const link=field(join,'Paste invite link');
    if(invitation)link.value=location.origin+'/#join='+invitation;
    button(join,'Join group',async()=>{
      const token=link.value.trim().match(/#join=([\w-]{43})$/)?.[1];
      if(!token)throw Error('Enter a valid group invite link.');
      const g=await api('groups/join',{token});
      invitation=undefined;
      render(g);
    },!!invitation);
    node(body,'h3','Host a group');
    node(body,'p','Set an optional arrival limit, then share a private invitation link.','small');
    const create=actions(body);
    const eta=field(create,'Max minutes (optional)','number');
    eta.min='1';
    button(create,'Create group',async()=>{
      if(!eta.checkValidity())throw Error('Enter a positive whole number of minutes.');
      const result=await api('groups',eta.value?{max_eta:Number(eta.value)}:{});
      invites.set(result.id,result.token);
      render(await get(result.id));
    },!invitation);
    const list=await api('groups');
    if(list.length)node(body,'h3','Your groups');
    const links=actions(body);
    for(const {group_id} of list)button(links,'Group #'+group_id,async()=>render(await get(group_id)));
  }
  function render(g,approval){
    reset();
    panel.scrollTop=0;
    const {id,cart}=g;
    const refresh=async()=>render(await get(id));
    const top=actions(body);
    button(top,'All groups',home);
    button(top,'Refresh',refresh);
    node(body,'h3','Group #'+id+' · '+label(g.seat)+' (you)');
    node(body,'p',g.members.map(label).join(' · ')+(g.max_eta?' · '+g.max_eta+' min limit':'')+' · Manual refresh','small');
    if(g.is_host&&!g.status&&!approval){
      const links=actions(body);
      const active=g.invite_expires>Date.now();
      const token=active&&invites.get(id);
      if(token){
        const url=location.origin+'/#join='+token;
        button(links,'Copy invite link',async()=>{
          try{await navigator.clipboard.writeText(url);message.textContent='Invite copied.';}
          catch{
            const manual=field(links,'Copy this private link');
            manual.readOnly=true;manual.value=url;
            message.textContent='Select the link and copy it manually.';
          }
        });
      }else button(links,'New invite link',async()=>{
        const result=await post(id,'invite');
        invites.set(id,result.token);await refresh();
      });
      if(active)button(links,'Revoke invite',async()=>{
        await post(id,'revoke');invites.delete(id);await refresh();
      });
      node(body,'p',active?'Anyone with the link can join until '+new Date(g.invite_expires).toLocaleTimeString()+'. A new link replaces the old one.':'Invitation inactive.','small');
    }
    node(body,'h3',approval?'Review group order':'Group cart');
    if(!cart.items.length)node(body,'p','No contributions yet.');
    const own=new Map();
    const set=async(dish_id,quantity)=>render(await post(id,'items',{dish_id,quantity}));
    for(const item of cart.items){
      const row=node(body,'div','','entry');
      const info=node(row,'span','');
      node(info,'strong',label(item.seat)+' · '+item.quantity+' × '+item.name);
      node(info,'small',item.restaurant+' · '+money(item.price)+' each'+(item.blocked?' · Blocked':''));
      node(row,'strong',money(item.subtotal));
      if(item.seat===g.seat&&!g.status&&!approval){
        own.set(item.dish_id,item.quantity);
        if(item.quantity>1)button(row,'−',()=>set(item.dish_id,item.quantity-1)).setAttribute('aria-label','Decrease '+item.name);
        button(row,'+',()=>set(item.dish_id,item.quantity+1)).setAttribute('aria-label','Increase '+item.name);
        button(row,'Remove',()=>set(item.dish_id,0));
      }
    }
    node(body,'strong','Total '+money(cart.total)+(cart.items.length?' · ETA '+cart.eta_minutes+' min':''),'groupTotal');
    if(cart.error)node(body,'p',cart.error,'error');
    if(g.status){
      invites.delete(id);
      node(body,'p','Simulated order'+(g.order_id?' #'+g.order_id:'')+' · '+g.status.replaceAll('_',' '));
      if(g.is_host&&['PLACED','ACCEPTED'].includes(g.status))
        button(actions(body),'Cancel group order',async()=>render(await post(id,'cancel')));
      return;
    }
    if(approval){
      const box=node(body,'div','','review');
      const second=!!approval.acknowledgement_id;
      box.classList.toggle('second',second);
      node(box,'p',(second?'Above ₹2,000. Confirm again to place ':'Confirm simulated order for ')+
        money(cart.total)+' by '+new Date(approval.expires_at).toLocaleTimeString()+'?');
      const choices=actions(box);
      button(choices,'Back to cart',refresh);
      const confirm=button(choices,second?'Confirm again':'Confirm group order',async()=>{
        const result=await post(id,'place',{confirmed:true,confirmation_id:approval.confirmation_id,
          acknowledgement_id:approval.acknowledgement_id});
        if(result.status==='RECONFIRM_REQUIRED')render(g,{...approval,...result});
        else{
          panel.close();
          follow(result);
          celebrate({...g.cart,...result});
        }
      },true);
      if(second){
        // A double click on the first consent must never accept the challenge.
        confirm.disabled=true;
        const check=node(box,'label','');
        const reviewed=node(check,'input','');
        reviewed.type='checkbox';
        check.append(' I reviewed the total above ₹2,000.');
        reviewed.onchange=()=>{confirm.disabled=!reviewed.checked;};
      }
      expiry=setTimeout(()=>{
        confirm.disabled=true;
        box.querySelector('input')?.setAttribute('disabled','');
        node(box,'p','Preview expired. Return to the cart to review again.','error').setAttribute('role','alert');
      },Math.max(0,approval.expires_at-Date.now()));
      box.scrollIntoView({block:'nearest'});
      return;
    }
    if(g.is_host)button(actions(body),'Preview group order',async()=>{
      const review=await post(id,'preview');
      render(review.group,review);
    },true).disabled=!cart.items.length||!!cart.error;
    node(body,'h3','Add your dishes');
    const search=actions(body);
    const q=field(search,'Dish or restaurant');
    const menu=node(body,'div','','menu');
    button(search,'Browse dishes',async()=>{
      const dishes=await api('groups/'+id+'/dishes'+(q.value.trim()?'?q='+encodeURIComponent(q.value.trim()):''));
      menu.replaceChildren();
      if(!dishes.length)node(menu,'p','No matching dishes within the remaining limits.');
      for(const d of dishes){
        const row=node(menu,'div','','entry');
        const info=node(row,'span','');
        node(info,'strong',d.name+' · '+money(d.price));
        node(info,'small',d.restaurant+' · '+d.eta_minutes+' min');
        button(row,'Add',()=>set(d.id,(own.get(d.id)??0)+1));
      }
      menu.scrollTop=0;
      menu.scrollIntoView({block:'nearest'});
    });
  }
  document.getElementById('groupClose').onclick=()=>panel.close();
  panel.onclose=reset;
  panel.showModal();
  run(home);
}
