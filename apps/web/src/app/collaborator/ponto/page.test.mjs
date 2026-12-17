import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function loadTs(url, dependencies = {}, globals = {}) {
 const loaded = {exports: {}};
 vm.runInNewContext(ts.transpileModule(readFileSync(url, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, experimentalDecorators: true}}).outputText, {module: loaded, exports: loaded.exports, require: name => dependencies[name] ?? require(name), ...globals});
 return loaded.exports;
}
const {getApiErrorMessage} = loadTs(new URL('../../../lib/api.ts', import.meta.url), {'./impersonation-context': {}, './push-subscription': {clearPushSubscription: async () => true, PushIdentityChangeError: class extends Error {}}}, {process});
const intervaloVisual = loadTs(new URL('./intervalo-visual.ts', import.meta.url));
const tick = () => new Promise(r => setImmediate(r));
function harness(push = {}) {
  const slots = [], effects = [], calls = [], timers = [], listeners = {};
  let reconciliations = 0;
  let cursor = 0, now = Date.parse('2026-11-01T02:00:00-03:00');
  const equal = (a,b) => a && b && a.length === b.length && a.every((v,i)=>Object.is(v,b[i]));
  const react = {
    useState(initial) { const i=cursor++; if (!(i in slots)) slots[i]=typeof initial==='function'?initial():initial; return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}]; },
    useRef(initial) { const i=cursor++; return slots[i]??={current:initial}; },
    useCallback(f,deps) { const i=cursor++; if(!equal(slots[i]?.deps,deps)) slots[i]={deps,value:f}; return slots[i].value; },
    useEffect(f,deps) { const i=cursor++; if(!equal(slots[i]?.deps,deps)) effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:f()};}); },
  };
  const api={};for(const method of ['get','post']) api[method]=(url,body)=>new Promise((resolve,reject)=>calls.push({method,url,body,resolve,reject}));
  const jsx=(type,props)=>({type,props});
  class Clock extends Date { constructor(...args){super(...(args.length?args:[now]));} static now(){return now;} }
  const mocks={react,'react/jsx-runtime':{jsx,jsxs:jsx},'next/link':{__esModule:true,default:'Link'},'@/lib/rotulos':{rotuloPonto:x=>x},'@/lib/api':{__esModule:true,default:api,getApiErrorMessage},'./page.module.css':{__esModule:true,default:{}},'./intervalo-visual':intervaloVisual,'@/lib/intervalo-alerta':loadTs(new URL('../../../lib/intervalo-alerta.ts',import.meta.url)),'@/hooks/usePushNotifications':{usePushNotifications:()=>({state:'unsupported',subscriptionId:null,error:null,subscribeWithId:async()=>false,...push})},'react-bootstrap':{Card:{Body:'Body',Header:'Header'},Modal:{Header:'Header',Title:'Title',Body:'Body',Footer:'Footer'},Button:'Button'},'@/contexts/AuthContext':{useAuth:()=>({user:{id:7,restauranteId:3}})}};
  mocks['./usePonto']=loadTs(new URL('./usePonto.ts',import.meta.url),{react,'@/lib/api':mocks['@/lib/api']},{Date:Clock,Intl,console,navigator:{onLine:true},setInterval:f=>{timers.push(f);return timers.length;},clearInterval(){},window:{addEventListener:(n,f)=>listeners[n]=f,removeEventListener(){}}});
  mocks['@/contexts/IntervaloLembreteContext']={useIntervaloLembrete:()=>({push:mocks['@/hooks/usePushNotifications'].usePushNotifications(),avisoLocal:null,dueAt:null,agoraServidor:0,registrarAvisoLocal:()=>{},reconciliar:async()=>{reconciliations++;},ponto:mocks['./usePonto'].usePonto('', registro=>`Batida confirmada pelo servidor: ${registro.tipo}.`)})};
  const loaded={exports:{}};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./page.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module:loaded,exports:loaded.exports,require:n=>mocks[n]??{},Date:Clock,Intl,console,navigator:{onLine:true},setInterval:f=>{timers.push(f);return timers.length;},clearInterval(){},window:{addEventListener:(n,f)=>listeners[n]=f,removeEventListener(){}}});
  return {calls,get reconciliations(){return reconciliations;},async load(status){this.render();calls[0].resolve({data:status});await tick();return this.render();},render(){cursor=0;const tree=loaded.exports.default();while(effects.length)effects.shift()();return tree;},advance(ms){now+=ms;timers.forEach(f=>f());},online(){listeners.online();},offline(){listeners.offline();},unmount(){slots.forEach(s=>s?.cleanup?.());}};
}
function nodes(tree){if(!tree||typeof tree!=='object'||tree.props?.show===false)return [];return [tree,...[tree.props?.children].flat(Infinity).flatMap(nodes)];}
function text(tree){if(tree==null||typeof tree==='boolean')return '';if(typeof tree!=='object')return String(tree);return [tree.props?.children].flat(Infinity).map(text).join(' ');}
const record=(tipo,at,id)=>({id,tipo,registradoEm:`2026-${at}-03:00`,dataOperacional:'2026-10-31T00:00:00.000Z'});
const records=[record('ENTRADA','10-31T18:00:00',1),record('PAUSA','10-31T22:00:00',2),record('RETORNO','10-31T23:00:00',3),record('SAIDA','11-01T02:00:00',4)];
const status=(rs,tipos)=>({registrosHoje:rs,ultimoRegistro:rs.at(-1)??null,tiposDisponiveis:tipos,jornadaEncerrada:rs.at(-1)?.tipo==='SAIDA'});
test('Ponto 2: relógio, tempos reais e data operacional na virada do mês',async()=>{
 const h=harness();const tree=await h.load(status(records,[]));const content=text(tree);
 assert.match(content,/Relógio informativo/);assert.match(content,/07h 00m/);assert.match(content,/01h 00m/);assert.match(content,/31\/10\/2026/);assert.match(content,/01\/11\/2026/);assert.match(content,/Jornada encerrada/);
 assert.ok(nodes(tree).some(n=>n.props?.href==='/collaborator/espelho-ponto'));
 assert.ok(nodes(tree).some(n=>n.props?.href==='/collaborator/banco-horas'));
});
test('confirma persistência, bloqueia duplo clique e exige reconciliação após falha',async()=>{
 const h=harness();let tree=await h.load(status([],['ENTRADA']));
 const button=nodes(tree).find(n=>text(n)==='Registrar entrada'&&n.props.onClick);
 button.props.onClick();button.props.onClick();
 assert.equal(h.calls.filter(c=>c.method==='post').length,1);
 assert.doesNotMatch(text(h.render()),/confirmada pelo servidor:/);
 h.calls.at(-1).resolve({data:{registro:records[0],tiposDisponiveis:['PAUSA','SAIDA'],jornadaEncerrada:false}});await tick();
 assert.match(text(h.render()),/confirmada pelo servidor:/);
 h.calls.at(-1).reject(new Error('read failed'));await tick();
 tree=h.render();assert.match(text(tree),/Atualize/);
 assert.ok(nodes(tree).filter(n=>n.props?.onClick&&['Iniciar intervalo','Encerrar jornada','Registrar entrada'].includes(text(n))).every(n=>n.props.disabled));
});
test('countdown informativo 59999/60000ms e offline sem replay',async()=>{
 const h=harness();const rs=[record('ENTRADA','11-01T01:59:00.001',1)];
 let tree=await h.load(status(rs,['PAUSA','SAIDA']));
 assert.match(text(tree),/Estimativa informativa:\s+1\s*s/);
 assert.ok(nodes(tree).some(n=>text(n)==='Iniciar intervalo'&&!n.props.disabled));
 h.advance(1);tree=h.render();assert.doesNotMatch(text(tree),/Estimativa informativa:\s+1\s*s/);
 assert.ok(nodes(tree).some(n=>text(n)==='Iniciar intervalo'&&!n.props.disabled));
 h.offline();tree=h.render();assert.match(text(tree),/Conexão indisponível/);
 assert.ok(nodes(tree).filter(n=>n.type==='Button'&&n.props.onClick).every(n=>n.props.disabled));
 assert.equal(h.calls.filter(c=>c.method==='post').length,0);
});
for (const skew of [-300000, 300000]) {
 test(`R1: relógio ${skew}ms não veta batida há 120s`, async () => {
  for (const tipo of ['PAUSA', 'SAIDA']) {
   const h = harness(); h.advance(skew);
   let tree = await h.load(status([record('ENTRADA', '11-01T01:58:00', 1)], ['PAUSA', 'SAIDA']));
   const button = nodes(tree).find(n => n.props?.onClick && text(n) === (tipo === 'PAUSA' ? 'Iniciar intervalo' : 'Encerrar jornada'));
   assert.equal(button.props.disabled, false);
   button.props.onClick();
   if (tipo === 'SAIDA') {
    tree = h.render();
    const confirm = nodes(tree).find(n => n.props?.onClick && text(n) === 'Confirmar saída');
    assert.equal(confirm.props.disabled, false); confirm.props.onClick();
   }
   const posts = h.calls.filter(c => c.method === 'post');
   assert.equal(posts.length, 1); assert.equal(posts[0].body.tipo, tipo);
   posts[0].resolve({data: {registro: record(tipo, '11-01T02:00:00', 2)}}); await tick();
   assert.match(text(h.render()), /confirmada pelo servidor:/);
  }
 });
}
test('R1: 429 real do serviço prevalece com relógio adiantado, sem sucesso/replay', async () => {
 const serverNow = Date.parse('2026-11-01T02:00:00-03:00');
 class ServerClock extends Date { constructor(...args) { super(...(args.length ? args : [serverNow])); } }
 const servico = new URL('../../../../../api/src/modules/ponto/ponto.service.ts', import.meta.url);
 const {PontoService} = loadTs(servico, {
   '../../prisma/prisma.service': {},
   './sequencia-ponto': loadTs(new URL('./sequencia-ponto.ts', servico)),
 }, {Date: ServerClock, Intl});
 const entrada = {...record('ENTRADA', '11-01T01:59:30', 1), registradoEm: new Date(serverNow - 30000)};
 let writes = 0;
 const tx = {$executeRaw: async () => {}, registroPonto: {findFirst: async () => entrada, findMany: async () => [entrada], create: async () => { writes++; }}};
 const service = new PontoService({$transaction: fn => fn(tx)});
 const h = harness(); h.advance(300000);
 let tree = await h.load(status([{...entrada, registradoEm: entrada.registradoEm.toISOString()}], ['PAUSA', 'SAIDA']));
 const button = nodes(tree).find(n => n.props?.onClick && text(n) === 'Iniciar intervalo');
 assert.equal(button.props.disabled, false); button.props.onClick(); button.props.onClick();
 assert.equal(h.calls.filter(c => c.method === 'post').length, 1);
 assert.ok(nodes(h.render()).find(n => n.props?.onClick && text(n) === 'Iniciar intervalo').props.disabled);
 await assert.rejects(service.registrar(7, 3, h.calls.at(-1).body), error => {
  assert.equal(error.getStatus(), 429);
  h.calls.at(-1).reject({isAxiosError: true, response: {status: error.getStatus(), data: {message: error.getResponse()}}});
  return true;
 });
 await tick(); tree = h.render();
 assert.equal(writes, 0);
 assert.match(text(tree), /Aguarde antes de registrar nova batida/);
 assert.doesNotMatch(text(tree), /confirmada pelo servidor:/);
 h.advance(60000); h.render();
 assert.equal(h.calls.filter(c => c.method === 'post').length, 1);
 const refresh = nodes(tree).find(n => n.props?.onClick && text(n) === 'Atualizar jornada');
 refresh.props.onClick();
 assert.match(text(h.render()), /Carregando jornada/);
 assert.equal(h.calls.filter(c => c.method === 'post').length, 1);
});
test('escala usa minutos reais do espelho da competência operacional, sem inventar horários',async()=>{
 const h=harness();await h.load(status(records,[]));
 const request=h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto');
 assert.ok(request);assert.equal(request.body.params.competencia,'2026-10');
 request.resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:420,fonteJornada:'MODELO',excecao:false,overnight:true}]}});await tick();
 assert.match(text(h.render()),/07h 00m previstas/);assert.match(text(h.render()),/Turno noturno/);
});
test('jornada incompleta não gera saída automática',async()=>{
 const h=harness();const tree=await h.load(status([record('ENTRADA','10-30T18:00:00',1)],['PAUSA','SAIDA']));
 assert.match(text(tree),/Jornada incompleta/);assert.equal(h.calls.filter(c=>c.method==='post').length,0);
});
test('estados e ações vêm do backend; saída exige confirmação',async()=>{
 for(const [rs,allowed,label] of [[[],['ENTRADA'],'Fora do expediente'],[records.slice(0,1),['PAUSA','SAIDA'],'Trabalhando'],[records.slice(0,2),['RETORNO'],'Em intervalo'],[records.slice(0,3),['SAIDA'],'Trabalhando']]) {
  const h=harness();let tree=await h.load(status(rs,allowed));assert.match(text(tree),new RegExp(label));
  if(allowed.includes('SAIDA')){nodes(tree).find(n=>n.props?.onClick&&text(n)==='Encerrar jornada').props.onClick();assert.equal(h.calls.filter(c=>c.method==='post').length,0);tree=h.render();nodes(tree).find(n=>n.props?.onClick&&text(n)==='Confirmar saída').props.onClick();assert.equal(h.calls.at(-1).body.tipo,'SAIDA');}
 }
});
test('erro de escrita nunca anuncia sucesso nem reenvia; atualização restaura estado',async()=>{
 const h=harness();let tree=await h.load(status([],['ENTRADA']));nodes(tree).find(n=>n.props?.onClick&&text(n)==='Registrar entrada').props.onClick();h.calls.at(-1).reject(new Error('timeout'));await tick();tree=h.render();assert.doesNotMatch(text(tree),/confirmada pelo servidor:/);assert.match(text(tree),/Atualize/);
 nodes(tree).find(n=>n.props?.onClick&&text(n)==='Atualizar jornada').props.onClick();h.calls.at(-1).resolve({data:status(records.slice(0,1),['PAUSA','SAIDA'])});await tick();assert.match(text(h.render()),/Trabalhando/);assert.equal(h.calls.filter(c=>c.method==='post').length,1);
});


test('intervalo visual usa PAUSA real, duração atribuída e virada da meia-noite sem batida automática', async () => {
 const h=harness();
 h.advance(-125*60000); // 23:55 de 31/10, 5 minutos após a PAUSA
 const rs=[records[0],record('PAUSA','10-31T23:50:00',2)];
 await h.load(status(rs,['RETORNO']));
 const request=h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto');
 assert.ok(request);assert.equal(request.body.params.competencia,'2026-10');
 request.resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:450,intervaloPrevistoMinutos:30,fonteJornada:'MODELO',excecao:false,overnight:true}]}});
 await tick();let tree=h.render();
 assert.match(text(tree),/Seu intervalo previsto/);
 assert.match(text(tree),/25:00/);
 assert.match(text(tree),/Retorno escolhido:\s+01\/11\/2026\s+·\s+00:20:00/);
 h.advance(25*60000);tree=h.render();
 assert.match(text(tree),/Tempo previsto concluído/);
 assert.equal(h.calls.filter(c=>c.method==='post').length,0);
 assert.ok(nodes(tree).some(n=>text(n)==='Retornar do intervalo'&&n.props.onClick&&!n.props.disabled));
});
test('jornada livre explica ausência de referência sem bloquear batidas', async () => {
 const h=harness();await h.load(status([],['ENTRADA']));
 const request=h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto');
 request.resolve({data:{dias:[{data:'2026-11-01',minutosPrevistos:null,intervaloPrevistoMinutos:null,fonteJornada:null,excecao:false,overnight:false}]}});
 await tick();const tree=h.render();
 assert.match(text(tree),/jornada livre/i);assert.match(text(tree),/registrar normalmente/i);
 assert.ok(nodes(tree).some(n=>text(n)==='Registrar entrada'&&!n.props.disabled));
});
test('não inventa duração nem impede retorno quando a jornada não tem intervalo previsto', async () => {
 const h=harness();await h.load(status(records.slice(0,2),['RETORNO']));
 const request=h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto');
 request.resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:480,intervaloPrevistoMinutos:null,fonteJornada:'MODELO',excecao:true,overnight:true}]}});
 await tick();const tree=h.render();
 assert.match(text(tree),/Duração prevista indisponível/);
 assert.doesNotMatch(text(tree),/Retorno previsto:/);
 assert.ok(nodes(tree).some(n=>text(n)==='Retornar do intervalo'&&n.props.onClick&&!n.props.disabled));
});
for (const falha of [false, true]) test(`lembrete atrasado após RETORNO ignora ${falha ? 'erro' : 'sucesso'}`, async () => {
 const h=harness({subscriptionId:11,state:'subscribed'});
 await h.load(status(records.slice(0,2),['RETORNO']));
 h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto').resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:420,intervaloPrevistoMinutos:45,fonteJornada:'MODELO'}]}});
 await tick();
 nodes(h.render()).find(n=>text(n)==='Lembrar neste aparelho'&&n.props.onClick).props.onClick();
 const pending=h.calls.at(-1);
 nodes(h.render()).find(n=>text(n)==='Retornar do intervalo'&&n.props.onClick).props.onClick();
 h.calls.at(-1).resolve({data:{registro:records[2]}});await tick();
 h.calls.at(-1).resolve({data:status(records.slice(0,3),['SAIDA'])});await tick();h.render();
 if(falha) pending.reject(new Error('antigo')); else pending.resolve({data:{dueAt:'2026-11-01T00:00:00-03:00'}});
 await tick();const content=text(h.render());
 assert.match(content,/Batida confirmada pelo servidor: RETORNO/);
 assert.doesNotMatch(content,/Lembrete confirmado|Não foi possível ativar o lembrete/);
});

test('subscribeWithId atrasado após RETORNO não envia lembrete', async () => {
 let resolveSubscription;
 const h=harness({state:'idle',subscribeWithId:()=>new Promise(resolve=>{resolveSubscription=resolve;})});
 await h.load(status(records.slice(0,2),['RETORNO']));
 h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto').resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:420,intervaloPrevistoMinutos:45,fonteJornada:'MODELO'}]}});
 await tick();
 nodes(h.render()).find(n=>text(n)==='Lembrar neste aparelho'&&n.props.onClick).props.onClick();
 assert.equal(typeof resolveSubscription,'function');
 nodes(h.render()).find(n=>text(n)==='Retornar do intervalo'&&n.props.onClick).props.onClick();
 h.calls.at(-1).resolve({data:{registro:records[2]}});await tick();
 h.calls.at(-1).resolve({data:status(records.slice(0,3),['SAIDA'])});await tick();h.render();
 resolveSubscription(11);await tick();
 assert.equal(h.calls.filter(c=>c.url==='/v1/collaborator/ponto/intervalo/lembrete').length,0);
 assert.match(text(h.render()),/Batida confirmada pelo servidor: RETORNO/);
 assert.doesNotMatch(text(h.render()),/Lembrete confirmado|Não foi possível ativar o lembrete/);
});

test('atualização concorrente não invalida confirmação de batida pendente', async () => {
 const h=harness(); let tree=await h.load(status([],['ENTRADA']));
 nodes(tree).find(n=>text(n)==='Registrar entrada'&&n.props.onClick).props.onClick();
 const post=h.calls.at(-1); const antes=h.calls.length;
 h.online(); assert.equal(h.calls.length,antes);
 post.resolve({data:{registro:records[0]}}); await tick();
 assert.match(text(h.render()),/Batida confirmada pelo servidor: ENTRADA/);
 const refresh=h.calls.at(-1); assert.equal(refresh.url,'/v1/collaborator/ponto/status');
 refresh.resolve({data:status(records.slice(0,1),['PAUSA','SAIDA'])}); await tick();
 assert.match(text(h.render()),/Batida confirmada pelo servidor: ENTRADA/);
});

test('POST persistido reconcilia após refresh equivalente da mesma pausa', async () => {
 const h=harness({subscriptionId:11,state:'subscribed'});
 await h.load(status(records.slice(0,2),['RETORNO']));
 h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto').resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:420,intervaloPrevistoMinutos:45,fonteJornada:'MODELO'}]}});await tick();
 nodes(h.render()).find(n=>text(n)==='Lembrar neste aparelho'&&n.props.onClick).props.onClick();
 const pending=h.calls.at(-1);
 h.online();
 const refresh=h.calls.find(c=>c.method==='get'&&c.url==='/v1/collaborator/ponto/status'&&c!==h.calls[0]);
 assert.ok(refresh);refresh.resolve({data:status(records.slice(0,2),['RETORNO'])});await tick();h.render();
 pending.resolve({data:{dueAt:'2026-11-01T00:00:00-03:00'}});await tick();
 assert.equal(h.reconciliations,1);
 assert.match(text(h.render()),/Lembrete confirmado/);
});

test('intervalo flexível mostra faixa, referência e envia escolha somente ao ativar', async () => {
 const h=harness({subscriptionId:11,state:'subscribed'});
 await h.load(status(records.slice(0,2),['RETORNO']));
 h.calls.find(c=>c.url==='/v1/collaborator/espelho-ponto').resolve({data:{dias:[{data:'2026-10-31',minutosPrevistos:420,intervaloPrevistoMinutos:45,modalidadeIntervalo:'DURACAO_FLEXIVEL',intervaloMinimoMinutos:30,intervaloReferenciaMinutos:45,intervaloMaximoMinutos:60,fonteJornada:'MODELO'}]}});
 await tick();let tree=h.render();
 assert.match(text(tree),/30.*60.*min/);assert.match(text(tree),/Referência.*45.*min/);
 let input=nodes(tree).find(n=>n.props?.id==='duracao-lembrete');assert.ok(input);
 assert.equal(input.props.min,30);assert.equal(input.props.max,60);assert.equal(input.props.value,45);
 assert.equal(h.calls.filter(c=>c.method==='post').length,0);
 input.props.onChange({target:{value:'61'}});tree=h.render();
 assert.equal(nodes(tree).find(n=>text(n)==='Lembrar neste aparelho'&&n.props.onClick).props.disabled,true);
 nodes(tree).find(n=>n.props?.id==='duracao-lembrete').props.onChange({target:{value:'60'}});tree=h.render();
 nodes(tree).find(n=>text(n)==='Lembrar neste aparelho'&&n.props.onClick).props.onClick();await tick();
 const request=h.calls.find(c=>c.url==='/v1/collaborator/ponto/intervalo/lembrete');assert.ok(request);assert.equal(request.body.duracaoMinutos,60);assert.equal(request.body.pausaId,2);
 request.resolve({data:{dueAt:'2026-11-01T00:00:00-03:00'}});await tick();assert.match(text(h.render()),/Lembrete ativo/);
});
