import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const tick = () => new Promise(r => setImmediate(r));
function harness(path, user, query = '') {
  const slots = [], effects = [], calls = [], timers = []; let cursor = 0; let writes = 0;
  const equal = (a,b) => a && b && a.length === b.length && a.every((v,i)=>Object.is(v,b[i]));
  const react = {
    useState(initial) { const i=cursor++; if (!(i in slots)) slots[i]=typeof initial==='function'?initial():initial; return [slots[i], v=>{writes++; slots[i]=typeof v==='function'?v(slots[i]):v;}]; },
    useRef(initial) { const i=cursor++; return slots[i]??=( {current:initial}); },
    useMemo(f,deps) { const i=cursor++; if(!equal(slots[i]?.deps,deps)) slots[i]={deps,value:f()}; return slots[i].value; },
    useCallback(f,deps) { return this.useMemo(()=>f,deps); },
    useEffect(f,deps) { const i=cursor++; if(!equal(slots[i]?.deps,deps)) { effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:f()};}); } },
  };
  react.useCallback = (f,deps)=>react.useMemo(()=>f,deps);
  const jsx = (type,props)=>({type,props});
  const mockedApi={}; for (const method of ['get','put','delete']) mockedApi[method]=(url,bodyOrConfig,config)=>new Promise((resolve,reject)=>calls.push({method,url,config:method==='put'?config:bodyOrConfig,resolve,reject}));
  const router = {replace(){},push(){}};
  const mocks={react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-dom':{createPortal:x=>x},'next/link':{default:'Link',__esModule:true},'next/navigation':{useSearchParams:()=>new URLSearchParams(query),useRouter:()=>router},'@/contexts/AuthContext':{useAuth:()=>({user,isSuperAdmin:user?.role==='SUPER_ADMIN'})},'@/lib/api':{__esModule:true,default:mockedApi}};
  const loaded={exports:{}};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module:loaded,exports:loaded.exports,require:n=>mocks[n]??{default:{},Form:{Select:'Select'},Card:{Body:'Body',Header:'Header'}},console,URLSearchParams,setInterval:f=>{timers.push(f);return timers.length;},clearInterval(){},setTimeout,document:{body:{},addEventListener(){},removeEventListener(){}},window:{addEventListener(){},removeEventListener(){}}});
  return {calls,timers,get writes(){return writes;},select:q=>query=q,user:u=>user=u,unmount(){for(const s of slots)s?.cleanup?.();},render(){cursor=0; const tree=loaded.exports.default(); while(effects.length) effects.shift()(); return tree;}};
}
test('mutation reconciles pending notification page and cursor', async()=>{
 const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');h.render();
 h.calls[0].resolve({data:{count:3}});await tick();
 nodes(h.render()).find(n=>n.props?.['aria-label']).props.onClick();h.render();
 const stale=h.calls.at(-1);
 nodes(h.render()).find(n=>n.props?.children==='Marcar todas').props.onClick();
 const mutation=h.calls.at(-1);assert.equal(mutation.config.params.restauranteId,11);mutation.resolve({});await tick();
 const lists=h.calls.filter(c=>c.url==='/v1/notificacoes');assert.equal(lists.length,2);
 lists[1].resolve({data:{data:[{id:2,mensagem:'fresh',lida:true}],nextCursor:'next'}});
 h.calls.filter(c=>c.url.endsWith('/count')).at(-1).resolve({data:{count:0}});await tick();
 stale.resolve({data:{data:[{id:1,mensagem:'stale',lida:false}],nextCursor:null}});await tick();
 const tree=nodes(h.render());assert.ok(tree.some(n=>n.props?.children==='fresh'));assert.ok(tree.some(n=>n.props?.children==='Carregar mais'));assert.ok(!tree.some(n=>n.props?.children==='stale'));
});
test('global identity changes refetch and logout fences pending reads',async()=>{
 const h=harness('./admin/global/page.tsx',{id:1,role:'SUPER_ADMIN'});h.render();
 h.user({id:2,role:'SUPER_ADMIN'});h.render();assert.equal(h.calls.length,2);
 h.user(null);h.render();const before=h.writes;
 for(const c of h.calls)c.resolve({data:{filtros:{period:30,restauranteId:null},restaurantesDisponiveis:[]}});
 await tick();assert.equal(h.writes,before);assert.equal(h.render(),null);
});
test('paginated notifications reconcile individual/all/clear success and failure',async()=>{
 for(const action of ['individual','all','clear']) for(const failure of [false,true]) {
  const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');h.render();h.calls[0].resolve({data:{count:3}});await tick();
  nodes(h.render()).find(n=>n.props?.['aria-label']).props.onClick();h.render();
  const row=id=>({id,mensagem:`row${id}`,lida:false,criadoEm:'2026-11-26'});
  h.calls.at(-1).resolve({data:{data:[row(1)],nextCursor:'page2'}});await tick();
  nodes(h.render()).find(n=>n.props?.children==='Carregar mais').props.onClick();assert.equal(h.calls.at(-1).config.params.cursor,'page2');
  h.calls.at(-1).resolve({data:{data:[row(2)],nextCursor:'page3'}});await tick();
  const tree=nodes(h.render());
  const button=action==='individual'?tree.find(n=>n.props?.role==='button'&&n.props?.onKeyDown):tree.find(n=>n.props?.children===(action==='all'?'Marcar todas':'Limpar'));
  button.props.onClick();const mutation=h.calls.at(-1);assert.equal(mutation.config.params.restauranteId,11);
  if(failure)mutation.reject(new Error('failure'));else mutation.resolve({});await tick();
  const refresh=h.calls.at(-1);assert.equal(refresh.url,'/v1/notificacoes');assert.equal(refresh.config.params.cursor,undefined);
  refresh.resolve({data:{data:action==='clear'&&!failure?[]:[row(1)],nextCursor:action==='clear'&&!failure?null:'new-page'}});
  h.calls.filter(c=>c.url.endsWith('/count')).at(-1).resolve({data:{count:failure?3:0}});await tick();
  const result=nodes(h.render());if(failure)assert.ok(result.some(n=>n.props?.role==='alert'));else assert.equal(result.some(n=>n.props?.children==='Carregar mais'),action!=='clear');
 }
});
test('pending mutation cannot refetch or write after tenant switch/logout',async()=>{
 for(const logout of [false,true]) {
  const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');h.render();h.calls[0].resolve({data:{count:3}});await tick();
  nodes(h.render()).find(n=>n.props?.['aria-label']).props.onClick();h.render();
  nodes(h.render()).find(n=>n.props?.children==='Marcar todas').props.onClick();const mutation=h.calls.at(-1);
  if(logout)h.user(null);else h.select('restauranteId=22');h.render();
  const writes=h.writes,calls=h.calls.length;mutation.resolve({});await tick();assert.equal(h.writes,writes);assert.equal(h.calls.length,calls);
 }
});
function nodes(tree) { if(!tree||typeof tree!=='object') return []; return [tree,...[tree.props?.children].flat(Infinity).flatMap(nodes)]; }
test('notification A/B/A never restores an old generation', async()=>{
 const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');
 h.render();h.select('restauranteId=22');h.render();h.select('restauranteId=11');h.render();
 h.calls[2].resolve({data:{count:2}});await tick();h.calls[0].resolve({data:{count:99}});await tick();
 assert.ok(nodes(h.render()).some(n=>n.props?.['aria-label']==='Notificacoes (2 nao lidas)'));
});
test('notification cleanup invalidates every pending setter', async()=>{
 const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');
 h.render();h.unmount();const before=h.writes;h.calls[0].resolve({data:{count:77}});await tick();assert.equal(h.writes,before);
});
test('collaborator clears identity snapshot, refetches and fences stale responses',async()=>{
 const h=harness('./collaborator/dashboard/page.tsx',{id:3,role:'COLLABORATOR',restauranteId:11});h.render();
 h.user({id:4,role:'COLLABORATOR',restauranteId:22});h.render();assert.equal(h.calls.length,2);
 h.calls[1].resolve({data:[{id:2,nome:'B fresh'}]});await tick();h.calls[0].resolve({data:[{id:1,nome:'A stale'}]});await tick();
 assert.ok(nodes(h.render()).some(n=>n.props?.children==='B fresh'));
 h.user({id:3,role:'COLLABORATOR',restauranteId:11});assert.ok(!nodes(h.render()).some(n=>n.props?.children==='B fresh'));
 h.user(null);h.render();const before=h.writes;h.calls[2].resolve({data:[{id:1,nome:'A stale'}]});await tick();assert.equal(h.writes,before);assert.equal(h.calls.length,3);
});
test('notification poll ordering and mutation invalidate older reads',async()=>{
 const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=11');h.render();h.timers[0]();
 h.calls[1].resolve({data:{count:2}});await tick();h.calls[0].resolve({data:{count:99}});await tick();
 assert.ok(nodes(h.render()).some(n=>n.props?.['aria-label']==='Notificacoes (2 nao lidas)'));
 nodes(h.render()).find(n=>n.props?.['aria-label']).props.onClick();h.render();
 h.timers[0]();const oldCount=h.calls.at(-1);const oldList=h.calls.find(c=>c.url==='/v1/notificacoes');
 nodes(h.render()).find(n=>n.props?.children==='Marcar todas').props.onClick();
 h.calls.at(-1).resolve({});await tick();oldCount.resolve({data:{count:99}});oldList.resolve({data:{data:[{id:1,mensagem:'stale',lida:false}],nextCursor:'old'}});await tick();
 const tree=h.render();assert.ok(!nodes(tree).some(n=>n.props?.['aria-label']?.includes('nao lidas')));assert.ok(!nodes(tree).some(n=>n.props?.children==='stale'));
});
test('collaborator module toggle keeps lists available without stale tenant data',async()=>{
 const user={id:3,role:'COLLABORATOR',restauranteId:11};const h=harness('./collaborator/dashboard/page.tsx',user);h.render();
 h.calls[0].resolve({data:[{id:1,nome:'existing'}]});await tick();h.render();
 h.user({...user,modulos:{moduloFuncionarios:false}});assert.ok(nodes(h.render()).some(n=>n.props?.children==='existing'));
 assert.equal(h.calls.length,1);
 h.user({...user,restauranteId:22,modulos:{moduloFuncionarios:false}});h.render();assert.equal(h.calls.length,2);
 h.calls[1].resolve({data:[{id:2,nome:'new tenant'}]});await tick();
 assert.ok(nodes(h.render()).some(n=>n.props?.children==='new tenant'));h.unmount();
});
test('tenant navigation preserves explicit SUPER_ADMIN context through subsequent links only',()=>{
 const loaded={exports:{}};const file=new URL('../lib/useTenantHref.ts',import.meta.url);
 let user={role:'SUPER_ADMIN'},query='restauranteId=22';
 const source=readFileSync(file,'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:loaded,exports:loaded.exports,URL,require:n=>n==='next/navigation'?{useSearchParams:()=>new URLSearchParams(query)}:{useAuth:()=>({user})}});
 const href=()=>loaded.exports.useTenantHref();
 assert.equal(href()('/admin/listas/1?tab=items#top'),'/admin/listas/1?tab=items&restauranteId=22#top');
 assert.equal(href()('/admin/listas'),'/admin/listas?restauranteId=22');
 for(const role of ['ADMIN','COLLABORATOR']){user={role};assert.equal(href()('/admin/listas'),'/admin/listas');}
 user={role:'SUPER_ADMIN'};query='';assert.equal(href()('/admin/listas'),'/admin/listas');
 query='restauranteId=9007199254740993';assert.equal(href()('/admin/listas'),'/admin/listas');
});
test('recentes preserva cinco listas mais novas da API', () => {
 const source=readFileSync(new URL('./admin/dashboard/page.tsx',import.meta.url),'utf8');
 const expr=source.match(/\(\) => (listas\.[^\n]+),/)[1];
 assert.deepEqual(Array.from(vm.runInNewContext(expr,{listas:[6,5,4,3,2,1]})),[6,5,4,3,2]);
});
test('SUPER_ADMIN sans sélection ne consulte aucun endpoint tenant',async()=>{
 const h=harness('./admin/dashboard/page.tsx',{role:'SUPER_ADMIN'});h.render();await tick();assert.equal(h.calls.length,0);
});
test('SUPER_ADMIN transmet sélection aux huit requêtes',async()=>{
 for(const id of [11,22]) {const h=harness('./admin/dashboard/page.tsx',{role:'SUPER_ADMIN'},`restauranteId=${id}`);h.render();await tick();assert.equal(h.calls.length,8);for(const c of h.calls)assert.equal(c.config?.params?.restauranteId,id);}
});
test('notifications globales sans contexte ne font aucun poll',async()=>{
 const h=harness('../components/NotificationBell.tsx',{role:'SUPER_ADMIN'});h.render();await tick();assert.equal(h.calls.length,0);
});
test('notificações selecionadas propagam tenant; 400/403/500 são erros visíveis',async()=>{
 for(const status of [400,403,500]) {
  const h=harness('../components/NotificationBell.tsx',{id:1,role:'SUPER_ADMIN'},'restauranteId=22');h.render();
  assert.equal(h.calls[0].config.params.restauranteId,22);
  h.calls[0].reject({response:{status}});await tick();const tree=h.render();
  assert.ok(nodes(tree).some(n=>n.props?.role==='alert'));
 }
});
test('cobertura mostra data e estados exclusivos; intervalo é subconjunto do trabalho', async()=>{
 const h=harness('./admin/dashboard/page.tsx',{id:2,role:'ADMIN',restauranteId:11});h.render();
 for(const c of h.calls)c.resolve({data:c.url.endsWith('/cobertura-jornadas')?{data:'2026-12-01',contagens:{total:12,livre:1,vigente:4,futura:1,semIntervalo:2,folga:3,ausencia:2,conflito:1}}:[]});
 await tick();
 const text=nodes(h.render()).flatMap(n=>[n.props?.children].flat(Infinity)).filter(v=>typeof v==='string'||typeof v==='number').join('');
 for(const label of ['2026-12-01','Trabalho previsto: 4','destes, sem intervalo: 2','Folgas: 3','Ausências: 2','Conflitos: 1'])assert.ok(text.includes(label),label);
});
test('ADMIN ignora seleção arbitrária nas oito consultas',async()=>{
 const h=harness('./admin/dashboard/page.tsx',{id:2,role:'ADMIN',restauranteId:11},'restauranteId=22');h.render();
 assert.equal(h.calls.length,8);for(const c of h.calls)assert.equal(c.config.params.restauranteId,11);
});
test('global ignore réponse ancienne et refuse export après erreur',async()=>{
 const h=harness('./admin/global/page.tsx',{role:'SUPER_ADMIN'});let tree=h.render();
 const response=(period)=>({filtros:{period,restauranteId:null,generatedAt:''},restaurantesDisponiveis:[],restaurantes:[],temporal:{submissoesPorDia:[],usuariosPorDia:[]},summary:{},listas:{top:[]},checklists:{},users:{porRole:{}},suppliers:{},suggestions:{},recentActivities:[]});
 const select=nodes(tree).find(n=>n.props?.value===30);select.props.onChange({target:{value:'7'}});h.render();
 h.calls[1].resolve({data:response(7)});await tick();h.render();h.calls[0].resolve({data:response(30)});await tick();tree=h.render();
 const exports=nodes(tree).filter(n=>n.props?.variant==='outline-danger'||n.props?.variant==='outline-success');assert.equal(exports.length,2);assert.ok(exports.every(n=>n.props.disabled===false));
 const period=nodes(tree).find(n=>n.props?.value===7);period.props.onChange({target:{value:'60'}});tree=h.render();assert.ok(nodes(tree).filter(n=>n.props?.variant==='outline-danger'||n.props?.variant==='outline-success').every(n=>n.props.disabled));
 h.calls[2].reject(new Error('500'));await tick();tree=h.render();assert.ok(nodes(tree).filter(n=>n.props?.variant==='outline-danger'||n.props?.variant==='outline-success').every(n=>n.props.disabled));
});
