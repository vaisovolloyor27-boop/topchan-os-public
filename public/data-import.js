import { api, e, errorText, field, formatDay, formatTime, icon, kv, section, t, table } from './ui.js';

const actions=['create','update','skipped','failed'];
const rowLabels={bookings:'reservations',guests:'guests',rows:'importRows',file:'importFile'};
const button=(label,attrs='',style='')=>'<button type="submit" class="btn '+style+'" '+attrs+'>'+e(t(label))+'</button>';
const countSummary=counts=>'<div class="import-counts">'+actions.map(action=>
  kv('import_'+action,counts[action])).join('')+'</div>';
const identifier=(row)=>t('importFile')+' '+row.file+' · '+t(rowLabels[row.tab])+(row.row?' · '+row.row:'');
const issueList=row=>[row.issue,...row.notes].filter(Boolean).map(t).join(' · ');
function readData(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({name:file.name,data:reader.result.split(',')[1]});
    reader.onerror=()=>reject(new Error('importUnsupported'));
    reader.readAsDataURL(file);
  });
}
function rows(data){
  const pageSize=50;
  return '<div data-import-lines><div data-import-table>'+rowPage(data.lines,0,pageSize)+'</div>'+
    (data.lines.length>pageSize?'<div class="row import-pages">'+
      '<button class="btn" type="button" data-import-page="-1" disabled>'+e(t('previous'))+'</button>'+
      '<span class="hint" data-import-page-number></span>'+
      '<button class="btn" type="button" data-import-page="1">'+e(t('next'))+'</button></div>':'')+'</div>';
}
function rowPage(lines,page,size=50){
  return table(['importRow','importAction','room','detail'],lines.slice(page*size,(page+1)*size).map(row=>[
    e(identifier(row)),e(t('import_'+row.action)),e(row.unit??'—'),e(issueList(row)||'—')
  ]),{compact:true});
}
function preview(data){
  return section('importPreview')+countSummary(data.counts)+
    '<form data-import-form="mapping" class="form-grid import-mapping">'+
      (data.unknown.length?'<h3 class="wide">'+e(t('importMapRooms'))+'</h3>':'')+
      data.unknown.slice(0,100).map(unit=>'<label class="field"><span>'+e(unit.name)+'</span>'+
        '<select aria-label="'+e(unit.name)+'" data-import-label="'+e(unit.label)+'"><option value="">'+e(t('importUnmapped'))+'</option>'+
        data.units.map(item=>'<option value="'+e(item.id)+'">'+e(item.name)+'</option>').join('')+'</select></label>').join('')+
      '<div class="wide">'+button('importRefreshPreview')+'</div></form>'+
    rows(data)+'<form data-import-form="apply" class="row import-confirm">'+
    field('confirm','importConfirm',false,{type:'checkbox',required:true})+button('importApply','','primary')+'</form>';
}
function result(data){
  return section(data.outcome==='failed'?'importRunFailed':'importRunDone')+countSummary(data.counts)+
    (data.issue?'<p class="notice warning">'+e(t(data.issue))+'</p>':'')+
    (data.backupId?kv('importBackup',data.backupId):'')+
    '<div class="row import-report-actions"><button class="btn" type="button" data-import-download>'+
    icon('doc')+e(t('importDownload'))+'</button></div>'+rows(data);
}
function history(runs){
  return runs.length?section('importHistory')+table(['date','status','import_create','import_update','import_skipped','import_failed','detail'],runs.map(run=>[
    e(formatDay(run.created_at)+' '+formatTime(run.created_at)),e(t(run.outcome==='applied'?'importRunDone':'importRunFailed')),
    ...actions.map(action=>e(run.counts[action])),
    '<button type="button" class="btn flat" data-import-report="'+e(run.id)+'">'+e(t('importReport'))+'</button>'
  ]),{compact:true}):'';
}
export function dataImport(settings){
  const enabled=settings.enabled;
  return '<section id="data-import" class="surface import-panel">'+section('dataImport','','importAbout')+
    '<h3>'+e(t('manualBnovoImport'))+'</h3>'+
    (enabled?'<form data-import-form="preview" class="row import-upload">'+
      '<label class="field"><span>'+e(t('importUpdated'))+'</span>'+
      '<input type="file" name="uploads" accept=".xls,.xlsx,.csv,.zip" multiple required aria-describedby="import-formats"></label>'+
      button('importPreview','','primary')+'</form><p class="hint" id="import-formats">XLS, XLSX, CSV, ZIP · 8 MB</p>':
      '<p class="notice">'+e(t('importDemoDisabled'))+'</p>')+
    '<div role="status" aria-live="polite" data-import-message></div><div data-import-result></div>'+
    '<div data-import-history>'+history(settings.runs)+'</div></section>';
}

export function attachDataImport(root){
  const panels=new WeakMap();
  function select(panel){
    if(!panels.has(panel)) panels.set(panel,{busy:false,page:0,mappings:new Map()});
    return panels.get(panel);
  }
  function show(panel, model, value, report=false){
    model.data=value;
    model.report=report;
    model.page=0;
    panel.querySelector('[data-import-result]').innerHTML=report?result(value):preview(value);
    paginate(panel,model,0);
  }
  function paginate(panel,model,delta){
    const range=panel.querySelector('[data-import-page-number]');
    if(!range) return;
    const max=Math.ceil(model.data.lines.length/50)-1;
    model.page=Math.min(max,Math.max(0,model.page+delta));
    range.textContent=(model.page+1)+' / '+(max+1);
    panel.querySelector('[data-import-page="-1"]').disabled=model.page===0;
    panel.querySelector('[data-import-page="1"]').disabled=model.page===max;
    panel.querySelector('[data-import-table]').innerHTML=rowPage(model.data.lines,model.page);
  }
  async function work(panel,control,fn){
    const model=select(panel);
    if(model.busy) return;
    model.busy=true;
    control.disabled=true;
    const message=panel.querySelector('[data-import-message]');
    message.className='hint';
    message.textContent=t('loading');
    try { await fn(model); message.textContent=''; }
    catch(error){ message.className='inline-error';message.textContent=errorText(error); }
    finally{ model.busy=false;control.disabled=false; }
  }
  root.addEventListener('submit',event=>{
    const form=event.target;
    if(!form.matches('[data-import-form]')) return;
    event.preventDefault();
    const panel=form.closest('#data-import');
    const mode=form.dataset.importForm;
    void work(panel,event.submitter??form.querySelector('button'),async model=>{
      if(mode==='preview'){
        const files=Array.from(form.elements.uploads.files);
        if(files.length>8||files.reduce((total,file)=>total+file.size,0)>8*1024**2) throw new Error('importFileLimit');
        const value=await api('data-import/preview','POST',{files:await Promise.all(files.map(readData))});
        model.mappings.clear();
        form.reset();
        show(panel,model,value);
      } else if(mode==='mapping'){
        for(const select of form.querySelectorAll('select')){
          if(select.value) model.mappings.set(select.dataset.importLabel,select.value);
        }
        const mappings=[...model.mappings].map(([label,target])=>({label,target}));
        show(panel,model,await api('data-import/refine','POST',{preview:model.data.preview,mappings}));
      } else if(mode==='apply'&&form.elements.confirm.checked&&!model.report){
        const {preview,revision}=model.data;
        const report=await api('data-import/apply','POST',{preview,revision});
        show(panel,model,report,true);
        const latest=await api('data-import');
        panel.querySelector('[data-import-history]').innerHTML=history(latest.runs);
      }
    });
  });
  root.addEventListener('click',event=>{
    const control=event.target.closest('[data-import-report],[data-import-download],[data-import-page]');
    if(!control) return;
    const panel=control.closest('#data-import');
    const model=select(panel);
    if(control.dataset.importPage){paginate(panel,model,Number(control.dataset.importPage));return;}
    if(control.hasAttribute('data-import-download')&&model.report){
      const report=new Blob([JSON.stringify(model.data,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(report);
      const link=document.createElement('a');
      link.href=url;
      link.download='bnovo-import-'+model.data.id+'.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      return;
    }
    if(control.dataset.importReport){
      void work(panel,control,async model=>show(panel,model,await api('data-import/reports/'+control.dataset.importReport),true));
    }
  });
}
