import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('./admin/global/page.tsx', import.meta.url), 'utf8');
function call(name, value) {
  const fn = source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0];
  assert.ok(fn, `${name} exists`);
  return vm.runInNewContext(ts.transpileModule(`${fn}\n${name}(input)`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, { input: value });
}
test('CSV neutraliza fórmulas textuais sem alterar números', () => {
  for (const value of ['=1+1', '+SUM(1)', '-1', '@SUM(1)', '\t=1', ' \r=1']) assert.equal(call('toCsvValue', value), `"'${value}"`);
  assert.equal(call('toCsvValue', -1), '"-1"');
  assert.equal(call('toCsvValue', 'ação,"x"'), '"ação,""x"""');
});
test('CSV e impressão incluem período e escopo do snapshot com escape', () => {
 for (const restauranteId of [null, 9]) {
  const dashboard={filtros:{period:7,restauranteId,generatedAt:'2026-11-26T12:00:00Z'},summary:{},restaurantes:[],restaurantesDisponiveis:[{id:9,nome:'=evil<img>"'}]};
  let csv='',html='';
  const helpers=['toCsvValue','escapeHtml','formatDateTime'].map(name=>source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0]).join('\n');
  for(const name of ['handleExportExcel','handleExportPdf']) {
   const handler=source.slice(source.indexOf(`  const ${name} =`),source.indexOf('\n  };',source.indexOf(`  const ${name} =`))+5);
   const code=ts.transpileModule(`${helpers}\n${handler}\n${name}();`,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
   vm.runInNewContext(code,{dashboard,canExport:true,SUMMARY_CARDS:[],Blob:class{constructor(parts){csv=parts.join('');}},URL:{createObjectURL:()=>'',revokeObjectURL(){}},document:{createElement:()=>({click(){}})},window:{open:()=>({document:{write:s=>html=s,close(){}},focus(){},print(){}})},setTimeout(){}});
  }
  assert.match(csv,/Período/);assert.match(csv,/7 dias/);assert.match(csv,/Escopo/);
  assert.match(html,/Período/);assert.match(html,/7 dias/);assert.match(html,/Escopo/);
  if(restauranteId===null){assert.match(csv,/Todos os restaurantes/);assert.match(html,/Todos os restaurantes/);}
  else {assert.match(csv,/Restaurante #9/);assert.match(html,/Restaurante #9/);assert.ok(!html.includes('<img>'));}
 }
});
test('print escapa texto inclusive markup e aspas', () => {
  assert.equal(call('escapeHtml', '<img src=x onerror="x">&\'</td>'), '&lt;img src=x onerror=&quot;x&quot;&gt;&amp;&#39;&lt;/td&gt;');
});
