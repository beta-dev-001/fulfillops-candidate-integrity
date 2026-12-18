export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((cents??0)/100);
export const dateLabel = iso => iso ? new Date(iso).toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';
export function requestOptions(token,method='GET',body,key) {
  const headers={authorization:'Bearer '+token};
  if(body!==undefined) headers['content-type']='application/json';
  if(key) headers['idempotency-key']=key;
  return {method,headers,body:body===undefined?undefined:JSON.stringify(body)};
}
export async function api(token,path,method='GET',body,key) {
  const response=await fetch('/api/'+path,requestOptions(token,method,body,key));
  const data=await response.json();
  if(!response.ok) throw new Error(data.error?.message??'Request failed');
  return data;
}
export function downloadCsv(filename, rows) {
  const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  const content=rows.map(row=>row.map(value=>{
    const str=String(value??'');
    return quote(/^[=+@-]/.test(str)&&typeof value!=='number'?"'"+str:str);
  }).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
}
