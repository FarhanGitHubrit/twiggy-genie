import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';

function workspace(){
  const elements=new Map();
  function createElement(tag:string){
    const children:any[]=[];
    return {
      tag,children,classList:{toggle(){},contains(){return false;}},
      append(child:unknown){children.push(child);},
      replaceChildren(){children.length=0;},
      setAttribute(key:string,value:string){Object.assign(this,{[key]:value});}
    };
  }
  function get(id:string){
    if(!elements.has(id))elements.set(id,createElement('div'));
    return elements.get(id);
  }
  const source=readFileSync('public/app.js','utf8').replace('export const speechTestHooks','const speechTestHooks');
  let expire:()=>void;
  const hooks=runInNewContext(source+'\n({celebrate,additions,stepper,highlight,timeline,askForConsent,current:()=>reply})',{
    window:{addEventListener(){},matchMedia(){return {matches:true};}},crypto:{randomUUID},
    document:{createElement,getElementById:get,addEventListener(){}},
    setTimeout(callback:()=>void){expire=callback;},clearTimeout(){}
  });
  return {get,hooks,expire:()=>expire()};
}

test('chat highlights INR and ETA while leaving untrusted markup as text',()=>{
  const {get,hooks}=workspace();
  const el=get('reply');
  el.textContent='<img onerror=bad()> ₹2,058.00 · 52 minutes';
  hooks.highlight(el);
  assert.equal(el.children[0],'<img onerror=bad()> ');
  assert.deepEqual(el.children.filter((c:any)=>c.tag).map((c:any)=>[c.tag,c.textContent]),
    [['strong','₹2,058.00'],['strong','52 minutes']]);
});

test('second confirmation requires fresh acknowledgement and expiry clears the reply turn',()=>{
  const {get,hooks,expire}=workspace();
  const preview={total:2058,expires_at:Date.now()+300000};
  hooks.askForConsent({...preview,turn:1,stage:1});
  assert.equal(get('secondCheck').hidden,true);
  get('reviewed').checked=true;
  hooks.askForConsent({...preview,turn:2,stage:2});
  assert.equal(get('reviewed').checked,false);
  assert.equal(get('yes').disabled,true);
  get('reviewed').checked=true;
  get('reviewed').onchange();
  assert.equal(get('yes').disabled,false);
  assert.equal(hooks.current(),2);
  expire();
  assert.equal(hooks.current(),undefined);
  assert.equal(get('approval').hidden,true);
  assert.match(get('messages').children[0].textContent,/expired/);
});

test('repeated browse taps use the displayed quantity and label each dish',()=>{
  const {get,hooks}=workspace();
  const steps=hooks.stepper(get('card'),'Rice',1,(n:number)=>{steps.value.textContent=String(n);});
  assert.equal(steps.less.disabled,true);
  assert.equal(steps.more['aria-label'],'Increase quantity of Rice');
  steps.more.onclick();
  steps.more.onclick();
  steps.more.onclick();
  assert.equal(steps.value.textContent,'4');
  steps.less.onclick();
  assert.equal(steps.value.textContent,'3');
});

test('timeline marks only the reported step and replaces all progress on cancellation',()=>{
  const {get,hooks}=workspace();
  hooks.timeline(17,'PREPARING');
  const panel=get('status');
  const steps=panel.children.find((c:any)=>c.tag==='ol').children;
  assert.deepEqual(steps.filter((c:any)=>c['aria-current']==='step').map((c:any)=>c.textContent),['Preparing']);
  assert.equal(steps.filter((c:any)=>c.className==='past').length,2);
  hooks.timeline(17,'CANCELLED');
  assert.equal(panel.children.some((c:any)=>c.tag==='ol'),false);
  assert.equal(panel.children[1].textContent,'Cancelled');
});

test('add feedback counts only positive quantity changes across both server cart shapes',()=>{
  const {hooks}=workspace();
  const before={items:[{dish:{id:'x',name:'Rice'},quantity:2}]};
  const next={items:[{dish_id:'x',name:'Rice',quantity:3}]};
  assert.deepEqual([...hooks.additions(before,next)],['1 × Rice']);
  assert.equal(hooks.additions(next,next).length,0);
  assert.equal(hooks.additions(next,before).length,0);
  assert.deepEqual([...hooks.additions({items:[]},before)],['2 × Rice']);
});

test('Genie bold and ordered or unordered lists keep markup and URLs inert',()=>{
  const {get,hooks}=workspace();
  const el=get('reply');
  const attack='<img src=x onerror=alert(1)>';
  hooks.highlight(el,'**Options**\n- **'+attack+'** ₹210\n* [click](javascript:alert(1))\n1. <svg onload=alert(1)>');
  assert.deepEqual(el.children.map((child:any)=>child.tag),['strong','ul','ol']);
  const [,bullets,numbers]=el.children;
  assert.equal(bullets.children.length,2);
  assert.equal(bullets.children[0].children[0].textContent,attack);
  assert.equal(bullets.children[1].children[0],'[click](javascript:alert(1))');
  assert.equal(numbers.children[0].children[0],'<svg onload=alert(1)>');
  assert.doesNotMatch(readFileSync('public/app.js','utf8'),/innerHTML|insertAdjacentHTML/);
});

test('suggestion presentation uses only known dish data and retains requested or ambiguous IDs',()=>{
  const {get,hooks}=workspace();
  const el=get('reply');
  const dish={name:'Rice',price:210.25,eta_minutes:24,ambiguous:false};
  const dishes=new Map([['D0123',dish]]);
  const render=(line:string,ids=false)=>{
    hooks.highlight(el,line,dishes,ids);
    return el.children.map((part:any)=>part.textContent??part).join('');
  };
  assert.equal(render('**Rice** (Dish ID: D0123)'),'Rice · ₹210.25 · 24 min');
  assert.equal(render('D0123 · ₹210.25 · 24 min'),'Rice · ₹210.25 · 24 min');
  assert.equal(render('D0999'),'D0999');
  dishes.set('D0456',{...dish});
  assert.equal(render('**Rice** (ID: `D0123`) · peanut-free'),'Rice · no listed peanut allergen · ₹210.25 · 24 min');
  assert.match(render('Rice D0123 or Rice D0456'),/D0123.*D0456/);
  assert.match(render('Rice (D0123)',true),/D0123/);
  dish.ambiguous=true;
  assert.match(render('Rice (D0123)'),/D0123/);
});

test('success card deduplicates a completed order and reduced motion creates no confetti',()=>{
  const {get,hooks}=workspace();
  let opens=0;
  get('success').showModal=()=>opens++;
  const receipt={order_id:7,total:184,eta_minutes:28};
  hooks.celebrate(receipt);
  hooks.celebrate({...receipt});
  assert.equal(opens,1);
  assert.equal(get('confetti').children.length,0);
  assert.match(get('receipt').textContent,/#7.*184.00.*28 min/);
});
