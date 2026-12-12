// explain-view:start
// Reader feature (user request, 2026-12-08; standard reader since 2026-12-12): a button opens a side-by-side view, the 閱讀稿 (the lecturer's words,
// cleaned up) on the left and the plain-language explanation of the matching notes section on the right.
// Section-to-section in both directions: the view opens at the notes section being read (or the one whose 白話
// button was pressed), and leaving it shows the notes section that was being read in the view.
// Hovering (or tapping) a 閱讀稿 sentence in the view shows its corrected originals, with its own 原話提示 on/off
// button that shares the reader's setting (user request, 2026-12-08).
// Runs only on lectures whose page carries #explain-data (explanation_layer.inject_view); rows follow the editorial
// paragraphs' source-ID ranges.
(()=>{
 const dataEl=document.getElementById('explain-data');
 if(!dataEl||typeof DATA==='undefined')return;
 const items=JSON.parse(dataEl.textContent).items,KEY='lecturethread:explain-view',h=s=>esc(String(s??''));
 const icon=n=>typeof svgIcon==='function'?svgIcon(n):'';
 // Chapter headings carry the same 第 N 章 badge as the notes (chapter names are the reader's segment titles).
 const chapterNo=t=>DATA.segments.findIndex(s=>s.title===t&&!(typeof isSourceSegment==='function'&&isSourceSegment(s)));
 const chapterLabel=n=>n<0?'':n===0?'總覽':`第 ${n} 章`;
 const owner=id=>{let lo=0,hi=items.length-1,ans=0;while(lo<=hi){const m=(lo+hi)>>1;if(items[m].first<=id){ans=m;lo=m+1;}else hi=m-1;}return ans;};
 const view=document.createElement('section');view.id='explain-view';view.hidden=true;view.setAttribute('aria-label','白話對照');
 document.body.append(view);
 const button=document.createElement('button');button.id='explain-toggle';button.type='button';
 button.innerHTML=(typeof svgIcon==='function'?svgIcon('sparkles'):'')+'<span>白話對照</span>';
 button.title='左邊閱讀稿、右邊白話解說，從目前這段開始';button.setAttribute('aria-pressed','false');
 // Header actions: 白話對照 sits before the 閱讀稿 button (reader chrome, 2026-12-11).
 const anchor=document.getElementById('toggle-transcript');if(anchor)anchor.before(button);else document.querySelector('header')?.append(button);
 let built=false,pinned=false,openedRow=-1;
 const body=()=>view.querySelector('.ex-body'),cols=()=>view.querySelector('.ex-cols');
 // 原話提示 in the view: each 閱讀稿 sentence is a .reading-sentence, so the reader's own hover popup shows its
 // corrected originals; the view's button shares the reader's on/off setting (sourcePeekOn, togglePeek).
 const hasPeek=typeof showSourcePeek==='function'&&typeof togglePeek==='function'&&typeof sourcePeekOn!=='undefined';
 const sentences=(rows,zh)=>rows.map(s=>`<span class="reading-sentence ex-sentence"${zh?' data-reading-language="zh-Hant"':''} data-sentence-ids="${s.source_ids.join(',')}" data-return="${s.source_ids[0]}">${h(s.text)}</span>`).join('');
 function syncPeek(){
  const b=view.querySelector('#ex-peek');if(!b)return;
  b.setAttribute('aria-pressed',String(sourcePeekOn));
  b.title=sourcePeekOn?'滑過或點左邊閱讀稿的句子時顯示校訂原話；按此關閉':'目前不顯示校訂原話；按此開啟';
 }
 const peekShownHere=()=>hasPeek&&typeof peekSentence!=='undefined'&&peekSentence&&view.contains(peekSentence);
 function build(){
  const rows=items.map(it=>({it,paras:[]}));
  // Without a current 閱讀稿 (none written, or the originals changed since), each row shows the corrected
  // originals of its notes paragraph instead, one sentence per original (note-spec: an outdated 閱讀稿 falls back).
  const reading=DATA.reading_paragraphs?.length>0;
  if(reading)for(const rp of DATA.reading_paragraphs)rows[owner(rp.source_ids[0])].paras.push(rp);
  else rows.forEach(row=>{const ids=[];for(let i=row.it.first;i<=row.it.last;i++)if(DATA.transcript[i])ids.push(i);
   const said=ids.map(i=>({text:typeof transcriptText==='function'?transcriptText(i):DATA.transcript[i].text,source_ids:[i]}));
   if(ids.length)row.paras.push({source_ids:ids,text:said.map(s=>s.text).join(''),sentences:said});});
  // Same parts as the reader: outline buttons, the menu's on/off switch, line icons.
  let html='<div class="ex-head"><div class="ex-title"><strong>'+icon('sparkles')+'<span>白話對照</span></strong><span class="ex-hint">左邊是老師的話（'+(reading?'閱讀稿':'校訂原話')+'），右邊是白話解說</span></div>'+
   '<div class="ex-select"><select id="ex-chapter" aria-label="跳到章節"></select>'+icon('next')+'</div>'+
   (hasPeek?'<button type="button" id="ex-peek" class="ink-button" aria-pressed="true"><span>原話提示</span><span class="switch" aria-hidden="true"></span></button>':'')+
   '<button type="button" id="ex-close" class="ink-button" title="回到講義，停在你正在看的這段">'+icon('close')+'<span>回到講義</span></button></div>'+
   '<div class="ex-body" tabindex="-1"><div class="ex-cols" aria-hidden="true"><span>'+icon('pen')+(reading?'閱讀稿（老師的話）':'老師的話（校訂原話）')+'</span><span>'+icon('sparkles')+'白話解說</span></div>';
  let chapter=null,ci=-1;const options=[];
  rows.forEach((row,k)=>{
   if(row.it.chapter!==chapter){chapter=row.it.chapter;ci++;const label=chapterLabel(chapterNo(chapter));
    options.push(`<option value="${ci}">${label?label+'　':''}${h(chapter)}</option>`);
    html+=`<h2 class="ex-chapter" id="ex-ch-${ci}">${label?`<span class="qno">${label}</span>`:''}<span>${h(chapter)}</span></h2>`;}
   const read=row.paras.map(rp=>{
    const t=DATA.transcript[rp.source_ids[0]],time=t?stamp(t.start):'';
    const en=rp.sentences?.length?rp.sentences:[{text:rp.text,source_ids:rp.source_ids}];
    const zh=rp.text_zh?(rp.sentences_zh?.length?rp.sentences_zh:[{text:rp.text_zh,source_ids:rp.source_ids}]):null;
    return `<div class="ex-para">${time?`<div class="ex-time">${icon('clock')}<span>${time}</span></div>`:''}<p>${sentences(en)}</p>${zh?`<p class="ex-zh"><span class="ex-zh-label">中譯</span>${sentences(zh,true)}</p>`:''}</div>`;}).join('');
   html+=`<div class="ex-row" data-row="${k}"><div class="ex-read">${read||'<p class="ex-empty">（這段沒有對應的閱讀稿）</p>'}</div>`+
    `<div class="ex-note"><div class="ex-note-head"><h3>${h(row.it.heading)}</h3><button type="button" class="ex-goto" data-goto-row="${k}" title="回到講義的這一段">${icon('book')}<span>看講義這段</span></button></div>`+
    `<div class="note-md">${notesHTML(row.it.text)}</div></div></div>`;
  });
  view.innerHTML=html+'</div>';
  const select=view.querySelector('#ex-chapter');select.innerHTML=options.join('');
  select.addEventListener('change',()=>{pinned=false;view.querySelector('#ex-ch-'+select.value)?.scrollIntoView({block:'start'});});
  view.querySelector('#ex-close').addEventListener('click',()=>close(anchorRow()));
  view.querySelector('#ex-peek')?.addEventListener('click',()=>{togglePeek();syncPeek();});
  view.addEventListener('click',e=>{
   // A sentence click stays in the view (the reader would return to the notes behind it); a tap toggles the popup.
   const s=e.target.closest?.('.ex-sentence');
   if(s){e.stopPropagation();if(hasPeek&&sourcePeekOn&&lastPointer!=='mouse'){if(s===peekSentence)hideSourcePeek();else showSourcePeek(s,false);}return;}
   const b=e.target.closest?.('[data-goto-row]');if(b)close(Number(b.dataset.gotoRow));
  });
  body().addEventListener('scroll',()=>{syncChapter();clearTimeout(urlTimer);urlTimer=setTimeout(syncUrl,150);},{passive:true});
  built=true;
 }
 function syncChapter(){
  const select=view.querySelector('#ex-chapter'),heads=[...view.querySelectorAll('.ex-chapter')];
  const top=body().getBoundingClientRect().top+60;
  let cur=0;heads.forEach((el,k)=>{if(el.getBoundingClientRect().top<=top)cur=k;});
  if(select.value!==String(cur))select.value=String(cur);
 }
 // The row being read in the view: the one under a line a quarter of the way down (as the reader tracks notes).
 function anchorRow(){
  const r=body().getBoundingClientRect(),line=r.top+(cols().offsetHeight||0)+Math.min(160,body().clientHeight*.25);
  let best=0,dist=Infinity;
  view.querySelectorAll('.ex-row').forEach(el=>{const b=el.getBoundingClientRect();
   const d=b.top<=line&&b.bottom>=line?0:Math.min(Math.abs(b.top-line),Math.abs(b.bottom-line));if(d<dist){dist=d;best=Number(el.dataset.row);}});
  return best;
 }
 // The notes section being read: the reader tracks it in state.paragraph of state.segment.
 function readerRow(){
  const s=DATA.segments[state.segment],sec=s?.sections?.[Math.max(0,state.paragraph)];
  const id=sec?.source_ids?.[0];
  return Number.isInteger(id)?owner(id):0;
 }
 // Where a row's notes section is shown: stay in the current segment if it holds part of it, else the segment
 // whose section is exactly this paragraph (the chapter page), else any segment holding part of it.
 function locate(it){
  const within=x=>x.source_ids?.length&&x.source_ids[0]>=it.first&&x.source_ids[x.source_ids.length-1]<=it.last;
  const cur=DATA.segments[state.segment],ci=cur?cur.sections.findIndex(within):-1;
  if(ci>=0)return {seg:state.segment,i:ci};
  for(const test of [x=>x.source_ids?.[0]===it.first&&x.source_ids[x.source_ids.length-1]===it.last,within])
   for(let k=0;k<DATA.segments.length;k++){const j=DATA.segments[k].sections.findIndex(test);if(j>=0)return {seg:k,i:j};}
  return null;
 }
 // The reader keeps only #seg-N in the URL. While the view is open the URL follows the chapter of the row being
 // read, and this tab remembers the exact row, so a reload reopens the view at the same row (user request, 2026-12-08).
 const ROW_KEY='lecturethread:explain-row:'+location.pathname;
 let urlRow=-1,urlTimer=0;
 const setHash=seg=>{try{history.replaceState(null,'','#seg-'+(seg+1));}catch{}};
 function syncUrl(){
  // Only the reader's own scrolling moves the URL; the view's jump on opening must not shift the remembered row.
  if(view.hidden||pinned)return;
  const row=anchorRow();if(row===urlRow)return;urlRow=row;
  const loc=locate(items[row]);if(loc)setHash(loc.seg);
  try{sessionStorage.setItem(ROW_KEY,String(row));}catch{}
 }
 // On load: the remembered row, if the segment in the URL holds part of it; otherwise the reader's section.
 function restoredRow(){
  let row=NaN;try{row=Number(sessionStorage.getItem(ROW_KEY));}catch{}
  const it=items[row],s=DATA.segments[state.segment];
  if(!Number.isInteger(row)||!it||!s)return undefined;
  return s.sections.some(x=>x.source_ids?.length&&x.source_ids[0]>=it.first&&x.source_ids[x.source_ids.length-1]<=it.last)?row:undefined;
 }
 function goToNotes(row){
  const loc=locate(items[row]);if(!loc)return;
  if(loc.seg!==state.segment)showSegment(loc.seg);
  const pane=document.getElementById('notes-scroll'),el=pane?.querySelector(`.lesson[data-paragraph="${loc.i}"]`);
  if(!el)return;
  pane.scrollTop+=el.getBoundingClientRect().top-pane.getBoundingClientRect().top-8;
  setParagraph(loc.i);
  el.classList.add('ex-landed');setTimeout(()=>el.classList.remove('ex-landed'),1800);
  return el;
 }
 function open(row){
  if(!built)build();
  view.hidden=false;document.body.classList.add('explain-open');button.setAttribute('aria-pressed','true');
  try{localStorage.setItem(KEY,'on');}catch{}
  if(hasPeek)syncPeek();
  openedRow=row??readerRow();pinned=true;jump();body().focus({preventScroll:true});
  clearTimeout(urlTimer);urlRow=openedRow;try{sessionStorage.setItem(ROW_KEY,String(openedRow));}catch{}
  // Fonts and late layout can shift rows after the first jump; jump again once they settle, unless the reader scrolled.
  document.fonts?.ready.then(()=>{if(pinned&&!view.hidden)jump();});requestAnimationFrame(()=>{if(pinned&&!view.hidden)jump();});
 }
 function close(row){
  if(peekShownHere())hideSourcePeek();
  view.hidden=true;document.body.classList.remove('explain-open');button.setAttribute('aria-pressed','false');
  try{localStorage.setItem(KEY,'off');}catch{}
  // Untouched view with the reader already on that section: leave it. Otherwise show the notes section being read
  // (after a reload the view can open at a remembered row the reader is not on).
  const landed=!(pinned&&row===openedRow&&readerRow()===row)?goToNotes(row):document.querySelector('.lesson.is-active');
  clearTimeout(urlTimer);urlRow=-1;setHash(state.segment);try{sessionStorage.removeItem(ROW_KEY);}catch{}
  // Keyboard focus continues at the notes section the view landed on (or the button that opened the view).
  (landed||button).focus({preventScroll:true});
 }
 function jump(){
  const narrow=matchMedia('(max-width:820px)').matches,top=document.querySelector('header')?.getBoundingClientRect().bottom||0;
  view.style.top=(narrow?0:Math.max(0,top))+'px';
  const rowEl=view.querySelector(`.ex-row[data-row="${openedRow}"]`);
  const target=rowEl?.previousElementSibling?.classList.contains('ex-chapter')?rowEl.previousElementSibling:rowEl;
  const b=body();b.scrollTop=0;if(target)b.scrollTop=target.offsetTop-b.offsetTop-(cols().offsetHeight||0)-(narrow?8:16);
  syncChapter();
 }
 for(const type of ['wheel','touchstart','keydown','pointerdown'])view.addEventListener(type,()=>{pinned=false;},{passive:true});
 addEventListener('load',()=>{if(pinned&&!view.hidden)jump();});
 button.addEventListener('click',()=>view.hidden?open():close(anchorRow()));
 // Capture phase: while the view is open, Escape only closes it (the reader's own Escape would fold the 閱讀稿 behind it).
 // With an original-words popup open, Escape closes only the popup.
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!view.hidden){e.stopPropagation();if(peekShownHere())hideSourcePeek();else close(anchorRow());}},true);
 // A 白話 button on every notes section opens the view at exactly that section.
 function addSectionButtons(){
  document.querySelectorAll('.lesson-actions:not([data-explain-ready])').forEach(actions=>{
   actions.dataset.explainReady='1';const i=Number(actions.closest('.lesson')?.dataset.paragraph);
   const sec=DATA.segments[state.segment]?.sections?.[i];if(!Number.isInteger(sec?.source_ids?.[0]))return;
   const b=document.createElement('button');b.type='button';b.className='explain-section';
   b.innerHTML=(typeof svgIcon==='function'?svgIcon('sparkles'):'')+'<span>白話講解</span>';
   b.title='在白話對照裡看這一段';b.addEventListener('click',()=>{setParagraph(i);open(owner(sec.source_ids[0]));});
   actions.append(b);
  });
 }
 new MutationObserver(addSectionButtons).observe(document.getElementById('reading')||document.body,{childList:true,subtree:true});
 addSectionButtons();
 try{if(localStorage.getItem(KEY)==='on')open(restoredRow());}catch{}
})();
// explain-view:end
