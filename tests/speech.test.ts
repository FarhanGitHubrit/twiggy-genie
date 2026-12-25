import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';

function browser(supported=true){
  const elements:Record<string,any>={};
  const get=(id:string)=>elements[id]??={
    content:{cloneNode(){}},append(){},focus(){},setAttribute(k:string,v:string){this[k]=v;}
  };
  let mic:any,spoken:any,requests=0;
  const window:any={addEventListener(){}};
  if(supported)Object.assign(window,{
    webkitSpeechRecognition:class{
      start(){mic=this;mic.onstart();}
      stop(){}
    },
    SpeechSynthesisUtterance:class{constructor(text:string){Object.assign(this,{text});}},
    speechSynthesis:{speak(value:unknown){spoken=value;},cancel(){spoken=null;}}
  });
  get('speechLanguage').value='hi-IN';
  const source=readFileSync('public/app.js','utf8').replace('export const speechTestHooks','const speechTestHooks');
  const hooks=runInNewContext(source+'\nlatestReply="Written reply"; speechTestHooks;',Object.assign(window,{
    window,crypto:{randomUUID},document:{getElementById:get,addEventListener(){}},fetch(){requests++;}
  }));
  return {get,hooks,window,mic:()=>mic,spoken:()=>spoken,requests:()=>requests};
}

test('simulated recognition only drafts even explicit consent and handles permission denial',()=>{
  const b=browser();
  b.get('mic').onclick();
  assert.equal(b.mic().lang,'hi-IN');
  b.mic().onresult({resultIndex:0,results:[[{transcript:'हाँ जी'}]]});
  assert.equal(b.get('message').value,'हाँ जी');
  b.get('message').value='नहीं';
  b.mic().onend();
  b.hooks.startRecognition();
  b.mic().onerror({error:'not-allowed'});
  assert.match(b.get('speechStatus').textContent,/denied/);
  assert.equal(b.get('message').value,'नहीं');
  assert.equal(b.requests(),0);
});

test('simulated synthesis plays on demand, reports failure and stops',()=>{
  const b=browser();
  b.get('speak').onclick();
  assert.equal(b.spoken().text,'Written reply');
  assert.equal(b.spoken().lang,'hi-IN');
  b.spoken().onerror();
  assert.match(b.get('speechStatus').textContent,/failed/);
  b.hooks.speakLatest();
  b.get('stopSpeech').onclick();
  assert.equal(b.spoken(),null);
  b.window.speechSynthesis.speak=()=>{throw Error('device unavailable');};
  b.hooks.speakLatest();
  assert.match(b.get('speechStatus').textContent,/failed/);
});

test('unsupported browser retains typed draft and written fallback',()=>{
  const b=browser(false);
  b.get('message').value='typed';
  b.hooks.startRecognition();
  assert.match(b.get('speechStatus').textContent,/type normally/);
  assert.equal(b.get('speak').disabled,true);
  b.hooks.speakLatest();
  assert.match(b.get('speechStatus').textContent,/written reply/);
  assert.equal(b.get('message').value,'typed');
});
