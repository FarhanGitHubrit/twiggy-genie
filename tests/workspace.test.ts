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
  const hooks=runInNewContext(source+'\n({stepper,highlight,timeline,askForConsent,current:()=>reply})',{
    window:{addEventListener(){}},crypto:{randomUUID},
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
