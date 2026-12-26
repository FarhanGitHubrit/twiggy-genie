const $=id=>document.getElementById(id);
const dialog=$('profile'),form=$('edit'),discard=$('discardProfile');
const diets=[
  ['veg','Vegetarian','Vegetarian dishes only.'],
  ['jain','Jain','Vegetarian and marked Jain-friendly.'],
  ['eggetarian','Eggetarian','Vegetarian and egg dishes.'],
  ['nonveg','Non-vegetarian','All dishes, including meat and fish.']
];
const allergens=new Map([
  ['dairy','Dairy'],['egg','Egg'],['gluten','Gluten'],['peanut','Peanut'],
  ['tree_nut','Tree nuts'],['shellfish','Shellfish'],['soy','Soy']
]);
const names=values=>values.map(value=>allergens.get(value)??value).join(', ');
const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const cities=$('fields').content.querySelector('[name=city]');
$('deliveryCity').append(...Array.from(cities.options,o=>o.cloneNode(true)));

for(const [value,title,description] of diets){
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='radio';input.name='diet';input.value=value;
  const text=document.createElement('span'),heading=document.createElement('strong');
  heading.textContent=title;
  text.append(heading,description);
  label.append(input,text);
  $('diets').append(label);
}
for(const [value,name] of allergens){
  const chip=document.createElement('button');
  chip.type='button';chip.value=value;chip.textContent=name;
  chip.setAttribute('aria-label','Exclude '+name);
  $('exclusions').append(chip);
}

export async function openProfile(api,onSave){
  if(dialog.open)return;
  const {email,profile:saved,revision}=await api('profile/settings');
  if(dialog.open)return;
  const {city,address,budget,diet}=form.elements;
  const excluded=new Set(saved.allergens);
  const unknown=saved.allergens.filter(a=>!allergens.has(a));
  let coordinates=saved.locationSource==='exact'?{lat:saved.lat,lng:saved.lng}:null;
  let busy=false,locating=false,request=0;
  const initials=email?.split('@')[0].split(/[^a-z0-9]+/i).filter(Boolean).slice(0,2).map(part=>part[0]).join('');
  $('avatar').textContent=initials?.toUpperCase()||'•';
  $('identity').textContent=email||'Signed-in account';
  $('savedSummary').textContent=[saved.city,diets.find(d=>d[0]===saved.diet)?.[1]??saved.diet,
    currency.format(saved.budget),saved.allergens.length?'Excludes '+names(saved.allergens):'No exclusions'].join(' · ');
  city.value=saved.city;
  address.value=saved.address??'';
  const extra=['flat','landmark'];
  for(const key of extra)form.elements[key].value=saved[key]??'';
  budget.value=String(saved.budget);
  diet.value=saved.diet;
  const error=$('settingsError');
  error.textContent='';
  budget.removeAttribute('aria-invalid');

  function changes(){
    const data={};
    if(saved.city!==city.value)data.city=city.value;
    for(const key of extra){
      const value=form.elements[key].value.trim()||null;
      if(value!==(saved[key]??null))data[key]=value;
    }
    const trimmed=address.value.trim()||null;
    if(saved.address!==trimmed)data.address=trimmed;
    if(saved.diet!==diet.value)data.diet=diet.value;
    if(saved.budget!==budget.valueAsNumber)data.budget=budget.valueAsNumber;
    if(saved.allergens.length!==excluded.size||saved.allergens.some(a=>!excluded.has(a)))
      data.allergens=[...excluded];
    // Never persist the server's computed city centroid as exact coordinates.
    if(coordinates){
      if(saved.locationSource!=='exact'||coordinates.lat!==saved.lat||coordinates.lng!==saved.lng||
        'address' in data||'city' in data)Object.assign(data,coordinates);
    }else if(saved.locationSource==='exact')Object.assign(data,{lat:null,lng:null});
    return data;
  }
  const dirty=()=>Object.keys(changes()).length>0;
  function update(){
    for(const chip of $('exclusions').children)chip.setAttribute('aria-pressed',String(excluded.has(chip.value)));
    $('excludedList').textContent=excluded.size?'Excluded: '+names([...excluded]):'No allergens excluded.';
    $('dirty').textContent=busy?'Saving…':dirty()?'Unsaved changes':'';
    $('saveProfile').disabled=busy||locating||!dirty()||unknown.length>0;
    $('locate').disabled=locating;
    $('cityOnly').disabled=!coordinates&&!locating;
    if(unknown.length)error.textContent='Unrecognized saved exclusion: '+names(unknown)+'. Saving is blocked to preserve it. Reload to check for updates.';
  }
  function locationStatus(message=''){
    const draft=changes();
    const pending='lat' in draft || 'city' in draft;
    const source=coordinates?'Device location for ETA · '+city.value+'. '+
      (pending?'Save to apply.':'Choose Use city only and save to clear coordinates.'):
      'City-only ETA · '+city.value+'. '+(pending?'Save to apply.':'Coordinates are optional.');
    $('source').textContent=message+source+' Street addresses are not geocoded.';
    update();
  }
  function resetLocation(){
    request++;
    locating=false;
    coordinates=null;
    locationStatus();
  }
  $('cityOnly').onclick=resetLocation;
  $('locate').onclick=()=>{
    if(!city.value||city.selectedIndex<0)return locationStatus('Select a delivery city first. ');
    if(!navigator.geolocation)return locationStatus('This browser does not support device location. ');
    const id=++request;
    locating=true;
    $('source').textContent='Waiting for location permission. Choose city only to stop.';
    update();
    function finish(coords,message){
      if(!dialog.open||request!==id)return;
      locating=false;
      if(coords){
        const {latitude:lat,longitude:lng}=coords;
        if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)
          return locationStatus('Invalid coordinates. Retry or use city only. ');
        coordinates={lat,lng};
      }
      locationStatus(message);
    }
    try{
      navigator.geolocation.getCurrentPosition(p=>finish(p.coords,''),
        e=>finish(null,e.code===1?'Permission denied. Check browser permissions or use city only. ':
          e.code===3?'Location timed out. Retry or use city only. ':'Device location unavailable. Retry or use city only. '),
        {enableHighAccuracy:true,timeout:10000,maximumAge:0});
    }catch{finish(null,'Location unavailable. ');}
  };
  $('exclusions').onclick=e=>{
    const chip=e.target.closest('button');
    if(!chip)return;
    if(!excluded.delete(chip.value))excluded.add(chip.value);
    update();
  };
  form.oninput=e=>{
    error.textContent='';
    budget.removeAttribute('aria-invalid');
    if(e.target===city){
      for(const key of extra)if(form.elements[key].value.trim()===saved[key])form.elements[key].value='';
      if(address.value.trim()===saved.address)address.value='';
      resetLocation();
    }else if(e.target===address)resetLocation();
    else update();
  };
  function warn(e){
    if(dirty()){e.preventDefault();e.returnValue=true;}
  }
  function close(){
    request++;
    window.removeEventListener('beforeunload',warn);
    dialog.close();
  }
  function cancel(){
    if(busy)return;
    if(dirty())discard.showModal();
    else close();
  }
  dialog.oncancel=e=>{e.preventDefault();cancel();};
  $('cancelEdit').onclick=$('close').onclick=cancel;
  $('keepEdit').onclick=()=>discard.close();
  $('discardEdit').onclick=()=>{discard.close();close();};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy||locating||unknown.length||!dirty())return;
    if(!budget.validity.valid||!Number.isFinite(budget.valueAsNumber)||budget.valueAsNumber*100>2**52){
      error.textContent='Enter a positive INR amount with up to two decimal places.';
      budget.setAttribute('aria-invalid','true');
      budget.focus();
      return;
    }
    busy=true;
    $('settingsScroll').inert=true;
    update();
    try{
      const savedProfile=await api('profile',changes(),'PATCH',revision);
      close();
      await onSave(savedProfile);
    }catch(err){
      error.textContent=err.status===400?'Check the address, diet, exclusions and budget before saving.':
        [412,422].includes(err.status)?err.message:'Could not save. Check your connection and try again.';
      error.focus();
    }finally{
      busy=false;
      $('settingsScroll').inert=false;
      update();
    }
  };
  locationStatus();
  window.addEventListener('beforeunload',warn);
  dialog.showModal();
  $('settingsScroll').scrollTop=0;
}
