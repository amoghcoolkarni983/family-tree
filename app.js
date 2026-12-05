(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const STORAGE = 'kulkarni-family-v1';
  const clone = value => JSON.parse(JSON.stringify(value));
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  let people = clone(window.INITIAL_FAMILY), mode = 'tree', query = '', database = false;
  let photoIds = new Set();
  let scale = 1, offset = {x:0,y:0}, bounds = {width:1000,height:800}, selectedId = null;
  let saveQueue = Promise.resolve(), revision = null;
  let branch = null, positions = new Map();
  const collapsed = new Set();
  const genderLabels = {unknown:'Not recorded',male:'Male',female:'Female',other:'Other'};
  const genderSymbols = {unknown:'○',male:'♂',female:'♀',other:'◇'};
  const statusLabel = p => p.deceased === true ? 'Yes' : p.deceased === false ? 'No' : 'Not recorded';
  const matchesSearch = p => [p.name,p.nickname,p.marriedName,p.degree,p.spouseName,p.inLawFamily,p.dob,p.dod].some(value => String(value || '').toLowerCase().includes(query));
  let personIndex = new Map(), childIndex = new Map(), generationIndex = new Map(), descendantIndex = new Map();
  const childrenOf = id => childIndex.get(id) || [];
  const personById = id => personIndex.get(id);
  const spouseOf = p => personById(p?.spouseId);
  const spouseName = p => spouseOf(p)?.name || p.spouseName || '';
  function graphHost(p) {
    const spouse=spouseOf(p);
    if(!spouse||p.parentId||childrenOf(p.id).length)return p;
    if(spouse.parentId||childrenOf(spouse.id).length)return spouse;
    return people.find(person=>person.id===p.id||person.id===spouse.id);
  }
  const initials = name => name.split(/\s+/).slice(0,2).map(part => part[0]).join('');
  const photoUrl = id => `/api/photos/${encodeURIComponent(id)}`;
  const avatarContent = (id,name) => photoIds.has(id) ? `<img src="${escape(photoUrl(id))}" alt="">` : escape(initials(name));
  function generation(person) {
    if(generationIndex.has(person.id))return generationIndex.get(person.id);
    const host=graphHost(person);if(host.id!==person.id){const depth=generation(host);generationIndex.set(person.id,depth);return depth;}
    let depth = 1, current = person, seen = new Set([person.id]);
    while (current.parentId) {
      current = personById(current.parentId);
      if (!current || seen.has(current.id)) break;
      seen.add(current.id); depth++;
    }
    generationIndex.set(person.id,depth);return depth;
  }
  function validate(data) {
    if (!Array.isArray(data) || data.length > 10000) throw new Error('Backup must contain an array of up to 10,000 people.');
    const ids = new Set();
    const clean = data.map(p => {
      if (!p || typeof p.id !== 'string' || !p.id || p.id.length>200 || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim()) throw new Error('Each person needs a unique ID and a name.');
      ids.add(p.id);
      if (p.parentId != null && typeof p.parentId !== 'string') throw new Error('Invalid parent ID.');
      if(p.spouseId != null && typeof p.spouseId !== 'string')throw new Error('Invalid spouse ID.');
      if(p.gender != null && !Object.hasOwn(genderLabels,p.gender))throw new Error('Invalid gender.');
      if(p.deceased != null && typeof p.deceased !== 'boolean')throw new Error('Invalid deceased status.');
      for(const field of ['dob','dod']){
        if(!window.FamilyDates.isOptionalDate(p[field]))throw new Error(`Invalid ${field}. Use a real date in YYYY-MM-DD format.`);
      }
      const person={id:p.id,name:p.name.trim().slice(0,160),parentId:p.parentId || null,spouseId:p.spouseId || null,gender:p.gender || 'unknown',deceased:p.deceased ?? null,dob:p.dob || null,dod:p.dod || null};
      for(const [key,limit] of Object.entries({birth:100,place:200,notes:10000,nickname:160,degree:200,marriedName:160,spouseName:160,inLawFamily:200}))person[key]=String(p[key] || '').slice(0,limit);
      return person;
    });
    const map = new Map(clean.map(p => [p.id,p]));
    for (const p of clean) {
      const seen = new Set([p.id]); let parent = p.parentId;
      while (parent) {
        if (!map.has(parent)) throw new Error('A parent in this backup does not exist.');
        if (seen.has(parent)) throw new Error('A person cannot be their own ancestor.');
        seen.add(parent); if(seen.size>100)throw new Error('Trees support up to 100 generations.'); parent = map.get(parent).parentId;
      }
    }
    for(const p of clean){
      if(!p.spouseId)continue;
      const spouse=map.get(p.spouseId);
      if(!spouse||spouse.id===p.id)throw new Error('Choose another existing person as spouse.');
      if(spouse.spouseId!==p.id)throw new Error('Spouse links must be mutual.');
      let ancestor=p.parentId;
      while(ancestor){if(ancestor===p.spouseId)throw new Error('A spouse cannot be a parent or ancestor.');ancestor=map.get(ancestor).parentId;}
    }
    return clean;
  }
  let toastTimer;
  function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(() => $('#toast').hidden=true,5000); }
  function updateStorageLabel(text, description) { $('.sidebar-bottom').innerHTML=`<span class="status-dot"></span> ${escape(text)}<p>${escape(description)}</p>`; }
  async function persist() {
    const snapshot = clone(people);
    if (!database) {
      try {localStorage.setItem(STORAGE,JSON.stringify(snapshot));toast('Saved on this browser');return true;}
      catch {updateStorageLabel('Unsaved changes','Export a backup to keep your edits.');toast('Could not save. Export a backup to keep your changes.');return false;}
    }
    const task = saveQueue.then(async () => {
      try {
        const response = await fetch('/api/people',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({people:snapshot,revision})});
        if (!response.ok) throw new Error(response.status===409 ? 'Another window changed the tree. Reload before editing again.' : 'Database save failed. Export a backup and try again.');
        revision = (await response.json()).revision;
        updateStorageLabel('SQLite connected','Saved privately on this computer.');toast('Saved to your local database');return true;
      } catch (error) {updateStorageLabel('Unsaved changes','Export a backup to keep your edits.');toast(error.message);return false;}
    });
    saveQueue = task.then(() => undefined);
    return task;
  }
  async function savePhoto(id,file) {
    const response=await fetch(photoUrl(id),{method:'PUT',headers:{'Content-Type':file.type},body:file});
    if(!response.ok)throw new Error((await response.json()).error || 'Photo upload failed.');
    photoIds.add(id);
  }
  async function removePhoto(id) {
    const response=await fetch(photoUrl(id),{method:'DELETE'});
    if(!response.ok)throw new Error((await response.json()).error || 'Photo could not be removed.');
    photoIds.delete(id);
  }
  function rebuildIndex() {
    personIndex=new Map(people.map(p=>[p.id,p]));childIndex=new Map();generationIndex=new Map();descendantIndex=new Map();
    people.forEach(p=>{if(p.parentId){if(!childIndex.has(p.parentId))childIndex.set(p.parentId,[]);childIndex.get(p.parentId).push(p);}});
  }
  function familySize(id) {
    if(!descendantIndex.has(id))descendantIndex.set(id,1+childrenOf(id).reduce((sum,p)=>sum+familySize(p.id),0));
    return descendantIndex.get(id);
  }
  function rootOf(person) {
    while(person?.parentId)person=personById(person.parentId);
    return person;
  }
  function layout() {
    const roots=branch==='all'?people.filter(p=>!p.parentId&&graphHost(p).id===p.id):[personById(branch)].filter(Boolean);
    const widths=new Map(),result=new Map();
    const visibleChildren=p=>collapsed.has(p.id)?[]:childrenOf(p.id);
    function measure(p) {
      const width=Math.max(216,visibleChildren(p).reduce((sum,child)=>sum+measure(child),0));
      widths.set(p.id,width);return width;
    }
    function place(p,left,depth) {
      result.set(p.id,{x:left+widths.get(p.id)/2-96,y:depth*275+48});
      let cursor=left;
      for(const child of visibleChildren(p)){place(child,cursor,depth+1);cursor+=widths.get(child.id);}
    }
    let cursor=24;
    roots.forEach(p=>{measure(p);place(p,cursor,0);cursor+=widths.get(p.id)+60;});
    bounds={width:Math.max(240,cursor-36),height:Math.max(220,...[...result.values()].map(pos=>pos.y+225))};
    return result;
  }
  function genderBadge(p) {
    return `<span class="gender-badge gender-${p.gender}" title="${genderLabels[p.gender]}">${genderSymbols[p.gender]} <span>${p.gender==='unknown'?'Unspecified':genderLabels[p.gender]}</span></span>`;
  }
  function render() {
    rebuildIndex();
    const roots=people.filter(p=>!p.parentId&&graphHost(p).id===p.id).sort((a,b)=>familySize(b.id)-familySize(a.id));
    if(branch!=='all'&&!personIndex.has(branch))branch=roots[0]?.id || 'all';
    $('#branch-select').innerHTML=`<option value="all">All branches</option>${[...roots,...people.filter(p=>p.parentId&&childrenOf(p.id).length)].map(p=>`<option value="${escape(p.id)}">${escape(p.name)}’s branch</option>`).join('')}`;
    $('#branch-select').value=branch;
    // A leaf can also be focused from its profile.
    if(branch!=='all'&&$('#branch-select').value!==branch){const option=document.createElement('option');option.value=branch;option.textContent=personById(branch).name+'’s branch';$('#branch-select').append(option);$('#branch-select').value=branch;}
    $('#up-branch').hidden=!personById(branch)?.parentId;
    const generations=Math.max(0,...people.map(generation));
    $('#people-count').textContent=people.length;$('#nav-count').textContent=people.length;
    $('#generation-count').textContent=generations;$('#canvas-generations').textContent=`${generations} GENERATIONS`;
    positions=layout();
    $('#nodes').innerHTML=[...positions].map(([id,pos])=>{
      const p=personById(id),kids=childrenOf(id),isCollapsed=collapsed.has(id);
      return `<article class="person gender-${p.gender} ${p.deceased===true?'is-deceased':''} ${query?(matchesSearch(p)||(spouseOf(p)&&matchesSearch(spouseOf(p)))?'search-match':'dim'):''}" style="left:${pos.x}px;top:${pos.y}px">
        <button class="person-open" data-person="${escape(id)}" aria-label="View ${escape(p.name)}">
          <span class="avatar ${photoIds.has(id)?'has-photo':''}">${avatarContent(id,p.name)}</span><span class="node-identity"><strong>${escape(p.name)}</strong>${p.nickname?`<span class="nickname">“${escape(p.nickname)}”</span>`:''}</span>
          <span class="node-meta">${genderBadge(p)}${p.deceased===true?'<span class="memory-badge">In memory</span>':''}</span>
          <span class="node-detail">${escape(p.marriedName?'Now '+p.marriedName:p.degree || (p.spouseName?'Spouse: '+p.spouseName:'Generation '+generation(p)))}</span>
        </button>
        ${spouseOf(p)?`<button class="spouse-preview gender-${spouseOf(p).gender}" data-person="${escape(p.spouseId)}" aria-label="View spouse ${escape(spouseOf(p).name)}"><span class="spouse-caption">♡ SPOUSE / PARTNER</span><strong>${escape(spouseOf(p).name)}</strong><small>${escape([spouseOf(p).nickname?'“'+spouseOf(p).nickname+'”':'',spouseOf(p).degree,genderLabels[spouseOf(p).gender],spouseOf(p).deceased===true?'In memory':''].filter(Boolean).join(' · '))}</small></button>`:`<button class="spouse-preview add-spouse-preview" data-add-spouse="${escape(id)}" aria-label="Add spouse to ${escape(p.name)}"><span class="spouse-caption">${p.spouseName?'♡ SPOUSE / PARTNER':'♡ FAMILY CONNECTION'}</span><strong>${p.spouseName?escape(p.spouseName):'＋ Add spouse'}</strong><small>${p.spouseName?'Add profile details →':'Connect a partner to this person'}</small></button>`}
        <div class="node-actions">${kids.length?`<button data-toggle="${escape(id)}" aria-expanded="${!isCollapsed}">${isCollapsed?'▸':'▾'} ${kids.length} ${kids.length===1?'child':'children'}</button>`:'<span>No children recorded</span>'}${kids.length?`<button class="focus-branch" data-focus="${escape(id)}" aria-label="Focus branch of ${escape(p.name)}">Focus</button>`:''}<button data-add-child="${escape(id)}" aria-label="Add child to ${escape(p.name)}" title="Add a child">＋</button></div>
      </article>`;
    }).join('');
    $('#connections').setAttribute('width',bounds.width);$('#connections').setAttribute('height',bounds.height);
    $('#connections').innerHTML=[...positions].filter(([id])=>positions.has(personById(id).parentId)).map(([id,to])=>{
      const from=positions.get(personById(id).parentId),y=from.y+214;
      return `<path class="connector" d="M ${from.x+96} ${y} V ${y+30} Q ${from.x+96} ${y+35} ${from.x+96+(to.x>=from.x?5:-5)} ${y+35} H ${to.x+96} V ${to.y}"/><circle class="connection-dot" cx="${to.x+96}" cy="${to.y}" r="3"/>`;
    }).join('');
    const visibleDepths=[...new Set([...positions.keys()].map(id=>generation(personById(id))))];
    $('#generation-guides').innerHTML=visibleDepths.map((depth,index)=>`<div style="top:${index*275+28}px">GEN ${depth}</div>`).join('');
    const matches=people.filter(matchesSearch);
    $('#people-view').innerHTML=matches.length?`<div class="table-scroll"><table class="people-table"><thead><tr><th>Name</th><th>Gender</th><th>Degree</th><th>Married name</th><th>Spouse / in-law family</th><th>Deceased</th></tr></thead><tbody>${matches.map(p=>`<tr><td><button data-person="${escape(p.id)}"><strong>${escape(p.name)}</strong>${p.nickname?`<span>“${escape(p.nickname)}”</span>`:''}</button></td><td>${genderBadge(p)}</td><td>${escape(p.degree)||'—'}</td><td>${escape(p.marriedName)||'—'}</td><td>${escape([spouseName(p),p.inLawFamily].filter(Boolean).join(' · '))||'—'}</td><td><span class="life-status ${p.deceased===true?'deceased':''}">${statusLabel(p)}</span></td></tr>`).join('')}</tbody></table></div>`:'<p class="no-results">No family members found. Try a name or nickname.</p>';
    $('#empty-search').hidden=!query || matches.length>0;
    $('#visible-count').textContent=`${new Set([...positions.keys(),...[...positions.keys()].map(id=>personById(id).spouseId).filter(Boolean)]).size} of ${people.length} people shown`;
    transform();
  }
  function centerPerson(id) {
    let p=personById(id);if(!p)return;p=graphHost(p);id=p.id;
    branch=rootOf(p).id;
    let ancestor=p.parentId;
    while(ancestor){collapsed.delete(ancestor);ancestor=personById(ancestor).parentId;}
    render();
    const pos=positions.get(id),view=$('#viewport');scale=Math.max(.8,Math.min(1.05,scale));
    offset={x:view.clientWidth/2-(pos.x+96)*scale,y:view.clientHeight/2-(pos.y+72)*scale};transform();
  }
  function transform() {$('#tree-stage').style.transform=`translate(${offset.x}px,${offset.y}px) scale(${scale})`;$('#zoom-label').textContent=`${Math.round(scale*100)}%`;}
  function fit() {const viewport=$('#viewport');if(viewport.hidden)return;scale=Math.max(.08,Math.min(1.15,(viewport.clientWidth-60)/bounds.width,(viewport.clientHeight-110)/bounds.height));offset={x:(viewport.clientWidth-bounds.width*scale)/2,y:50+(viewport.clientHeight-100-bounds.height*scale)/2};transform();}
  function explore() {
    const viewport=$('#viewport');if(viewport.hidden)return;
    scale=Math.max(.65,Math.min(1,(viewport.clientWidth-55)/bounds.width,(viewport.clientHeight-115)/bounds.height));
    offset={x:(viewport.clientWidth-bounds.width*scale)/2,y:60};transform();
  }
  function zoom(factor) {const viewport=$('#viewport'),old=scale;scale=Math.max(.08,Math.min(2.5,scale*factor));offset={x:viewport.clientWidth/2-(viewport.clientWidth/2-offset.x)*scale/old,y:viewport.clientHeight/2-(viewport.clientHeight/2-offset.y)*scale/old};transform();}
  function setView(view) {mode=view;$('#viewport').hidden=view!=='tree';$('#people-view').hidden=view!=='people';$('#fit-btn').hidden=view!=='tree';$('#fullscreen-btn').hidden=view!=='tree';if(view!=='tree')setFullscreen(false);$('#graph-tools').hidden=view!=='tree';$('#view-label').textContent=view==='tree'?'Family tree':'All people';document.querySelectorAll('[data-view]').forEach(btn=>{btn.classList.toggle('active',btn.dataset.view===view);btn.classList.toggle('selected',btn.dataset.view===view);});if(view==='tree')explore();}
  function openDrawer(html) {$('#drawer-content').innerHTML=html;$('#drawer').hidden=false;$('#drawer-overlay').hidden=false;$('#close-drawer').focus();}
  function closeDrawer() {$('#drawer').hidden=true;$('#drawer-overlay').hidden=true;if(selectedId){const button=[...document.querySelectorAll('[data-person]')].find(b=>b.dataset.person===selectedId&&!b.closest('[hidden]'));button?.focus();}else $('#add-btn').focus();}
  function profile(id) {
    const p=personById(id);if(!p)return;selectedId=id;
    const parent=personById(p.parentId),kids=childrenOf(id),spouse=spouseOf(p);
    const partnerKids=spouse?childrenOf(spouse.id).filter(child=>!kids.some(own=>own.id===child.id)):[];
    const personLink=person=>`<button data-person="${escape(person.id)}">${escape(person.name)}</button>`;
    const detail=(label,value)=>value?`<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`:'';
    openDrawer(`<div class="eyebrow">ONE PERSON. SO MANY CONNECTIONS.</div><div class="profile-avatar gender-${p.gender} ${photoIds.has(id)?'has-photo':''}">${avatarContent(id,p.name)}</div><h2>${escape(p.name)}</h2>${p.nickname?`<p class="profile-nickname">Known as “${escape(p.nickname)}”</p>`:''}<div class="profile-badges">${genderBadge(p)}<span class="life-status ${p.deceased===true?'deceased':''}">${p.deceased===true?'In memory':p.deceased===false?'Living':'Life status not recorded'}</span></div>
      <dl class="profile-facts">${detail('Date of Birth (DOB)',p.dob)}${detail('Date of Death (DOD)',p.dod)}${detail('Degree / education',p.degree)}${detail('Married / changed name',p.marriedName)}${spouse?`<div><dt>Spouse / partner</dt><dd><button class="linked-person" data-person="${escape(spouse.id)}">${escape(spouse.name)} ↗</button></dd></div>`:detail('Spouse / partner (name only)',p.spouseName)}${detail('In-law family',p.inLawFamily)}${detail('Place',p.place)}</dl>
      <div class="profile-relations">Parent: ${parent?personLink(parent):'Not recorded'}<br>Children: ${kids.length?kids.map(personLink).join(', '):'None recorded'}${partnerKids.length?`<br>Children connected through ${escape(spouse.name)}: ${partnerKids.map(personLink).join(', ')}`:''}</div>
      <div class="relative-actions"><span>Grow this branch</span><button class="secondary" id="add-child">＋ Add child</button><button class="secondary" id="add-parent">↑ Add parent</button><button class="secondary" id="add-spouse">${spouse?'Edit spouse':'♡ Add spouse'}</button></div>
      <div class="actions"><button class="primary" id="edit-person">Edit details</button><button class="secondary" id="find-in-tree">Show in tree</button></div>
      ${p.notes?`<details class="profile-notes"><summary>Notes & original record</summary><p>${escape(p.notes)}</p></details>`:''}`);
    $('#edit-person').onclick=()=>edit(id);
    $('#add-child').onclick=()=>edit(null,{kind:'child',targetId:graphHost(p).id});
    $('#add-spouse').onclick=()=>spouse?edit(spouse.id):addSpouse(id);
    if(spouse){const unlink=document.createElement('button');unlink.className='danger';unlink.textContent='Unlink spouse';unlink.onclick=async()=>{if(!confirm('Unlink these spouses? Both profiles will stay in the family archive.'))return;people=people.map(other=>[id,spouse.id].includes(other.id)?{...other,spouseId:null}:other);render();explore();profile(id);await persist();};$('#drawer-content').append(unlink);}
    $('#add-parent').onclick=()=>edit(null,{kind:'parent',targetId:id});
    $('#find-in-tree').onclick=()=>{closeDrawer();branch=graphHost(p).id;collapsed.delete(branch);query='';$('#search').value='';render();setView('tree');};
  }
  function addPerson() {
    selectedId=null;
    openDrawer(`<div class="eyebrow">MAKE A NEW CONNECTION</div><h2>Grow your family tree.</h2><p class="subtitle">Start with how this person is connected.</p><form id="connection-form"><label>Add as<select name="kind"><option value="child">A child · next generation</option><option value="parent">A parent · earlier generation</option><option value="spouse">A spouse / partner</option><option value="branch">A separate family branch</option></select></label><label id="relative-label">Connected to<select name="targetId" ${people.length?'':'disabled'}>${people.map(p=>`<option value="${escape(p.id)}">${escape(p.name)}${p.nickname?' ('+escape(p.nickname)+')':''}</option>`).join('')}</select></label><p class="form-hint" id="connection-help">Choose their parent. Their generation is calculated automatically.</p><div class="actions"><button class="primary">Continue →</button></div></form>`);
    const form=$('#connection-form');
    if(!people.length)form.elements.kind.value='branch';
    const update=()=>{const kind=form.elements.kind.value;$('#relative-label').hidden=kind==='branch';$('#connection-help').textContent=kind==='spouse'?'Choose whose spouse or partner you are adding.':kind==='parent'?'Choose whose parent you are adding. Existing descendants move down automatically.':kind==='child'?'Choose their parent. Their generation is calculated automatically.':'Start a branch now. You can connect it to an existing parent later.';};update();
    form.elements.kind.onchange=update;
    form.onsubmit=event=>{event.preventDefault();form.elements.kind.value==='spouse'?addSpouse(form.elements.targetId.value):edit(null,{kind:form.elements.kind.value,targetId:form.elements.targetId.value});};
  }
  function canLinkSpouse(a,b) {
    if(!b||a.id===b.id||a.spouseId||b.spouseId)return false;
    for(const [person,target] of [[a,b],[b,a]]){
      let ancestor=person.parentId;
      while(ancestor){if(ancestor===target.id)return false;ancestor=personById(ancestor)?.parentId;}
    }
    return true;
  }
  function addSpouse(id) {
    const p=personById(id);if(!p)return;
    if(p.spouseId){profile(p.spouseId);return;}
    selectedId=id;
    const candidates=people.filter(other=>canLinkSpouse(p,other));
    openDrawer(`<div class="eyebrow">CONNECT TWO STORIES</div><h2>Add spouse / partner</h2><p class="subtitle">Connect a partner to ${escape(p.name)}. Each person keeps their own details.</p><button class="primary wide-button" id="new-spouse">＋ Create spouse profile</button>${p.spouseName?`<p class="form-hint">We’ll prefill the existing name: ${escape(p.spouseName)}.</p>`:''}${candidates.length?`<div class="existing-spouse"><label>Or choose someone already in the archive<select id="existing-spouse">${candidates.map(other=>`<option value="${escape(other.id)}">${escape(other.name)}</option>`).join('')}</select></label><button class="secondary" id="link-spouse">Link existing person</button></div>`:''}`);
    $('#new-spouse').onclick=()=>edit(null,{kind:'spouse',targetId:id});
    if(candidates.length)$('#link-spouse').onclick=async()=>{
      const partnerId=$('#existing-spouse').value;
      try{people=validate(people.map(other=>other.id===id?{...other,spouseId:partnerId}:other.id===partnerId?{...other,spouseId:id}:other));}
      catch(error){toast(error.message);return;}
      query='';$('#search').value='';render();setView('tree');centerPerson(id);profile(id);await persist();
    };
  }
  function edit(id=null,context={kind:'branch'}) {
    let target=personById(context.targetId);
    if(context.kind==='child'&&target){target=graphHost(target);context={...context,targetId:target.id};}
    const p=id?personById(id):{name:context.kind==='spouse'?target?.spouseName || '':'',parentId:context.kind==='child'?target?.id:context.kind==='parent'?target?.parentId:null,gender:'unknown',deceased:null};selectedId=id;
    const descendants=new Set();
    function collect(current){for(const child of childrenOf(current)){descendants.add(child.id);collect(child.id);}}
    if(id)collect(id);else if(context.kind==='parent'&&target)collect(target.id);
    const spouseCandidates=people.filter(other=>other.id===p.spouseId||canLinkSpouse({...p,spouseId:null},other));
    const relationTitle=id?'Edit their story':context.kind==='spouse'?`Spouse / partner of ${target.name}`:context.kind==='child'?`A child of ${target.name}`:context.kind==='parent'?`A parent of ${target.name}`:'A new family branch';
    const input=(key,label,placeholder='',limit=160)=>`<label>${label}<input name="${key}" maxlength="${limit}" value="${escape(p[key] || '')}" placeholder="${placeholder}"></label>`;
    openDrawer(`<div class="eyebrow">A FEW DETAILS, A LASTING CONNECTION</div><h2>${id?'Edit details':'Add a family member'}</h2><p class="subtitle">${escape(relationTitle)}. Only a name is required.</p><form id="person-form"><label>Name <span class="required-label">required</span><input name="name" maxlength="160" required value="${escape(p.name)}" autocomplete="name" placeholder="Name as known in the family"></label>
      ${input('nickname','Nickname','What family calls them')}
      ${id&&photoIds.has(id)?`<img class="photo-edit-preview" src="${escape(photoUrl(id))}" alt="Current photo of ${escape(p.name)}">`:''}
      <label>Photo<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" ${database?'':'disabled'}></label>
      ${id&&photoIds.has(id)?'<label class="photo-remove"><input type="checkbox" name="removePhoto"> Remove current photo</label>':''}
      <p class="form-hint">${database?'JPEG, PNG, or WebP; maximum 10 MB. Photos are stored locally in data/photos and are not included in the JSON backup. Copy that folder separately to back them up.':'Start the local server to upload and view photo files.'}</p>
      <div class="form-row"><label>Gender<select name="gender">${Object.entries(genderLabels).map(([key,label])=>`<option value="${key}" ${p.gender===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Deceased?<select name="deceased"><option value="" ${p.deceased==null?'selected':''}>Not recorded</option><option value="false" ${p.deceased===false?'selected':''}>No · living</option><option value="true" ${p.deceased===true?'selected':''}>Yes · deceased</option></select></label></div>
      <div class="form-row"><label>Date of Birth (DOB)<input type="date" name="dob" value="${escape(p.dob || '')}"></label><label>Date of Death (DOD)<input type="date" name="dod" value="${escape(p.dod || '')}"></label></div>
      ${input('degree','Degree / education','e.g. B.Com, BE, MBBS',200)}
      <details class="extra-fields" ${p.marriedName||p.spouseId||p.spouseName||p.inLawFamily?'open':''}><summary>Marriage & changed name <span>optional</span></summary>${input('marriedName','Married / changed name','Full name after marriage')}${context.kind==='spouse'&&!id?`<p class="form-hint">This profile will be linked to ${escape(target.name)}.</p>`:`<label>Existing spouse / partner<select name="spouseId"><option value="">Not linked to a family member</option>${spouseCandidates.map(other=>`<option value="${escape(other.id)}" ${p.spouseId===other.id?'selected':''}>${escape(other.name)}${other.nickname?' ('+escape(other.nickname)+')':''}</option>`).join('')}</select></label>${input('spouseName','Spouse / partner name (not in tree)')}`}${input('inLawFamily','In-law family name','Family name or household',200)}</details>
      <details class="extra-fields" ${id?'open':''}><summary>Family connection & notes <span>optional</span></summary><label>Parent<select name="parentId"><option value="">Not recorded / separate branch</option>${people.filter(other=>other.id!==id&&!descendants.has(other.id)&&!(context.kind==='parent'&&other.id===target?.id)).map(other=>`<option value="${escape(other.id)}" ${p.parentId===other.id?'selected':''}>${escape(other.name)}</option>`).join('')}</select></label>${context.kind==='parent'?'<p class="form-hint">This adds a generation above the selected person. Their previous parent becomes the new person’s parent unless you change it.</p>':''}${input('place','Place','Hometown or home',200)}<label>Notes & memories<textarea name="notes" maxlength="10000">${escape(p.notes || '')}</textarea></label></details>
      <div class="actions"><button class="primary" type="submit">${id?'Save changes':'Add to tree'}</button><button class="secondary" type="button" id="cancel-edit">Cancel</button></div></form>${id?'<button class="danger" id="delete-person">Remove this person</button>':''}`);
    $('#cancel-edit').onclick=()=>id?profile(id):closeDrawer();
    $('#person-form').onsubmit=async event=>{
      event.preventDefault();const fields=new FormData(event.currentTarget),name=fields.get('name').trim();
      if(!name){toast('Please enter a name.');return;}
      const photoFile=fields.get('photo');
      if(photoFile?.size&&(!database||photoFile.size>10*1024*1024||!['image/jpeg','image/png','image/webp'].includes(photoFile.type))){toast('Choose a JPEG, PNG, or WebP photo 10 MB or smaller using the local server.');return;}
      const person={...(id?p:{}),id:id||(globalThis.crypto?.randomUUID?.() || 'person-'+Date.now()+'-'+Math.random().toString(36).slice(2)),name,parentId:fields.get('parentId')||null,gender:fields.get('gender'),deceased:fields.get('deceased')===''?null:fields.get('deceased')==='true'};
      person.dob=fields.get('dob')||null;
      person.dod=fields.get('dod')||null;
      for(const key of ['nickname','degree','marriedName','spouseName','inLawFamily','place','notes'])person[key]=fields.has(key)?fields.get(key).trim():p[key] || '';
      const previousSpouseId=id?p.spouseId:null;
      person.spouseId=context.kind==='spouse'&&!id?target.id:fields.get('spouseId')||null;
      let next=id?people.map(other=>other.id===id?person:other):[...people,person];
      if(previousSpouseId&&previousSpouseId!==person.spouseId)next=next.map(other=>other.id===previousSpouseId?{...other,spouseId:null}:other);
      if(person.spouseId)next=next.map(other=>other.id===person.spouseId?{...other,spouseId:person.id}:other);
      if(!id&&context.kind==='parent')next=next.map(other=>other.id===target.id?{...other,parentId:person.id}:other);
      try{people=validate(next);}catch(error){toast(error.message);return;}
      query='';$('#search').value='';render();setView('tree');centerPerson(person.id);profile(person.id);if(!await persist())return;
      try{
        if(photoFile?.size){await savePhoto(person.id,photoFile);toast('Photo saved locally');}
        else if(fields.get('removePhoto')){await removePhoto(person.id);toast('Photo removed');}
        else return;
        render();profile(person.id);
      }catch(error){toast(error.message);}
    };
    if(id)$('#delete-person').onclick=async()=>{if(!confirm(`Remove ${p.name}? Their children and spouse profiles will stay in the archive.`))return;const hadPhoto=photoIds.has(id);people=people.filter(other=>other.id!==id).map(other=>({...other,parentId:other.parentId===id?null:other.parentId,spouseId:other.spouseId===id?null:other.spouseId}));selectedId=null;closeDrawer();render();explore();if(await persist()&&hadPhoto){try{await removePhoto(id);}catch(error){toast(error.message);}}};
    $('#person-form input').focus();
  }
  document.addEventListener('click',event=>{const person=event.target.closest('[data-person]');if(person)profile(person.dataset.person);const toggle=event.target.closest('[data-toggle]');if(toggle){const id=toggle.dataset.toggle;collapsed.has(id)?collapsed.delete(id):collapsed.add(id);render();explore();}const focus=event.target.closest('[data-focus]');if(focus){branch=focus.dataset.focus;collapsed.delete(branch);query='';$('#search').value='';render();explore();}const add=event.target.closest('[data-add-child]');if(add)edit(null,{kind:'child',targetId:graphHost(personById(add.dataset.addChild)).id});const spouse=event.target.closest('[data-add-spouse]');if(spouse)addSpouse(spouse.dataset.addSpouse);const view=event.target.closest('[data-view]');if(view)setView(view.dataset.view);});
  $('#close-drawer').onclick=closeDrawer;$('#drawer-overlay').onclick=closeDrawer;$('#add-btn').onclick=addPerson;$('#fit-btn').onclick=fit;$('#zoom-in').onclick=()=>zoom(1.2);$('#zoom-out').onclick=()=>zoom(1/1.2);
  $('#search').oninput=event=>{query=event.target.value.trim().toLowerCase();render();if(query&&mode==='tree'){const p=people.find(matchesSearch);if(p)centerPerson(p.id);}else explore();};
  function setFullscreen(enabled){$('.workspace').classList.toggle('graph-fullscreen',enabled);$('#fullscreen-btn').textContent=enabled?'↙':'↗';$('#fullscreen-btn').setAttribute('aria-label',enabled?'Exit full screen graph':'Full screen graph');$('#fullscreen-btn').title=enabled?'Exit full screen graph':'Full screen graph';}
  $('#fullscreen-btn').onclick=()=>setFullscreen(!$('.workspace').classList.contains('graph-fullscreen'));
  $('#up-branch').onclick=()=>{branch=personById(branch).parentId;collapsed.delete(branch);render();explore();};
  $('#branch-select').onchange=event=>{branch=event.target.value;collapsed.delete(branch);query='';$('#search').value='';render();explore();};
  $('#expand-all').onclick=()=>{collapsed.clear();render();fit();};
  $('#collapse-all').onclick=()=>{people.forEach(p=>{if(p.parentId&&childrenOf(p.id).length)collapsed.add(p.id);});render();explore();};
  let drag=null;
  $('#viewport').addEventListener('pointerdown',event=>{if(event.target.closest('button,output,select'))return;drag={x:event.clientX,y:event.clientY,ox:offset.x,oy:offset.y};$('#viewport').setPointerCapture(event.pointerId);$('#viewport').classList.add('dragging');});
  $('#viewport').addEventListener('pointermove',event=>{if(drag){offset={x:drag.ox+event.clientX-drag.x,y:drag.oy+event.clientY-drag.y};transform();}});
  function endDrag(){drag=null;$('#viewport').classList.remove('dragging');}$('#viewport').addEventListener('pointerup',endDrag);$('#viewport').addEventListener('pointercancel',endDrag);
  $('#viewport').addEventListener('wheel',event=>{if(event.ctrlKey||event.metaKey){event.preventDefault();zoom(event.deltaY<0?1.08:1/1.08);}},{passive:false});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){if(!$('#drawer').hidden)closeDrawer();else setFullscreen(false);}
    if(event.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){event.preventDefault();$('#search').focus();}
    if(!$('#drawer').hidden&&event.key==='Tab'){const items=[...$('#drawer').querySelectorAll('button,input,select,textarea,a')].filter(el=>!el.disabled&&el.getClientRects().length);const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
    if(document.activeElement===$('#viewport')){if(event.key==='+')zoom(1.2);if(event.key==='-')zoom(1/1.2);if(event.key==='0')fit();}
  });
  $('#export-btn').onclick=()=>{const blob=new Blob([JSON.stringify({version:3,family:'Kulkarni',exportedAt:new Date().toISOString(),people},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`kulkarni-family-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Family backup exported');};
  $('#import-btn').onclick=()=>$('#import-file').click();
  $('#import-file').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{if(file.size>8*1024*1024)throw new Error('Please choose a backup smaller than 8 MB.');const data=JSON.parse(await file.text()),next=validate(Array.isArray(data)?data:data.people);if(!confirm(`Replace the current tree with ${next.length} people from this backup? Export your current tree first if you want to keep it.`))return;people=next;collapsed.clear();branch=null;query='';$('#search').value='';closeDrawer();render();explore();await persist();}catch(error){toast('Could not restore: '+error.message);}finally{event.target.value='';}};
  const themeButton=document.createElement('button');themeButton.className='text-button theme-toggle';themeButton.setAttribute('aria-label','Switch color theme');$('.topbar').insertBefore(themeButton,$('#export-btn'));
  let theme;try{theme=localStorage.getItem('kulkarni-theme');}catch{}if(!['dark','light'].includes(theme))theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
  function applyTheme(){document.documentElement.dataset.theme=theme;themeButton.textContent=theme==='dark'?'☀ Light theme':'☾ Dark theme';themeButton.setAttribute('aria-pressed',String(theme==='dark'));}applyTheme();themeButton.onclick=()=>{theme=theme==='dark'?'light':'dark';applyTheme();try{localStorage.setItem('kulkarni-theme',theme);}catch{}};
  new ResizeObserver(()=>{if(mode==='tree')explore();}).observe($('#viewport'));
  async function start(){
    // Browser storage is also the offline fallback when opening index.html directly.
    try {const saved=localStorage.getItem(STORAGE);if(saved)people=validate(JSON.parse(saved));}catch{toast('Browser data could not be read. Original tree loaded.');}
    if(location.protocol==='http:'||location.protocol==='https:'){
      try {const response=await fetch('/api/people');if(!response.ok)throw new Error();const data=await response.json();people=validate(data.people);photoIds=new Set(Array.isArray(data.photos)?data.photos.filter(id=>typeof id==='string'):[]);revision=data.revision;database=true;updateStorageLabel('SQLite connected','Saved privately on this computer.');}
      catch {updateStorageLabel('Browser storage','Start the local server for SQLite.');}
    }
    people=validate(people);rebuildIndex();people.forEach(p=>{if(p.parentId&&childrenOf(p.id).length)collapsed.add(p.id);});
    render();explore();
  }
  start();
})();
