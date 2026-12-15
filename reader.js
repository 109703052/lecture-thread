let youtubePlayer=null, youtubePoll=null;
const DATA=JSON.parse(document.getElementById('course-data').textContent);
const $=s=>document.querySelector(s);
const state={segment:0,paragraph:-1,follow:true,notesFollow:true,frame:0};
let playbackRequest=0;
const audioSourceCache=new Map();
function seekableAudioSource(src){
 if(!audioSourceCache.has(src))audioSourceCache.set(src,fetch(src).then(async response=>{
  if(!response.ok)throw Error('Audio download failed');
  return URL.createObjectURL(await response.blob());
 }).catch(error=>{audioSourceCache.delete(src);throw error;}));
 return audioSourceCache.get(src);
}
let playbackRange=null, playbackTimer=null;
const PLAYBACK_TAIL=.3;
let slidesHidden=false, splitFraction=.45;
// Phones open on the notes; the 閱讀稿 button in the bottom bar brings the transcript up (a saved choice still wins).
let transcriptFraction=null, transcriptWidthFraction=null, navPinned=false, navCollapsed=null, transcriptOpen=!!DATA.reading_paragraphs?.length&&!(typeof window!=='undefined'&&window.innerWidth<=800);
const EDITS_KEY='lecturethread:transcript-edits:'+DATA.youtube_id+':'+DATA.transcript_revision;
const DRAFTS_KEY=EDITS_KEY+':drafts';
const LAYOUT_KEY='lecturethread:layout:v1:'+DATA.youtube_id;
// Shared by every course: an explicit light/dark choice, otherwise follow the system.
const THEME_KEY='lecturethread:theme';
const darkQuery=()=>window.matchMedia?.('(prefers-color-scheme: dark)');
function savedTheme(){try{const t=localStorage.getItem(THEME_KEY);return t==='light'||t==='dark'?t:null;}catch{return null;}}
function effectiveTheme(){return savedTheme()||(darkQuery()?.matches?'dark':'light');}
function renderThemeButton(){
 const button=$('#toggle-theme');if(!button)return;
 const dark=effectiveTheme()==='dark';
 // A constant label with an on/off switch: the label names the setting and aria-pressed says whether it is on.
 button.setAttribute('aria-pressed',String(dark));
 if(!button.querySelector('.switch'))button.innerHTML='<span>深色模式</span><span class="switch" aria-hidden="true"></span>';
}
function applyTheme(){const t=savedTheme();if(t)document.documentElement.dataset.theme=t;else delete document.documentElement.dataset.theme;renderThemeButton();}
function toggleTheme(){
 const next=effectiveTheme()==='dark'?'light':'dark';
 // Choosing the system's own scheme clears the override so later system changes still apply.
 try{if(next===(darkQuery()?.matches?'dark':'light'))localStorage.removeItem(THEME_KEY);else localStorage.setItem(THEME_KEY,next);}
 catch{document.documentElement.dataset.theme=next;renderThemeButton();return;}
 applyTheme();
}
function mountThemeButton(){
 const controls=$('#menu-display')||$('.reader-controls');if(!controls||$('#toggle-theme'))return;
 const button=document.createElement('button');button.id='toggle-theme';button.type='button';button.className='menu-item';
 button.addEventListener('click',toggleTheme);controls.prepend(button);applyTheme();
 darkQuery()?.addEventListener?.('change',applyTheme);
}
// ⋯ → 版面 (user request 2026-12-13, for 32-inch screens): one choice for every course, like the theme.
// The page applies it only where it fits (activeLayout); the pictures mark where the 閱讀稿 goes.
const LAYOUT_CHOICE_KEY='lecturethread:wide-layout';
const LAYOUT_CHOICES=[
 ['a','上下','閱讀稿在下方；很寬的螢幕會放大字','<rect x="2" y="2" width="15" height="12" rx="1.5"/><rect x="19" y="2" width="19" height="12" rx="1.5"/><rect class="is-transcript" x="2" y="16" width="36" height="8" rx="1.5"/>'],
 ['b','三欄','閱讀稿在最右邊，從上到下整欄','<rect x="2" y="2" width="11" height="22" rx="1.5"/><rect x="15" y="2" width="11" height="22" rx="1.5"/><rect class="is-transcript" x="28" y="2" width="10" height="22" rx="1.5"/>'],
 ['c','左右','影片下面接閱讀稿，講義在右邊整欄','<rect x="2" y="2" width="17" height="9" rx="1.5"/><rect class="is-transcript" x="2" y="13" width="17" height="11" rx="1.5"/><rect x="21" y="2" width="17" height="22" rx="1.5"/>'],
 ['d','影片在上','只留影片和閱讀稿：影片在上，閱讀稿在下，不顯示講義','<rect x="9" y="2" width="22" height="12" rx="1.5"/><rect class="is-transcript" x="2" y="16" width="36" height="8" rx="1.5"/>'],
 ['e','影片在左','只留影片和閱讀稿：影片在左、下面列出本章段落，閱讀稿在右邊整欄，不顯示講義','<rect x="2" y="2" width="22" height="12.4" rx="1.5"/><rect x="2" y="16.5" width="22" height="2.5" rx="1"/><rect x="2" y="21" width="15" height="2.5" rx="1"/><rect class="is-transcript" x="26" y="2" width="12" height="22" rx="1.5"/>'],
];
function savedLayoutChoice(){try{const v=localStorage.getItem(LAYOUT_CHOICE_KEY);return LAYOUT_CHOICES.some(([id])=>id===v)?v:'a';}catch{return 'a';}}
function renderLayoutChoice(){
 const group=$('#layout-choice');if(!group)return;
 const choice=document.querySelector('.layout')?.dataset.layout||'a',active=activeLayout();
 group.querySelectorAll('[data-layout-choice]').forEach(b=>{const on=b.dataset.layoutChoice===choice;b.setAttribute('aria-checked',String(on));b.tabIndex=on?0:-1;});
 const note=$('#layout-choice-note');note.hidden=choice===active;
 if(choice!==active)note.textContent=`視窗寬度不到 ${LAYOUT_MIN_WIDTH[choice]} 像素，暫時用上下版面。`;
}
function setLayoutChoice(choice,remember=true){
 const layout=document.querySelector('.layout');if(!layout)return;
 layout.dataset.layout=choice;
 if(remember){try{if(choice==='a')localStorage.removeItem(LAYOUT_CHOICE_KEY);else localStorage.setItem(LAYOUT_CHOICE_KEY,choice);}catch{}}
 renderLayoutChoice();
 if(!$('#sources').hidden){sizeTranscript();scrollTranscript();}
 if($('#video-view'))updateMediaVisibility();
 setSplit(splitFraction);
}
function mountLayoutChoice(){
 const layout=document.querySelector('.layout');if(layout&&!layout.dataset.layout)layout.dataset.layout=savedLayoutChoice();
 const controls=$('#menu-display');if(!controls||$('#layout-choice'))return;
 const box=document.createElement('div');box.className='layout-choice';
 box.innerHTML=`<span class="layout-choice-label" id="layout-choice-label">版面</span><div id="layout-choice" class="layout-options" role="radiogroup" aria-labelledby="layout-choice-label">${LAYOUT_CHOICES.map(([id,label,hint,panes])=>`<button type="button" role="radio" data-layout-choice="${id}" aria-checked="false" title="${hint}"><svg viewBox="0 0 40 26" aria-hidden="true">${panes}</svg><span>${label}</span></button>`).join('')}</div><p id="layout-choice-note" class="layout-choice-note" role="status" hidden></p>`;
 controls.append(box);
 box.addEventListener('click',e=>{const b=e.target.closest('[data-layout-choice]');if(b)setLayoutChoice(b.dataset.layoutChoice);});
 // A radio group: arrows move the choice and the focus together.
 box.addEventListener('keydown',e=>{
  const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!step||!e.target.closest('[data-layout-choice]'))return;
  e.preventDefault();const ids=LAYOUT_CHOICES.map(([id])=>id),next=ids[(ids.indexOf(document.querySelector('.layout').dataset.layout||'a')+step+ids.length)%ids.length];
  setLayoutChoice(next);box.querySelector(`[data-layout-choice="${next}"]`).focus();
 });
 renderLayoutChoice();
}
// Per tab, so a reload resumes the video but a later visit starts fresh.
const VIDEO_KEY='lecturethread:video:v1:'+DATA.youtube_id;
function restoreLayoutPreferences(){
 try{
  const saved=JSON.parse(localStorage.getItem(LAYOUT_KEY)||'null');
  if(saved?.schema!==1)return;
  if(typeof saved.transcriptOpen==='boolean')transcriptOpen=saved.transcriptOpen;
  if(typeof saved.navCollapsed==='boolean'&&typeof navCollapsed!=='undefined')navCollapsed=saved.navCollapsed;
  if(Number.isFinite(saved.slideFraction)&&saved.slideFraction>=.2&&saved.slideFraction<=.7)splitFraction=saved.slideFraction;
  // .34 and .44 are the defaults the page stores by itself, so a wide screen can still pick its own default.
  if(Number.isFinite(saved.transcriptFraction)&&saved.transcriptFraction>=.18&&saved.transcriptFraction<=.7&&![.34,.44].includes(saved.transcriptFraction))transcriptFraction=saved.transcriptFraction;
  // .36 is 三欄's default, which older pages stored by themselves; 影片在左 keeps its own until the reader drags.
  if(Number.isFinite(saved.transcriptWidthFraction)&&saved.transcriptWidthFraction>=.25&&saved.transcriptWidthFraction<=.5&&saved.transcriptWidthFraction!==.36)transcriptWidthFraction=saved.transcriptWidthFraction;
 }catch{} // Missing, malformed or unavailable storage leaves usable defaults.
}
function persistLayoutPreferences(){
 try{localStorage.setItem(LAYOUT_KEY,JSON.stringify({schema:1,slideFraction:splitFraction,transcriptFraction,transcriptOpen,...(typeof navCollapsed==='boolean'?{navCollapsed}:{}),...(typeof transcriptWidthFraction==='number'?{transcriptWidthFraction}:{})}));}
 catch{
  const status=$('#layout-storage-status');
  if(status){status.hidden=false;status.textContent='版面設定無法儲存；目前調整僅在本頁有效。';}
 }
}

let manualEdits=DATA.manual_edits?.edits||{}, editDrafts={}, draftBases={}, speakingSource=-1;
let speakingReadingSentence=null,lastAutoFollowTarget=null,lastAutoFollowGroup=null,speakingPaused=false;
let storeRevision=DATA.manual_edits?.revision||null, storeToken=null, storeReady=false, draftsDurable=true;
const savingEdits=new Set();
function persistDrafts(){
 try{sessionStorage.setItem(DRAFTS_KEY,JSON.stringify({texts:editDrafts,bases:draftBases}));draftsDurable=true;}
 catch{draftsDurable=false;$('#edit-storage-status').textContent='草稿暫存失敗，請保持本頁開啟並儲存到本地，或匯出備份。';}
}
function restoreDrafts(){
 try{
  const saved=JSON.parse(sessionStorage.getItem(DRAFTS_KEY)||'{}');
  for(const [id,text] of Object.entries(saved.texts||{})){
   if(/^(0|[1-9]\d*)$/.test(id)&&DATA.transcript[id]&&typeof text==='string'&&saved.bases?.[id]?.original===DATA.transcript[id].text){
    editDrafts[id]=text;draftBases[id]=saved.bases[id];
   }
  }
 }catch{$('#edit-storage-status').textContent='無法恢復分頁草稿；正式修訂仍以本地檔案為準。';}
}
function refreshManualRows(){
 if(DATA.reading_paragraphs?.length)document.querySelectorAll('[data-reading-ids]').forEach(row=>{
  if(!row.querySelector('.reading-inline-active'))row.innerHTML=readingParagraphHTML(row.dataset.readingIds.split(',').map(Number));
 });
 document.querySelectorAll('.utterance').forEach(row=>{
  const id=Number(row.dataset.source),editing=Object.hasOwn(editDrafts,id);
  const text=row.querySelector('.source-text');text.textContent=displayedTranscriptText(id,row);text.hidden=editing;
  if(DATA.translations?.[id]){const translation=row.querySelector('.source-translation');if(translation){translation.textContent=translationText(id);translation.hidden=editing;}}

  row.querySelector('.transcript-editor').hidden=!editing;
  if(editing&&draftBases[id]?.conflict&&!savingEdits.has(id)){
   row.querySelector('[data-edit="save"]').textContent='確認並儲存此草稿';
   row.querySelector('.transcript-editor [role="status"]').textContent=conflictMessage(id);
  }
 });
}
function conflictMessage(id){return '偵測到其他分頁修訂。本地最新文字：'+transcriptText(id)+'。請比較上方草稿，再確認儲存，或使用本地最新文字。';}
function editRequestError(error){return error instanceof TypeError?'無法連線到本地修訂服務，請啟動服務後重試。':error.message;}
function acceptSnapshot(snapshot){
 if(snapshot.youtube_id!==DATA.youtube_id||snapshot.transcript_revision!==DATA.transcript_revision)throw Error('此閱讀頁的逐字稿版本已變更，請重建閱讀頁；草稿未刪除。');
 manualEdits=snapshot.edits;storeRevision=snapshot.revision;storeToken=snapshot.csrf_token;storeReady=true;
 refreshManualRows();
}
async function loadManualEdits(){
 storeReady=false;
 $('#edit-storage-status').textContent='正在連線本地修訂服務…';
 try{
  if(location.protocol!=='http:'||!['127.0.0.1','localhost'].includes(location.hostname))throw Error('請以 serve_reader.py 的本機 HTTP 網址開啟才能寫入檔案；草稿仍可保留。');
  const response=await fetch('/api/transcript-edits',{cache:'no-store'}),snapshot=await response.json();
  if(!response.ok)throw Error(snapshot.error||'無法讀取本地修訂。');
  acceptSnapshot(snapshot);
  // Keep older browser-only corrections as drafts; never silently promote them.
  try{
   const legacy=JSON.parse(localStorage.getItem(EDITS_KEY)||'{}');
   if(!sessionStorage.getItem(DRAFTS_KEY+':legacy-imported')){
    for(const [id,edit] of Object.entries(legacy))if(/^(0|[1-9]\d*)$/.test(id)&&DATA.transcript[id]&&edit?.original===DATA.transcript[id].text&&typeof edit.corrected==='string'&&edit.corrected!==transcriptText(id)&&!Object.hasOwn(editDrafts,id)){
     editDrafts[id]=edit.corrected;draftBases[id]={original:DATA.transcript[id].text,text:transcriptText(id),revision:storeRevision};
    }
    persistDrafts();sessionStorage.setItem(DRAFTS_KEY+':legacy-imported','1');
   }
  }catch{}
  document.querySelectorAll('[data-source-edit]').forEach(input=>{if(Object.hasOwn(editDrafts,input.dataset.sourceEdit))input.value=editDrafts[input.dataset.sourceEdit];});
  refreshManualRows();
  $('#edit-storage-status').textContent='已連線本地修訂服務，可儲存。';
 }catch(error){$('#edit-storage-status').textContent='未連線：'+editRequestError(error);}
}
function transcriptText(id){return manualEdits[id]?.corrected??DATA.transcript[id].text;}
function chineseReadingMode(){
 return !!Object.keys(DATA.translations||{}).length&&!/(?:^|[?&])lang=bi(?:&|$)/.test(typeof location==='undefined'?'':location.search||'');
}
function sourcePeekText(id){
 if(!chineseReadingMode())return esc(transcriptText(id))+translationHTML(id);
 return esc(translationText(id)||'此句原話已更新，中文翻譯尚待更新。')+`<details><summary>查看英文原話</summary>${esc(transcriptText(id))}</details>`;
}
function translationText(id){
 const row=DATA.translations?.[id];
 return row?.original===transcriptText(id)?row.text:'';
}
function translationHTML(id){
 return DATA.translations?.[id]?`<span class="source-translation" lang="zh-Hant">${esc(translationText(id))}</span>`:'';
}
function readingText(id){
 const row=DATA.reading_transcript?.[id];
 return row?.original===transcriptText(id)?row.text:transcriptText(id);
}
function readingParagraph(ids){
 return DATA.reading_paragraphs?.find(p=>p.source_ids.length===ids.length&&p.source_ids.every((id,i)=>id===ids[i]));
}
function readingParagraphText(ids){
 const p=readingParagraph(ids);
 return p&&p.originals.every((text,i)=>text===transcriptText(ids[i]))?p.text:joinOriginals(ids.map(transcriptText));
}
// Fallback originals keep the punctuation of their own script: Chinese gets '，', English a space.
function joinOriginals(texts){
 return texts.map(t=>t.trim()).filter(Boolean).reduce((out,t)=>!out?t:out+(/[㐀-鿿]$/.test(out)?'，':/[　-〿＀-￯]$/.test(out)?'':' ')+t,'');
}
// Authored sentence maps let each polished sentence point back to the originals it condenses.
function readingParagraphHTML(ids){
 const p=readingParagraph(ids),text=readingParagraphText(ids);
 const sentences=p&&text===p.text?(p.sentences?.length?p.sentences:[{text,source_ids:ids}]):ids.map(id=>({text:transcriptText(id),source_ids:[id]}));
 const render=(rows,translated=false)=>rows.map(s=>`<span class="reading-sentence"${translated?' data-reading-language="zh-Hant"':''} role="button" tabindex="0" aria-label="播放中點擊可跳到 ${stamp(DATA.transcript[s.source_ids[0]].start)}；未播放時返回講義" data-sentence-ids="${s.source_ids.join(',')}" data-return="${s.source_ids[0]}">${esc(translated?s.text:(globalThis.readingEdits?.[s.source_ids.join(',')]??s.text))}</span>`).join('');
 const english=render(sentences);
 if(chineseReadingMode()){
  const unchanged=p&&p.originals.every((original,i)=>original===transcriptText(ids[i]))&&!sentences.some(s=>globalThis.readingEdits?.[s.source_ids.join(',')]);
  const chinese=unchanged&&p.sentences_zh?.length?p.sentences_zh:ids.map(id=>({text:translationText(id)||'此句原話已更新，中文翻譯尚待更新。',source_ids:[id]}));
  return `<span class="bilingual-reading" lang="zh-Hant">${render(chinese,true)}</span>`;
 }
 if(!p?.text_zh)return english;
 const unchanged=p.originals.every((original,i)=>original===transcriptText(ids[i]))&&!sentences.some(s=>globalThis.readingEdits?.[s.source_ids.join(',')]);
 return `<span class="bilingual-reading" lang="en">${english}</span>${unchanged?`<span class="bilingual-reading" lang="zh-Hant">${render(p.sentences_zh,true)}</span>`:''}`;
}
function displayedTranscriptText(id,row){
 return row?.closest?.('.transcript-group')?.classList.contains('show-details')?transcriptText(id):readingText(id);
}
async function editTranscript(id,action){
 if(DATA.read_only)return;
 const row=$(`.utterance[data-source="${id}"]`);if(!row)return;
 if(savingEdits.has(id))return;
 const editor=row.querySelector('.transcript-editor'),input=editor.querySelector('textarea'),message=editor.querySelector('[role="status"]');
 if(action==='open'){
  editDrafts[id]=editDrafts[id]??transcriptText(id);input.value=editDrafts[id];
  draftBases[id]=draftBases[id]||{original:DATA.transcript[id].text,text:transcriptText(id),revision:storeRevision};persistDrafts();
  editor.hidden=false;row.querySelector('.source-text').hidden=true;input.focus({preventScroll:true});return;
 }
 if(action==='latest'){
  editDrafts[id]=transcriptText(id);draftBases[id]={original:DATA.transcript[id].text,text:transcriptText(id),revision:storeRevision};
  input.value=editDrafts[id];editor.querySelector('[data-edit="save"]').textContent='儲存';message.textContent='已載入本地最新文字，可繼續修改或取消。';persistDrafts();return;
 }
 if(action==='save'){
  const text=input.value.trim();
  if(!text){message.textContent='請保留逐字稿文字，不能儲存空白內容。';return;}
  editDrafts[id]=input.value;persistDrafts();
  if(!storeReady){message.textContent='尚未連線至本地修訂服務，請按逐字稿區「重新連線」後再儲存。草稿未刪除。';return;}
  savingEdits.add(id);input.readOnly=true;editor.querySelectorAll('button').forEach(button=>button.disabled=true);message.textContent='正在寫入本地檔案…';
  try{
   const response=await fetch('/api/transcript-edits',{method:'POST',headers:{'Content-Type':'application/json','X-LectureThread-Token':storeToken},
    body:JSON.stringify({segment_id:id,corrected:text,transcript_revision:DATA.transcript_revision,revision:draftBases[id]?.revision??storeRevision})});
   const result=await response.json();
   if(response.status===409&&result.snapshot){
    acceptSnapshot(result.snapshot);
    draftBases[id]={original:DATA.transcript[id].text,text:transcriptText(id),revision:storeRevision,conflict:true};persistDrafts();
    message.textContent=conflictMessage(id);
    editor.querySelector('[data-edit="save"]').textContent='確認並儲存此草稿';return;
   }
   if(!response.ok){if(response.status===403)storeReady=false;throw Error(result.error||'本地儲存失敗。');}
   acceptSnapshot(result);delete editDrafts[id];delete draftBases[id];persistDrafts();refreshManualRows();
   $('#edit-storage-status').textContent='已連線 · 修訂已儲存到本地。';
  }catch(error){message.textContent=editRequestError(error)+' 草稿未刪除，可重試或匯出備份。';return;}
  finally{savingEdits.delete(id);input.readOnly=false;editor.querySelectorAll('button').forEach(button=>button.disabled=false);}
 }
 delete editDrafts[id];delete draftBases[id];persistDrafts();message.textContent='';editor.hidden=true;
 const text=row.querySelector('.source-text');text.textContent=displayedTranscriptText(id,row);text.hidden=false;
 editor.querySelector('[data-edit="save"]').textContent='儲存';
 if(row.isConnected)row.querySelector('[data-edit="open"]').focus({preventScroll:true});
}
function exportManualEdits(){
 const payload={schema:'lecturethread.manual-transcript-edits.v1',youtube_id:DATA.youtube_id,transcript_revision:DATA.transcript_revision,
  exported_at:new Date().toISOString(),edits:Object.entries(manualEdits).map(([id,edit])=>({segment_id:Number(id),...edit})),
  drafts:Object.entries(editDrafts).map(([id,text])=>({segment_id:Number(id),text,basis:draftBases[id]}))};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));
 const link=document.createElement('a');link.href=url;link.download=DATA.youtube_id+'.transcript.manual-edits.json';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function updateFollowControl(){
 const button=$('#follow');if(!button)return;
 button.setAttribute('aria-pressed',String(state.follow));
 button.textContent=state.follow?'自動跟隨：開':speakingSource>=0||speakingReadingSentence?'回到播放位置':'恢復自動跟隨';
 button.title=state.follow?'手動捲動閱讀稿會暫停自動跟隨':'保留目前閱讀位置；按此恢復自動跟隨';
 const label=$('.follow-state');if(label){label.textContent=state.follow?'自動跟隨中':'跟隨已暫停';label.classList?.toggle('is-paused',!state.follow);}
}
function pauseTranscriptFollow(){
 if(!state.follow)return;
 state.follow=false;
 // Cancel an in-flight smooth scroll before letting the user's scroll take over.
 const pane=$('#sources');pane.scrollTo({top:pane.scrollTop,behavior:'instant'});
 updateFollowControl();
}
// Browsing the notes while a video plays must not be pulled back to the playing section.
function pauseNotesFollow(){
 if(!state.notesFollow||!playbackRange||playbackRange.audio)return;
 state.notesFollow=false;
 const pane=$('#notes-scroll');pane.scrollTo({top:pane.scrollTop,behavior:'instant'});
}
function watchNotesScrollIntent(pane){
 pane.addEventListener('wheel',pauseNotesFollow,{passive:true});
 pane.addEventListener('touchmove',pauseNotesFollow,{passive:true});
 pane.addEventListener('pointerdown',e=>{if(e.target===pane)pauseNotesFollow();},{passive:true});
 pane.addEventListener('keydown',e=>{
  if(e.target.closest?.('input,textarea,select,[contenteditable]'))return;
  if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key)||e.key===' '&&!e.target.closest?.('button,a,[role="button"],.lesson'))pauseNotesFollow();
 });
}
// Choosing a section while the video shows jumps the video there and resumes following.
function seekSection(index){
 const section=DATA.segments[state.segment].sections[index],video=$('#video-view');
 if(!section||!playbackRange?.seekTo||playbackRange.audio||!video||video.hidden||savingEdits.size)return false;
 state.notesFollow=state.follow=true;updateFollowControl();
 playbackRange.seekTo(section.time,true);setParagraph(index);
 return true;
}
// 影片在左 lists the chapter's sections under the video (time and heading); a click plays the video from there.
function sectionListHTML(s){
 if(DATA.media_kind==='audio'||!s?.sections?.length)return '';
 return `<p class="section-list-head">本章段落・點一下跳到那裡播放</p><ol>${s.sections.map((p,i)=>`<li><button type="button" data-section-jump="${i}" ${p.source_ids.length?'':'disabled'}><time>${stamp(p.time)}</time><span>${esc(p.heading)}</span></button></li>`).join('')}</ol>`;
}
// A running video seeks; otherwise the video starts there and keeps playing past the section, following along.
function jumpToSection(index){
 if(seekSection(index))return;
 const s=DATA.segments[state.segment],section=s?.sections[index];
 if(!section?.source_ids.length||DATA.media_kind==='audio')return;
 state.notesFollow=state.follow=true;updateFollowControl();
 playRange(section.time,Number.isFinite(DATA.media_duration)?DATA.media_duration:Math.max(s.end,section.end),'影片',null,{rate:1,paused:false});
 setParagraph(index);
}
function scrollPlaybackSentence(force=false){
 const source=speakingSource>=0?$(`.utterance[data-source="${speakingSource}"]`):null;
 const group=speakingReadingSentence?.closest?.('.has-reading-paragraph')||source?.closest?.('.has-reading-paragraph');
 const target=group&&!group.classList.contains('show-details')?speakingReadingSentence||group.querySelector('.reading-sentence.is-speaking')||group.querySelector('.reading-paragraph'):source;
 const pane=$('#sources');if(!target||!pane.clientHeight)return;
 if(!force&&target===lastAutoFollowTarget)return;
 // Playback moving on to another paragraph lays it out the way 回到播放位置 does.
 const paragraph=group||target.closest?.('.transcript-group')||null;
 if(paragraph&&lastAutoFollowGroup&&paragraph!==lastAutoFollowGroup)force=true;
 lastAutoFollowTarget=target;lastAutoFollowGroup=paragraph;
 const r=target.getBoundingClientRect(),p=pane.getBoundingClientRect(),top=p.top+$('.transcript-header').offsetHeight+12,bottom=p.bottom-12,height=bottom-top;
 // The playing sentence settles on a reading line a third of the way down (user request 2026-12-15), so the end of
 // what was just said stays in view above it and what comes next below. It returns to the line once it is off screen,
 // past 70% of the height, or cut off at the bottom; one that starts above that stays put, so a long sentence never
 // snaps back to its beginning.
 const line=top+height*.3;
 if(height>0&&(force||r.bottom<=top||r.top>=bottom||r.top>top+height*.7||(r.bottom>bottom&&r.top>line+24)))pane.scrollTo({top:Math.max(0,pane.scrollTop+r.top-line),behavior:typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
function updateSpeaking(time,paused=false){
 if(time!==null&&Number.isFinite(time)&&DATA.alignment?.startsWith('editorial-')){
  const at=playbackRange&&!playbackRange.free?Math.min(time,playbackRange.end-.001):time;
  syncReadingSlide({time:at});
 }
 let id=-1;
 if(time!==null&&playbackRange){
  const at=playbackRange.free?time:Math.min(time,playbackRange.end-.001);
  DATA.transcript.forEach((t,i)=>{if(t.start<=at&&t.end>at&&(playbackRange.free||(t.start<playbackRange.end&&t.end>playbackRange.start)))id=i;});
 }
 const readingSentences=[...document.querySelectorAll('.reading-sentence')];
 const at=time!==null&&playbackRange?(playbackRange.free?time:Math.min(time,playbackRange.end-.001)):null;
 // The displayed reading sentence owns one continuous interval, including pauses between its originals.
 const readingSentence=at===null?null:readingSentences.find(sentence=>{
  const ids=sentence.dataset?.sentenceIds?.split(',').map(Number);if(!ids?.length)return false;
  const sources=ids.map(i=>DATA.transcript[i]).filter(Boolean);
  return sources.length&&at>=Math.min(...sources.map(t=>t.start))&&at<Math.max(...sources.map(t=>t.end));
 })||null;
 if(time===null)lastAutoFollowTarget=null;
 if(speakingSource===id&&speakingReadingSentence===readingSentence&&speakingPaused===paused)return;
 speakingSource=id;speakingPaused=paused;
 speakingReadingSentence=readingSentence;
 updateFollowControl();
 document.querySelectorAll('.utterance').forEach(row=>{
  const active=Number(row.dataset.source)===id;row.classList.toggle('is-speaking',active);
  row.querySelector('.speaking-label').hidden=!active;
  if(active)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
 });
 readingSentences.forEach(s=>{if(s.dataset?.sentenceIds)s.classList.toggle('is-speaking',!!readingSentence&&s.dataset.sentenceIds===readingSentence.dataset.sentenceIds);});
 const status=$('#speaking-status');if(status)status.textContent=id<0?'':`${paused?'已暫停在':'正在播放'} ${stamp(DATA.transcript[id].start)} 的原句`;
 if((id>=0||readingSentence)&&state.follow&&!document.activeElement?.closest?.('textarea,input,select,[contenteditable],.transcript-editor')&&!Object.keys(editDrafts).length){
  scrollPlaybackSentence();
 }
}
function setSplit(fraction,remember=false){
 splitFraction=Math.max(.2,Math.min(.7,fraction));
 if(remember)persistLayoutPreferences();
 const root=$('#reading');if(!root)return;
 // Re-applying the ratio already in place must not read the height: that read forces a full layout mid-render.
 const applied=root.style.getPropertyValue?.('--media-share')===String(splitFraction);
 if(!applied){if(!root.clientHeight)return;root.style.setProperty('--media-share',splitFraction);$('.layout')?.style?.setProperty?.('--media-share',splitFraction);}
 const bar=$('#media-divider');
 if(bar){bar.setAttribute('aria-valuenow',Math.round(splitFraction*100));bar.setAttribute('aria-orientation',window.innerWidth<=800?'horizontal':'vertical');}
}
function updateMediaVisibility(){
 const playing=!$('#video-view').hidden;
 // 影片＋閱讀稿 has no notes to hold the way back, so there the slide always shows.
 const visible=playing||((!slidesHidden||videoOnly())&&Boolean(DATA.segments[state.segment].image||DATA.segments[1]?.image));
 $('#media-area').hidden=!visible;$('#media-divider').hidden=!visible;
 $('#reading').classList.toggle('media-collapsed',!visible);
 const button=$('#toggle-slide');button.setAttribute('aria-label',slidesHidden?'顯示投影片':'隱藏投影片');
 button.hidden=playing||!(DATA.segments[state.segment].image||DATA.segments[1]?.image);
 button.setAttribute('aria-expanded',String(!slidesHidden));
 // Hidden slides take their own toolbar with them, so the notes header offers the way back.
 const show=$('#show-slide');if(show)show.hidden=playing||!slidesHidden||!(DATA.segments[state.segment].image||DATA.segments[1]?.image);
 if(visible)setSplit(splitFraction);
}

const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function inlineText(s){return esc(s).replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')}
function stamp(t){
 const s=Math.max(0,Math.floor(t)),pad=n=>String(n).padStart(2,'0'),mmss=pad(Math.floor(s%3600/60))+':'+pad(s%60);
 return s>=3600?pad(Math.floor(s/3600))+':'+mmss:mmss;
}
function sourceIds(section){return section.source_ids}
let sourceNavLimit=60;
function isSourceSegment(segment){return segment.occurrence_id!==undefined;}
function adjacentSegment(index,direction){
 const source=isSourceSegment(DATA.segments[index]);
 for(let i=index+direction;i>=0&&i<DATA.segments.length;i+=direction){
  if(isSourceSegment(DATA.segments[i])===source)return i;
 }
 return -1;
}
function renderNav(filter=''){
 let group='';
 const regions=new Set(DATA.segments.filter(s=>!isSourceSegment(s)).map(s=>s.region));
 const read=typeof readChapters==='function'?readChapters():new Set();
 $('#segments').innerHTML=DATA.segments.map((s,i)=>{
  if(isSourceSegment(s))return '';
  if(filter&&!(`${s.title} ${s.region} ${s.sections.map(p=>p.text).join(' ')}`).toLowerCase().includes(filter.toLowerCase()))return '';
  let label=regions.size>1&&s.region!==group?`<div class="nav-group">${esc(s.region)}</div>`:'';group=s.region;
  const done=read.has(i);
  return label+`<button class="segment${done?' is-read':''}" data-segment="${i}" aria-current="${i===state.segment}" title="${esc(s.title)}"><span class="bubble" aria-hidden="true">${i||'總'}</span><span class="segment-text"><span class="segment-title">${esc(s.title)}</span><small>${i===0?'全課總覽':'第 '+i+' 章'}・${stamp(s.start)}–${stamp(s.end)}${done?'・讀過':''}</small></span></button>`;
 }).join('')||'<p class="nav-empty">沒有符合的章節。</p>';
 const appendix=$('#source-nav');
 if(appendix){appendix.hidden=!DATA.segments.some(isSourceSegment);if(appendix.open)renderSourceNav();}
 if(typeof updateNavProgress==='function')updateNavProgress();
 revealCurrentChapter();
}
// Keep the current chapter in view inside the list (above its sticky footer).
// Measuring right after a chapter render forces a full layout, so the scroll waits for the next frame.
let revealFrame=0;
function revealCurrentChapter(){
 if(typeof requestAnimationFrame!=='function'){revealChapterNow();return;}
 if(!revealFrame)revealFrame=requestAnimationFrame(()=>{revealFrame=0;revealChapterNow();});
}
function revealChapterNow(){
 const nav=$('#chapter-nav'),current=$('#segments [aria-current="true"]');
 if(!nav?.getBoundingClientRect||!current?.getBoundingClientRect||!nav.clientHeight)return;
 const r=current.getBoundingClientRect(),n=nav.getBoundingClientRect(),foot=nav.querySelector?.('.nav-foot')?.offsetHeight||0;
 if(r.top<n.top+48||r.bottom>n.bottom-foot-8)nav.scrollTop+=r.top-n.top-(n.height-foot)/3;
}
function renderSourceNav(){
 const filter=$('#source-search').value.trim().toLowerCase();
 const matches=DATA.segments.map((s,i)=>({s,i})).filter(({s})=>isSourceSegment(s)&&(!filter||s.title.toLowerCase().includes(filter)||stamp(s.start).includes(filter)));
 $('#source-segments').innerHTML=matches.slice(0,sourceNavLimit).map(({s,i})=>`<button class="segment" data-segment="${i}" aria-current="${i===state.segment}"><small>${stamp(s.start)}–${stamp(s.end)}</small>${esc(s.title)}</button>`).join('')||'<p class="nav-empty">沒有符合的原始畫面。</p>';
 $('#source-more').hidden=matches.length<=sourceNavLimit;
 $('#source-count').textContent=`顯示 ${Math.min(matches.length,sourceNavLimit)}／${matches.length} 個畫面`;
}
// notes-markdown:start
// Lecture notes use a small Markdown subset: blank-line paragraphs, #### subheadings, - / 1. lists (two levels),
// > callouts, | tables |, **bold** and `code`. Text is escaped first, so no raw HTML from the notes reaches the page.
function notesInline(s){return esc(s).replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g,'<strong>$1</strong>').replace(/`([^`\n]+)`/g,'<code>$1</code>');}
function notesList(items,a,b){
 const base=items[a].indent,ordered=items[a].ordered,tag=ordered?'ol':'ul';
 let html=`<${tag}${ordered&&items[a].num!==1?` start="${items[a].num}"`:''}>`,k=a;
 while(k<b){
  let j=k+1;while(j<b&&items[j].indent>base)j++;
  html+=`<li>${items[k].text.split('\n').map(notesInline).join('<br>')}${j>k+1?notesList(items,k+1,j):''}</li>`;
  k=j;
 }
 return html+`</${tag}>`;
}
function notesHTML(text){
 const lines=String(text??'').replace(/\r\n?/g,'\n').split('\n'),out=[];
 const LIST=/^( *)([-*•]|\d+[.)])\s+(.*)$/,TABLE=/^\s*\|.*\|\s*$/,RULE=/^\s*\|[\s:|-]+\|\s*$/,HEAD=/^#{3,6}\s+(.*)$/;
 const blockStart=(l,next)=>HEAD.test(l)||/^>/.test(l)||LIST.test(l)||(TABLE.test(l)&&RULE.test(next||''));
 let i=0;
 while(i<lines.length){
  const line=lines[i];
  if(!line.trim()){i++;continue;}
  const head=line.match(HEAD);
  if(head){out.push(`<h3>${notesInline(head[1])}</h3>`);i++;continue;}
  if(/^>/.test(line)){
   const quote=[];while(i<lines.length&&/^>/.test(lines[i]))quote.push(lines[i++].replace(/^>\s?/,''));
   out.push(`<blockquote>${notesHTML(quote.join('\n'))}</blockquote>`);continue;
  }
  if(TABLE.test(line)&&RULE.test(lines[i+1]||'')){
   const cells=l=>l.trim().replace(/^\||\|$/g,'').split('|').map(c=>notesInline(c.trim()));
   const top=cells(line),rows=[];i+=2;
   while(i<lines.length&&TABLE.test(lines[i]))rows.push(cells(lines[i++]));
   out.push(`<div class="note-table"><table><thead><tr>${top.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);continue;
  }
  if(LIST.test(line)){
   const items=[];
   while(i<lines.length&&(LIST.test(lines[i])||(items.length&&/^ {2,}\S/.test(lines[i])))){
    const m=lines[i].match(LIST);
    if(m)items.push({indent:m[1].length,ordered:/\d/.test(m[2]),num:parseInt(m[2],10),text:m[3]});
    else items[items.length-1].text+='\n'+lines[i].trim();
    i++;
   }
   out.push(notesList(items,0,items.length));continue;
  }
  const para=[lines[i++]];
  while(i<lines.length&&lines[i].trim()&&!blockStart(lines[i],lines[i+1]))para.push(lines[i++]);
  out.push(`<p>${para.map(notesInline).join('<br>')}</p>`);
 }
 return out.join('');
}
// notes-markdown:end
// Each chapter opens with its 第 N 章 badge and title, then its （一）（二） sections as cards.
function renderNotes(s,index){
 const number=index===0?'總覽':isSourceSegment(s)?'畫面':`第 ${index} 章`;
 const playable=index>0&&s.sections.some(p=>p.source_ids.length);
 const head=`<div class="sheet-head"><p class="sheet-title" aria-hidden="true"><span class="qno">${number}</span><span>${esc(s.title)}</span></p><div class="sheet-meta"><span class="sheet-range">${stamp(s.start)}–${stamp(s.end)}</span>${playable?`<button type="button" class="ink-link" data-play-chapter>${svgIcon('play')}播放此章</button>`:''}<button type="button" class="ink-link" id="show-slide" hidden>顯示投影片</button></div></div>`;
 const lessons=s.sections.map((p,i)=>`<section class="lesson" data-paragraph="${i}" tabindex="0" aria-label="${esc(p.heading)}"><div class="lesson-head"><h2>${esc(p.heading)}</h2><div class="lesson-actions"><button type="button" class="time-play" data-play-section="${i}" ${p.source_ids.length?'':'disabled'} aria-label="從 ${stamp(p.time)} 播放：${esc(p.heading)}" title="從這段開始播放（${stamp(p.time)}–${stamp(p.end)}）">${svgIcon('play')}<span>${stamp(p.time)}</span></button></div></div><div class="note-md">${notesHTML(p.text)}</div><div data-audio-section="${i}" class="audio-slot"></div></section>`).join('');
 const caution=s.caution?`<div class="caution"><h2>補充與待核對</h2><p>${inlineText(s.caution)}</p></div>`:'';
 return head+lessons+caution+chapterEndHTML(index);
}
// The end of a chapter leads on to the next one; the last one offers a way back instead of a dead end.
function chapterEndHTML(index){
 const next=adjacentSegment(index,1);
 if(next>=0){
  const s=DATA.segments[next],label=isSourceSegment(s)?'下一個畫面':`下一章・第 ${next} 章`;
  return `<nav class="chapter-end" aria-label="下一章"><span class="end-rule" aria-hidden="true">本章完</span><button type="button" class="next-chapter" data-segment="${next}"><span class="field-label">${label}</span><span class="next-title">${esc(s.title)}</span>${svgIcon('next')}</button></nav>`;
 }
 const home=document.querySelector?.('.brand-home');
 return `<nav class="chapter-end is-last" aria-label="本講結束"><span class="end-rule" aria-hidden="true">本講完</span><div class="end-links"><button type="button" class="ink-button" data-segment="0">回到全課總覽</button>${home?`<a href="${esc(home.getAttribute('href'))}">回到課程列表</a>`:''}</div></nav>`;
}
function renderPaging(index){return `<div class="paging" role="navigation" aria-label="切換章節">${[-1,1].map(direction=>{
 const target=adjacentSegment(index,direction),label=direction<0?'上一章':'下一章',title=DATA.segments[target]?.title||'';
 return `<button type="button" id="${direction<0?'previous':'next'}" data-chapter="${esc(title)}" aria-label="${label}${title?'：'+esc(title):''}" ${target<0?'disabled':''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${direction<0?'m15 6-6 6 6 6':'m9 6 6 6-6 6'}"/></svg><span>${label}</span></button>`;
 }).join('')}<button type="button" class="paging-transcript" data-proxy="toggle-transcript" aria-pressed="${transcriptOpen}">${DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿'}</button></div>`;}
// Group only adjacent source IDs within the same authored topic/slide occurrence.
// Limits are reading heuristics, not a claim of semantic inference.
function transcriptGroups(s){
 const ids=[...new Set(s.sections.flatMap(sourceIds))].sort((a,b)=>a-b), groups=[];
 if(DATA.reading_paragraphs?.length){
  const included=new Set(ids);
  // Keep the complete authored paragraph when a chapter edge intersects it.
  return DATA.reading_paragraphs.filter(p=>p.source_ids.some(id=>included.has(id))).map(p=>p.source_ids);
 }
 const occurrence=id=>DATA.segments?.findIndex((p,i)=>i>0&&p.start<=DATA.transcript[id].start&&DATA.transcript[id].start<p.end);
 const owner=id=>{
  const t=DATA.transcript[id],mid=(t.start+t.end)/2;
  return s.sections.findIndex(p=>p.time<=mid&&mid<p.end);
 };
 for(const id of ids){
  const t=DATA.transcript[id],group=groups.at(-1),last=group?.at(-1),prev=DATA.transcript[last];
  const first=group&&DATA.transcript[group[0]];
  const length=group?.reduce((n,i)=>n+DATA.transcript[i].text.length,0)||0;
  const authored=DATA.reading_transcript?.[id]&&DATA.reading_transcript?.[last];
  const boundary=!group||id!==last+1||(authored?(DATA.reading_transcript[last].paragraph_end||occurrence(id)!==occurrence(last)):(owner(id)!==owner(last)||t.start-prev.end>1.5||
   t.end-first.start>28||length+t.text.length>180||
   (prev.end-first.start>=10&&/[。！？.!?][”」']?$/.test(prev.text.trim()))));
  if(boundary)groups.push([id]);else group.push(id);
 }
 return groups;
}
function renderTranscript(s){
 const groups=transcriptGroups(s);
 const languageLink=Object.keys(DATA.translations||{}).length?`<p class="reading-language">${chineseReadingMode()?'中文閱讀稿 · 英文原音　':''}<a href="?lang=${chineseReadingMode()?'bi':'zh'}${esc(typeof location==='undefined'?'':location.hash||'')}">${chineseReadingMode()?'切換中英對照':'只看中文閱讀稿'}</a></p>`:'';
 return groups.length?languageLink+groups.map(ids=>{
  const first=DATA.transcript[ids[0]],last=DATA.transcript[ids.at(-1)];
  const authored=!!readingParagraph(ids);
  return `<section class="transcript-group${authored?' has-reading-paragraph':''}" aria-label="${DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿'} ${stamp(first.start)} 至 ${stamp(last.end)}">
   <div class="group-tools"><time>${stamp(first.start)}–${stamp(last.end)}</time>${DATA.youtube_only?'':`<button data-play-group="${ids.join(',')}">聽這段</button>`}<button class="group-video" data-video-group="${ids.join(',')}" ${DATA.media_kind==='audio'?'hidden disabled':''} title="觀看這段影片">${svgIcon('play')}<span class="visually-hidden">觀看影片</span></button>${authored?(DATA.translations&&Object.keys(DATA.translations).length?'<button data-group-details aria-expanded="false">查看中英原話</button>':''):'<button data-group-details aria-expanded="false">逐句校訂</button>'}</div>
   ${authored?`<p class="reading-paragraph group-text" data-reading-ids="${ids.join(',')}" data-return="${ids[0]}" role="button" tabindex="0" aria-label="返回對應講義">${readingParagraphHTML(ids)}</p>`:''}<div class="group-text original-utterances">${ids.map(id=>{
    const t=DATA.transcript[id],editing=Object.hasOwn(editDrafts,id);
  return `<div class="utterance" data-source="${id}"><div class="source-tools"><time>${stamp(t.start)}</time><button data-play="${id}" aria-label="${DATA.youtube_only?'播放':'聽'} ${stamp(t.start)} 此句">${DATA.youtube_only?'播放此句':'聽此句'}</button><button data-video="${id}" ${DATA.media_kind==='audio'?'disabled title="此課程僅提供音訊"':''} aria-label="觀看 ${stamp(t.start)} 此句的影片">觀看影片</button>${DATA.read_only?'':`<button data-edit="open" data-edit-id="${id}" aria-label="編輯 ${stamp(t.start)} 的校訂原話">校訂原話</button>`}<a href="${youtubeAt(t.start)}" target="_blank" rel="noopener noreferrer" data-youtube ${DATA.youtube_source_id===''?'hidden':''}> YouTube </a></div><span class="speaking-label" hidden>正在播放</span><span role="button" tabindex="0" class="source-text" data-return="${id}" aria-label="返回 ${stamp(t.start)} 對應講義" ${editing?'hidden':''}>${esc(readingText(id))}</span>${translationHTML(id)}<div class="transcript-editor" ${editing?'':'hidden'}><textarea data-source-edit="${id}" aria-label="修改 ${stamp(t.start)} 的校訂原話" rows="3">${esc(editing?editDrafts[id]:transcriptText(id))}</textarea><div class="edit-actions"><button data-edit="save" data-edit-id="${id}">${draftBases[id]?.conflict?'確認並儲存此草稿':'儲存'}</button><button data-edit="cancel" data-edit-id="${id}">取消</button><button data-edit="latest" data-edit-id="${id}">使用本地最新文字</button><span>Ctrl+Enter 儲存 · Esc 取消</span></div><p role="status">${draftBases[id]?.conflict?esc(conflictMessage(id)):''}</p></div><div data-audio-source="${id}" class="audio-slot"></div></div>`;
   }).join('')}</div><div class="audio-slot" data-audio-group="${ids[0]}"></div></section>`;
 }).join(''):'<p class="empty">這是短暫轉場，沒有獨立講解語句。請對照前後節。</p>';
}
// Keep the player's ancestors connected: replacing/reparenting a playing media
// node can pause it. Retain just its branch and refresh the other content.
function replaceContentKeepingAudio(pane,html){
 const player=$('#inline-player');
 if(player&&!player.hidden&&pane.contains(player)){
  let branch=player;
  while(branch.parentElement!==pane){
   const parent=branch.parentElement;
   for(const child of [...parent.children])if(child!==branch)child.remove();
   for(const attr of ['data-paragraph','data-source','data-audio-source','data-audio-section','aria-label','tabindex'])parent.removeAttribute(attr);
   parent.className='continuous-player';branch=parent;
  }
  for(const child of [...pane.children])if(child!==branch)child.remove();
  pane.insertAdjacentHTML('beforeend',html);
 }else pane.innerHTML=html;
}
function showPlaybackSegment(index){
 const s=DATA.segments[index];state.segment=index;state.paragraph=-1;speakingSource=-1;
 renderNav($('#search').value);
 $('#reading-head').innerHTML=chapterFieldHTML(s,index);updateSheetTime(s);
 replaceContentKeepingAudio($('#notes-scroll'),renderNotes(s,index));
 const list=$('#section-list');if(list)list.innerHTML=sectionListHTML(s);
 $('#previous').disabled=adjacentSegment(index,-1)<0;
 $('#next').disabled=adjacentSegment(index,1)<0;
 for(const [selector,direction,label] of [['#previous',-1,'上一章'],['#next',1,'下一章']]){
  const title=DATA.segments[adjacentSegment(index,direction)]?.title||'';
  $(selector).setAttribute('data-chapter',title);
  $(selector).setAttribute('aria-label',label+(title?'：'+title:''));
 }
 replaceContentKeepingAudio($('#transcript'),renderTranscript(s));
 $('#notes-scroll').scrollTop=0;$('#sources').scrollTop=0;
 updateMediaVisibility();
 writeHash(index);watchReading(index);
}
function syncPlaybackPosition(time){
 if(!playbackRange?.free||!Number.isFinite(time)||savingEdits.size||document.activeElement?.closest?.('.transcript-editor'))return;
 // Browsing the notes holds them inside the chapter. The 閱讀稿 only holds the next chapter's
 // sentences once the page turns, so its follow still turns it; the new chapter's notes follow again.
 if(!state.notesFollow&&!state.follow)return;
 // The overview overlaps every occurrence; only actual slide occurrences count.
 const index=DATA.segments.findIndex((s,i)=>i>0&&s.start<=time&&time<s.end);
 if(index<0)return;
 if(index!==state.segment){showPlaybackSegment(index);state.notesFollow=true;}
 else if(!state.notesFollow)return;
 const sections=DATA.segments[index].sections;
 let paragraph=sections.findIndex(p=>p.time<=time&&time<p.end);
 if(paragraph<0){paragraph=0;sections.forEach((p,i)=>{if(p.time<=time)paragraph=i;});}
 if(paragraph!==state.paragraph){
  setParagraph(paragraph);
  const el=$(`.lesson[data-paragraph="${paragraph}"]`),pane=$('#notes-scroll');
  if(el&&pane.clientHeight){const inset=pane.querySelector(':scope > .continuous-player')?.offsetHeight||0;pane.scrollTop+=el.getBoundingClientRect().top-pane.getBoundingClientRect().top-inset-16;}
 }
}
// While a video is showing, paging seeks the running player instead of
// rebuilding the reader, so its speed, pause and other player state carry over.
function pageSegment(index){
 const target=DATA.segments[index],video=$('#video-view');
 // Index 0 is the whole-course overview, which playback never follows.
 if(index>0&&target&&playbackRange?.seekTo&&!playbackRange.audio&&video&&!video.hidden&&!savingEdits.size){
  showPlaybackSegment(index);playbackRange.seekTo(target.start,true);setParagraph(0);return;
 }
 showSegment(index);
}
function showSegment(index){
 if(savingEdits.size){$('#edit-storage-status').textContent='正在儲存，請稍候再切換章節。';return;}
 stopVideo();
 state.segment=index;state.paragraph=-1;
 const s=DATA.segments[index];
 renderNav($('#search').value);
 $('#reading-head').innerHTML=chapterFieldHTML(s,index);updateSheetTime(s);
 $('#reading').innerHTML=`<div id="reading-status"><div id="inline-player" hidden><div class="playback-summary"><span id="playback-label"></span><button id="stop-playback">停止聲音</button></div><audio id="lesson-audio" controls preload="none" aria-label="所選文字的聲音播放器"></audio><p id="audio-message" role="status"></p></div>
 <p id="video-message" role="status"></p></div>
 <div class="figure" id="media-area" ${s.image?'':'hidden'}>
 <div class="slide-bar"><span class="slide-tab">${svgIcon('slides')}投影片</span><span class="slide-name">${svgIcon('file')}<span id="slide-caption"></span></span><div class="slide-tools"><button type="button" id="toggle-slide" aria-expanded="true" aria-label="隱藏投影片" title="隱藏投影片">${svgIcon('hide')}<span>隱藏</span></button><button type="button" id="restore-ratio" title="把投影片和講義恢復成預設寬度">${svgIcon('restore')}<span>還原</span></button><button type="button" id="enlarge-slide" title="放大檢視這張投影片">${svgIcon('expand')}<span>放大</span></button></div></div>
 <div class="video-tools" id="video-tools" hidden><strong class="slide-tab">${svgIcon('video')}影片對照</strong><button id="hide-video">隱藏影片</button><a id="video-youtube" ${DATA.youtube_source_id===''?'hidden':''} target="_blank" rel="noopener noreferrer">在 YouTube 開啟</a></div>
 <div id="media-frame">
 <div id="slide-view">${s.image?`<img draggable="false" src="${esc(s.image)}" alt="${esc(s.title)}的投影片">`:''}</div>
 <div id="video-view" hidden><video id="lesson-video" controls playsinline preload="none"></video></div>

 </div><nav id="section-list" class="section-list" aria-label="本章段落">${sectionListHTML(s)}</nav></div>
 <div id="media-divider" role="separator" tabindex="0" aria-label="調整投影片與總整理的區域比例" aria-orientation="vertical" aria-valuemin="20" aria-valuemax="70" aria-valuenow="45" title="拖曳調整區域比例；方向鍵微調，Home 恢復"><span></span></div>
 <div id="notes-scroll" tabindex="-1">
 ${renderNotes(s,index)}</div>${renderPaging(index)}`;
 updateMediaVisibility();
 $('#notes-scroll').addEventListener('scroll',()=>{if(!state.frame)state.frame=requestAnimationFrame(trackReading)},{passive:true});
 watchNotesScrollIntent($('#notes-scroll'));

 $('#transcript').innerHTML=renderTranscript(s);
 $('#notes-scroll').scrollTop=0;$('#sources').scrollTop=0;
 if(typeof findInTranscript==='function')findInTranscript(0,false);
 setParagraph(0);
 writeHash(index);watchReading(index);
}
function setParagraph(i){
 const s=DATA.segments[state.segment];if(!s.sections[i]||state.paragraph===i)return;
 state.paragraph=i;
 syncReadingSlide(s.sections[i]);markSectionList(i);
 document.querySelectorAll('.lesson').forEach(el=>el.classList.toggle('is-active',Number(el.dataset.paragraph)===i));
 const ids=new Set(sourceIds(s.sections[i]));
 document.querySelectorAll('.utterance').forEach(el=>{const active=ids.has(Number(el.dataset.source));el.classList.toggle('is-linked',active);el.querySelector('.source-text')?.setAttribute('aria-pressed',String(active))});
 $('#status').textContent=ids.size?`對應 ${ids.size} 句`:'此段沒有獨立講解語句';
 const chip=$('#status-time');if(chip){chip.hidden=!ids.size;chip.querySelector('span').textContent=ids.size?`${stamp(s.sections[i].time)}–${stamp(s.sections[i].end)}`:'';}
 const watch=$('#play-linked');if(watch)watch.disabled=!ids.size||DATA.media_kind==='audio';
 if(state.follow)scrollTranscript();
}
function markSectionList(i){
 const list=$('#section-list');if(!list)return;
 list.querySelectorAll('[data-section-jump]').forEach(b=>{const on=Number(b.dataset.sectionJump)===i;b.classList.toggle('is-current',on);if(on)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});
 // A long list scrolls inside itself; keep the current section in view there without moving the page.
 const current=list.querySelector('.is-current');
 if(current&&list.clientHeight&&list.scrollHeight>list.clientHeight){const r=current.getBoundingClientRect(),p=list.getBoundingClientRect();if(r.top<p.top||r.bottom>p.bottom)list.scrollTop+=r.top-p.top-(p.height-r.height)/2;}
}
function scrollTranscript(force=false){
 if($('.utterance.is-speaking')||$('.reading-sentence.is-speaking')){scrollPlaybackSentence(force);return;}
 const active=$('.utterance.is-speaking')||$('.utterance.is-linked');if(!active)return;
 const first=active.closest?.('.transcript-group')||active;
 const pane=$('#sources'),head=$('.transcript-header');
 pane.scrollTo({top:Math.max(0,pane.scrollTop+first.getBoundingClientRect().top-pane.getBoundingClientRect().top-head.offsetHeight-16),behavior:typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
function trackReading(){
 state.frame=0;
 const pane=$('#notes-scroll');
 // Mobile tabs hide this pane; zero-size lesson bounds cannot locate the reader.
 if(!pane||pane.clientHeight===0)return;
 const rect=pane.getBoundingClientRect(),anchor=rect.top+Math.min(180,pane.clientHeight*.25);
 let best=null,dist=Infinity;
 document.querySelectorAll('.lesson').forEach(el=>{
  const r=el.getBoundingClientRect();if(r.bottom<rect.top||r.top>rect.bottom)return;
  const d=r.top<=anchor&&r.bottom>=anchor?0:Math.min(Math.abs(r.top-anchor),Math.abs(r.bottom-anchor));
  if(d<dist){dist=d;best=el}
 });
 if(best)setParagraph(Number(best.dataset.paragraph));
}
function youtubeAt(t){const id=DATA.youtube_source_id??DATA.youtube_id;return id?'https://www.youtube.com/watch?v='+encodeURIComponent(id)+'&t='+Math.max(0,Math.floor(t))+'s':''}

function stopVideo(){
 playbackRequest++;
 if(DATA.video_provider==='youtube'){
 clearInterval(youtubePoll);youtubePoll=null;
 if(youtubePlayer){youtubePlayer.destroy();youtubePlayer=null;}
 const yt=$('#youtube-player');if(yt)yt.remove();
 const localVideo=$('#lesson-video');if(localVideo)localVideo.hidden=false;
 }
 clearTimeout(playbackTimer);playbackTimer=null;playbackRange=null;state.notesFollow=true;
 $('#video-message')?.classList.remove('is-error');
 updateSpeaking(null);
 for(const selector of ['#lesson-video','#lesson-audio']){
  const v=$(selector);if(!v)continue;
  for(const event of ['loadedmetadata','error','timeupdate','play','playing','pause','seeking','seeked','ratechange','ended'])v['on'+event]=null;
  v.pause();if(v.getAttribute('src')){v.removeAttribute('src');v.load();}
 }
 const player=$('#inline-player');if(player)player.hidden=true;
}
function seekTranscript(id){
 const t=DATA.transcript[id];
 if(!t||!playbackRange?.seekTo)return false;
 playbackRange.seekTo(t.start);return true;
}
function playSource(id,video=false){
 const t=DATA.transcript[id];if(!t)return;
 const slot=video?null:$(`[data-audio-source="${id}"]`);if(!video&&!slot)return;
 playRange(t.start,t.end,'此句',slot);
}
function playSection(index){
 const section=DATA.segments[state.segment].sections[index];
 if(!section||!section.source_ids.length)return;
 const slot=$(`[data-audio-section="${index}"]`);if(!slot)return;
 playRange(section.time,section.end,'此段',slot);
}
// resume={rate,paused} reopens a saved video position in free playback.
function playRange(start,end,label,audioSlot=null,resume=null){
 if(Number.isFinite(DATA.media_duration))end=Math.min(end,DATA.media_duration);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
 if(!audioSlot&&DATA.media_kind==='audio')return;
 if((!audioSlot||DATA.youtube_only)&&DATA.video_provider==='youtube'){playYouTubeRange(start,end,label,resume);return;}
 // Listening stays beside the requested text and never navigates or selects notes.
 const positions=['#notes-scroll','#sources'].map(selector=>$(selector)).filter(pane=>pane.clientHeight>0).map(pane=>({pane,top:pane.scrollTop}));
 const wasVideo=!$('#video-view').hidden;
 stopVideo();
 const audio=Boolean(audioSlot),area=$('#media-area'),v=$(audio?'#lesson-audio':'#lesson-video');
 const request=++playbackRequest;
 const isCurrent=()=>request===playbackRequest&&$(audio?'#lesson-audio':'#lesson-video')===v;
 playbackRange={start,end,label,audio,free:false};
 let pendingSeek=null,rangeFinished=false;
 area.classList.toggle('playing',!audio);$('#slide-view').hidden=!audio;$('#video-view').hidden=audio;$('#video-tools').hidden=audio;
 if(audio){
  audioSlot.append($('#inline-player'));$('#inline-player').hidden=false;v.hidden=false;
  $('#playback-label').textContent=`${label} ${stamp(start)}–${stamp(end)} · 尾端緩衝 0.3 秒；拖曳進度可自由播放`;
 }else{document.body.dataset.pane='notes';}
 const message=$(audio?'#audio-message':'#video-message');message.textContent='';
 $('#video-youtube').href=youtubeAt(start);$('#video-message').textContent='';
 const stopAt=()=>Number.isFinite(v.duration)?Math.min(end+PLAYBACK_TAIL,v.duration):end+PLAYBACK_TAIL;
 const freePlayback=()=>{
  playbackRange.free=true;rangeFinished=false;
  clearTimeout(playbackTimer);playbackTimer=null;
  if(audio)$('#playback-label').textContent='自由播放 · 可拖曳到任意時間';
  else message.textContent='自由播放 · 可拖曳到任意時間';
 };
 playbackRange.seekTo=(time,keepPaused=false)=>{
  if(!isCurrent())return;
  start=time;freePlayback();updateSpeaking(null);
  $('#video-youtube').href=youtubeAt(time);
  if(v.readyState>=1){
   pendingSeek=time;v.currentTime=time;
   if(keepPaused&&v.paused)return;
   v.play().catch(()=>{if(isCurrent())message.textContent='請按此處播放器的播放鍵。';});
  }
 };
 if(resume)freePlayback();
 const boundary=()=>{
  if(!isCurrent())return;
  clearTimeout(playbackTimer);playbackTimer=null;
  const finish=stopAt();
  if(playbackRange.free&&!v.seeking)syncPlaybackPosition(v.currentTime);
  updateSpeaking(v.seeking||v.ended?null:v.currentTime,v.paused);
  if(playbackRange.free||v.seeking)return;
  if(v.currentTime>=finish){
   rangeFinished=true;v.pause();
   const text=`${label}已播完 · 再按播放可繼續，或拖曳到任意時間`;
   if(audio)$('#playback-label').textContent=text;else message.textContent=text;
   return;
  }
  if(!v.paused&&!v.seeking&&v.playbackRate>0){
   playbackTimer=setTimeout(boundary,Math.max(10,(finish-v.currentTime)/v.playbackRate*1000));
  }
 };
 v.ontimeupdate=v.onplaying=v.onratechange=boundary;
 v.onpause=()=>{if(isCurrent()){clearTimeout(playbackTimer);playbackTimer=null;updateSpeaking(v.seeking||v.ended?null:v.currentTime,true);}};
 v.onended=()=>{if(isCurrent()){clearTimeout(playbackTimer);playbackTimer=null;updateSpeaking(null);}};
 v.onseeking=()=>{
  if(!isCurrent())return;
  clearTimeout(playbackTimer);playbackTimer=null;updateSpeaking(null);
  // Only metadata positioning is programmatic; native seeking releases the range.
  if(pendingSeek===null||Math.abs(v.currentTime-pendingSeek)>.05){pendingSeek=null;freePlayback();}
 };
 v.onplay=()=>{if(isCurrent()){if(rangeFinished)freePlayback();boundary();}};
 v.onseeked=()=>{if(isCurrent()){
  if(pendingSeek===null||Math.abs(v.currentTime-pendingSeek)>.05)freePlayback();
  pendingSeek=null;boundary();
 }};
 const seek=()=>{
  if(!isCurrent())return;
  v.onloadedmetadata=null;const target=Math.min(start,Number.isFinite(v.duration)?v.duration:start);
  pendingSeek=Math.abs(v.currentTime-target)>.001?target:null;v.currentTime=target;
  if(resume){v.playbackRate=resume.rate;if(resume.paused)return;}
  v.play().catch(()=>{if(isCurrent())message.textContent='請按此處播放器的播放鍵。';});
 };
 v.onerror=()=>{if(isCurrent()){clearTimeout(playbackTimer);playbackTimer=null;updateSpeaking(null);message.textContent=(DATA.read_only?'媒體':'本機媒體')+'無法載入，可重按播放或使用該句的 YouTube 連結。';}};
 const source=audio?(DATA.audio_stream_src||DATA.audio_src||DATA.video_src):DATA.video_src;
 const loadSource=src=>{if(!isCurrent())return;message.textContent='';v.onloadedmetadata=seek;v.src=src;v.load();};
 // Hosted assets may ignore HTTP Range. A complete local Blob is seekable even
 // in that case, and its promise is shared by subsequent clicks in this course.
 if(audio&&DATA.read_only&&DATA.audio_src&&!DATA.audio_stream_src){
  message.textContent='正在載入課程音訊，完成後會從所選段落播放…';
  seekableAudioSource(source).then(loadSource).catch(()=>{if(isCurrent())message.textContent='音訊載入失敗，請重按聽這段重試。';});
 }else loadSource(source);
 if(!audio||wasVideo)updateMediaVisibility();
 if(audio)positions.forEach(({pane,top})=>{pane.scrollTop=top;});
}
function videoState(){
 if(!playbackRange||playbackRange.audio||$('#video-view')?.hidden!==false)return null;
 if(DATA.video_provider==='youtube'){
  if(!youtubePlayer?.getCurrentTime)return {time:playbackRange.start,rate:1,paused:false};
  return {time:youtubePlayer.getCurrentTime(),rate:youtubePlayer.getPlaybackRate()||1,paused:![1,3].includes(youtubePlayer.getPlayerState())};
 }
 const v=$('#lesson-video');if(!v)return null;
 if(v.readyState<1)return {time:playbackRange.start,rate:1,paused:false};
 return {time:v.currentTime,rate:v.playbackRate,paused:v.paused};
}
function saveVideoState(){
 try{const saved=videoState();if(saved)sessionStorage.setItem(VIDEO_KEY,JSON.stringify({schema:1,...saved}));else sessionStorage.removeItem(VIDEO_KEY);}
 catch{} // Unavailable storage only loses the reopen-after-reload convenience.
}
function restoreVideoState(){
 let saved=null;try{saved=JSON.parse(sessionStorage.getItem(VIDEO_KEY)||'null');}catch{return;}
 if(saved?.schema!==1||!Number.isFinite(saved.time)||saved.time<0||DATA.media_kind==='audio')return;
 const rate=Number.isFinite(saved.rate)&&saved.rate>0?saved.rate:1;
 playRange(saved.time,saved.time+1,'影片',null,{rate,paused:!!saved.paused});
}
function hideVideo(){
 stopVideo();$('#video-message').textContent='';
 $('#video-view').hidden=true;$('#video-tools').hidden=true;$('#slide-view').hidden=false;$('#media-area').classList.remove('playing');
 updateMediaVisibility();
}
document.addEventListener('pointerdown',e=>{
 const transcriptBar=e.target.closest('#transcript-divider');
 if(transcriptBar&&e.button===0){
  e.preventDefault();const across=acrossLayout(),layout=document.querySelector('.layout'),size=$('#sources').getBoundingClientRect();
  const start=across?e.clientX:e.clientY,initial=across?size.width:size.height,available=across?layout.clientWidth:layout.clientHeight-14;
  transcriptBar.setPointerCapture(e.pointerId);
  const move=ev=>across?setTranscriptWidth((initial+start-ev.clientX)/available,true):setTranscriptHeight((initial+start-ev.clientY)/available,true);
  const end=()=>{for(const event of ['pointerup','pointercancel','lostpointercapture'])transcriptBar.removeEventListener(event,end);transcriptBar.removeEventListener('pointermove',move);};
  transcriptBar.addEventListener('pointermove',move);for(const event of ['pointerup','pointercancel','lostpointercapture'])transcriptBar.addEventListener(event,end);return;
 }
 const divider=e.target.closest('#media-divider');
 if(divider&&e.button===0){
  e.preventDefault();const vertical=window.innerWidth>800,start=vertical?e.clientX:e.clientY,initial=splitFraction;
  const available=Math.max(1,vertical?$('#reading').clientWidth-14:$('#reading').clientHeight-$('#reading-status').offsetHeight-14);
  divider.setPointerCapture(e.pointerId);
  const move=ev=>setSplit(initial+((vertical?ev.clientX:ev.clientY)-start)/available,true);
  const end=()=>{divider.removeEventListener('pointermove',move);divider.removeEventListener('pointerup',end);divider.removeEventListener('pointercancel',end);divider.removeEventListener('lostpointercapture',end)};
  divider.addEventListener('pointermove',move);divider.addEventListener('pointerup',end);divider.addEventListener('pointercancel',end);divider.addEventListener('lostpointercapture',end);return;
 }

});
document.addEventListener('keydown',e=>{
 if(e.target.id==='transcript-divider'&&acrossLayout()){
  // The 閱讀稿 column is on the right, so ← widens it.
  if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();setTranscriptWidth(e.key==='Home'?defaultTranscriptWidth():e.key==='End'?.5:(transcriptWidthFraction??defaultTranscriptWidth())+(e.key==='ArrowLeft'?.03:-.03),true);}
  return;
 }
 if(e.target.id==='transcript-divider'&&['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();setTranscriptHeight(e.key==='Home'?defaultTranscriptFraction():e.key==='End'?.7:(transcriptFraction??defaultTranscriptFraction())+(e.key==='ArrowUp'?.03:-.03),true);return}
 if(e.target.id==='media-divider'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key)){e.preventDefault();setSplit(e.key==='Home'?.45:splitFraction+(['ArrowDown','ArrowRight'].includes(e.key)?.03:-.03),true);return}
});
$('#main').addEventListener('scroll',()=>{if(!state.frame)state.frame=requestAnimationFrame(trackReading)},{passive:true});
$('#search').addEventListener('input',e=>renderNav(e.target.value));
$('#source-nav').addEventListener('toggle',e=>{if(e.target.open)renderSourceNav();});
$('#source-search').addEventListener('input',()=>{sourceNavLimit=60;renderSourceNav();});
$('#source-more').addEventListener('click',()=>{sourceNavLimit+=60;renderSourceNav();});
// Wide screens keep the chapter list on screen and the button narrows it to its numbered column; on phones
// it is a drawer that opens over the page.
function setNav(open,focus=true){
 navPinned=open&&focus;
 const nav=$('#chapter-nav'),docked=typeof window==='undefined'||window.innerWidth>800;
 if(docked){
  navCollapsed=!open;document.body?.classList.toggle('nav-collapsed',!open);
  nav.hidden=false;nav.inert=false;persistLayoutPreferences();
 }else{
  nav.hidden=!open;nav.inert=!open;$('#chapter-dock').classList.toggle('is-open',open);
  document.body?.classList.toggle('nav-open',open);
 }
 setDrawerBackdrop(!docked&&open);
 for(const selector of ['#toggle-nav','#chapter-tab'])$(selector)?.setAttribute('aria-expanded',String(open));
 if(open&&typeof revealCurrentChapter==='function')revealCurrentChapter();
 if(open&&focus&&!docked)$('#search').focus();
}
// The phone drawer covers the page, so what sits behind it leaves the tab order until it closes.
function setDrawerBackdrop(open){
 for(const el of document.querySelectorAll?.('.layout>:not(#chapter-dock),.skip-link')||[])el.inert=open;
}
// Wide screens can move the 閱讀稿 (⋯ → 版面): a 上下 under the reading area (the default), b 三欄 a full-height
// column on the right, c 左右 under the video, and two with no notes: d 影片在上 under the video, e 影片在左 a
// full-height column beside it. Each needs room; narrower windows fall back to 上下 (reader.css uses the same widths).
const LAYOUT_MIN_WIDTH={b:1800,c:1200,d:1200,e:1600};
function activeLayout(){
 const choice=document.querySelector('.layout')?.dataset?.layout;
 return LAYOUT_MIN_WIDTH[choice]&&window.innerWidth>=LAYOUT_MIN_WIDTH[choice]?choice:'a';
}
function videoOnly(){return ['d','e'].includes(activeLayout())&&!$('#sources').hidden;}
// 三欄 and 影片在左 put the 閱讀稿 in a column on the right: its divider sets a width, not a height.
function acrossLayout(){return ['b','e'].includes(activeLayout());}
function defaultTranscriptWidth(){return activeLayout()==='e'?.4:.36;}
// Very wide 上下 screens give the 閱讀稿 half the height; 影片在上 leaves the video a little more. A height the
// reader dragged to still wins (上下 and 影片在上 share it).
function defaultTranscriptFraction(){
 if(window.innerWidth<=800)return .44;
 const layout=activeLayout();
 if(layout==='d')return .42;
 return layout==='a'&&window.innerWidth>=1800&&window.innerHeight>=1000?.5:.34;
}
function sizeTranscript(){
 const layout=activeLayout(),across=acrossLayout();
 if(across)setTranscriptWidth(transcriptWidthFraction??defaultTranscriptWidth());
 else if(layout==='a'||layout==='d')setTranscriptHeight(transcriptFraction??defaultTranscriptFraction());
 // 左右 needs no size: the 閱讀稿 takes what the video leaves, and the video follows the column width.
 const bar=$('#transcript-divider'),name=DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿';
 bar.setAttribute('aria-orientation',across?'vertical':'horizontal');bar.setAttribute('aria-label',`調整${name}${across?'寬度':'高度'}`);
 bar.title=`${across?'左右':'上下'}拖曳調整${name}${across?'寬度':'高度'}；方向鍵微調，Home 恢復`;
}
function setTranscriptWidth(fraction,remember=false){
 const layout=document.querySelector('.layout'),available=layout.clientWidth;
 if(!available)return;
 // Only a width the reader chose is kept, so each layout's own default still applies until then.
 const picked=Math.max(.25,Math.min(.5,fraction));if(remember)transcriptWidthFraction=picked;
 const width=Math.round(Math.max(Math.min(360,available*.25),Math.min(available*.5,available*picked)));
 if(remember)persistLayoutPreferences();
 layout.style.setProperty('--transcript-width',width+'px');
 const bar=$('#transcript-divider');bar.setAttribute('aria-valuemin',25);bar.setAttribute('aria-valuemax',50);bar.setAttribute('aria-valuenow',Math.round(width/available*100));bar.setAttribute('aria-valuetext',width+' 像素');
}
function setTranscriptHeight(fraction,remember=false){
 const layout=document.querySelector('.layout'),available=Math.max(0,layout.clientHeight-14);
 if(!available)return;
 const min=Math.min(140,available*.3),max=Math.max(min,Math.min(available*.7,available-180));
 transcriptFraction=Math.max(.18,Math.min(.7,fraction));
 const height=Math.max(min,Math.min(max,available*transcriptFraction));
 if(remember)persistLayoutPreferences();
 const actualFraction=height/available;layout.style.setProperty('--transcript-height',height+'px');
 const bar=$('#transcript-divider');bar.setAttribute('aria-valuemin',Math.round(min/available*100));bar.setAttribute('aria-valuemax',Math.round(max/available*100));bar.setAttribute('aria-valuenow',Math.round(actualFraction*100));bar.setAttribute('aria-valuetext',Math.round(height)+' 像素');
}
function setTranscript(open,remember=true,focus=true){
 transcriptOpen=open;if(remember)persistLayoutPreferences();
 $('#sources').hidden=!open;$('#transcript-divider').hidden=!open;document.querySelector('.layout').classList.toggle('transcript-open',open);
 if(open)sizeTranscript();
 if($('#video-view'))updateMediaVisibility();
 const name=DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿',button=$('#toggle-transcript');
 const buttonLabel=button.querySelector?.('.button-label');if(buttonLabel)buttonLabel.textContent=name;else button.textContent=name;
 button.setAttribute('aria-expanded',String(open));button.title=(open?'收起':'展開')+name;
 (document.querySelectorAll?.('.paging-transcript')||[]).forEach(b=>b.setAttribute('aria-pressed',String(open)));
 if(open){scrollTranscript();if(focus)$('#close-transcript').focus({preventScroll:true});}else if(focus)button.focus({preventScroll:true});
}
function syncReadingSlide(section){
 const current=DATA.segments[state.segment];
 const occurrence=DATA.alignment?.startsWith('editorial-')?DATA.segments.find(s=>s.occurrence_id&&s.image&&s.start<=section.time&&s.end>section.time):null;
 const slide=occurrence||(current.image?current:DATA.segments.find(s=>s.image&&s.start<=section.time&&s.end>section.time));
 if(!slide?.image)return;
 const view=$('#slide-view');
 if(view.dataset.image!==slide.image){view.dataset.image=slide.image;view.innerHTML=`<img draggable="false" src="${esc(slide.image)}" alt="${esc(slide.title)}的投影片">`;}
 // Captions drop the 來源畫面 N｜ prefix and PowerPoint symbol-font bullets (private-use characters).
 $('#slide-caption').textContent=slide.title.replace(/^來源畫面\s*\d+\s*[｜|]\s*/,'').replace(/[\uE000-\uF8FF]/g,'').trim();
}
document.addEventListener('click',e=>{
 const docked=navDocked();
 if(e.target.closest('#toggle-nav,#chapter-tab'))setNav(docked?document.body.classList.contains('nav-collapsed'):$('#chapter-nav').hidden);
 if(e.target.id==='close-nav'){setNav(false,false);$('#toggle-nav').focus();}
 if(!docked&&!$('#chapter-nav').hidden&&!e.target.closest('#chapter-dock,#toggle-nav'))setNav(false,false);
 if(e.target.closest('#toggle-transcript'))setTranscript($('#sources').hidden);
 if(e.target.id==='close-transcript')setTranscript(false);
 if(e.target.closest('#enlarge-slide')){
  const img=$('#slide-view img');if(!img)return;
  $('#detail-image').innerHTML=`<img src="${esc(img.src)}" alt="${esc(img.alt)}">`;$('#slide-dialog').showModal();
 }
 if(e.target.id==='close-slide')$('#slide-dialog').close();
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('#slide-dialog').open){
  if(!navDocked()&&!$('#chapter-nav').hidden){setNav(false,false);$('#toggle-nav').focus();}
  else if(!$('#sources').hidden&&!e.target.closest('.transcript-editor')&&!playbackRange)setTranscript(false);
 }
});
// Hovering (or tapping, on touch screens) a reading sentence shows its corrected originals.
let peekSentence=null,lastPointer='mouse',peekHideTimer=null;
// source-peek-toggle:start
// Readers can turn off the hover/tap popup of corrected originals; the choice is remembered in this browser.
const PEEK_KEY='lecturethread:source-peek';
let sourcePeekOn=(()=>{try{return localStorage.getItem(PEEK_KEY)!=='off';}catch{return true;}})();
function renderPeekToggle(){
 let button=$('#peek-toggle');
 if(!button){
  const follow=$('#follow');if(!follow)return;
  button=document.createElement('button');button.id='peek-toggle';button.type='button';button.className='follow';
  follow.after(button);button.addEventListener('click',togglePeek);
 }
 button.textContent=`原話提示：${sourcePeekOn?'開':'關'}`;
 button.setAttribute('aria-pressed',String(sourcePeekOn));
 button.title=sourcePeekOn?'滑過或點閱讀稿句子時顯示校訂原話；按此關閉':'目前不顯示校訂原話；按此開啟';
}
function togglePeek(){
 sourcePeekOn=!sourcePeekOn;
 try{localStorage.setItem(PEEK_KEY,sourcePeekOn?'on':'off');}catch{}
 if(!sourcePeekOn)hideSourcePeek();
 renderPeekToggle();
}
renderPeekToggle();
// source-peek-toggle:end
// compact-chrome:start
// User request (2026-12-10): browser fullscreen hides the top bar (CSS shows it on hover) and 回到播放位置 floats at
// the bottom while follow is paused. Exam-sheet redesign (2026-12-11): the transcript header is one slim line with
// the matched time and the follow state; its tools open from a ⋯ button (hover or click).
function isFullscreenView(){
 return !!document.fullscreenElement||matchMedia('(display-mode: fullscreen)').matches||
  Math.abs(screen.height-innerHeight)<=1&&Math.abs(screen.width-innerWidth)<=1;
}
function setTools(open){
 const head=$('#sources .transcript-header'),handle=$('#sources .tools-handle');if(!head||!handle)return;
 head.classList.toggle('is-open',open);handle.setAttribute('aria-expanded',String(open));
}
function mountTranscriptBar(){
 if(typeof addEventListener!=='function'||typeof matchMedia!=='function'||!document.body)return;
 const syncFullscreen=()=>document.body.classList.toggle('is-fullscreen',isFullscreenView());
 addEventListener('resize',syncFullscreen);document.addEventListener('fullscreenchange',syncFullscreen);syncFullscreen();
 const head=$('#sources .transcript-header'),follow=$('#follow');
 if(!head||!follow||head.querySelector('.tools-card'))return;
 const heading=head.querySelector('.transcript-heading'),actions=head.querySelector('.transcript-actions');
 const name=DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿';
 const title=heading?.querySelector('h2');
 if(title){
  title.innerHTML=svgIcon('pen')+`<span>${name}</span>`;
  const hint=document.createElement('span');hint.className='transcript-hint';hint.textContent='點句子回到講義・播放時跳到那一句';
  const chip=document.createElement('span');chip.className='time-chip';chip.id='status-time';chip.hidden=true;chip.innerHTML=svgIcon('clock')+'<span></span>';
  title.after(hint,chip);
 }
 const followState=document.createElement('span');followState.className='follow-state';heading?.append(followState);
 const side=document.createElement('div');side.className='transcript-side';
 const find=document.createElement('div');find.className='search-box transcript-find';
 find.innerHTML=`${svgIcon('search')}<input id="transcript-find" type="search" placeholder="搜尋${name}" aria-label="在這一章的${name}裡搜尋（Enter 下一個）" autocomplete="off" spellcheck="false"><span id="transcript-find-count" aria-live="polite"></span>`;
 const watch=document.createElement('button');watch.type='button';watch.id='play-linked';watch.className='ink-button';
 // Audio-only courses have no video to watch; their 聽這段 buttons stay beside each paragraph.
 watch.innerHTML=`<span>觀看影片</span>${svgIcon('play')}`;watch.title='從目前這段講義開始看影片';watch.hidden=DATA.media_kind==='audio';
 watch.addEventListener('click',()=>{const section=DATA.segments[state.segment]?.sections[state.paragraph];if(section?.source_ids.length)playRange(section.time,section.end,'此段',null);});
 side.append(find,watch);head.append(side);
 const input=find.querySelector('input');let findTimer=null;
 input.addEventListener('input',()=>{clearTimeout(findTimer);findTimer=setTimeout(()=>findInTranscript(0),140);});
 input.addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();clearTimeout(findTimer);findInTranscript(e.shiftKey?-1:1);}
  else if(e.key==='Escape'&&input.value){e.preventDefault();e.stopPropagation();input.value='';findInTranscript(0);}
 });
 // The old 說明 box described the colours wrongly; the help panel replaces it. Local editing keeps its export button.
 const options=actions?.querySelector('.transcript-options');
 if(options){const exportButton=options.querySelector('#export-edits');if(exportButton)actions.append(exportButton);options.remove();}
 const help=document.createElement('button');help.type='button';help.dataset.openHelp='';help.textContent='閱讀說明';
 const close=$('#close-transcript');if(close){close.textContent='收起'+name;close.before(help);}else actions?.append(help);
 const wrap=document.createElement('div');wrap.className='tools-wrap';
 const handle=document.createElement('button');handle.type='button';handle.className='tools-handle icon-button';handle.innerHTML=svgIcon('more');
 handle.setAttribute('aria-label',name+'工具');handle.setAttribute('aria-expanded','false');handle.setAttribute('aria-controls','transcript-tools');
 const card=document.createElement('div');card.className='tools-card';card.id='transcript-tools';if(actions)card.append(actions);
 wrap.append(handle,card);side.append(wrap);
 handle.addEventListener('click',()=>setTools(!head.classList.contains('is-open')));
 document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target))setTools(false);});
 const back=document.createElement('button');back.type='button';back.className='follow-return';back.hidden=true;
 back.addEventListener('click',()=>follow.click());
 $('#sources').append(back);
 const syncBack=()=>{back.hidden=follow.getAttribute('aria-pressed')!=='false';back.textContent=follow.textContent;};
 new MutationObserver(syncBack).observe(follow,{attributes:true,attributeFilter:['aria-pressed'],childList:true,characterData:true,subtree:true});
 syncBack();updateFollowControl();
}
// compact-chrome:end
// transcript-find:start
// Search inside this chapter's transcript: matches are painted with the CSS Highlight API (no DOM changes, so
// sentence spans and their handlers stay intact); Enter / Shift+Enter step through them.
let findHits=[],findIndex=-1,findQuery='';
function findInTranscript(step=0,reveal=true){
 const input=$('#transcript-find'),count=$('#transcript-find-count'),root=$('#transcript');if(!input||!root)return;
 const query=input.value.trim().toLowerCase();
 if(step===0||query!==findQuery||!findHits.length){
  findQuery=query;findHits=[];findIndex=-1;
  if(query&&!$('#sources').hidden){
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    const el=node.parentElement;
    if(!el||el.closest('.source-tools,.transcript-editor,.speaking-label,.group-tools')||!el.getClientRects().length)continue;
    const text=node.data.toLowerCase();
    for(let at=text.indexOf(query);at>=0;at=text.indexOf(query,at+query.length)){const range=document.createRange();range.setStart(node,at);range.setEnd(node,at+query.length);findHits.push(range);}
   }
  }
  if(findHits.length&&reveal)findIndex=0;
 }else findIndex=(Math.max(findIndex,step>0?-1:0)+step+findHits.length)%findHits.length;
 const paint=typeof CSS!=='undefined'&&CSS.highlights&&typeof Highlight==='function';
 if(paint){CSS.highlights.set('transcript-find',new Highlight(...findHits));CSS.highlights.set('transcript-find-now',new Highlight(...(findHits[findIndex]?[findHits[findIndex]]:[])));}
 if(count)count.textContent=!query?'':findHits.length?`${findIndex>=0?findIndex+1:'–'}／${findHits.length}`:'沒有結果';
 const hit=findHits[findIndex];
 if(hit&&reveal){
  pauseTranscriptFollow();
  const pane=$('#sources'),top=hit.getBoundingClientRect().top-pane.getBoundingClientRect().top;
  pane.scrollTo({top:Math.max(0,pane.scrollTop+top-pane.clientHeight/3),behavior:'auto'});
 }
}
// transcript-find:end
function showSourcePeek(sentence,touch){
 if(!sourcePeekOn)return;
 if(sentence.closest('.reading-paragraph')?.querySelector('.reading-inline-active'))return;
 clearTimeout(peekHideTimer);
 const ids=sentence.dataset.sentenceIds.split(',').map(Number);
 let peek=$('#source-peek');
 if(!peek){peek=document.createElement('div');peek.id='source-peek';peek.setAttribute('role','dialog');peek.setAttribute('aria-label','校訂原話');document.body.append(peek);}
 const editButton=sentence.dataset.readingLanguage==='zh-Hant'
  ?(!DATA.read_only||window.COLLAB_COURSE?`<button data-edit-originals="${ids.join(',')}">校訂英文原話</button>`:'')
  :(!DATA.read_only||window.COLLAB_COURSE?`<button data-edit-reading="${ids.join(',')}">編輯</button>`:'');
 peek.innerHTML=`<div class="peek-header"><span class="peek-label">${chineseReadingMode()?'原話中文譯文':'校訂原話'}</span>${editButton}</div>${ids.map(id=>`<div><time>${stamp(DATA.transcript[id].start)}</time>${sourcePeekText(id)}</div>`).join('')}${touch?`<button data-return="${ids[0]}">回到講義</button>`:''}`;
 peek.classList.toggle('is-touch',touch);peek.hidden=false;
 peekSentence?.classList.remove('is-peeked');peekSentence=sentence;sentence.classList.add('is-peeked');sentence.setAttribute('aria-describedby','source-peek');
 const rects=sentence.getClientRects(),first=rects[0],last=rects[rects.length-1],gap=8;
 const width=Math.min(440,window.innerWidth-24);peek.style.width=width+'px';
 const height=peek.offsetHeight,above=last.bottom+gap+height>window.innerHeight-12&&first.top-gap-height>=12;
 // Anchor to the line the popup touches: the sentence's first line above, its last line below.
 const anchor=above?first:last;
 peek.style.left=Math.max(12,Math.min(anchor.left,window.innerWidth-width-12))+'px';
 peek.style.top=(above?first.top-gap-height:last.bottom+gap)+'px';
}
function hideSourcePeek(){
 clearTimeout(peekHideTimer);
 if(!peekSentence)return;
 peekSentence.classList.remove('is-peeked');peekSentence.removeAttribute('aria-describedby');peekSentence=null;
 const peek=$('#source-peek');if(peek)peek.hidden=true;
}
document.addEventListener('click',e=>{
 if(e.target.closest?.('.reading-inline-active,.reading-inline-actions'))return;
 const editReading=e.target.closest('[data-edit-reading]');
 if(editReading){const sentence=peekSentence;hideSourcePeek();document.dispatchEvent(new CustomEvent('lecturethread:edit-reading',{detail:{sentence}}));return;}
 const editOriginals=e.target.closest('[data-edit-originals]');
 if(editOriginals){
  const ids=editOriginals.dataset.editOriginals.split(',').map(Number);hideSourcePeek();
  if(window.COLLAB_COURSE)document.dispatchEvent(new CustomEvent('lecturethread:edit-originals',{detail:{ids}}));
  else if(!DATA.read_only){const row=$(`.utterance[data-source="${ids[0]}"]`);row?.closest('.transcript-group')?.classList.add('show-details');editTranscript(ids[0],'open');}
  return;
 }
 if(e.target.closest('.cloud-editor'))return;
 const timedText=e.target.closest('.reading-sentence,.source-text,.reading-paragraph');
 if(timedText&&seekTranscript(Number(timedText.dataset.return))){hideSourcePeek();return;}
 const sentence=e.target.closest('.reading-sentence');
 if(sentence&&lastPointer!=='mouse'&&sourcePeekOn){if(sentence===peekSentence)hideSourcePeek();else showSourcePeek(sentence,true);return;}
 if(!e.target.closest('.reading-sentence'))hideSourcePeek();
 const details=e.target.closest('[data-group-details]');
 if(details){const group=details.closest('.transcript-group'),open=!group.classList.contains('show-details');group.classList.toggle('show-details',open);details.setAttribute('aria-expanded',String(open));details.textContent=group.classList.contains('has-reading-paragraph')?(open?'返回閱讀稿':'查看校訂原話'):(open?'收起校訂':'逐句校訂');refreshManualRows();return;}
 const groupPlay=e.target.closest('[data-play-group],[data-video-group]');
 if(groupPlay){const video=groupPlay.hasAttribute('data-video-group'),ids=(video?groupPlay.dataset.videoGroup:groupPlay.dataset.playGroup).split(',').map(Number);playRange(DATA.transcript[ids[0]].start,DATA.transcript[ids.at(-1)].end,'這段',video?null:$(`[data-audio-group="${ids[0]}"]`));return;}
 const edit=e.target.closest('[data-edit]');if(edit){editTranscript(Number(edit.dataset.editId),edit.dataset.edit);return}
 if(e.target.id==='export-edits'){exportManualEdits();return}
 if(e.target.id==='reload-edits'){loadManualEdits();return}
 if(e.target.closest('.transcript-editor'))return;
 if(e.target.closest('#toggle-slide')){slidesHidden=!slidesHidden;updateMediaVisibility();return}
 if(e.target.closest('#restore-ratio')){setSplit(.45,true);return}
 if(e.target.id==='show-slide'){slidesHidden=false;updateMediaVisibility();$('#toggle-slide')?.focus();return}
 if(e.target.closest('[data-play-chapter]')){const s=DATA.segments[state.segment];playRange(s.start,s.end,'這一章',DATA.media_kind==='audio'?$('[data-audio-section="0"]'):null);return}
 const play=e.target.closest('[data-play]');if(play){playSource(Number(play.dataset.play));return}
 const video=e.target.closest('[data-video]');if(video){playSource(Number(video.dataset.video),true);return}
 const jump=e.target.closest('[data-section-jump]');if(jump){jumpToSection(Number(jump.dataset.sectionJump));return}
 const playSectionButton=e.target.closest('[data-play-section]');if(playSectionButton){playSection(Number(playSectionButton.dataset.playSection));return}
 if(e.target.closest('[data-youtube],#video-youtube'))return;
 if(e.target.id==='hide-video'||e.target.id==='stop-playback'){hideVideo();return}
 if(e.target.closest('#inline-player'))return;
 const nav=e.target.closest('[data-segment]');
 if(nav){
  // List clicks keep a playing video (it seeks to the chapter) and add a history entry, like the arrows do.
  const index=Number(nav.dataset.segment),fromList=!!nav.closest('#chapter-nav');
  navigateTo(index);document.body.dataset.pane='notes';
  if(fromList&&!navDocked()){setNav(false,false);$('#toggle-nav').focus();}
  else if(fromList)$(`#chapter-nav [data-segment="${index}"]`)?.focus({preventScroll:true});
  else $('#notes-scroll')?.focus({preventScroll:true});
  return}
 const panel=e.target.closest('[data-pane-choice]');
 if(panel){document.body.dataset.pane=panel.dataset.paneChoice;if(panel.dataset.paneChoice==='transcript')scrollTranscript();return}
 const paragraph=e.target.closest('[data-paragraph]');
 if(paragraph){const i=Number(paragraph.dataset.paragraph);if(!String(getSelection?.()||'')&&seekSection(i))return;setParagraph(i);return}
 const source=e.target.closest('[data-return]');
 if(source){
  const id=Number(source.dataset.return),s=DATA.segments[state.segment];
  const matches=s.sections.map((p,i)=>p.source_ids.includes(id)?i:-1).filter(i=>i>=0);
  const i=matches.includes(state.paragraph)?state.paragraph:matches[0];
  if(i!==undefined){document.body.dataset.pane='notes';setParagraph(i);$(`.lesson[data-paragraph="${i}"]`).scrollIntoView({block:'start',behavior:'auto'})}
  return;
 }
 const pagingButton=e.target.closest('#previous,#next');
 if(pagingButton&&!pagingButton.disabled)navigateTo(adjacentSegment(state.segment,pagingButton.id==='previous'?-1:1));
 if(e.target.id==='follow'){
  state.follow=!state.follow;updateFollowControl();
  if(state.follow){state.notesFollow=true;state.paragraph=-1;const now=videoState();if(now)syncPlaybackPosition(now.time);scrollTranscript(true)}
 }
});
document.addEventListener('keydown',e=>{
 if(e.target.closest?.('.reading-inline-active,.reading-inline-actions'))return;
 if(e.target.matches('[data-return]')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.click();return;}
 if(e.target.matches('[data-source-edit]')){
  if(e.key==='Escape'){e.preventDefault();editTranscript(Number(e.target.dataset.sourceEdit),'cancel');return;}
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();editTranscript(Number(e.target.dataset.sourceEdit),'save');return;}
 }
 if(e.key==='Escape'&&playbackRange){hideVideo();return}
 if((e.key==='Enter'||e.key===' ')&&e.target.matches('.lesson')){e.preventDefault();e.target.click()}
});
document.addEventListener('focusin',e=>{if(e.target.matches('.lesson'))setParagraph(Number(e.target.dataset.paragraph))});
// Intent events distinguish user scrolling from our own scrollTo calls.
$('#sources').addEventListener('wheel',pauseTranscriptFollow,{passive:true});
$('#sources').addEventListener('touchmove',pauseTranscriptFollow,{passive:true});
$('#sources').addEventListener('pointerdown',e=>{if(e.target===$('#sources'))pauseTranscriptFollow();},{passive:true});
$('#sources').addEventListener('keydown',e=>{
 if(e.target.closest?.('input,textarea,select,[contenteditable]'))return;
 if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key)||e.key===' '&&!e.target.closest?.('button,a,[role="button"]'))pauseTranscriptFollow();
});
updateFollowControl();
function refreshReadingLayout(){
 if(!$('#main').clientWidth||!$('#main').clientHeight)return;
 setSplit(splitFraction);trackReading();
}
// Crossing a layout's minimum width can switch 影片＋閱讀稿 on or off, and with it whether a hidden slide shows.
let lastVideoOnly=null;
window.addEventListener('resize',()=>{if(!$('#sources').hidden)sizeTranscript();renderLayoutChoice();refreshReadingLayout();const only=videoOnly();if(only!==lastVideoOnly&&$('#video-view')){lastVideoOnly=only;updateMediaVisibility();}});
// A mobile tab becoming visible does not fire window.resize.
document.addEventListener('pointerdown',e=>{lastPointer=e.pointerType||'mouse'},true);
document.addEventListener('pointerover',e=>{
 if(e.pointerType!=='mouse')return;
 clearTimeout(peekHideTimer);
 if(e.target.closest?.('#source-peek'))return;
 const sentence=e.target.closest?.('.reading-sentence');
 if(sentence){if(sentence!==peekSentence)showSourcePeek(sentence,false);}
 else peekHideTimer=setTimeout(hideSourcePeek,250);
});
document.addEventListener('focusin',e=>{if(e.target.matches('.reading-sentence'))showSourcePeek(e.target,false);});
document.addEventListener('scroll',e=>{if(!e.target.closest?.('#source-peek'))hideSourcePeek();},true);
window.addEventListener('resize',hideSourcePeek);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideSourcePeek();});
new ResizeObserver(refreshReadingLayout).observe($('#main'));
document.addEventListener('input',e=>{if(e.target.matches('[data-source-edit]')){editDrafts[e.target.dataset.sourceEdit]=e.target.value;persistDrafts();}});
window.addEventListener('beforeunload',e=>{if(savingEdits.size||Object.entries(editDrafts).some(([id,text])=>text!==transcriptText(id))){e.preventDefault();e.returnValue='';}});
// sheet-chrome:start
// Reader chrome (user's mock, 2026-12-11: indigo, rounded cards, icon buttons, a collapsible chapter rail). Every
// course and site shares the page shell, so the header fields, menu, help and chapter-list footer are built here.
function svgIcon(name){
 const paths={rail:'<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>',
  more:'<circle cx="5.5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18.5" cy="12" r="1.5"/>',
  play:'<path d="M6.5 4v16l13.5-8z"/>',next:'<path d="m9 6 6 6-6 6"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  sparkles:'<path d="M10 3.5 11.6 8a2 2 0 0 0 1.3 1.3l4.6 1.6-4.6 1.6a2 2 0 0 0-1.3 1.3L10 18.5l-1.6-4.7a2 2 0 0 0-1.3-1.3L2.5 10.9l4.6-1.6A2 2 0 0 0 8.4 8z"/><path d="M18.5 3v4M16.5 5h4M19 16v3M17.5 17.5h3"/>',
  book:'<path d="M3 5.5h5.5A3.5 3.5 0 0 1 12 9v11a2.5 2.5 0 0 0-2.5-2.5H3z"/><path d="M21 5.5h-5.5A3.5 3.5 0 0 0 12 9v11a2.5 2.5 0 0 1 2.5-2.5H21z"/>',
  slides:'<path d="M2.5 4h19"/><path d="M4 4v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4"/><path d="m8 21 4-5 4 5"/>',
  file:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  hide:'<path d="M10 5.2A9 9 0 0 1 12 5c6 0 9.5 7 9.5 7a15 15 0 0 1-2 2.8"/><path d="M6.6 6.6C3.9 8.4 2.5 12 2.5 12s3.5 7 9.5 7a9 9 0 0 0 4.4-1.1"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="m3 3 18 18"/>',
  restore:'<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5"/>',
  expand:'<path d="M8 3.5H5.5a2 2 0 0 0-2 2V8M20.5 8V5.5a2 2 0 0 0-2-2H16M3.5 16v2.5a2 2 0 0 0 2 2H8M16 20.5h2.5a2 2 0 0 0 2-2V16"/>',
  pen:'<path d="M12 3.5H5.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V12"/><path d="M17.8 3.2a2 2 0 0 1 2.9 2.9L12 14.8l-3.8 1 1-3.8z"/>',
  video:'<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m21.5 8-6 4 6 4z"/>',
  help:'<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.4"/><path d="M12 17h.01"/>'};
 return `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]||''}</svg>`;
}
function navDocked(){return typeof window==='undefined'||window.innerWidth>800;}
function chapterFieldHTML(s,index){
 const total=DATA.segments.filter((x,i)=>i>0&&!isSourceSegment(x)).length;
 const label=index===0?`本講共 <b>${total}</b> 章`:isSourceSegment(s)?'原始畫面':`第 <b>${index}</b> 章／共 ${total} 章`;
 return `<span class="field-label">${label}</span><h1 title="${esc(s.title)}">${esc(s.title)}</h1>`;
}
function updateSheetTime(s){const t=$('#sheet-time');if(t)t.textContent=`${stamp(s.start)}–${stamp(s.end)}`;}
// Chapters read: one stays marked once it has been on screen for 20 seconds. Kept per course in this browser.
const READ_KEY='lecturethread:read-chapters:v1:'+DATA.youtube_id;
let readTimer=null;
function readChapters(){
 try{const saved=JSON.parse(localStorage.getItem(READ_KEY)||'[]');return new Set(Array.isArray(saved)?saved.filter(i=>Number.isInteger(i)&&DATA.segments[i]):[]);}
 catch{return new Set();}
}
function watchReading(index){
 clearTimeout(readTimer);
 readTimer=setTimeout(()=>{
  if(state.segment!==index)return;
  const read=readChapters();if(read.has(index))return;
  read.add(index);try{localStorage.setItem(READ_KEY,JSON.stringify([...read]));}catch{}
  renderNav($('#search').value);
 },20000);
}
function updateNavProgress(){
 const count=$('#nav-progress');if(!count)return;
 const chapters=DATA.segments.map((s,i)=>i).filter(i=>i>0&&!isSourceSegment(DATA.segments[i]));
 const read=readChapters(),done=chapters.filter(i=>read.has(i)).length;
 count.innerHTML=`<b>${done}</b>／${chapters.length}<span class="progress-label"> 章讀過</span>`;
 const bar=$('#nav-progress-bar');if(bar)bar.style.width=(chapters.length?done/chapters.length*100:0)+'%';
 count.title=`已讀 ${done} 章，共 ${chapters.length} 章`;
 const clear=$('#clear-read');if(clear)clear.hidden=!read.size;
}
// Chapter changes the reader asks for (list, arrows, keys) add a history entry, so Back returns to the last chapter.
let historyPush=false;
function writeHash(index){
 const hash='#seg-'+(index+1);
 try{if(location.hash!==hash)history[historyPush?'pushState':'replaceState'](null,'',hash);}catch{}
 historyPush=false;
}
function navigateTo(index){
 if(!DATA.segments[index]||index===state.segment)return;
 historyPush=true;pageSegment(index);historyPush=false;
}
function followHash(){
 const match=location.hash.match(/^#seg-(\d+)$/);if(!match)return;
 const index=Number(match[1])-1;
 if(DATA.segments[index]&&index!==state.segment&&!savingEdits.size)pageSegment(index);
}
let navMode=null;
function syncNavMode(){
 const nav=$('#chapter-nav'),toggle=$('#toggle-nav');if(!nav||!toggle)return;
 const docked=navDocked();
 if(docked){
  const collapsed=navCollapsed??window.innerWidth<=1360;
  document.body.classList.toggle('nav-collapsed',collapsed);document.body.classList.remove('nav-open');
  $('#chapter-dock')?.classList.remove('is-open');nav.hidden=false;nav.inert=false;setDrawerBackdrop(false);
  toggle.setAttribute('aria-expanded',String(!collapsed));
 }else if(navMode!=='drawer'){
  document.body.classList.remove('nav-collapsed','nav-open');nav.hidden=true;nav.inert=true;setDrawerBackdrop(false);
  toggle.setAttribute('aria-expanded','false');
 }
 navMode=docked?'docked':'drawer';
}
function mountSheetChrome(){
 const header=document.querySelector('body>header');
 if(!header||header.classList.contains('sheet'))return;
 const brand=header.querySelector(':scope>strong'),course=header.querySelector('.course-title'),head=$('#reading-head');
 const toolbar=header.querySelector('.toolbar'),info=header.querySelector('.course-info'),status=$('#layout-storage-status');
 const navButton=$('#toggle-nav'),transcriptButton=$('#toggle-transcript');
 if(!brand||!course||!head||!toolbar||!navButton||!transcriptButton)return;
 header.classList.add('sheet');
 const skip=document.createElement('a');skip.className='skip-link';skip.href='#notes-scroll';skip.textContent='跳到講義內容';
 skip.addEventListener('click',e=>{e.preventDefault();$('#notes-scroll')?.focus();});
 document.body.prepend(skip);
 navButton.classList.add('icon-button','rail-toggle');navButton.innerHTML=svgIcon('rail');
 navButton.setAttribute('aria-label','章節列表');navButton.title='收合或展開章節列表';
 const side=document.createElement('div');side.className='sheet-side';side.append(navButton,brand);
 const courseField=document.createElement('div');courseField.className='sheet-field sheet-course';
 courseField.innerHTML='<span class="field-label">課程</span>';courseField.append(course);
 // The field holds a short name (code box + the part before the first ：); the full name stays in the tooltip.
 const fullCourse=course.textContent.trim(),[courseCode,...courseRest]=fullCourse.split(/[｜|]/);
 const courseName=(courseRest.length?courseRest.join('｜'):fullCourse).split('：')[0].trim()||fullCourse;
 course.title=fullCourse+(course.title&&course.title!==fullCourse?'\n'+course.title:'');
 course.innerHTML=(courseRest.length&&courseCode.trim()?`<span class="course-code">${esc(courseCode.trim())}</span>`:'')+esc(courseName);
 head.classList.add('sheet-field','sheet-chapter');
 const time=document.createElement('span');time.className='time-chip sheet-time';time.title='本章時間';
 time.innerHTML=`${svgIcon('clock')}<span class="visually-hidden">本章時間 </span><span id="sheet-time"></span>`;
 transcriptButton.innerHTML=`${svgIcon('book')}<span class="button-label">${esc(transcriptButton.textContent.trim()||'閱讀稿')}</span>`;
 const more=document.createElement('div');more.className='more-wrap';
 more.innerHTML=`<button type="button" id="more-menu" class="icon-button" aria-label="更多選項" aria-expanded="false" aria-controls="more-panel">${svgIcon('more')}</button><div id="more-panel" hidden><div class="menu-group menu-phone"></div><div class="menu-group" id="menu-display"></div><div class="menu-group"><button type="button" class="menu-item" data-open-help>閱讀說明與快捷鍵</button></div></div>`;
 if(info)more.querySelector('#more-panel').append(info);
 const controls=header.querySelector('.reader-controls');
 const extras=[...toolbar.children,...(controls?.children||[])].filter(el=>![info,status,controls,navButton,transcriptButton].includes(el));
 toolbar.classList.add('sheet-actions');
 toolbar.replaceChildren(...[status,...extras,time,transcriptButton,more].filter(Boolean));
 header.replaceChildren(side,courseField,head,toolbar);
 const nav=$('#chapter-nav');
 if(nav&&!nav.querySelector('.nav-foot')){
  // Collapsed, the rail starts with a search button: it opens the list with the search box focused.
  const find=document.createElement('button');find.type='button';find.className='icon-button rail-search';find.innerHTML=svgIcon('search');
  find.setAttribute('aria-label','搜尋章節');find.title='展開章節列表並搜尋';
  find.addEventListener('click',()=>{setNav(true);$('#search')?.focus();});
  nav.prepend(find);
  const search=$('#search');
  if(search){const box=document.createElement('div');box.className='search-box';search.before(box);box.innerHTML=svgIcon('search');box.append(search);}
  const foot=document.createElement('div');foot.className='nav-foot';
  foot.innerHTML=`<p class="nav-legend" aria-hidden="true"><span><i class="bubble is-read"></i>讀過</span><span><i class="bubble is-now"></i>正在看</span><span><i class="bubble"></i>還沒看</span></p><div class="nav-progress"><span class="progress-track" aria-hidden="true"><i id="nav-progress-bar"></i></span><span id="nav-progress"></span><button type="button" id="clear-read" class="text-button" hidden>清除讀過記號</button></div><button type="button" class="text-button nav-help" data-open-help aria-label="閱讀說明與快捷鍵">${svgIcon('help')}<span class="nav-help-text">閱讀說明</span></button>`;
  nav.append(foot);
 }
}
function setMenu(open){
 const panel=$('#more-panel'),button=$('#more-menu');if(!panel||!button)return;
 if(open){
  // Phones hide the header buttons; the menu repeats them with their on/off state.
  panel.querySelector('.menu-phone').innerHTML=[...document.querySelectorAll('.sheet-actions>button')].map(b=>
   `<button type="button" class="menu-item" data-proxy="${esc(b.id)}" aria-pressed="${b.getAttribute('aria-pressed')??b.getAttribute('aria-expanded')??'false'}"><span>${esc(b.textContent)}</span><span class="switch" aria-hidden="true"></span></button>`).join('');
 }
 panel.hidden=!open;button.setAttribute('aria-expanded',String(open));
}
let helpOpener=null;
function helpHTML(){
 const name=DATA.reading_paragraphs?.length?'閱讀稿':'逐字稿',reading=!!DATA.reading_paragraphs?.length;
 return `<div class="help-head"><h2 id="help-title">閱讀說明</h2><button type="button" class="icon-button" data-close-help aria-label="關閉閱讀說明">${svgIcon('close')}</button></div><div class="help-body">
<h3>怎麼讀</h3><ul><li>講義每章分成（一）（二）等小段。點一段，下方${name}會標出老師講這段時說的話。</li><li>按小段旁的 ▶ 時間，從那裡播放影片；播放時講義和${name}會跟著往下走。</li><li>自己捲動${name}會暫停跟隨，按「回到播放位置」就會接回來。</li><li>${name}上方的搜尋框只找這一章：Enter 跳到下一個，Shift+Enter 回上一個。</li><li>螢幕夠寬時，右上角 ⋯ 的「版面」可以把${name}放在下方、最右邊整欄、影片下面，或只留影片和${name}、不顯示講義（影片在上，或影片在左、${name}在右）。</li></ul>
<h3>名詞</h3><dl><dt>${name}</dt><dd>${reading?'老師上課說的話整理成好讀的版本：補上標點、刪掉口頭重複，每句仍保留原本的時間。':'老師上課說的話，依時間分段。'}</dd>${reading?`<dt>原話</dt><dd>逐字聽寫的原句。滑鼠移到${name}的句子上就會顯示，可在${name}的 ⋯ 裡關掉。</dd>`:''}<dt>投影片畫面</dt><dd>老師當下投影的畫面。同一張投影片再出現，或上面多了筆記，都會各留一份。</dd></dl>
<h3>顏色</h3><ul class="help-keys"><li><span class="key-linked">淺藍底</span>：目前這段講義對應的${name}。</li><li><span class="key-speaking">藍字加底線</span>：正在播放的那一句。</li></ul>
<h3>左側章節列</h3><ul class="help-keys"><li><i class="bubble is-read"></i>讀過：在這章停留超過 20 秒</li><li><i class="bubble is-now"></i>正在看；右上角的橘點表示這章還沒算讀過</li><li><i class="bubble"></i>還沒看</li></ul><p>左上角的按鈕可以把章節列收成只剩編號；收合時按放大鏡會展開並搜尋。</p>
<h3>快捷鍵</h3><dl class="help-shortcuts"><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>上一章／下一章</dd><dt><kbd>/</kbd></dt><dd>搜尋章節</dd><dt><kbd>T</kbd></dt><dd>打開或收起${name}</dd><dt><kbd>L</kbd></dt><dd>切換版面（螢幕夠寬時）</dd><dt><kbd>?</kbd></dt><dd>打開這份說明</dd><dt><kbd>Esc</kbd></dt><dd>一次關一層：提示、說明、選單、章節列，最後才收起${name}</dd></dl></div>`;
}
function setHelp(open,opener=null){
 let panel=$('#help-panel');
 if(open&&!panel){
  panel=document.createElement('section');panel.id='help-panel';panel.hidden=true;panel.tabIndex=-1;
  panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','help-title');panel.innerHTML=helpHTML();
  document.body.append(panel);
 }
 if(!panel||panel.hidden===!open)return;
 if(open){helpOpener=opener||document.activeElement;panel.hidden=false;panel.focus();}
 else{panel.hidden=true;const back=helpOpener;helpOpener=null;if(back?.isConnected)back.focus({preventScroll:true});}
}
document.addEventListener('click',e=>{
 const t=e.target;
 if(t.closest('#more-menu')){setMenu($('#more-panel').hidden);return;}
 const proxy=t.closest('[data-proxy]');
 if(proxy){const inMenu=!!proxy.closest('#more-panel');setMenu(false);$('#'+proxy.dataset.proxy)?.click();(inMenu?$('#more-menu'):proxy).focus({preventScroll:true});return;}
 const help=t.closest('[data-open-help]');
 if(help){const opener=help.closest('#more-panel')?$('#more-menu'):help.closest('.tools-card')?$('#sources .tools-handle'):help;setMenu(false);setTools(false);setHelp(true,opener);return;}
 if(t.closest('[data-close-help]')){setHelp(false);return;}
 if(t.id==='clear-read'){try{localStorage.removeItem(READ_KEY);}catch{}renderNav($('#search').value);$('#search')?.focus();return;}
 if($('#more-panel')&&!$('#more-panel').hidden&&!t.closest('.more-wrap'))setMenu(false);
});
// Escape closes one layer per press, innermost first, and returns focus to what opened it. The transcript
// editor, the slide dialog and the 白話對照 view keep their own Escape handling.
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||$('#slide-dialog')?.open||e.target.matches?.('[data-source-edit]'))return;
 const done=()=>{e.preventDefault();e.stopImmediatePropagation();};
 if(peekSentence){hideSourcePeek();done();return;}
 const help=$('#help-panel');if(help&&!help.hidden){setHelp(false);done();return;}
 const menu=$('#more-panel');if(menu&&!menu.hidden){setMenu(false);$('#more-menu').focus();done();return;}
 if($('#sources .transcript-header')?.classList.contains('is-open')){setTools(false);$('#sources .tools-handle').focus();done();return;}
 if(document.body.classList.contains('explain-open'))return;
 if(!navDocked()&&!$('#chapter-nav').hidden){setNav(false,false);$('#toggle-nav').focus();done();}
},true);
// Single keys outside text fields: [ ] chapters, / search, T transcript, L layout, ? help.
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
 if(e.target.closest?.('input,textarea,select,[contenteditable]')||document.body.classList.contains('explain-open')||$('#slide-dialog')?.open)return;
 if(e.key==='['||e.key===']'){const target=adjacentSegment(state.segment,e.key===']'?1:-1);if(target>=0){e.preventDefault();navigateTo(target);}return;}
 if(e.key==='/'){e.preventDefault();if(!navDocked()||document.body.classList.contains('nav-collapsed'))setNav(true,false);$('#search').focus();return;}
 if(e.key==='t'||e.key==='T'){e.preventDefault();setTranscript($('#sources').hidden,true,false);return;}
 // L steps through the layouts this window is wide enough for.
 if(e.key==='l'||e.key==='L'){const ids=LAYOUT_CHOICES.map(([id])=>id).filter(id=>!LAYOUT_MIN_WIDTH[id]||window.innerWidth>=LAYOUT_MIN_WIDTH[id]);if(ids.length>1){e.preventDefault();setLayoutChoice(ids[(ids.indexOf(activeLayout())+1)%ids.length]);}return;}
 if(e.key==='?'){e.preventDefault();setHelp($('#help-panel')?.hidden!==false);}
});
addEventListener('popstate',followHash);addEventListener('hashchange',followHash);
addEventListener('resize',syncNavMode);
// sheet-chrome:end
restoreLayoutPreferences();
mountSheetChrome();
mountThemeButton();
mountLayoutChoice();
mountTranscriptBar();
syncNavMode();
requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.classList.add('nav-ready')));
if(!DATA.read_only)restoreDrafts();
// Layout is measured while the page is still empty (cheap); the chapter render that follows reuses it.
setSplit(splitFraction);
setTranscript(transcriptOpen,false,false);
const initial=Number(location.hash.match(/^#seg-(\d+)$/)?.[1]||1)-1;
showSegment(Math.max(0,Math.min(initial,DATA.segments.length-1)));
window.addEventListener('pagehide',saveVideoState);
// Deferred: restoring can open the YouTube player, whose loader state (youtubeAPI) is declared further down.
setTimeout(restoreVideoState);
if(!DATA.read_only)loadManualEdits();

let youtubeAPI=null;
function loadYouTubeAPI(){
 if(window.YT?.Player)return Promise.resolve(window.YT);
 if(youtubeAPI)return youtubeAPI;
 youtubeAPI=new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{youtubeAPI=null;reject(Error('YouTube 載入逾時，請重試或開啟原影片。'));},15000);
  window.onYouTubeIframeAPIReady=()=>{clearTimeout(timeout);resolve(window.YT);};
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
  script.onerror=()=>{clearTimeout(timeout);youtubeAPI=null;reject(Error('無法連線 YouTube，請重試或開啟原影片。'));};
  document.head.append(script);
 });
 return youtubeAPI;
}
async function playYouTubeRange(start,end,label,resume=null){
 stopVideo();
 const request=playbackRequest;
 playbackRange={start,end,label,audio:false,free:!!resume};
 $('#media-area').classList.add('playing');$('#slide-view').hidden=true;
 $('#video-view').hidden=false;$('#video-tools').hidden=false;$('#lesson-video').hidden=true;
 $('#video-youtube').href=youtubeAt(start);
 const message=$('#video-message');message.textContent='正在載入 YouTube…';message.classList.remove?.('is-error');
 let ready=false,finished=false,pendingRate=resume?.rate;
 playbackRange.seekTo=(time,keepPaused=false)=>{
  if(request!==playbackRequest)return;
  start=time;playbackRange.free=true;finished=false;updateSpeaking(null);
  $('#video-youtube').href=youtubeAt(time);
  // States 1 and 3 are PLAYING and BUFFERING.
  if(ready){youtubePlayer.seekTo(time,true);if(!keepPaused||[1,3].includes(youtubePlayer.getPlayerState()))youtubePlayer.playVideo();}
 };
 const mount=document.createElement('div');mount.id='youtube-player';$('#video-view').append(mount);
 updateMediaVisibility();
 try{
  const YT=await loadYouTubeAPI();if(request!==playbackRequest)return;
  let lastTime=start,lastWall=performance.now(),started=false;
  youtubePlayer=new YT.Player(mount,{width:'100%',height:'100%',videoId:DATA.youtube_source_id,
   playerVars:{playsinline:1,origin:location.origin},events:{
    onReady:event=>{
     if(request!==playbackRequest)return;
     ready=true;
     message.textContent='若未自動播放，請按 YouTube 播放鍵。';
     event.target[resume?.paused?'cueVideoById':'loadVideoById']({videoId:DATA.youtube_source_id,startSeconds:start});
     youtubePoll=setInterval(()=>{
      if(request!==playbackRequest||!youtubePlayer)return;
      const t=youtubePlayer.getCurrentTime(),now=performance.now();
      // Until the first frame plays the player is still settling on the start time. After that, pausing or
      // buffering keeps the last played time: a drag to an unloaded spot buffers first and is still a jump.
      if(youtubePlayer.getPlayerState()!==1){if(!started)lastTime=t;lastWall=now;return;}
      started=true;
      const expected=(now-lastWall)/1000*(youtubePlayer.getPlaybackRate()||1);
      if(t<lastTime-1||t-lastTime>expected+2)playbackRange.free=true;
      lastTime=t;lastWall=now;
      // Turn the page first, as local video does, so the new chapter's sentence highlights on this tick.
      if(playbackRange.free)syncPlaybackPosition(t);updateSpeaking(t);
      if(!playbackRange.free&&t>=end+PLAYBACK_TAIL){finished=true;youtubePlayer.pauseVideo();message.textContent=label+'已播完；按播放可繼續。';}
     },100);
    },
    onStateChange:event=>{
     if(request!==playbackRequest)return;
     // The rate only sticks once the video is cued (5) or playing (1).
     if(pendingRate&&[1,5].includes(event.data)){event.target.setPlaybackRate(pendingRate);pendingRate=null;}
     if(event.data===1){if(finished){playbackRange.free=true;finished=false;}message.textContent='';}
     else if(event.data===2)updateSpeaking(event.target.getCurrentTime(),true);
     else if(event.data!==3)updateSpeaking(null);
    },
    onError:()=>{if(request===playbackRequest)showYouTubeFallback(message,`此影片無法嵌入播放。請按上方「在 YouTube 開啟」，從 ${stamp(start)} 接著看；這裡先顯示投影片。`);}
   }});
 }catch(error){if(request===playbackRequest)showYouTubeFallback(message,error.message);}
}
function showYouTubeFallback(message,text){
 message.textContent=text;message.classList.add('is-error');
 $('#video-view').hidden=true;$('#slide-view').hidden=false;$('#video-tools').hidden=false;
}
