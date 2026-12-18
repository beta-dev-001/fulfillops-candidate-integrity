import { api,escapeHtml as e,money,dateLabel,downloadCsv } from './client.js';
const $=id=>document.getElementById(id);
const state={view:'overview',token:'northstar-demo',warehouses:[],products:[],actor:null,rows:[],filter:'',revision:0};
const request=(path,method='GET',body,key)=>api(state.token,path,method,body,key);
const writable=()=>state.actor?.role==='operator';
const pill=status=>'<span class="pill '+e(status.toLowerCase())+'">'+e(status)+'</span>';
const button=(label,action,id='',cls='secondary')=>'<button class="'+cls+'" data-action="'+e(action)+'" data-id="'+e(id)+'">'+e(label)+'</button>';
const table=(head,rows)=>'<div class="table-wrap"><table><thead><tr>'+head.map(x=>'<th>'+e(x)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.length?rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td class="empty" colspan="'+head.length+'">No records found.</td></tr>')+'</tbody></table></div>';
const panel=(title,body)=>'<section class="panel"><h2>'+e(title)+'</h2>'+body+'</section>';
const metric=(name,value,sub)=>'<div class="metric"><span>'+e(name)+'</span><strong>'+e(value)+'</strong><small>'+e(sub)+'</small></div>';
const option=(value,label)=>'<option value="'+e(value)+'">'+e(label)+'</option>';
function notice(message,error=false){$('notice').className=message?'notice'+(error?' error':''):'';$('notice').textContent=message;}
function filtered(selectName,options){return '<select id="view-filter" aria-label="'+e(selectName)+'">'+option('',selectName)+options.map(x=>option(x[0],x[1])).join('')+'</select>';}
function actionGroup(items){return '<div class="actions">'+items.join('')+'</div>';}
function orderActions(o){
  const a=[button('Details','details',o.id)];
  if(writable()&&o.status==='PENDING') a.push(button('Allocate','allocate',o.id),button('Cancel','cancel',o.id,'danger'));
  if(writable()&&o.status==='ALLOCATED') a.push(button('Shipment','shipment',o.id),button('Cancel','cancel',o.id,'danger'));
  return actionGroup(a);
}
async function render(preserveNotice=false){
  const revision=++state.revision,token=state.token,view=state.view;
  const load=path=>api(token,path);
  $('page-title').textContent=({overview:'Overview',orders:'Orders',inventory:'Inventory',receiving:'Receiving',shipments:'Shipments',activity:'Activity & jobs'})[view];
  document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  if(!preserveNotice) notice('');
  try {
    const [actor,warehouses,products]=await Promise.all([load('me'),load('warehouses'),load('products')]);
    if(revision!==state.revision) return;
    Object.assign(state,{actor,warehouses,products});
    let html='';
    if(view==='overview'){
      const [o,recent]=await Promise.all([load('overview'),load('orders?limit=6')]);
      if(revision!==state.revision)return;
      const total=Object.values(o.orders).reduce((a,b)=>a+b,0);
      const counts=['PENDING','ALLOCATED','SHIPPED','CANCELLED'];
      html='<div class="metrics">'+metric('Total orders',total,'In this workspace')+metric('Awaiting allocation',o.orders.PENDING??0,'Pending orders')+metric('Units reserved',o.inventory.reserved,'Committed stock')+metric('Units available',o.inventory.available,'Ready for allocation')+'</div>';
      const bars='<div class="bars">'+counts.map(status=>'<div><div class="bar-label"><span>'+e(status)+'</span><strong>'+e(o.orders[status]??0)+'</strong></div><progress class="bar-track" max="'+Math.max(total,1)+'" value="'+(o.orders[status]??0)+'"></progress></div>').join('')+'</div>';
      html+='<div class="columns">'+panel('Order pipeline',bars)+panel('Stock watch',table(['Warehouse','SKU','Available'],o.attention.map(r=>[e(r.warehouse_id),e(r.sku),e(r.available)])))+'</div>';
      html+=panel('Recent orders',table(['Reference','Customer','Status','Total',''],recent.map(o=>[e(o.external_ref),e(o.customer),pill(o.status),money(o.total_cents),orderActions(o)])));
    }else if(view==='orders'){
      const orders=await load('orders'+(state.filter?'?status='+encodeURIComponent(state.filter):''));if(revision!==state.revision)return;state.rows=orders;
      html='<div class="toolbar">'+filtered('All statuses',['PENDING','ALLOCATED','SHIPPED','CANCELLED'].map(x=>[x,x]))+'<span class="spacer"></span>'+button('Export CSV','export')+(writable()?button('New order','new-order','','primary'):'')+'</div>';
      html+=panel('Order register',table(['Reference','Customer','Warehouse','Status','Total','Updated','Actions'],orders.map(o=>[e(o.external_ref),e(o.customer),e(o.warehouse_id),pill(o.status),money(o.total_cents),dateLabel(o.updated_at),orderActions(o)])));
    }else if(view==='inventory'){
      const stock=await load('inventory'+(state.filter?'?warehouse='+encodeURIComponent(state.filter):''));if(revision!==state.revision)return;state.rows=stock;
      html='<div class="toolbar">'+filtered('All warehouses',warehouses.map(w=>[w.id,w.name]))+'<span class="spacer"></span>'+button('Export CSV','export')+'</div>';
      html+=panel('Inventory balances',table(['SKU','Product','Warehouse','On hand','Reserved','Available',''],stock.map(s=>[e(s.sku),e(s.name)+'<small>'+e(s.category)+'</small>',e(s.warehouse_id),e(s.on_hand),e(s.reserved),e(s.available),writable()?button('Adjust','adjust',s.warehouse_id+':'+s.sku):''])));
    }else if(view==='receiving'){
      const purchases=await load('receiving');if(revision!==state.revision)return;state.rows=purchases;
      html='<div class="toolbar"><span class="spacer"></span>'+(writable()?button('New purchase order','new-purchase','','primary'):'')+'</div>';
      html+=panel('Inbound purchase orders',table(['Reference','Supplier','Warehouse','Status','Received / ordered','Actions'],purchases.map(p=>{
        const actions=[button('Details','purchase-details',p.id)];
        if(writable()&&['OPEN','PARTIAL'].includes(p.status))actions.push(button('Receive','receive',p.id));
        if(writable()&&p.status==='OPEN')actions.push(button('Cancel','cancel-purchase',p.id,'danger'));
        return [e(p.external_ref),e(p.supplier),e(p.warehouse_id),pill(p.status),e(p.received_units)+' / '+e(p.ordered_units),actionGroup(actions)];
      })));
    }else if(view==='shipments'){
      const shipments=await load('shipments');if(revision!==state.revision)return;state.rows=shipments;
      html=panel('Shipment queue',table(['Order','Customer','Carrier','Tracking','Status','Actions'],shipments.map(s=>{
        const next={QUEUED:'PACKED',PACKED:'DISPATCHED',DISPATCHED:'DELIVERED'}[s.status];
        return [e(s.external_ref),e(s.customer),e(s.carrier),e(s.tracking_ref??'—'),pill(s.status),writable()&&next?button(next.toLowerCase(),'advance',s.id+':'+next):'—'];
      })));
    }else{
      const [activity,jobs,audit]=await Promise.all([load('activity'),load('jobs'),load('audit')]);if(revision!==state.revision)return;
      html=panel('Background jobs',table(['Topic','Status','Attempts','Last error'],jobs.map(j=>[e(j.topic),pill(j.status),e(j.attempts)+' / '+e(j.max_attempts),e(j.last_error??'—')])))+
      panel('Processed events',table(['Time','Event','Summary'],activity.map(a=>[dateLabel(a.created_at),e(a.topic),e(a.summary)])))+
      panel('Audit trail',table(['Time','Action','Actor','Reference'],audit.map(a=>[dateLabel(a.created_at),e(a.action),e(a.actor_id),e(a.aggregate_id.slice(0,12))])));
    }
    $('content').innerHTML=html;
    if($('view-filter')) $('view-filter').value=state.filter;
  }catch(error){if(revision===state.revision){$('content').textContent='Unable to load workspace.';notice(error.message,true);}}
}
const field=(label,name,type='text',extra='')=>'<label class="field">'+e(label)+'<input name="'+e(name)+'" type="'+e(type)+'" '+extra+'></label>';
const selectField=(label,name,opts)=>'<label class="field">'+e(label)+'<select name="'+e(name)+'" required>'+opts+'</select></label>';
let submitAction;
function modal(title,body,submit,action){
  $('modal-title').textContent=title;$('modal-body').innerHTML=body;$('modal-error').textContent='';
  $('modal-submit').textContent=submit;$('modal-submit').hidden=!action;submitAction=action;
  $('dialog').showModal();
}
function close(){ $('dialog').close();submitAction=undefined; }
$('close-dialog').onclick=close;$('cancel-dialog').onclick=close;
$('modal-form').onsubmit=async ev=>{
  ev.preventDefault();if(!submitAction)return;
  const btn=$('modal-submit');btn.disabled=true;
  try{await submitAction(new FormData(ev.currentTarget));close();notice('Changes saved successfully.');await render(true);}
  catch(err){$('modal-error').textContent=err.message;}
  finally{btn.disabled=false;}
};
function mutate(path,body){return request(path,'POST',body,crypto.randomUUID());}
document.querySelector('nav').onclick=ev=>{const btn=ev.target.closest('[data-view]');if(btn){state.view=btn.dataset.view;state.filter='';render();}};
$('tenant').onchange=ev=>{state.token=ev.target.value;state.filter='';render();};
$('refresh').onclick=()=>render();
$('content').onchange=ev=>{if(ev.target.id==='view-filter'){state.filter=ev.target.value;render();}};
$('content').onclick=async ev=>{
  const btn=ev.target.closest('[data-action]');if(!btn)return;
  const {action,id}=btn.dataset;
  try{
    if(action==='new-order'){
      const opts=state.products.map(p=>option(p.sku,p.sku+' — '+p.name)).join('');
      modal('Create order',field('External reference','externalRef','text','required maxlength="64"')+field('Customer','customer','text','required maxlength="120"')+
        selectField('Warehouse','warehouseId',state.warehouses.map(w=>option(w.id,w.name)).join(''))+
        '<label class="field">Order lines</label><div class="line-row"><select name="sku">'+opts+'</select><input name="quantity" type="number" min="1" max="10000" value="1" required></div>'+
        '<div class="line-row"><select name="sku">'+option('','Optional second SKU')+opts+'</select><input name="quantity" type="number" min="1" max="10000" value="1" required></div>','Create',form=>{
          const skus=form.getAll('sku'),qty=form.getAll('quantity');
          return mutate('orders',{externalRef:form.get('externalRef'),customer:form.get('customer'),warehouseId:form.get('warehouseId'),lines:skus.map((sku,i)=>({sku,quantity:Number(qty[i])})).filter(x=>x.sku)});
        });
    }else if(action==='new-purchase'){
      modal('New purchase order',field('External reference','externalRef','text','required maxlength="64"')+field('Supplier','supplier','text','required')+
        selectField('Warehouse','warehouseId',state.warehouses.map(w=>option(w.id,w.name)).join(''))+
        selectField('Product','sku',state.products.map(p=>option(p.sku,p.sku+' — '+p.name)).join(''))+
        field('Ordered quantity','quantity','number','required min="1" max="10000"'),'Create',form=>mutate('receiving',{externalRef:form.get('externalRef'),supplier:form.get('supplier'),warehouseId:form.get('warehouseId'),lines:[{sku:form.get('sku'),quantity:Number(form.get('quantity'))}]}));
    }else if(action==='purchase-details'){
      const p=await request('receiving/'+id);
      modal(p.external_ref,'<div class="detail"><div><small>Supplier</small>'+e(p.supplier)+'</div><div><small>Status</small>'+pill(p.status)+'</div></div>'+table(['SKU','Ordered','Received'],p.lines.map(l=>[e(l.sku),e(l.ordered),e(l.received)]))+table(['Delivery reference','Received'],p.receipts.map(r=>[e(r.delivery_ref),dateLabel(r.received_at)])),'Close',null);
    }else if(action==='receive'){
      const p=await request('receiving/'+id);
      const options=p.lines.filter(l=>l.received<l.ordered).map(l=>option(l.sku,l.sku+' — '+(l.ordered-l.received)+' outstanding')).join('');
      modal('Receive inbound stock',field('Delivery reference','deliveryRef','text','required maxlength="80"')+selectField('SKU','sku',options)+field('Received quantity','quantity','number','required min="1" max="10000"'),'Receive',form=>mutate('receiving/'+id+'/receive',{deliveryRef:form.get('deliveryRef'),lines:[{sku:form.get('sku'),quantity:Number(form.get('quantity'))}]}));
    }else if(action==='cancel-purchase'){
      modal('Cancel purchase order','<p>Cancel this unreceived purchase order. No inventory will be changed.</p>','Confirm',()=>mutate('receiving/'+id+'/cancel',{}));
    }else if(action==='details'){
      const o=await request('orders/'+id);
      modal(o.external_ref,'<div class="detail"><div><small>Customer</small>'+e(o.customer)+'</div><div><small>Status</small>'+pill(o.status)+'</div><div><small>Warehouse</small>'+e(o.warehouse_id)+'</div><div><small>Total</small>'+money(o.total_cents)+'</div></div>'+table(['SKU','Quantity','Unit price'],o.lines.map(l=>[e(l.sku),e(l.quantity),money(l.unit_price_cents)])),'Close',null);
    }else if(action==='allocate'||action==='cancel'){
      modal(action==='allocate'?'Reserve stock':'Cancel order','<p>'+ (action==='allocate'?'Reserve inventory for every line of the selected order.':'Release active reservations and mark this order cancelled.')+'</p>',action==='allocate'?'Allocate':'Cancel order',()=>mutate('orders/'+id+'/'+action,{}));
    }else if(action==='shipment'){
      modal('Create shipment',field('Carrier','carrier','text','required maxlength="80"'),'Create',form=>mutate('shipments',{orderId:id,carrier:form.get('carrier')}));
    }else if(action==='advance'){
      const [shipmentId,status]=id.split(':');
      modal('Move shipment to '+status.toLowerCase(),status==='DISPATCHED'?field('Tracking reference','trackingRef','text','required maxlength="80"'):'<p>Confirm shipment status update.</p>','Confirm',form=>mutate('shipments/'+shipmentId+'/advance',{status,trackingRef:form.get('trackingRef')}));
    }else if(action==='adjust'){
      const [warehouseId,sku]=id.split(':');
      modal('Adjust '+sku,field('Quantity change (+ receipt / − removal)','delta','number','required step="1"')+field('Reason','reason','text','required maxlength="200"'),'Apply',form=>mutate('inventory/adjust',{warehouseId,sku,delta:Number(form.get('delta')),reason:form.get('reason')}));
    }else if(action==='export'){
      if(!state.rows.length){notice('No records to export.',true);return;}
      const cols=Object.keys(state.rows[0]);downloadCsv(state.view+'.csv',[cols,...state.rows.map(r=>cols.map(k=>r[k]))]);
    }
  }catch(error){notice(error.message,true);}
};
render();
